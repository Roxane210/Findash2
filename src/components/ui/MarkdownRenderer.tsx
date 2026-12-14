import React, { memo, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Globe } from 'lucide-react';
import {
  parseInlineTokens,
  parseMarkdownBlocks,
  sanitizeMarkdownUrl,
  type MarkdownInlineToken,
} from '../../services/markdownParser';

export interface GroundingSourceItem {
  readonly title: string;
  readonly url: string;
  readonly domain: string;
}

function renderInlineToken(token: MarkdownInlineToken, key: number): React.ReactNode {
  switch (token.type) {
    case 'text':
      return <React.Fragment key={key}>{token.text}</React.Fragment>;
    case 'bold':
      return (
        <strong key={key} className="font-semibold text-zinc-100">
          {token.text}
        </strong>
      );
    case 'italic':
      return (
        <em key={key} className="italic text-zinc-200">
          {token.text}
        </em>
      );
    case 'code':
      return (
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-zinc-800/90 border border-zinc-700/70 font-mono text-[0.9em] text-emerald-300"
        >
          {token.text}
        </code>
      );
    case 'link':
      return (
        <a
          key={key}
          href={token.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 underline underline-offset-2"
        >
          <span>{token.label}</span>
          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
        </a>
      );
    case 'badge': {
      const toneClass =
        token.tone === 'emerald'
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
          : token.tone === 'amber'
            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
            : token.tone === 'rose'
              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              : 'bg-blue-500/15 text-blue-300 border-blue-500/30';
      return (
        <span
          key={key}
          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${toneClass}`}
        >
          {token.text}
        </span>
      );
    }
  }
}

function InlineMarkdownText({ text }: { readonly text: string }) {
  const tokens = useMemo(() => parseInlineTokens(text), [text]);
  return <>{tokens.map((t, idx) => renderInlineToken(t, idx))}</>;
}

export interface MarkdownRendererProps {
  readonly content: string;
  readonly className?: string;
  readonly showCopyButton?: boolean;
}

/**
 * Rendu Markdown sécurisé 100 % JSX (zéro dangerouslySetInnerHTML, liens validés http/https).
 */
export const MarkdownRenderer = memo<MarkdownRendererProps>(function MarkdownRenderer({
  content,
  className = '',
  showCopyButton = false,
}) {
  const [copied, setCopied] = useState(false);
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  const handleCopy = () => {
    if (!content) return;
    void navigator.clipboard?.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className={`space-y-3 text-xs sm:text-sm text-zinc-200 leading-relaxed ${className}`}>
      {showCopyButton && content.trim() ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-medium text-zinc-300 transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Copié</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copier</span>
              </>
            )}
          </button>
        </div>
      ) : null}

      {blocks.map((block, index) => {
        switch (block.type) {
          case 'heading': {
            const cls =
              block.level === 1
                ? 'text-base sm:text-lg font-bold text-zinc-100 pt-1'
                : block.level === 2
                  ? 'text-sm sm:text-base font-bold text-zinc-100 pt-1'
                  : block.level === 3
                    ? 'text-xs sm:text-sm font-semibold text-emerald-400 pt-1'
                    : 'text-xs font-semibold uppercase tracking-wide text-zinc-300 pt-0.5';
            if (block.level === 1) {
              return (
                <h1 key={index} className={cls}>
                  <InlineMarkdownText text={block.text} />
                </h1>
              );
            }
            if (block.level === 2) {
              return (
                <h2 key={index} className={cls}>
                  <InlineMarkdownText text={block.text} />
                </h2>
              );
            }
            if (block.level === 3) {
              return (
                <h3 key={index} className={cls}>
                  <InlineMarkdownText text={block.text} />
                </h3>
              );
            }
            return (
              <h4 key={index} className={cls}>
                <InlineMarkdownText text={block.text} />
              </h4>
            );
          }

          case 'paragraph':
            return (
              <p key={index} className="pretty-text">
                <InlineMarkdownText text={block.text} />
              </p>
            );

          case 'list':
            if (block.ordered) {
              return (
                <ol key={index} className="list-decimal pl-5 space-y-1.5 text-zinc-200">
                  {block.items.map((item, itemIdx) => (
                    <li key={itemIdx} className="pl-1">
                      <InlineMarkdownText text={item} />
                    </li>
                  ))}
                </ol>
              );
            }
            return (
              <ul key={index} className="list-disc pl-5 space-y-1.5 text-zinc-200">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="pl-1">
                    <InlineMarkdownText text={item} />
                  </li>
                ))}
              </ul>
            );

          case 'table':
            return (
              <div
                key={index}
                className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/60"
              >
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 bg-zinc-900/70">
                      {block.headers.map((header, hIdx) => (
                        <th
                          key={hIdx}
                          className="py-2 px-3 font-semibold text-zinc-300 whitespace-nowrap"
                        >
                          <InlineMarkdownText text={header} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-zinc-900/40">
                        {block.headers.map((_, cIdx) => (
                          <td
                            key={cIdx}
                            className="py-2 px-3 text-zinc-200 font-mono tabular-nums"
                          >
                            <InlineMarkdownText text={row[cIdx] ?? ''} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'blockquote':
            return (
              <blockquote
                key={index}
                className="border-l-2 border-emerald-500/60 pl-3 py-1 text-zinc-300 italic space-y-1 bg-zinc-900/30 rounded-r-lg"
              >
                {block.lines.map((line, lIdx) => (
                  <p key={lIdx}>
                    <InlineMarkdownText text={line} />
                  </p>
                ))}
              </blockquote>
            );

          case 'code':
            return (
              <pre
                key={index}
                className="overflow-x-auto p-3 rounded-xl bg-zinc-950 border border-zinc-800 font-mono text-xs text-zinc-200"
              >
                <code>{block.code}</code>
              </pre>
            );

          case 'hr':
            return <hr key={index} className="border-zinc-800/80 my-2" />;
        }
      })}
    </div>
  );
});

export interface GroundingSourcesListProps {
  readonly sources?: ReadonlyArray<GroundingSourceItem>;
  readonly className?: string;
}

export const GroundingSourcesList = memo<GroundingSourcesListProps>(function GroundingSourcesList({
  sources,
  className = '',
}) {
  if (!sources || sources.length === 0) return null;

  const safeSources = sources
    .map((src) => {
      const safeUrl = sanitizeMarkdownUrl(src.url);
      if (!safeUrl) return null;
      return { ...src, url: safeUrl };
    })
    .filter((s): s is GroundingSourceItem => s !== null);

  if (safeSources.length === 0) return null;

  return (
    <div className={`pt-2.5 mt-2.5 border-t border-zinc-800/70 space-y-1.5 ${className}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
        <Globe className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
        <span>Sources web vérifiées ({safeSources.length})</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {safeSources.map((src) => (
          <a
            key={src.url}
            href={src.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 hover:text-emerald-300 transition-colors max-w-[260px]"
            title={`${src.title} (${src.url})`}
          >
            <span className="truncate">{src.title || src.domain}</span>
            <span className="text-[10px] text-zinc-500 shrink-0">· {src.domain}</span>
            <ExternalLink className="w-3 h-3 shrink-0 text-zinc-500" aria-hidden="true" />
          </a>
        ))}
      </div>
    </div>
  );
});
