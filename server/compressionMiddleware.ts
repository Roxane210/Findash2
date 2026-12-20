import type { NextFunction, Request, Response } from 'express';
import zlib from 'node:zlib';

const MIN_COMPRESS_BYTES = 1024;
const MAX_BUFFER_BYTES = 10 * 1024 * 1024;

const COMPRESSIBLE_MIME_RE =
  /^(?:text\/|application\/(?:json|javascript|x-javascript|xml|manifest\+json)|image\/svg\+xml)/i;

function selectCompressionEncoding(acceptEncodingHeader: string | undefined): 'br' | 'gzip' | null {
  if (!acceptEncodingHeader) return null;
  const lower = acceptEncodingHeader.toLowerCase();
  if (/\bbr\b/.test(lower)) return 'br';
  if (/\bgzip\b/.test(lower)) return 'gzip';
  return null;
}

function isCompressibleContentType(contentType: number | string | string[] | undefined): boolean {
  if (!contentType) return false;
  const value = (Array.isArray(contentType) ? contentType[0] : String(contentType)).trim();
  if (value.toLowerCase().includes('text/event-stream')) {
    return false;
  }
  return COMPRESSIBLE_MIME_RE.test(value);
}

/**
 * Middleware de compression HTTP natif (`br` / `gzip` via `node:zlib`, zéro dépendance).
 * Compresse les réponses texte/JSON/JS/CSS/SVG >= 1 Ko en préservant les flux binaires (woff2, png, pdf).
 */
export function compressionMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'HEAD') {
    next();
    return;
  }

  const encoding = selectCompressionEncoding(
    typeof req.headers['accept-encoding'] === 'string' ? req.headers['accept-encoding'] : undefined
  );
  if (!encoding) {
    next();
    return;
  }

  res.vary('Accept-Encoding');

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  let chunks: Buffer[] = [];
  let totalBytes = 0;
  let passthrough = false;
  let ended = false;

  const toBuffer = (chunk: unknown, enc?: BufferEncoding): Buffer => {
    if (Buffer.isBuffer(chunk)) return chunk;
    if (chunk instanceof Uint8Array) return Buffer.from(chunk);
    return Buffer.from(String(chunk), enc || 'utf8');
  };

  const flushPassthrough = () => {
    passthrough = true;
    for (const buf of chunks) {
      origWrite(buf);
    }
    chunks.length = 0;
  };

  const canAttemptCompression = (): boolean => {
    if (res.headersSent) return false;
    if (res.getHeader('Content-Encoding')) return false;
    if (res.statusCode === 204 || res.statusCode === 304) return false;
    return isCompressibleContentType(res.getHeader('Content-Type'));
  };

  res.write = ((
    chunk: unknown,
    encodingOrCb?: BufferEncoding | ((error: Error | null | undefined) => void),
    cb?: (error: Error | null | undefined) => void
  ): boolean => {
    if (passthrough) {
      return origWrite(chunk as never, encodingOrCb as never, cb as never);
    }

    if (!canAttemptCompression()) {
      flushPassthrough();
      return origWrite(chunk as never, encodingOrCb as never, cb as never);
    }

    const enc = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
    const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;
    const buf = toBuffer(chunk, enc);

    if (totalBytes + buf.length > MAX_BUFFER_BYTES) {
      flushPassthrough();
      return origWrite(chunk as never, encodingOrCb as never, cb as never);
    }

    chunks.push(buf);
    totalBytes += buf.length;
    if (callback) callback(null);
    return true;
  }) as Response['write'];

  res.end = ((
    chunk?: unknown,
    encodingOrCb?: BufferEncoding | (() => void),
    cb?: () => void
  ): Response => {
    const enc = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
    const callback =
      typeof chunk === 'function'
        ? (chunk as () => void)
        : typeof encodingOrCb === 'function'
          ? encodingOrCb
          : cb;

    if (ended) {
      callback?.();
      return res;
    }
    ended = true;

    if (passthrough) {
      return origEnd(chunk as never, encodingOrCb as never, cb as never);
    }

    if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
      const buf = toBuffer(chunk, enc);
      chunks.push(buf);
      totalBytes += buf.length;
    }

    const combined = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
    chunks = [];

    if (
      !canAttemptCompression() ||
      combined.length < MIN_COMPRESS_BYTES ||
      combined.length > MAX_BUFFER_BYTES
    ) {
      return origEnd(combined, callback as never);
    }

    const onCompressed = (err: Error | null, compressed?: Buffer): void => {
      if (res.headersSent) {
        callback?.();
        return;
      }
      if (err || !compressed) {
        origEnd(combined, callback as never);
        return;
      }
      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Content-Length', String(compressed.length));
      origEnd(compressed, callback as never);
    };

    if (encoding === 'br') {
      zlib.brotliCompress(
        combined,
        {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
          },
        },
        onCompressed
      );
    } else {
      zlib.gzip(combined, { level: 6 }, onCompressed);
    }

    return res;
  }) as Response['end'];

  next();
}
