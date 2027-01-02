import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const FRENCH_MONTH_NAMES = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

const FORBIDDEN_MONETARY_JSON_KEYS = new Set([
  'totalValue',
  'availableValue',
  'blockedValue',
  'dailyChange',
  'valueEur',
  'totalValueEur',
  'stocksValue',
  'stocksValueEur',
  'cashValue',
  'cashEur',
  'combinedValue',
  'combinedValueEur',
  'quantity',
  'shares',
  'pruEur',
  'currentPriceEur',
  'latentGainEur',
  'estimatedAmountEur',
  'investedEur',
  'remainingCapitalEur',
  'realizedInterestEur',
  'expectedInterestEur',
  'deltaAmountEur',
  'netContributionsEur',
]);

/**
 * Retourne les composantes calendaires Europe/Paris pour la note mensuelle.
 * @param {Date} [date]
 */
export function getParisDateInfo(date = new Date()) {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const get = (type) => parts.find((p) => p.type === type)?.value || '01';
  const year = parseInt(get('year'), 10);
  const month = parseInt(get('month'), 10);
  const day = parseInt(get('day'), 10);
  const monthPadded = String(month).padStart(2, '0');
  const dayPadded = String(day).padStart(2, '0');
  const monthKey = `${year}-${monthPadded}`;
  const isoDate = `${year}-${monthPadded}-${dayPadded}`;
  const monthName = FRENCH_MONTH_NAMES[Math.max(0, Math.min(11, month - 1))];

  return {
    year,
    month,
    day,
    monthKey,
    isoDate,
    monthLabel: `${monthName} ${year}`,
  };
}

/**
 * Parse un fichier `.env` sans journaliser aucune valeur.
 * @param {string} rawContent
 * @returns {Record<string, string>}
 */
export function parseDotEnvContent(rawContent) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const rawLine of String(rawContent || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

/**
 * Vérifie récursivement qu'aucun champ monétaire interdit ne figure dans un payload MCP.
 * @param {unknown} value
 * @param {string} [currentPath]
 */
export function assertAnonymizedJsonPayload(value, currentPath = '$') {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertAnonymizedJsonPayload(value[i], `${currentPath}[${i}]`);
    }
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_MONETARY_JSON_KEYS.has(key)) {
      throw new Error(
        `[ANTI-FUITE] Champ monétaire interdit détecté dans la réponse MCP : ${currentPath}.${key}`
      );
    }
    assertAnonymizedJsonPayload(nested, `${currentPath}.${key}`);
  }
}

/**
 * Parse une réponse HTTP MCP (JSON direct ou Streamable HTTP SSE).
 * @param {Response} response
 * @returns {Promise<any>}
 */
async function parseMcpHttpResponse(response) {
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();
  if (!rawText.trim()) {
    throw new Error('Réponse MCP vide.');
  }

  if (contentType.includes('text/event-stream')) {
    const dataLines = rawText
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    for (let i = dataLines.length - 1; i >= 0; i -= 1) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
        // essayer la ligne précédente
      }
    }
    throw new Error('Flux SSE MCP sans événement JSON exploitable.');
  }

  return JSON.parse(rawText);
}

/**
 * Appelle un outil lecture seule de `findash-prive` en forçant `anonymize: true`.
 * @param {{
 *   mcpUrl: string;
 *   token: string;
 *   toolName: string;
 *   args?: Record<string, unknown>;
 *   id?: number;
 *   fetchImpl?: typeof fetch;
 * }} params
 */
export async function callFinDashMcpTool({
  mcpUrl,
  token,
  toolName,
  args = {},
  id = 1,
  fetchImpl = fetch,
}) {
  if (!token || token.trim().length < 32) {
    throw new Error('MCP_API_TOKEN absent ou invalide (minimum 32 caractères requis).');
  }
  if (args.anonymize !== true) {
    throw new Error(
      `[ANTI-FUITE] Appel MCP refusé pour "${toolName}" : anonymize: true est obligatoire.`
    );
  }

  const response = await fetchImpl(mcpUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token.trim()}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: {
        name: toolName,
        arguments: { ...args, anonymize: true },
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`Erreur HTTP ${response.status} lors de l'appel MCP "${toolName}".`);
  }

  const rpc = await parseMcpHttpResponse(response);
  if (rpc?.error) {
    const msg = rpc.error.message || 'Erreur JSON-RPC MCP';
    throw new Error(`Erreur MCP "${toolName}" : ${msg}`);
  }

  const result = rpc?.result;
  if (!result || result.isError) {
    const text = result?.content?.[0]?.text || 'Réponse outil en erreur.';
    throw new Error(`Outil MCP "${toolName}" refusé : ${text}`);
  }

  let payload = result.structuredContent;
  if (!payload && typeof result.content?.[0]?.text === 'string') {
    payload = JSON.parse(result.content[0].text);
  }
  if (!payload || typeof payload !== 'object') {
    throw new Error(`Réponse MCP "${toolName}" sans contenu structuré.`);
  }
  if (payload.anonymized !== true) {
    throw new Error(
      `[ANTI-FUITE] Réponse MCP "${toolName}" rejetée : indicateur anonymized !== true.`
    );
  }

  assertAnonymizedJsonPayload(payload, toolName);
  return payload;
}

