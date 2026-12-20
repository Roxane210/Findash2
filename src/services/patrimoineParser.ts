import type { SheetRow } from './financialParsers';

export type PatrimoineCategoryKey =
  | 'bourse'
  | 'immobilier'
  | 'crypto'
  | 'crowdfunding'
  | 'epargne'
  | 'passif'
  | 'autre';

export const PATRIMOINE_BOURSE_DUPLICATE_KEYS = [
  'pea',
  'pea france',
  'pea_france',
  'pea pme',
  'pea-pme',
  'compte ordi bourso',
  'cto',
  'crowdfunding',
  'invested actions revolut',
] as const;

export const PATRIMOINE_CRYPTO_DUPLICATE_KEYS = [
  'crypto',
  'cryptos',
  'bitcoin',
  'btc',
  'ether',
  'ethereum',
  'eth',
  'solana',
  'sol',
] as const;

export const PATRIMOINE_DUPLICATE_KEYS = [
  ...PATRIMOINE_BOURSE_DUPLICATE_KEYS,
  'revolut',
  ...PATRIMOINE_CRYPTO_DUPLICATE_KEYS,
] as const;

const PATRIMOINE_BOURSE_DUPLICATE_SET = new Set<string>(PATRIMOINE_BOURSE_DUPLICATE_KEYS);
const PATRIMOINE_CRYPTO_DUPLICATE_SET = new Set<string>(PATRIMOINE_CRYPTO_DUPLICATE_KEYS);

export interface NeutralizedPatrimoineDuplicate {
  readonly name: string;
  readonly normalizedKey: string;
  readonly rawValueEur: number;
  readonly isBlocked: boolean;
  readonly typeRaw: string;
}

