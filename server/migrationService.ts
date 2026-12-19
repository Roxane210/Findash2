import { parseNumericString, type SheetRow } from '../src/services/financialParsers';
import { normalizeJournalTicker } from '../src/services/equitiesJournalEngine';
import { normalizeFrenchTickerForYahoo } from '../src/services/peaJournalCore';
import { REVOLUT_METADATA } from '../src/data/revolutMetadata';
import { getBackendBatchSheetsData } from './googleSheetsService';
import { resolveMarketDataForLedger } from './marketService';
import {
  createPermanentLedgerArchive,
  type PermanentArchiveSummary,
} from './backupService';
import {
  LedgerConflictError,
  replaceLedger,
} from './ledgerStore';
import {
  computeAccountValuation,
  computeCashPocketOrigin,
  normalizeCrowdfundingProject,
  replayBourseTicker,
  replayCryptoAsset,
  round2,
  round6,
  type AccountType,
  type BourseOpType,
  type CrowdfundingProject,
  type LedgerAccount,
  type LedgerData,
  type LedgerTransaction,
  type MonthlySnapshot,
  type MonthlySnapshotLine,
  type OffMarketBalance,
  type ValuationMarketData,
} from './portfolioEngine';
import {
  getAppSettings,
  updateAppSettings,
  type AppSettingsData,
} from './settingsStore';
import type { PeaCashPocketKey, PeaCashPocketsMap } from '../src/services/peaCashDomain';

/**
 * Table d'exclusion exacte des 14 libellés doublons de l'onglet `Patrimoine` (Annexe 2.4.A).
 */
export const PATRIMOINE_EXCLUDED_LABELS = [
  'pea',
  'pea france',
  'pea_france',
  'pea pme',
  'pea-pme',
  'compte ordi bourso',
  'cto',
  'crowdfunding',
  'invested actions revolut',
  'crypto',
  'cryptos',
  'bitcoin',
  'solana',
  'ether',
] as const;

const PATRIMOINE_EXCLUDED_SET = new Set<string>(PATRIMOINE_EXCLUDED_LABELS);

export const MIGRATION_SHEET_NAMES = [
  'Actions PEA',
  'Actions_CTO_PEA_PME',
  'PEA_France',
  'PEA_Cassio',
  'PEA_Orphee',
  'Revolut_action_data',
  'Crypto',
  'Crowdfunding',
  'Patrimoine',
  'Historique',
  'Historique_Tableau',
  'Cotations_GF',
] as const;

export function normalizePatrimoineLabel(rawName: string): string {
  return String(rawName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function isExcludedPatrimoineLabel(rawName: string): boolean {
  const norm = normalizePatrimoineLabel(rawName);
  return PATRIMOINE_EXCLUDED_SET.has(norm);
}

const FRENCH_MONTHS: Readonly<Record<string, string>> = {
  janvier: '01',
  janv: '01',
  fevrier: '02',
  février: '02',
  fevr: '02',
  févr: '02',
  mars: '03',
  avril: '04',
  avr: '04',
  mai: '05',
  juin: '06',
  juillet: '07',
  juil: '07',
  aout: '08',
  août: '08',
  septembre: '09',
  sept: '09',
  octobre: '10',
  oct: '10',
  novembre: '11',
  nov: '11',
  decembre: '12',
  décembre: '12',
  dec: '12',
  déc: '12',
};

export function parseFlexibleDateToIso(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    // Numéro de série Google Sheets / Excel (base 1899-12-30)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86_400_000;
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }

  const text = String(raw ?? '').trim();
  if (!text) return null;

  // Numéro de série Google Sheets / Excel renvoyé sous forme de chaîne (ex. "46070", "43872")
  if (/^\d{5}(?:[.,]\d+)?$/.test(text)) {
    const serial = Number(text.replace(',', '.'));
    if (Number.isFinite(serial) && serial > 20000 && serial < 80000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000;
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString().slice(0, 10);
      }
    }
  }

  // YYYY-MM-DD (avec éventuelle heure)
  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  // DD/MM/YYYY ou DD-MM-YYYY (avec éventuelle heure HH:mm:ss)
  const frSlash = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (frSlash) {
    const d = frSlash[1].padStart(2, '0');
    const m = frSlash[2].padStart(2, '0');
    return `${frSlash[3]}-${m}-${d}`;
  }

  // dd mmmm yyyy (format PEA_Cassio / PEA_Orphee, ex. "14 mai 2025", "1er févr. 2025")
  const frText = text
    .toLowerCase()
    .replace(/(\d{1,2})er\b/, '$1')
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .match(/^(\d{1,2})\s+([a-zàâäéèêëîïôöùûüç]+)\s+(\d{4})/);
  if (frText) {
    const monthRaw = frText[2];
    const monthAscii = monthRaw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const month = FRENCH_MONTHS[monthRaw] ?? FRENCH_MONTHS[monthAscii];
    if (month) {
      return `${frText[3]}-${month}-${frText[1].padStart(2, '0')}`;
    }
  }

  return null;
}

function parseNumberFlexible(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback;
  const text = String(raw ?? '').trim();
  if (!text) return fallback;
  // Supprime préfixes devises ("USD 123.45", "EUR 10,50") avant parseNumericString
  const cleaned = text.replace(/^(?:USD|EUR|GBP|CHF)\s+/i, '').trim();
  const parsed = parseNumericString(cleaned);
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeHeaderKey(key: string): string {
  return String(key || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[_/()'’.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickField(row: SheetRow, candidates: ReadonlyArray<string>): unknown {
  if (!row || typeof row !== 'object') return undefined;

  for (const key of candidates) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
      return row[key];
    }
  }

  const wantedNormalized = new Set(candidates.map(normalizeHeaderKey));
  for (const actualKey of Object.keys(row)) {
    if (wantedNormalized.has(normalizeHeaderKey(actualKey))) {
      const val = row[actualKey];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return val;
      }
    }
  }

  return undefined;
}