/**
 * Collecte l'ensemble des données structurelles anonymisées depuis `findash-prive`.
 * @param {{
 *   mcpUrl: string;
 *   token: string;
 *   fetchImpl?: typeof fetch;
 * }} params
 */
export async function collectAnonymizedBulletinData({ mcpUrl, token, fetchImpl = fetch }) {
  const householdSummary = await callFinDashMcpTool({
    mcpUrl,
    token,
    toolName: 'get_household_summary',
    args: { anonymize: true, currency: 'EUR', includeChildrenSeparate: true },
    id: 1,
    fetchImpl,
  });

  const allocationByAssetClass = await callFinDashMcpTool({
    mcpUrl,
    token,
    toolName: 'get_allocation_breakdown',
    args: { groupBy: 'assetClass', anonymize: true },
    id: 2,
    fetchImpl,
  });

  const allocationByEnvelope = await callFinDashMcpTool({
    mcpUrl,
    token,
    toolName: 'get_allocation_breakdown',
    args: { groupBy: 'envelope', anonymize: true },
    id: 3,
    fetchImpl,
  });

  const cashflowSchedule = await callFinDashMcpTool({
    mcpUrl,
    token,
    toolName: 'get_cashflow_schedule',
    args: { horizonMonths: 12, anonymize: true },
    id: 4,
    fetchImpl,
  });

  const crowdfundingProjects = await callFinDashMcpTool({
    mcpUrl,
    token,
    toolName: 'list_crowdfunding_projects',
    args: { status: 'all', anonymize: true },
    id: 5,
    fetchImpl,
  });

  const performanceHistory = await callFinDashMcpTool({
    mcpUrl,
    token,
    toolName: 'get_performance_history',
    args: { months: 12, anonymize: true },
    id: 6,
    fetchImpl,
  });

  return {
    householdSummary,
    allocationByAssetClass,
    allocationByEnvelope,
    cashflowSchedule,
    crowdfundingProjects,
    performanceHistory,
  };
}

/**
 * Formate un pourcentage ou retourne "n/d".
 * @param {unknown} val
 * @param {boolean} [signed]
 */