export function normalizePatrimoineRowKey(rawName: string): string {
  return String(rawName || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Détecte si une ligne `Patrimoine` est un doublon d'une enveloppe gérée en direct
 * (Bourse, Crowdfunding, Crypto), tout en préservant les comptes bancaires cash (`REVOLUT` + `Type = Cash`,
 * `REVOLUT Robo`, `Compte courant Bourso`, `Compte epargne bourso`, etc.).
 */
export function isDuplicateBoursePatrimoineLabel(label: string, type?: string): boolean {
  const normalizedLabel = normalizePatrimoineRowKey(label);
  if (normalizedLabel.length === 0) return false;
  const normalizedType = normalizePatrimoineRowKey(type ?? '');

  if (normalizedType === 'crypto' || PATRIMOINE_CRYPTO_DUPLICATE_SET.has(normalizedLabel)) {
    return true;
  }

  if (normalizedLabel === 'revolut') {
    return normalizedType !== 'cash';
  }

  if (PATRIMOINE_BOURSE_DUPLICATE_SET.has(normalizedLabel)) {
    return true;
  }

  return (
    normalizedLabel.startsWith('pea france ') ||
    normalizedLabel.startsWith('pea_france ') ||
    normalizedLabel.startsWith('pea france(')
  );
}

export const isPatrimoineDuplicateName = isDuplicateBoursePatrimoineLabel;

export interface ParsedPatrimoineRow {
  name: string;
  typeRaw: string;
  canonicalType: string;
  categoryKey: PatrimoineCategoryKey;
  isBlocked: boolean;
  isDebt: boolean;
  value: number; // positive for assets, negative for debts
  absValue: number;
  originalValue: number;
  isLiveSynced: boolean;
  raw: SheetRow;
}

export interface PatrimoineTypeBreakdownItem {
  type: string;
  grossValueEur: number;
  availableEur: number;
  blockedEur: number;
  debtEur: number;
  sharePct: number;
  count: number;
}

export interface PatrimoineSummary {
  items: ParsedPatrimoineRow[];
  neutralizedDuplicates: NeutralizedPatrimoineDuplicate[];
  grossAssets: number;
  totalDebts: number;
  netWorth: number;
  availableTotal: number;
  blockedTotal: number;
  availableRatioPct: number;
  blockedRatioPct: number;
  typeBreakdown: PatrimoineTypeBreakdownItem[];
}

function parseNum(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;

  const str = String(val).trim();
  if (!str) return null;
  const lower = str.toLowerCase();
  if (
    lower.includes('chargement') ||
    lower.includes('loading') ||
    lower.startsWith('#') ||
    lower === 'null' ||
    lower === 'undefined' ||
    lower.includes('non trouv')
  ) {
    return null;
  }

  const cleaned = str
    .replace(/USD|EUR|GBP|CAD|CHF|AUD|JPY/gi, '')
    .replace(/[\s\u00A0\u1680\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF\u200E\u200F€$%£¥]/g, '')
    .replace(',', '.')
    .trim();

  let isNeg = cleaned.startsWith('-') || (cleaned.startsWith('(') && cleaned.endsWith(')'));
  let numeric = cleaned.replace(/[()]/g, '');
  if (numeric.startsWith('-')) {
    isNeg = true;
    numeric = numeric.slice(1);
  }
  if (!numeric || Number.isNaN(Number(numeric))) return null;
  const parsed = Number(numeric);
  return isNeg ? -parsed : parsed;
}

/**
 * Parses the Google Sheet `Bloqué` checkbox column robustly across locales and export formats.
 * Handles true, 1, 'TRUE', 'VRAI', 'Oui', 'Yes', '1', 'X', '✓', 'Bloqué', etc.
 */
export function parsePatrimoineBlocked(rowOrVal: unknown): boolean {
  let raw: unknown = rowOrVal;
  if (rowOrVal && typeof rowOrVal === 'object' && !Array.isArray(rowOrVal)) {
    const record = rowOrVal as SheetRow;
    const key = Object.keys(record).find((k) => {
      const kl = k.trim().toLowerCase();
      return (
        kl === 'bloqué' ||
        kl === 'bloque' ||
        kl === 'isblocked' ||
        kl === 'blocked'
      );
    });
    raw = key
      ? record[key]
      : record['Bloqué'] ?? record['Bloque'] ?? record['bloqué'] ?? record['bloque'] ?? record['isBlocked'];
  }

  if (raw === true || raw === 1) return true;
  if (raw === false || raw === 0 || raw === null || raw === undefined) return false;

  const norm = String(raw).trim().toLowerCase();
  if (!norm) return false;

  return (
    norm === 'true' ||
    norm === 'vrai' ||
    norm === 'oui' ||
    norm === 'yes' ||
    norm === '1' ||
    norm === 'x' ||
    norm === '✓' ||
    norm === 'bloqué' ||
    norm === 'bloque'
  );
}

/**
 * Extracts the exact support Type from a Patrimoine row (e.g. "Actions", "Cash", "Assurance vie").
 */
export function resolvePatrimoineType(row: unknown): string {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return 'Autre';
  const record = row as SheetRow;
  const raw =
    record['Type'] ??
    record['type'] ??
    record['Catégorie'] ??
    record['categorie'] ??
    '';
  const cleaned = String(raw ?? '').trim();
  return cleaned || 'Autre';
}

/**
 * Resolves the macro asset category from a Patrimoine row.
 * Priority:
 *   1. Debts / negative values (always classified as `passif`)
 *   2. Explicit Google Sheet `Type` column (Actions, Cash, Assurance vie, Immobilier, Crypto, Crowdfunding...)
 *   3. Row `Nom` keywords (only when `Type` is missing, `'Autre'`, or unrecognized)
 */
export function detectPatrimoineCategory(
  name: string,
  type: string,
  value: number
): { categoryKey: PatrimoineCategoryKey; isDebt: boolean } {
  const lowerName = (name || '').toLowerCase().trim();
  const lowerType = (type || '').toLowerCase().trim();

  // 1. Debts take absolute priority
  if (
    value < 0 ||
    lowerType.includes('emprunt') ||
    lowerType.includes('dette') ||
    lowerType.includes('passif') ||
    lowerType.includes('credit') ||
    lowerType.includes('crédit') ||
    lowerType.includes('pret') ||
    lowerType.includes('prêt') ||
    lowerName.includes('pret') ||
    lowerName.includes('prêt') ||
    lowerName.includes('emprunt') ||
    lowerName.includes('dette') ||
    lowerName.includes('credit') ||
    lowerName.includes('crédit')
  ) {
    return { categoryKey: 'passif', isDebt: true };
  }

  // 2. Explicit `Type` column takes priority over `Nom` heuristics
  if (lowerType && lowerType !== 'autre' && lowerType !== 'autres') {
    if (lowerType.includes('crypto')) {
      return { categoryKey: 'crypto', isDebt: false };
    }
    if (lowerType.includes('crowdfunding') || lowerType.includes('participatif')) {
      return { categoryKey: 'crowdfunding', isDebt: false };
    }
    if (
      lowerType.includes('immo') ||
      lowerType.includes('foncier') ||
      lowerType.includes('scpi') ||
      lowerType.includes('pierre') ||
      lowerType.includes('résidence') ||
      lowerType.includes('residence')
    ) {
      return { categoryKey: 'immobilier', isDebt: false };
    }
    if (
      lowerType.includes('action') ||
      lowerType.includes('bourse') ||
      lowerType.includes('pea') ||
      lowerType.includes('cto') ||
      lowerType.includes('etf') ||
      lowerType.includes('titre')
    ) {
      return { categoryKey: 'bourse', isDebt: false };
    }
    if (
      lowerType.includes('cash') ||
      lowerType.includes('épargne') ||
      lowerType.includes('epargne') ||
      lowerType.includes('livret') ||
      lowerType.includes('assurance') ||
      lowerType.includes('monétaire') ||
      lowerType.includes('monetaire') ||
      lowerType.includes('liquidit') ||
      lowerType.includes('trésorerie') ||
      lowerType.includes('tresorerie') ||
      lowerType.includes('compte courant') ||
      lowerType.includes('fonds euro')
    ) {
      return { categoryKey: 'epargne', isDebt: false };
    }
  }

  // 3. Fallback on `Nom` keywords when `Type` is missing, 'Autre', or unrecognized
  if (
    lowerName.includes('crowdfunding') ||
    lowerName.includes('anaxago') ||
    lowerName.includes('homunity') ||
    lowerName.includes('clubfunding') ||
    lowerName.includes('raizers') ||
    lowerName.includes('fundimmo') ||
    lowerName.includes('pretup')
  ) {
    return { categoryKey: 'crowdfunding', isDebt: false };
  }

  if (
    lowerName.includes('livret') ||
    lowerName.includes('lep') ||
    lowerName.includes('ldds') ||
    lowerName.includes('codevi') ||
    lowerName.includes('carac') ||
    lowerName.includes('compte ordi') ||
    lowerName.includes('compte epargne') ||
    lowerName.includes('compte épargne') ||
    lowerName.includes('wise') ||
    lowerName.includes('cash') ||
    lowerName.includes('liquidit') ||
    lowerName.includes('assurance')
  ) {
    return { categoryKey: 'epargne', isDebt: false };
  }

  if (
    lowerName.includes('bitcoin') ||
    lowerName.includes('btc') ||
    lowerName.includes('solana') ||
    lowerName.includes('sol') ||
    lowerName.includes('ether') ||
    lowerName.includes('eth') ||
    lowerName.includes('crypto')
  ) {
    return { categoryKey: 'crypto', isDebt: false };
  }

  if (
    lowerName.includes('maison') ||
    lowerName.includes('appartement') ||
    lowerName.includes('unfcu') ||
    lowerName.includes('terrain') ||
    lowerName.includes('foncier') ||
    lowerName.includes('scpi')
  ) {
    return { categoryKey: 'immobilier', isDebt: false };
  }

  if (
    lowerName.includes('pea') ||
    lowerName.includes('action') ||
    lowerName.includes('bourse') ||
    lowerName.includes('linxea') ||
    lowerName.includes('trade republic') ||
    lowerName.includes('revolut')
  ) {
    return { categoryKey: 'bourse', isDebt: false };
  }

  return { categoryKey: 'autre', isDebt: false };
}

/**
 * Détecte sans les supprimer les lignes doublons présentes dans `Patrimoine`.
 */
export function detectPatrimoineDuplicates(
  rows: ReadonlyArray<SheetRow>
): NeutralizedPatrimoineDuplicate[] {
  const found: NeutralizedPatrimoineDuplicate[] = [];
  for (const row of rows || []) {
    if (!row || typeof row !== 'object') continue;
    const rawName = String(
      row['Nom'] ?? row['Actif'] ?? row['Nom Entreprise'] ?? row['name'] ?? row['Catégorie'] ?? row.categorie ?? ''
    ).trim();
    if (!rawName) continue;
    const lowerName = rawName.toLowerCase();
    if (lowerName.includes('cassio') || lowerName.includes('orphee') || lowerName.includes('orphée')) {
      continue;
    }
    const typeRaw = resolvePatrimoineType(row);
    if (!isDuplicateBoursePatrimoineLabel(rawName, typeRaw)) continue;
    const parsedVal =
      parseNum(
        row['Valeur'] ??
          row['Valeur EUR'] ??
          row['Valeur Actuelle €'] ??
          row['Valeur actuelle €'] ??
          row['Montant'] ??
          row['Total'] ??
          row.valeur
      ) ?? 0;
    if (parsedVal === 0) continue;
    found.push({
      name: rawName,
      normalizedKey: normalizePatrimoineRowKey(rawName),
      rawValueEur: parsedVal,
      isBlocked: parsePatrimoineBlocked(row),
      typeRaw,
    });
  }
  return found;
}

/**
 * Parses and summarizes raw `Patrimoine` rows into a consistent structure
 * with exact `Type`, normalized `Bloqué`, liquidity split, and per-Type breakdown.
 */
export function summarizePatrimoineRows(
  rows: SheetRow[],
  options?: {
    livePeaValue?: number | null;
    excludeChildren?: boolean;
    neutralizeDuplicates?: boolean;
  }
): PatrimoineSummary {
  const excludeChildren = options?.excludeChildren !== false;
  const neutralizeDuplicates = Boolean(options?.neutralizeDuplicates);
  const livePeaValue = options?.livePeaValue ?? null;
  const items: ParsedPatrimoineRow[] = [];
  const neutralizedDuplicates: NeutralizedPatrimoineDuplicate[] = [];

  for (const row of rows || []) {
    if (!row || typeof row !== 'object') continue;
    const rawName = String(
      row['Nom'] ?? row['Actif'] ?? row['Nom Entreprise'] ?? row['name'] ?? row['Catégorie'] ?? row.categorie ?? ''
    ).trim();
    if (!rawName) continue;

    const lowerName = rawName.toLowerCase();
    if (
      excludeChildren &&
      (lowerName.includes('cassio') || lowerName.includes('orphee') || lowerName.includes('orphée'))
    ) {
      continue;
    }

    const parsedVal =
      parseNum(
        row['Valeur'] ??
          row['Valeur EUR'] ??
          row['Valeur Actuelle €'] ??
          row['Valeur actuelle €'] ??
          row['Montant'] ??
          row['Total'] ??
          row.valeur
      ) ?? 0;
    let numericVal = parsedVal;

    const typeRaw = resolvePatrimoineType(row);
    const isBlocked = parsePatrimoineBlocked(row);

    if (neutralizeDuplicates && isDuplicateBoursePatrimoineLabel(rawName, typeRaw)) {
      if (parsedVal !== 0) {
        neutralizedDuplicates.push({
          name: rawName,
          normalizedKey: normalizePatrimoineRowKey(rawName),
          rawValueEur: parsedVal,
          isBlocked,
          typeRaw,
        });
      }
      continue;
    }

    const isMainPea = rawName.toUpperCase() === 'PEA';
    const isLiveSynced = Boolean(isMainPea && livePeaValue !== null && livePeaValue > 0);
    if (isLiveSynced && livePeaValue) {
      numericVal = livePeaValue;
    }

    if (numericVal === 0) continue;

    const { categoryKey, isDebt } = detectPatrimoineCategory(rawName, typeRaw, numericVal);
    const absValue = Math.abs(numericVal);

    items.push({
      name: rawName,
      typeRaw,
      canonicalType: isDebt ? 'Passif / Dette' : typeRaw,
      categoryKey,
      isBlocked,
      isDebt,
      value: isDebt ? -absValue : absValue,
      absValue,
      originalValue: numericVal,
      isLiveSynced,
      raw: row,
    });
  }

  const grossAssets = items
    .filter((i) => !i.isDebt)
    .reduce((sum, i) => sum + i.absValue, 0);
  const totalDebts = items
    .filter((i) => i.isDebt)
    .reduce((sum, i) => sum + i.absValue, 0);
  const netWorth = grossAssets - totalDebts;

  const availableTotal = items
    .filter((i) => !i.isDebt && !i.isBlocked)
    .reduce((sum, i) => sum + i.absValue, 0);
  const blockedTotal = items
    .filter((i) => !i.isDebt && i.isBlocked)
    .reduce((sum, i) => sum + i.absValue, 0);

  const availableRatioPct = grossAssets > 0 ? (availableTotal / grossAssets) * 100 : 0;
  const blockedRatioPct = grossAssets > 0 ? (blockedTotal / grossAssets) * 100 : 0;

  const byTypeMap = new Map<
    string,
    { grossValueEur: number; availableEur: number; blockedEur: number; debtEur: number; count: number }
  >();

  for (const item of items) {
    const key = item.typeRaw || 'Autre';
    const cur = byTypeMap.get(key) || {
      grossValueEur: 0,
      availableEur: 0,
      blockedEur: 0,
      debtEur: 0,
      count: 0,
    };
    cur.count += 1;
    if (item.isDebt) {
      cur.debtEur += item.absValue;
    } else {
      cur.grossValueEur += item.absValue;
      if (item.isBlocked) {
        cur.blockedEur += item.absValue;
      } else {
        cur.availableEur += item.absValue;
      }
    }
    byTypeMap.set(key, cur);
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;

  const typeBreakdown: PatrimoineTypeBreakdownItem[] = Array.from(byTypeMap.entries())
    .map(([type, v]) => ({
      type,
      grossValueEur: round2(v.grossValueEur),
      availableEur: round2(v.availableEur),
      blockedEur: round2(v.blockedEur),
      debtEur: round2(v.debtEur),
      sharePct: grossAssets > 0 ? round2((v.grossValueEur / grossAssets) * 100) : 0,
      count: v.count,
    }))
    .sort((a, b) => b.grossValueEur - a.grossValueEur || b.debtEur - a.debtEur);

  return {
    items,
    neutralizedDuplicates,
    grossAssets: round2(grossAssets),
    totalDebts: round2(totalDebts),
    netWorth: round2(netWorth),
    availableTotal: round2(availableTotal),
    blockedTotal: round2(blockedTotal),
    availableRatioPct: round2(availableRatioPct),
    blockedRatioPct: round2(blockedRatioPct),
    typeBreakdown,
  };
}
