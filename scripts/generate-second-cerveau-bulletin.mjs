#!/usr/bin/env node
/**
 * FinDash — Générateur automatique du Bulletin Patrimonial Mensuel Anonymisé
 * Destiné au Second Cerveau (`00_INBOX_CERVEAU/`), exécutable le 5 du mois via Synology DSM.
 *
 * Exemples :
 *   node scripts/generate-second-cerveau-bulletin.mjs --env-file /volume1/docker/projects/findash2/.env
 *   node scripts/generate-second-cerveau-bulletin.mjs --env-file /volume1/docker/projects/findash2/.env --dry-run
 *   docker exec findash node /app/scripts/generate-second-cerveau-bulletin.mjs --stdout
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  collectAnonymizedBulletinData,
  parseDotEnvContent,
  renderAnonymizedBulletinMarkdown,
  writeBulletinAtomically,
} from './secondCerveauBulletinLib.mjs';

const DEFAULT_INBOX_DIR = '/volume1/homes/Google Drive dad/00_INBOX_CERVEAU';

function parseCliArgs(argv) {
  const opts = {
    envFile: '',
    outputDir: '',
    mcpUrl: '',
    dryRun: false,
    stdout: false,
    force: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--stdout') opts.stdout = true;
    else if (arg === '--force') opts.force = true;
    else if (arg === '--env-file' && argv[i + 1]) {
      opts.envFile = argv[i + 1];
      i += 1;
    } else if (arg === '--output-dir' && argv[i + 1]) {
      opts.outputDir = argv[i + 1];
      i += 1;
    } else if (arg === '--url' && argv[i + 1]) {
      opts.mcpUrl = argv[i + 1];
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/generate-second-cerveau-bulletin.mjs [options]',
          '',
          'Options:',
          '  --env-file <path>    Fichier .env contenant MCP_API_TOKEN (optionnel si déjà en environnement)',
          '  --url <url>          URL du connecteur MCP (défaut: FINDASH_MCP_URL ou http://127.0.0.1:<PORT|8085>/api/mcp)',
          `  --output-dir <dir>   Dossier Inbox Second Cerveau (défaut: ${DEFAULT_INBOX_DIR})`,
          '  --dry-run            Génère et affiche le Markdown sans écrire de fichier',
          '  --stdout             Écrit uniquement le Markdown brut sur stdout (utile avec docker exec)',
          '  --force              Écrase un bulletin déjà généré pour le mois en cours',
        ].join('\n')
      );
      process.exit(0);
    }
  }
  return opts;
}

async function resolveRuntimeConfig(opts) {
  /** @type {Record<string, string>} */
  let fileEnv = {};
  if (opts.envFile) {
    const raw = await fs.readFile(path.resolve(opts.envFile), 'utf8');
    fileEnv = parseDotEnvContent(raw);
  }

  const token = (process.env.MCP_API_TOKEN || fileEnv.MCP_API_TOKEN || '').trim();
  const defaultPort = process.env.PORT && process.env.NODE_ENV === 'production' ? process.env.PORT : '8085';
  const mcpUrl = (
    opts.mcpUrl ||
    process.env.FINDASH_MCP_URL ||
    fileEnv.FINDASH_MCP_URL ||
    `http://127.0.0.1:${defaultPort}/api/mcp`
  ).trim();
  const outputDir = (
    opts.outputDir ||
    process.env.SECOND_CERVEAU_INBOX_DIR ||
    fileEnv.SECOND_CERVEAU_INBOX_DIR ||
    DEFAULT_INBOX_DIR
  ).trim();

  return { token, mcpUrl, outputDir };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const { token, mcpUrl, outputDir } = await resolveRuntimeConfig(opts);

  if (!token || token.length < 32) {
    console.error(
      '[Bulletin FinDash] MCP_API_TOKEN introuvable ou trop court (< 32 caractères). Utilisez --env-file ou la variable MCP_API_TOKEN.'
    );
    process.exit(1);
  }

  const data = await collectAnonymizedBulletinData({ mcpUrl, token });
  const rendered = renderAnonymizedBulletinMarkdown(data, {
    forbiddenValues: [token],
  });

  if (opts.stdout) {
    process.stdout.write(rendered.markdown);
    return;
  }

  if (opts.dryRun) {
    console.log(`[DRY-RUN] Fichier cible : ${path.join(outputDir, rendered.filename)}\n`);
    console.log(rendered.markdown);
    return;
  }

  const result = await writeBulletinAtomically({
    outputDir,
    monthKey: rendered.monthKey,
    markdown: rendered.markdown,
    force: opts.force,
    forbiddenValues: [token],
  });

  if (result.status === 'skipped_existing') {
    console.log(
      `[Bulletin FinDash] Déjà présent pour ${rendered.monthKey} (${result.filename}) — aucune réécriture (utilisez --force pour régénérer).`
    );
  } else {
    console.log(`[Bulletin FinDash] Bulletin anonymisé généré : ${result.filePath}`);
  }
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[Bulletin FinDash] Échec : ${message}`);
  process.exit(1);
});