function formatPct(val, signed = false) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'n/d';
  const sign = signed && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2).replace('.', ',')} %`;
}

/**
 * Nettoie un libellé pour tableau Markdown.
 * @param {unknown} raw
 */
function sanitizeMdCell(raw) {
  return String(raw ?? '—')
    .replace(/\|/g, '/')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

/**
 * Porte anti-fuite stricte sur le Markdown final avant toute écriture disque.
 * @param {string} markdown
 * @param {{ forbiddenValues?: string[] }} [options]
 */
export function assertNoSensitiveLeak(markdown, options = {}) {
  const text = String(markdown || '');
  if (!text.trim()) {
    throw new Error('[ANTI-FUITE] Bulletin Markdown vide.');
  }

  if (/[€$£]/.test(text)) {
    throw new Error('[ANTI-FUITE] Symbole monétaire interdit (€, $ ou £) détecté dans le bulletin.');
  }

  if (/\d[\d\s.,]*\s*(?:EUR|USD|GBP|CHF)\b/i.test(text) || /\b(?:EUR|USD|GBP|CHF)\s*\d/i.test(text)) {
    throw new Error('[ANTI-FUITE] Montant accompagné d’un code devise détecté dans le bulletin.');
  }

  if (/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}\b/.test(text)) {
    throw new Error('[ANTI-FUITE] Motif de type IBAN détecté dans le bulletin.');
  }

  if (/\b(?:Bearer\s+[A-Za-z0-9._-]{16,}|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{20,})\b/.test(text)) {
    throw new Error('[ANTI-FUITE] Motif de type secret ou jeton API détecté dans le bulletin.');
  }

  const forbiddenKeyPattern = new RegExp(
    `\\b(?:${Array.from(FORBIDDEN_MONETARY_JSON_KEYS).join('|')})\\b`,
    'i'
  );
  if (forbiddenKeyPattern.test(text)) {
    throw new Error('[ANTI-FUITE] Clé JSON monétaire détectée dans le bulletin.');
  }

  for (const secret of options.forbiddenValues ?? []) {
    const clean = String(secret || '').trim();
    if (clean.length >= 8 && text.includes(clean)) {
      throw new Error('[ANTI-FUITE] Valeur secrète explicite détectée dans le bulletin.');
    }
  }
}

/**
 * Construit le Markdown anonymisé prêt pour `00_INBOX_CERVEAU/`.
 * @param {Awaited<ReturnType<typeof collectAnonymizedBulletinData>>} data
 * @param {{ now?: Date; forbiddenValues?: string[] }} [options]
 */
export function renderAnonymizedBulletinMarkdown(data, options = {}) {
  const paris = getParisDateInfo(options.now ?? new Date());
  const hs = data.householdSummary || {};
  const assetSegments = Array.isArray(data.allocationByAssetClass?.segments)
    ? data.allocationByAssetClass.segments
    : [];
  const envelopeSegments = Array.isArray(data.allocationByEnvelope?.segments)
    ? data.allocationByEnvelope.segments
    : [];
  const projects = Array.isArray(data.crowdfundingProjects?.projects)
    ? data.crowdfundingProjects.projects
    : [];
  const cashflows = Array.isArray(data.cashflowSchedule?.items)
    ? data.cashflowSchedule.items
    : [];
  const annualPerf = Array.isArray(data.performanceHistory?.annualSummaries)
    ? data.performanceHistory.annualSummaries
    : [];
  const monthlyPerf = Array.isArray(data.performanceHistory?.series)
    ? data.performanceHistory.series
    : [];

  const activeProjects = projects.filter((p) => p.status === 'active');
  const delayedProjects = projects.filter((p) => p.status === 'delayed');
  const completedProjects = projects.filter((p) => p.status === 'completed');

  /** @type {Map<string, { dividends: number; crowdfunding: number }>} */
  const cashflowByMonth = new Map();
  for (const item of cashflows) {
    const mk = String(item.monthKey || item.date?.slice(0, 7) || '').trim();
    if (!mk) continue;
    const entry = cashflowByMonth.get(mk) || { dividends: 0, crowdfunding: 0 };
    if (item.kind === 'crowdfunding_maturity') entry.crowdfunding += 1;
    else entry.dividends += 1;
    cashflowByMonth.set(mk, entry);
  }
  const upcomingMonths = Array.from(cashflowByMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 6);

  const childrenAccounts = Array.isArray(hs.childrenPea?.accounts) ? hs.childrenPea.accounts : [];

  const lines = [
    '---',
    'source: findash-mcp-auto',
    `date: ${paris.isoDate}`,
    `periode: ${paris.monthKey}`,
    'projet: "FinDash"',
    'anonymise: true',
    'tags: [memoire-longue, findash, bulletin-patrimonial, anonymise]',
    '---',
    '',
    `# Bulletin Patrimonial Mensuel Anonymisé — ${paris.monthLabel}`,
    '',
    '> Synthèse automatique générée via le connecteur privé `findash-prive` en mode strict **`anonymize=true`** (aucun montant absolu, aucune quantité, aucun PRU, aucun accès au coffre Transmission).',
    '',
    '## Synthèse Foyer (structure uniquement)',
    `- **Date de valorisation** : ${sanitizeMdCell(hs.valuationDate || paris.isoDate)}`,
    `- **Liquidité foyer** : **${formatPct(hs.availableSharePct)}** Disponible · **${formatPct(hs.blockedSharePct)}** Bloqué`,
    `- **Plus-value latente globale** : ${formatPct(hs.globalLatentGainPct, true)}`,
    `- **Variation journalière** : ${formatPct(hs.dailyChangePct, true)}`,
    '',
    '## Répartition Foyer (hors PEA Enfants)',
    '',
    '### Par classe d’actifs',
    '| Classe d’actifs | Poids foyer |',
    '| :--- | ---: |',
    ...(assetSegments.length > 0
      ? assetSegments.map((s) => `| ${sanitizeMdCell(s.label)} | ${formatPct(s.sharePct)} |`)
      : ['| Aucune donnée | — |']),
    '',
    '### Par enveloppe',
    '| Enveloppe | Poids foyer |',
    '| :--- | ---: |',
    ...(envelopeSegments.length > 0
      ? envelopeSegments.map((s) => `| ${sanitizeMdCell(s.label)} | ${formatPct(s.sharePct)} |`)
      : ['| Aucune donnée | — |']),
    '',
    '## Performance nette d’apports (Base EUR, %)',
    ...(annualPerf.length > 0
      ? [
          `- **Synthèse annuelle** : ${annualPerf
            .slice(-3)
            .map((yr) => `${yr.year} : ${formatPct(yr.ytdReturnPct, true)}`)
            .join(' · ')}`,
        ]
      : ['- **Synthèse annuelle** : n/d']),
    ...(monthlyPerf.length > 0
      ? [
          `- **6 derniers mois** : ${monthlyPerf
            .slice(-6)
            .map((m) => `${sanitizeMdCell(m.monthKey)} (${formatPct(m.returnPct, true)})`)
            .join(', ')}`,
        ]
      : ['- **6 derniers mois** : n/d']),
    '',
    '## Crowdfunding & Échéancier (12 mois, sans montants)',
    `- **Portefeuille Crowdfunding** : ${activeProjects.length} actif(s), ${delayedProjects.length} en retard, ${completedProjects.length} remboursé(s).`,
  ];

  if (delayedProjects.length > 0) {
    lines.push('', '### Projets Crowdfunding en retard à surveiller');
    lines.push('| Plateforme | Projet | Taux annuel | Échéance | Retard |');
    lines.push('| :--- | :--- | ---: | :--- | ---: |');
    for (const proj of delayedProjects) {
      const daysLabel =
        typeof proj.daysOverdue === 'number' && Number.isFinite(proj.daysOverdue)
          ? `${proj.daysOverdue} j`
          : '—';
      lines.push(
        `| ${sanitizeMdCell(proj.platform)} | ${sanitizeMdCell(proj.name)} | ${formatPct(proj.annualRatePct)} | ${sanitizeMdCell(proj.endDate)} | ${daysLabel} |`
      );
    }
  }

  if (upcomingMonths.length > 0) {
    lines.push('', '### Calendrier agrégé des prochains flux (6 prochains mois actifs)');
    for (const [monthKey, counts] of upcomingMonths) {
      lines.push(
        `- **${sanitizeMdCell(monthKey)}** : ${counts.dividends} dividendes · ${counts.crowdfunding} échéance(s) Crowdfunding`
      );
    }
  }

  lines.push('', '## Périmètre isolé — PEA Enfants (hors Patrimoine Foyer)');
  if (childrenAccounts.length > 0) {
    lines.push(
      '*Strictement exclu du patrimoine foyer (`includedInHouseholdNetWorth: false`) — suivi structurel uniquement :*'
    );
    for (const child of childrenAccounts) {
      lines.push(
        `- **${sanitizeMdCell(child.label)}** : ${Number(child.positionsCount ?? 0)} ligne(s) · performance latente ${formatPct(child.latentGainPct, true)}`
      );
    }
  } else {
    lines.push('- Aucun compte PEA Enfants actif reporté (exclu du patrimoine foyer).');
  }

  lines.push('');
  const markdown = lines.join('\n');
  assertNoSensitiveLeak(markdown, { forbiddenValues: options.forbiddenValues });
  return {
    monthKey: paris.monthKey,
    filename: `AGY_Bulletin_Patrimonial_${paris.monthKey}.md`,
    markdown,
  };
}