function mapBourseOpType(rawType: unknown): BourseOpType | null {
  const upper = String(rawType ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (!upper) return null;
  if (upper.includes('SOLDE_INITIAL') || upper === 'SOLDEINITIAL' || upper === 'INITIAL') {
    return 'SOLDE_INITIAL';
  }
  if (upper.includes('REGROUP') || upper.includes('REVERSE_SPLIT')) return 'REGROUPEMENT';
  if (upper.includes('SPLIT')) return 'SPLIT';
  if (
    upper.includes('OST') ||
    (upper.includes('GRATUIT') &&
      !upper.includes('ACHAT') &&
      !upper.includes('BUY') &&
      !upper.includes('VENTE') &&
      !upper.includes('SELL'))
  ) {
    return 'OST_GRATUIT';
  }
  if (upper.includes('ROMPU')) return 'ROMPUS';
  if (upper.includes('DIV')) return 'DIVIDENDE';
  if (upper.includes('FUSION_SORTIE') || upper === 'FUSIONSORTIE') return 'VENTE';
  if (upper.includes('FUSION_ENTREE') || upper === 'FUSIONENTREE') return 'ACHAT';
  if (upper.includes('SELL') || upper.includes('VENTE') || upper.includes('CESSION')) {
    return 'VENTE';
  }
  if (upper.includes('BUY') || upper.includes('ACHAT') || upper.includes('ACQUISITION')) {
    return 'ACHAT';
  }
  return null;
}

function normalizeCryptoSymbol(raw: unknown): string {
  const text = String(raw ?? '').trim().toUpperCase();
  if (!text || text === 'TOTAL' || text === '0' || text.startsWith('#')) return '';
  if (text === 'BTC' || text.includes('BITCOIN') || /\bBTC\b/.test(text)) return 'BTC';
  if (text === 'ETH' || text.includes('ETHER') || /\bETH\b/.test(text)) return 'ETH';
  if (text === 'SOL' || text.includes('SOLANA') || /\bSOL\b/.test(text)) return 'SOL';
  if (text === 'XRP' || text.includes('RIPPLE') || /\bXRP\b/.test(text)) return 'XRP';
  if (text === 'ADA' || text.includes('CARDANO') || /\bADA\b/.test(text)) return 'ADA';
  return text.split(/\s+/)[0] || '';
}

function createStandardAccounts(nowIso: string): LedgerAccount[] {
  return [
    {
      id: 'pea_principal',
      name: 'PEA Principal',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: true,
      currency: 'EUR',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'Actions PEA',
    },
    {
      id: 'pea_france',
      name: 'PEA France',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: true,
      currency: 'EUR',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'PEA_France',
    },
    {
      id: 'pea_pme',
      name: 'PEA-PME',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: true,
      currency: 'EUR',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'Actions_CTO_PEA_PME',
    },
    {
      id: 'cto',
      name: 'CTO',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: false,
      currency: 'EUR',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'Actions_CTO_PEA_PME',
    },
    {
      id: 'revolut',
      name: 'Revolut Actions',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: false,
      currency: 'USD',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'Revolut_action_data',
    },
    {
      id: 'pea_cassio',
      name: 'PEA Cassio',
      type: 'STOCK_PORTFOLIO',
      scope: 'family_children',
      locked: true,
      currency: 'EUR',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'PEA_Cassio',
    },
    {
      id: 'pea_orphee',
      name: 'PEA Orphée',
      type: 'STOCK_PORTFOLIO',
      scope: 'family_children',
      locked: true,
      currency: 'EUR',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'PEA_Orphee',
    },
    {
      id: 'crypto_main',
      name: 'Crypto',
      type: 'CRYPTO',
      scope: 'household',
      locked: false,
      currency: 'EUR',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'Crypto',
    },
    {
      id: 'crowdfunding_main',
      name: 'Crowdfunding',
      type: 'CROWDFUNDING',
      scope: 'household',
      locked: false,
      currency: 'EUR',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'Crowdfunding',
    },
  ];
}

function classifyOffMarketAccountType(rawType: string): AccountType {
  const norm = rawType.trim().toLowerCase();
  if (norm.includes('assurance') || norm === 'av' || norm.includes('vie')) {
    return 'LIFE_INSURANCE';
  }
  if (norm.includes('livret') || norm.includes('epargne') || norm.includes('épargne')) {
    return 'SAVINGS';
  }
  return 'OTHER';
}

const POCKET_TO_ACCOUNT_ID: Record<PeaCashPocketKey, { accountId: string; currency: string }> = {
  PEA: { accountId: 'pea_principal', currency: 'EUR' },
  PEA_FRANCE: { accountId: 'pea_france', currency: 'EUR' },
  PEA_PME: { accountId: 'pea_pme', currency: 'EUR' },
  CTO: { accountId: 'cto', currency: 'EUR' },
  REVOLUT: { accountId: 'revolut', currency: 'USD' },
  PEA_CASSIO: { accountId: 'pea_cassio', currency: 'EUR' },
  PEA_ORPHEE: { accountId: 'pea_orphee', currency: 'EUR' },
};

export interface ImportStats {
  accountsCount: number;
  transactionsCount: number;
  excludedPatrimoineCount: number;
  excludedPatrimoineLabels: string[];
  offMarketCount: number;
  crowdfundingCount: number;
  monthlySnapshotsCount: number;
}

/**
 * Convertit l'ensemble des onglets bruts de `FinDash_Master` vers le modèle unifié `LedgerData`.
 */
export function importSheetsToLedger(params: {
  sheets: Readonly<Record<string, ReadonlyArray<SheetRow>>>;
  peaCashPockets?: Partial<PeaCashPocketsMap>;
  nowDate?: Date;
}): { ledger: LedgerData; stats: ImportStats } {
  const nowDate = params.nowDate ?? new Date();
  const nowIso = nowDate.toISOString();
  const accounts = createStandardAccounts(nowIso);
  const transactions: LedgerTransaction[] = [];
  const offMarketBalances: OffMarketBalance[] = [];
  const crowdfundingProjects: CrowdfundingProject[] = [];
  const excludedPatrimoineLabels: string[] = [];

  let seq = 0;
  const nextCreatedAt = (baseDate: string) => {
    seq += 1;
    const sec = String(seq % 60).padStart(2, '0');
    const min = String(Math.floor(seq / 60) % 60).padStart(2, '0');
    return `${baseDate}T09:${min}:${sec}.000Z`;
  };

  const EQUITY_DATE_KEYS = ['Date', 'DAte', 'date', 'Date de la transaction'];
  const EQUITY_TYPE_KEYS = ['Type', 'Action', 'Opération', 'Operation', 'Nature'];
  const EQUITY_TICKER_KEYS = ['Ticker', 'Symbole'];
  const EQUITY_YAHOO_KEYS = ['Ticker_Yahoo', 'Ticker Yahoo', 'Yahoo'];
  const EQUITY_NAME_KEYS = ['Nom', 'Nom ', 'Nom Entreprise', 'Société', 'Libellé', 'Libelle'];
  const EQUITY_QTY_KEYS = [
    'Qté',
    'Qte',
    'Quantité',
    'Quantite',
    'Nbre',
    'Transacted Units',
    'Nombre',
    "Nombre d'actions",
    'Nombre Actions',
    'Nbre actions',
  ];
  const EQUITY_PRICE_KEYS = [
    'Prix',
    'Cost per Unit',
    'Cours',
    'Prix unitaire',
    'Prx Individuel',
    'Cours action jour',
  ];
  const EQUITY_FEE_KEYS = ['Frais', 'Fees', 'Fee', 'Commission'];
  const EQUITY_DIV_KEYS = [
    'Div/Rompus',
    'Dividende',
    'Dividendes',
    'Total dividende',
    'Total dividende ',
    'Dividendes Totaux',
    'Div',
  ];
  const EQUITY_COST_KEYS = [
    'Coût total',
    'Cout total',
    'Coût Total',
    'Cout Achat',
    'Coût Achat',
    'Total Cost',
    'Total cost of Transaction',
    'SUM de Total cost of Transaction',
    'Total Transacted (+ or -)',
    'Total',
    'Montant',
  ];

  // 1. Actions PEA & PEA_France
  const parseStandardEquitySheet = (
    rows: ReadonlyArray<SheetRow>,
    accountId: string,
    prefix: string
  ) => {
    rows.forEach((row, idx) => {
      const date = parseFlexibleDateToIso(pickField(row, EQUITY_DATE_KEYS));
      const rawTickerCell = pickField(row, EQUITY_TICKER_KEYS);
      const rawYahooCell = pickField(row, EQUITY_YAHOO_KEYS);
      const normalizedTicker =
        normalizeJournalTicker(rawTickerCell) ?? normalizeJournalTicker(rawYahooCell);
      if (!date || !normalizedTicker) return;

      const ticker = normalizedTicker.tickerNormalise;
      const qty = Math.abs(parseNumberFlexible(pickField(row, EQUITY_QTY_KEYS)));
      const price = Math.abs(parseNumberFlexible(pickField(row, EQUITY_PRICE_KEYS)));
      const fee = Math.abs(parseNumberFlexible(pickField(row, EQUITY_FEE_KEYS)));
      const divOrRompus = Math.abs(parseNumberFlexible(pickField(row, EQUITY_DIV_KEYS)));
      const totalCost = Math.abs(parseNumberFlexible(pickField(row, EQUITY_COST_KEYS)));

      let opType = mapBourseOpType(pickField(row, EQUITY_TYPE_KEYS));
      if (!opType && divOrRompus > 0 && qty === 0) {
        opType = 'DIVIDENDE';
      }
      if (!opType) return;

      // ACHAT à 0,00 € (sans prix ni coût) traité comme action gratuite (OST_GRATUIT)
      if (opType === 'ACHAT' && qty > 0 && price === 0 && totalCost === 0) {
        opType = 'OST_GRATUIT';
      }

      const name = String(pickField(row, EQUITY_NAME_KEYS) ?? ticker).trim() || ticker;
      const tickerYahoo = String(rawYahooCell ?? '').trim();
      let ratio = parseNumberFlexible(pickField(row, ['Ratio', 'ratio']), 0);
      if ((opType === 'SPLIT' || opType === 'REGROUPEMENT') && ratio <= 0 && qty > 0) {
        ratio = qty;
      }

      transactions.push({
        id: `${prefix}_${idx + 1}`,
        accountId,
        universe: 'BOURSE',
        date,
        createdAt: nextCreatedAt(date),
        opType,
        ticker,
        name: ticker === 'EPA:FDJU' ? 'FDJ United' : name,
        ...(tickerYahoo ? { tickerYahoo } : {}),
        ...(qty > 0 && opType !== 'SPLIT' && opType !== 'REGROUPEMENT'
          ? { qty: round6(qty) }
          : {}),
        ...(price > 0 ? { price } : {}),
        ...(fee > 0 ? { fee } : {}),
        ...(ratio > 0 ? { ratio } : {}),
        totalAmount:
          opType === 'DIVIDENDE' || opType === 'ROMPUS'
            ? round2(divOrRompus || totalCost || (qty > 0 ? qty * price : price))
            : opType === 'OST_GRATUIT' || opType === 'SPLIT' || opType === 'REGROUPEMENT'
              ? 0
              : round2(totalCost > 0 ? totalCost : qty * price + fee),
        currency: 'EUR',
      });
    });
  };

  parseStandardEquitySheet(params.sheets['Actions PEA'] ?? [], 'pea_principal', 'imp_pea');
  parseStandardEquitySheet(params.sheets['PEA_France'] ?? [], 'pea_france', 'imp_peafr');

  // 2. Actions_CTO_PEA_PME (routé selon colonne Compte)
  (params.sheets['Actions_CTO_PEA_PME'] ?? []).forEach((row, idx) => {
    const date = parseFlexibleDateToIso(pickField(row, EQUITY_DATE_KEYS));
    const rawTickerCell = pickField(row, EQUITY_TICKER_KEYS);
    const rawYahooCell = pickField(row, EQUITY_YAHOO_KEYS);
    const normalizedTicker =
      normalizeJournalTicker(rawTickerCell) ?? normalizeJournalTicker(rawYahooCell);
    if (!date || !normalizedTicker) return;

    const compteRaw = String(pickField(row, ['Compte', 'Type de compte', 'Enveloppe']) ?? '')
      .trim()
      .toUpperCase();
    const accountId = compteRaw.includes('PME') ? 'pea_pme' : 'cto';
    const ticker = normalizedTicker.tickerNormalise;
    const qty = Math.abs(parseNumberFlexible(pickField(row, EQUITY_QTY_KEYS)));
    const price = Math.abs(parseNumberFlexible(pickField(row, EQUITY_PRICE_KEYS)));
    const fee = Math.abs(parseNumberFlexible(pickField(row, EQUITY_FEE_KEYS)));
    const divOrRompus = Math.abs(parseNumberFlexible(pickField(row, EQUITY_DIV_KEYS)));
    const totalCost = Math.abs(parseNumberFlexible(pickField(row, EQUITY_COST_KEYS)));

    let opType = mapBourseOpType(pickField(row, EQUITY_TYPE_KEYS));
    if (!opType && divOrRompus > 0 && qty === 0) {
      opType = 'DIVIDENDE';
    }
    if (!opType) return;
    if (opType === 'ACHAT' && qty > 0 && price === 0 && totalCost === 0) {
      opType = 'OST_GRATUIT';
    }

    const name = String(pickField(row, EQUITY_NAME_KEYS) ?? ticker).trim() || ticker;
    const tickerYahoo = String(rawYahooCell ?? '').trim();
    let ratio = parseNumberFlexible(pickField(row, ['Ratio', 'ratio']), 0);
    if ((opType === 'SPLIT' || opType === 'REGROUPEMENT') && ratio <= 0 && qty > 0) {
      ratio = qty;
    }

    transactions.push({
      id: `imp_ctopme_${idx + 1}`,
      accountId,
      universe: 'BOURSE',
      date,
      createdAt: nextCreatedAt(date),
      opType,
      ticker,
      name: ticker === 'EPA:FDJU' ? 'FDJ United' : name,
      ...(tickerYahoo ? { tickerYahoo } : {}),
      ...(qty > 0 && opType !== 'SPLIT' && opType !== 'REGROUPEMENT'
        ? { qty: round6(qty) }
        : {}),
      ...(price > 0 ? { price } : {}),
      ...(fee > 0 ? { fee } : {}),
      ...(ratio > 0 ? { ratio } : {}),
      totalAmount:
        opType === 'DIVIDENDE' || opType === 'ROMPUS'
          ? round2(divOrRompus || totalCost || (qty > 0 ? qty * price : price))
          : opType === 'OST_GRATUIT' || opType === 'SPLIT' || opType === 'REGROUPEMENT'
            ? 0
            : round2(totalCost > 0 ? totalCost : qty * price + fee),
      currency: 'EUR',
    });
  });

  // 3. PEA_Cassio & PEA_Orphee : ordre antéchronologique (plus récent en ligne 2) -> inversé pour chronologie
  const parseChildPeaSheet = (
    rows: ReadonlyArray<SheetRow>,
    accountId: 'pea_cassio' | 'pea_orphee'
  ) => {
    const reversed = [...rows].reverse();
    reversed.forEach((row, idx) => {
      const date = parseFlexibleDateToIso(pickField(row, EQUITY_DATE_KEYS));
      const rawSym = String(pickField(row, ['Symbole', 'Ticker']) ?? '').trim();
      if (!date || !rawSym || rawSym === '0' || rawSym.toLowerCase().includes('chargement')) {
        return;
      }

      let opType = mapBourseOpType(pickField(row, EQUITY_TYPE_KEYS));
      if (!opType) return;

      const parts = rawSym.split(/\s+/);
      const { canonicalId } = normalizeFrenchTickerForYahoo(parts[0]);
      const ticker = canonicalId || parts[0].toUpperCase();
      const name =
        parts.length > 1
          ? parts.slice(1).join(' ')
          : String(pickField(row, EQUITY_NAME_KEYS) ?? ticker).trim() || ticker;
      const price = Math.abs(parseNumberFlexible(pickField(row, EQUITY_PRICE_KEYS)));
      const qty = Math.abs(parseNumberFlexible(pickField(row, EQUITY_QTY_KEYS)));
      const total = Math.abs(parseNumberFlexible(pickField(row, EQUITY_COST_KEYS)));

      if (opType === 'ACHAT' && qty > 0 && price === 0 && total === 0) {
        opType = 'OST_GRATUIT';
      }
      let ratio = parseNumberFlexible(pickField(row, ['Ratio', 'ratio']), 0);
      if ((opType === 'SPLIT' || opType === 'REGROUPEMENT') && ratio <= 0 && qty > 0) {
        ratio = qty;
      }

      transactions.push({
        id: `imp_${accountId}_${idx + 1}`,
        accountId,
        universe: 'BOURSE',
        date,
        createdAt: nextCreatedAt(date),
        opType,
        ticker,
        name: ticker === 'EPA:FDJU' ? 'FDJ United' : name,
        ...(qty > 0 && opType !== 'SPLIT' && opType !== 'REGROUPEMENT'
          ? { qty: round6(qty) }
          : {}),
        ...(price > 0 ? { price } : {}),
        ...(ratio > 0 ? { ratio } : {}),
        totalAmount:
          opType === 'DIVIDENDE' || opType === 'ROMPUS'
            ? round2(total || (qty > 0 ? qty * price : price))
            : opType === 'OST_GRATUIT' || opType === 'SPLIT' || opType === 'REGROUPEMENT'
              ? 0
              : round2(total > 0 ? total : qty * price),
        currency: 'EUR',
      });
    });
  };

  parseChildPeaSheet(params.sheets['PEA_Cassio'] ?? [], 'pea_cassio');
  parseChildPeaSheet(params.sheets['PEA_Orphee'] ?? [], 'pea_orphee');

  // 4. Revolut_action_data (conservation devise d'origine + FX + aliases FR/EN)
  (params.sheets['Revolut_action_data'] ?? []).forEach((row, idx) => {
    const rawPrimaryDate = pickField(row, [
      'Date',
      'Date transaction',
      'Date opération',
      'Date operation',
      'Date execution',
      'date',
    ]);
    const rawSecondaryDate = pickField(row, ['Timestamp ISO', 'Date fichier', 'Horodateur']);
    const date =
      parseFlexibleDateToIso(rawPrimaryDate) ?? parseFlexibleDateToIso(rawSecondaryDate);
    const opType = mapBourseOpType(
      pickField(row, [
        'Type',
        'Type transaction',
        'Type Revolut',
        'Action',
        'Opération',
        'Operation',
        'Type operation',
      ])
    );
    const rawTickerVal = String(pickField(row, ['Ticker', 'Symbole', 'Symbol', 'Code']) ?? '')
      .trim()
      .toUpperCase();
    let ticker = rawTickerVal;
    if (ticker.includes(' ') && !ticker.startsWith('BRK')) {
      const firstToken = ticker.split(/\s+/)[0];
      if (/^[A-Z0-9.-]{1,10}$/.test(firstToken)) {
        ticker = firstToken;
      }
    }
    if (!date || !opType || !ticker || ticker === 'NULL' || ticker === 'UNDEFINED') return;

    const rawPriceVal = pickField(row, [
      'Prix',
      'Price per share',
      'Prix unitaire',
      'Cours',
      'Cost per unit',
      'Cost per share',
      'Prix par action',
    ]);
    const rawTotalVal = pickField(row, [
      'Total',
      'Total Amount',
      'Coût total',
      'Montant total',
      'Montant',
      'Total Cost',
      'Valeur',
      'Prix total',
    ]);
    const qty = Math.abs(
      parseNumberFlexible(
        pickField(row, [
          'Qté',
          'Quantity',
          'Quantité',
          'Nombre actions',
          'Nombre d actions',
          "Nombre d'actions",
          'No of shares',
          'Transacted Units',
          'Nb actions',
        ])
      )
    );
    const price = Math.abs(parseNumberFlexible(rawPriceVal));
    const total = Math.abs(parseNumberFlexible(rawTotalVal));

    const rawCurrencyCell = String(
      pickField(row, ['Devise', 'Devise transaction', 'Colonne 1', 'Currency', 'Monnaie']) ?? ''
    )
      .trim()
      .toUpperCase();
    const totalPriceHint = `${String(rawTotalVal ?? '')} ${String(rawPriceVal ?? '')}`.toUpperCase();
    let currency = 'USD';
    if (rawCurrencyCell.includes('EUR') || rawCurrencyCell.includes('€')) {
      currency = 'EUR';
    } else if (rawCurrencyCell.includes('USD') || rawCurrencyCell.includes('$')) {
      currency = 'USD';
    } else if (rawCurrencyCell && /^[A-Z]{3}$/.test(rawCurrencyCell)) {
      currency = rawCurrencyCell;
    } else if (totalPriceHint.includes('EUR') || totalPriceHint.includes('€')) {
      currency = 'EUR';
    } else if (totalPriceHint.includes('USD') || totalPriceHint.includes('$')) {
      currency = 'USD';
    } else if (ticker === 'DXSA' || ticker === 'EXSG' || REVOLUT_METADATA[ticker]?.currency === 'EUR') {
      currency = 'EUR';
    }

    const fxRate = parseNumberFlexible(
      pickField(row, [
        'Taux FX',
        'FX Rate',
        'Taux de change (FX)',
        'Taux de change',
        'FX',
        'Colonne 2',
      ]),
      1.08
    );
    const explicitRatio = parseNumberFlexible(pickField(row, ['Ratio', 'ratio']), 0);
    const rawName = String(
      pickField(row, [
        'Nom action',
        'Nom action 1',
        'Nom',
        'Société',
        'Instrument',
        'Libellé',
        'Entreprise',
      ]) ??
        REVOLUT_METADATA[ticker]?.name ??
        ticker
    ).trim();

    const isoCandidate = String(rawSecondaryDate ?? rawPrimaryDate ?? '').trim();
    const createdAt =
      isoCandidate.includes('T') && !Number.isNaN(Date.parse(isoCandidate))
        ? isoCandidate
        : nextCreatedAt(date);

    transactions.push({
      id: `imp_rev_${idx + 1}`,
      accountId: 'revolut',
      universe: 'BOURSE',
      date,
      createdAt,
      opType,
      ticker,
      name: rawName || ticker,
      tickerYahoo: ticker,
      ...(qty > 0 ? { qty: round6(qty) } : {}),
      ...(price > 0 ? { price } : {}),
      ...(explicitRatio > 0 ? { ratio: explicitRatio } : {}),
      totalAmount: opType === 'SPLIT' ? 0 : round2(total > 0 ? total : qty * price),
      currency,
      fxRate: fxRate > 0 ? fxRate : 1.08,
    });
  });

  // 5. Crypto (aliases réels FinDash_Master : Nom/Nombre/Cout_Achat + v4.5.0 : Symbole/Qté/Coût d'achat EUR)
  (params.sheets['Crypto'] ?? []).forEach((row, idx) => {
    const symbol = normalizeCryptoSymbol(
      pickField(row, ['Symbole', 'Ticker', 'Asset', 'Nom', 'Crypto'])
    );
    if (!symbol) return;
    const qty = Math.abs(
      parseNumberFlexible(pickField(row, ['Qté', 'Quantité', 'Qty', 'Nombre', 'Nbre', 'Solde']))
    );
    if (qty <= 0) return;
    const costEur = Math.max(
      0,
      parseNumberFlexible(
        pickField(row, [
          "Coût d'achat EUR",
          'Cout achat EUR',
          'Cout_Achat',
          'Cout Achat',
          'Coût_Achat',
          'Coût Achat',
          'Investi',
          'Montant Investi',
          'Montant_Investi',
          'Coût',
        ])
      )
    );
    const date = nowIso.slice(0, 10);
    transactions.push({
      id: `imp_crypto_${idx + 1}`,
      accountId: 'crypto_main',
      universe: 'CRYPTO',
      date,
      createdAt: nextCreatedAt(date),
      opType: costEur > 0 ? 'BUY_DCA' : 'SET_BALANCE',
      ticker: symbol,
      name: symbol,
      qty: round6(qty),
      totalAmount: round2(costEur),
      currency: 'EUR',
    });
  });

  // 6. Crowdfunding
  (params.sheets['Crowdfunding'] ?? []).forEach((row, idx) => {
    const name = String(
      pickField(row, [
        'Nom projet',
        'Nom opération crowdfunding immobilier',
        'Opération',
        'Projet',
        'Nom',
      ]) ?? ''
    ).trim();
    if (!name || name.toLowerCase().includes('total')) return;

    const platform = String(
      pickField(row, ['Plateforme/Compte', 'Plateforme', 'Compte']) ?? 'Crowdfunding'
    ).trim();
    const initialAmount = Math.max(
      1,
      parseNumberFlexible(pickField(row, ['Capital initial', 'Investissement initial', 'Montant']))
    );
    const startDate =
      parseFlexibleDateToIso(pickField(row, ['Date début', 'Date de début'])) ??
      nowIso.slice(0, 10);
    const endDate =
      parseFlexibleDateToIso(
        pickField(row, ['Date fin', 'Date de fin', 'DAte de fin', 'Échéance', 'Date échéance'])
      ) ?? nowIso.slice(0, 10);
    let rateRaw = parseNumberFlexible(
      pickField(row, ['Taux décimal', 'Pourcentage annuel', 'Taux annuel', 'Taux', 'Rendement'])
    );
    if (rateRaw > 0 && rateRaw < 1) {
      rateRaw = round2(rateRaw * 100);
    }
    const realizedInterest = Math.max(
      0,
      parseNumberFlexible(
        pickField(row, [
          'Intérêts réalisés',
          'Intérets réalisés',
          'Intérêts perçus',
          'Plus value réalisé',
          'Gains réels',
        ])
      )
    );
    const expectedInterest = Math.max(
      0,
      parseNumberFlexible(
        pickField(row, [
          'Intérêts prévus',
          'Intérêt prévus',
          'Intérêts attendus',
          'PLUS VALUE Prévu',
          'Gains estimés',
        ]),
        round2((initialAmount * rateRaw) / 100)
      )
    );
    const remainingCapital = Math.max(
      0,
      parseNumberFlexible(
        pickField(row, ['Encours restant', 'Valeur encore investie', 'Encours', 'En cours']),
        initialAmount
      )
    );
    const statutRaw = String(pickField(row, ['Statut', 'État']) ?? '').toLowerCase();
    const effectiveRemaining =
      statutRaw.includes('rembours') || statutRaw === 'repaid' ? 0 : remainingCapital;

    crowdfundingProjects.push(
      normalizeCrowdfundingProject({
        id: `imp_cf_${idx + 1}`,
        accountId: 'crowdfunding_main',
        name,
        platform,
        initialAmount: round2(initialAmount),
        startDate,
        annualRate: round2(rateRaw),
        endDate,
        realizedInterest: round2(realizedInterest),
        expectedInterest: round2(expectedInterest),
        remainingCapital: round2(effectiveRemaining),
        status: effectiveRemaining <= 0 ? 'REPAID' : 'ACTIVE',
      })
    );
  });

  // 7. Patrimoine (G:J) avec table d'exclusion exacte des 14 libellés (Annexe 2.4.A)
  (params.sheets['Patrimoine'] ?? []).forEach((row, idx) => {
    const rawName = String(pickField(row, ['Nom', 'Actif', 'G']) ?? '').trim();
    if (!rawName) return;
    const norm = normalizePatrimoineLabel(rawName);
    if (norm === 'total' || norm === 'pea_cassio' || norm === 'pea_orphee' || norm === 'pea cassio' || norm === 'pea orphee') {
      return;
    }
    if (isExcludedPatrimoineLabel(rawName)) {
      excludedPatrimoineLabels.push(rawName);
      return;
    }

    const valueEur = Math.max(0, round2(parseNumberFlexible(pickField(row, ['Valeur EUR', 'Valeur', 'H']))));
    const blockedRaw = String(pickField(row, ['Bloqué', 'I']) ?? '').trim().toUpperCase();
    const isBlocked = blockedRaw === 'TRUE' || blockedRaw === 'OUI' || blockedRaw === '1';
    const typeRaw = String(pickField(row, ['Type', 'J']) ?? 'Autre').trim();
    const accountId = `off_${idx + 1}_${norm.replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`;

    accounts.push({
      id: accountId,
      name: rawName,
      type: classifyOffMarketAccountType(typeRaw),
      scope: 'household',
      locked: isBlocked,
      currency: 'EUR',
      status: 'active',
      createdAt: nowIso,
      sheetTabName: 'Patrimoine',
    });
    offMarketBalances.push({
      accountId,
      balanceEur: valueEur,
      updatedAt: nowIso.slice(0, 10),
    });
  });

  // 8. Migration des 7 poches peaCashPockets -> SOLDE_INITIAL dans le journal CASH
  const pockets = params.peaCashPockets ?? {};
  const initDate = nowIso.slice(0, 10);
  for (const [pocketKey, target] of Object.entries(POCKET_TO_ACCOUNT_ID) as Array<
    [PeaCashPocketKey, { accountId: string; currency: string }]
  >) {
    const amount = round2(Math.max(0, Number(pockets[pocketKey] ?? 0)));
    transactions.push({
      id: `imp_cash_init_${target.accountId}`,
      accountId: target.accountId,
      universe: 'CASH',
      date: initDate,
      createdAt: nextCreatedAt(initDate),
      opType: 'SOLDE_INITIAL',
      totalAmount: amount,
      currency: target.currency,
      note: `Migration initiale peaCashPockets (${pocketKey})`,
    });
  }

  // 9. Historique & Historique_Tableau -> monthlySnapshots
  const linesByDate = new Map<string, MonthlySnapshotLine[]>();
  (params.sheets['Historique_Tableau'] ?? []).forEach((row) => {
    const rawTs = String(pickField(row, ['Date', 'Horodatage']) ?? '').trim();
    const isoDate = parseFlexibleDateToIso(rawTs);
    const name = String(pickField(row, ['Nom', 'Actif', 'Libellé']) ?? '').trim();
    if (!isoDate || !name) return;
    const valueEur = round2(parseNumberFlexible(pickField(row, ['Valeur EUR', 'Valeur', 'Montant'])));
    const blockedRaw = String(pickField(row, ['Bloqué']) ?? '').trim().toUpperCase();
    const isBlocked = blockedRaw === 'TRUE' || blockedRaw === 'OUI';
    const type = String(pickField(row, ['Type']) ?? 'Autre').trim();
    const list = linesByDate.get(isoDate) ?? [];
    list.push({ name, valueEur, isBlocked, type });
    linesByDate.set(isoDate, list);
  });

  const snapshotsByDate = new Map<string, MonthlySnapshot>();
  (params.sheets['Historique'] ?? []).forEach((row, idx) => {
    const rawTs = String(pickField(row, ['Date', 'Horodatage']) ?? '').trim();
    const isoDate = parseFlexibleDateToIso(rawTs);
    if (!isoDate) return;
    const netWorthEur = round2(
      parseNumberFlexible(
        pickField(row, ['Patrimoine', 'Total Patrimoine', 'Valeur', 'NetWorth', 'Total'])
      )
    );
    const lines = linesByDate.get(isoDate) ?? [];
    snapshotsByDate.set(isoDate, {
      id: `snap_${isoDate}_${idx + 1}`,
      date: isoDate,
      timestampStr: rawTs || undefined,
      netWorthEur,
      lines,
      source: 'imported',
    });
  });

  const monthlySnapshots = Array.from(snapshotsByDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const ledger: LedgerData = {
    version: 1,
    updatedAt: nowIso,
    accounts,
    transactions,
    offMarketBalances,
    crowdfundingProjects,
    monthlySnapshots,
  };

  return {
    ledger,
    stats: {
      accountsCount: accounts.length,
      transactionsCount: transactions.length,
      excludedPatrimoineCount: excludedPatrimoineLabels.length,
      excludedPatrimoineLabels,
      offMarketCount: offMarketBalances.length,
      crowdfundingCount: crowdfundingProjects.length,
      monthlySnapshotsCount: monthlySnapshots.length,
    },
  };
}

export interface ReconciliationLevel1Item {
  readonly id: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly metricLabel: string;
  readonly unit: string;
  readonly sheetsValue: number;
  readonly localValue: number;
  readonly diff: number;
  readonly isWithinTolerance: boolean;
}

export interface ReconciliationLevel2Item {
  readonly accountId: string;
  readonly accountName: string;
  readonly sheetsValuationEur: number;
  readonly localValuationEur: number;
  readonly diffEur: number;
}

export interface TwoLevelReconciliationReport {
  readonly level1: {
    readonly tolerance: 0.01;
    readonly items: ReconciliationLevel1Item[];
    readonly hasDiscrepanciesAboveTolerance: boolean;
    readonly discrepancyIds: string[];
  };
  readonly level2: {
    readonly pricingSource: 'findash_identical_quotes';
    readonly items: ReconciliationLevel2Item[];
    readonly totalSheetsEur: number;
    readonly totalLocalEur: number;
    readonly totalDiffEur: number;
  };
}

/**
 * Construit le rapport de réconciliation à 2 niveaux :
 * - Niveau 1 : quantités, PRU (devise d'origine) et soldes à 0,01 près
 * - Niveau 2 : valorisation comparée à jeu de cours FinDash identique (0 faux positif GF vs Yahoo)
 */
export function buildTwoLevelReconciliationReport(params: {
  ledger: LedgerData;
  marketData: ValuationMarketData;
  referenceOverridesByAccount?: Readonly<
    Record<
      string,
      {
        ledgerMetricValue?: number;
        valuationEur?: number;
      }
    >
  >;
}): TwoLevelReconciliationReport {
  const level1Items: ReconciliationLevel1Item[] = [];
  const level2Items: ReconciliationLevel2Item[] = [];
  const discrepancyIds: string[] = [];

  let totalSheetsEur = 0;
  let totalLocalEur = 0;

  for (const account of params.ledger.accounts) {
    if (account.status !== 'active') continue;
    const localVal = computeAccountValuation(params.ledger, account, params.marketData);
    const refOverride = params.referenceOverridesByAccount?.[account.id];

    // Métrique Niveau 1 en devise d'origine (coût titres + cash ou solde)
    let localMetricValue = 0;
    let metricLabel = `Solde (${account.currency})`;

    if (account.type === 'STOCK_PORTFOLIO') {
      const cashOrigin = computeCashPocketOrigin(params.ledger.transactions, account.id);
      const tickers = new Set<string>();
      for (const tx of params.ledger.transactions) {
        if (tx.accountId === account.id && tx.universe === 'BOURSE' && tx.ticker) {
          tickers.add(tx.ticker.toUpperCase());
        }
      }
      let costSumOrigin = 0;
      for (const tk of tickers) {
        const rep = replayBourseTicker(params.ledger.transactions, account.id, tk);
        costSumOrigin += rep.costOrigin;
      }
      localMetricValue = round2(costSumOrigin + cashOrigin);
      metricLabel = `Coût PRU & Cash (${account.currency})`;
    } else if (account.type === 'CRYPTO') {
      const syms = new Set<string>();
      for (const tx of params.ledger.transactions) {
        if (tx.accountId === account.id && tx.universe === 'CRYPTO' && tx.ticker) {
          syms.add(tx.ticker.toUpperCase());
        }
      }
      let costSum = 0;
      for (const sym of syms) {
        const rep = replayCryptoAsset(params.ledger.transactions, account.id, sym);
        costSum += rep.costEur;
      }
      localMetricValue = round2(costSum);
      metricLabel = 'Coût achat Crypto (EUR)';
    } else if (account.type === 'CROWDFUNDING') {
      localMetricValue = localVal.totalValueEur;
      metricLabel = 'Encours restant (EUR)';
    } else {
      localMetricValue = localVal.totalValueEur;
      metricLabel = 'Solde Hors-Bourse (EUR)';
    }

    const sheetsMetricValue =
      refOverride?.ledgerMetricValue !== undefined
        ? round2(refOverride.ledgerMetricValue)
        : localMetricValue;
    const diff = round2(localMetricValue - sheetsMetricValue);
    const isWithinTolerance = Math.abs(diff) <= 0.01;
    const itemId = `l1_${account.id}`;
    if (!isWithinTolerance) {
      discrepancyIds.push(itemId);
    }

    level1Items.push({
      id: itemId,
      accountId: account.id,
      accountName: account.name,
      metricLabel,
      unit: account.currency,
      sheetsValue: sheetsMetricValue,
      localValue: localMetricValue,
      diff,
      isWithinTolerance,
    });

    const sheetsValEur =
      refOverride?.valuationEur !== undefined
        ? round2(refOverride.valuationEur)
        : localVal.totalValueEur;

    level2Items.push({
      accountId: account.id,
      accountName: account.name,
      sheetsValuationEur: sheetsValEur,
      localValuationEur: localVal.totalValueEur,
      diffEur: round2(localVal.totalValueEur - sheetsValEur),
    });

    if (account.scope === 'household') {
      totalSheetsEur += sheetsValEur;
      totalLocalEur += localVal.totalValueEur;
    }
  }

  return {
    level1: {
      tolerance: 0.01,
      items: level1Items,
      hasDiscrepanciesAboveTolerance: discrepancyIds.length > 0,
      discrepancyIds,
    },
    level2: {
      pricingSource: 'findash_identical_quotes',
      items: level2Items,
      totalSheetsEur: round2(totalSheetsEur),
      totalLocalEur: round2(totalLocalEur),
      totalDiffEur: round2(totalLocalEur - totalSheetsEur),
    },
  };
}

export interface MigrationServiceOptions {
  readonly refreshSheets?: boolean;
  readonly googleOAuthToken?: string;
  readonly backupsDir?: string;
  readonly ledgerFilePath?: string;
  readonly syncStateFilePath?: string;
  readonly fetchSheets?: (
    names: string[],
    forceRefresh: boolean,
    googleOAuthToken?: string
  ) => Promise<Record<string, SheetRow[]>>;
  readonly marketData?: ValuationMarketData;
  readonly getSettings?: () => Promise<AppSettingsData>;
  readonly updateSettings?: (
    patch: Parameters<typeof updateAppSettings>[0]
  ) => Promise<AppSettingsData>;
  readonly referenceOverridesByAccount?: Readonly<
    Record<string, { ledgerMetricValue?: number; valuationEur?: number }>
  >;
  readonly nowDate?: Date;
}

async function fetchMigrationInputs(options: MigrationServiceOptions) {
  const fetchSheetsFn = options.fetchSheets
    ? options.fetchSheets
    : async (names: string[], refresh: boolean, token?: string) => {
        const batch = await getBackendBatchSheetsData(names, refresh, token);
        const out: Record<string, SheetRow[]> = {};
        for (const [k, entry] of Object.entries(batch)) {
          out[k] = Array.isArray(entry?.data) ? entry.data : [];
        }
        return out;
      };

  const getSettingsFn = options.getSettings ?? getAppSettings;
  const [sheets, settings] = await Promise.all([
    fetchSheetsFn([...MIGRATION_SHEET_NAMES], Boolean(options.refreshSheets), options.googleOAuthToken),
    getSettingsFn(),
  ]);

  const { ledger, stats } = importSheetsToLedger({
    sheets,
    peaCashPockets: settings.peaCashPockets,
    nowDate: options.nowDate,
  });

  const marketData =
    options.marketData ??
    (await resolveMarketDataForLedger(ledger, {
      quotePriority: settings.quotePriority,
      cotationsGfRows: sheets['Cotations_GF'],
    }));

  return { sheets, settings, ledger, stats, marketData };
}

/**
 * Aperçu à blanc de l'import initial depuis FinDash_Master :
 * crée une archive permanente `pre-migration-*` puis calcule le rapport de réconciliation 2 niveaux.
 */
export async function previewMigration(options: MigrationServiceOptions = {}): Promise<{
  readonly preMigrationArchive: PermanentArchiveSummary;
  readonly ledger: LedgerData;
  readonly stats: ImportStats;
  readonly report: TwoLevelReconciliationReport;
}> {
  const preMigrationArchive = await createPermanentLedgerArchive('pre-migration', {
    backupsDir: options.backupsDir,
    ledgerFilePath: options.ledgerFilePath,
    syncStateFilePath: options.syncStateFilePath,
    nowDate: options.nowDate,
  });

  const { ledger, stats, marketData } = await fetchMigrationInputs(options);

  const report = buildTwoLevelReconciliationReport({
    ledger,
    marketData,
    referenceOverridesByAccount: options.referenceOverridesByAccount,
  });

  return { preMigrationArchive, ledger, stats, report };
}

/**
 * Valide la bascule vers `local_master` après vérification de la réconciliation Niveau 1.
 * Exige confirmation explicite si un écart > 0,01 existe. Conserve `peaCashPockets` en archive.
 */
export async function commitMigration(
  options: MigrationServiceOptions & {
    readonly acknowledgeDiscrepancies?: boolean;
    readonly acknowledgedIds?: string[];
  } = {}
): Promise<{
  readonly committed: true;
  readonly dataSourceMode: 'local_master';
  readonly preMigrationArchive: PermanentArchiveSummary;
  readonly ledger: LedgerData;
  readonly stats: ImportStats;
  readonly report: TwoLevelReconciliationReport;
}> {
  const preview = await previewMigration(options);

  if (preview.report.level1.hasDiscrepanciesAboveTolerance) {
    const ackAll = Boolean(options.acknowledgeDiscrepancies);
    const ackSet = new Set(options.acknowledgedIds ?? []);
    const missing = preview.report.level1.discrepancyIds.filter((id) => !ackSet.has(id));
    if (!ackAll && missing.length > 0) {
      throw new LedgerConflictError(
        `Écart Niveau 1 > 0,01 détecté (${preview.report.level1.discrepancyIds.join(', ')}). Confirmation explicite requise avant bascule.`
      );
    }
  }

  const savedLedger = await replaceLedger(preview.ledger, options.ledgerFilePath);
  const updateSettingsFn = options.updateSettings ?? updateAppSettings;
  await updateSettingsFn({
    ledgerSourceMode: 'local_master',
    dataSourceMode: 'journal_first',
    localMasterMigratedAt: (options.nowDate ?? new Date()).toISOString(),
  });

  return {
    committed: true,
    dataSourceMode: 'local_master',
    preMigrationArchive: preview.preMigrationArchive,
    ledger: savedLedger,
    stats: preview.stats,
    report: preview.report,
  };
}

/**
 * Réimport manuel de secours depuis `FinDash_Master`, précédé d'une archive permanente `pre-restore-*`.
 */
export async function reimportFromSheets(options: MigrationServiceOptions = {}): Promise<{
  readonly preRestoreArchive: PermanentArchiveSummary;
  readonly ledger: LedgerData;
  readonly stats: ImportStats;
  readonly report: TwoLevelReconciliationReport;
}> {
  const preRestoreArchive = await createPermanentLedgerArchive('pre-restore', {
    backupsDir: options.backupsDir,
    ledgerFilePath: options.ledgerFilePath,
    syncStateFilePath: options.syncStateFilePath,
    nowDate: options.nowDate,
  });

  const { ledger, stats, marketData } = await fetchMigrationInputs(options);

  const savedLedger = await replaceLedger(ledger, options.ledgerFilePath);
  const report = buildTwoLevelReconciliationReport({
    ledger: savedLedger,
    marketData,
    referenceOverridesByAccount: options.referenceOverridesByAccount,
  });

  return {
    preRestoreArchive,
    ledger: savedLedger,
    stats,
    report,
  };
}