/**
 * Écrit le bulletin de façon atomique (`0o600`) et idempotente par mois.
 * Vérifie aussi `Archives/` pour éviter les doublons après curation par second_cerveau_bot.
 * @param {{
 *   outputDir: string;
 *   monthKey: string;
 *   markdown: string;
 *   force?: boolean;
 *   forbiddenValues?: string[];
 * }} params
 */
export async function writeBulletinAtomically({
  outputDir,
  monthKey,
  markdown,
  force = false,
  forbiddenValues = [],
}) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
    throw new Error(`monthKey invalide : ${monthKey}`);
  }
  assertNoSensitiveLeak(markdown, { forbiddenValues });

  const filename = `AGY_Bulletin_Patrimonial_${monthKey}.md`;
  const targetDir = path.resolve(outputDir);
  const filePath = path.join(targetDir, filename);
  const archivedPath = path.join(targetDir, 'Archives', filename);

  await fs.mkdir(targetDir, { recursive: true });

  if (!force) {
    for (const candidate of [filePath, archivedPath]) {
      try {
        await fs.access(candidate);
        return {
          status: /** @type {const} */ ('skipped_existing'),
          filePath: candidate,
          filename,
        };
      } catch {
        // fichier absent
      }
    }
  }

  const tempPath = path.join(
    targetDir,
    `.${filename}.${process.pid}.${crypto.randomUUID()}.tmp`
  );

  try {
    await fs.writeFile(tempPath, markdown, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => undefined);
    throw err;
  }

  return {
    status: /** @type {const} */ ('written'),
    filePath,
    filename,
  };
}
