import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import {
  classifyPositionLiquidity,
  evaluateFiscalConstraint,
  getLiquidityLabelFr,
  type FiscalEnvelopeKind,
} from '../shared/liquidityRules';
import {
  DEFAULT_ENVELOPE_FISCAL_SPECS,
  type EnvelopeFiscalKey,
  type EnvelopeFiscalOverridesMap,
} from '../src/services/financeAnalytics';
import {
  computeCashPocketOrigin,
  convertOriginToEur,
  normalizeCrowdfundingProject,
  round2,
  type LedgerAccount,
  type LedgerData,
  type UnifiedPatrimoineSummary,
  type ValuationMarketData,
} from './portfolioEngine';
import {
  isFiscalNoticeStale,
  maskAccountNumber,
  type TransmissionAccountEntry,
  type TransmissionExternalEntry,
  type TransmissionVault,
} from './transmissionVaultService';

export interface TransmissionPdfSections {
  familyHeader: boolean;
  householdAndAccounts: boolean;
  crowdfunding: boolean;
  childrenPea: boolean;
  externalAndClosed: boolean;
  fiscalNotice: boolean;
}

export const DEFAULT_TRANSMISSION_PDF_SECTIONS: TransmissionPdfSections = {
  familyHeader: true,
  householdAndAccounts: true,
  crowdfunding: true,
  childrenPea: true,
  externalAndClosed: true,
  fiscalNotice: true,
};

export interface TransmissionPdfAccountLine {
  accountId: string;
  name: string;
  typeLabel: string;
  institution: string;
  accountNumberDisplay: string;
  holder: string;
  beneficiaryClause?: string;
  contactInfo?: string;
  portalUrl?: string;
  notes?: string;
  totalValueEur: number;
  availableEur: number;
  blockedEur: number;
  liquidityLabel: string;
  hasFiscalConstraint: boolean;
  fiscalConstraintNote?: string;
}

export interface TransmissionPdfCrowdfundingLine {
  name: string;
  platform: string;
  remainingCapitalEur: number;
  annualRatePct: number;
  endDateFr: string;
  isOverdue: boolean;
  daysOverdue: number;
}

export interface TransmissionPdfChildAccountLine {
  accountId: string;
  name: string;
  institution: string;
  accountNumberDisplay: string;
  holder: string;
  contactInfo?: string;
  portalUrl?: string;
  notes?: string;
  totalValueEur: number;
  stocksValueEur: number;
  cashEur: number;
  hasFiscalConstraint: boolean;
  fiscalConstraintNote?: string;
}

export interface TransmissionPdfClosedOrUnlinkedLine {
  accountId: string;
  statusLabel: string;
  institution: string;
  accountNumberDisplay: string;
  holder: string;
  beneficiaryClause?: string;
  contactInfo?: string;
  portalUrl?: string;
  notes?: string;
}

export interface TransmissionPdfExternalLine {
  categoryLabel: string;
  label: string;
  institution: string;
  accountNumberDisplay: string;
  holder?: string;
  contactInfo?: string;
  portalUrl?: string;
  notes?: string;
}

export interface TransmissionPdfModel {
  generatedAtIso: string;
  generatedDateFr: string;
  maskAccountNumbers: boolean;
  sections: TransmissionPdfSections;
  familyHeader: TransmissionVault['familyHeader'];
  householdTotalEur: number;
  householdAvailableEur: number;
  householdBlockedEur: number;
  householdAccounts: TransmissionPdfAccountLine[];
  crowdfundingProjects: TransmissionPdfCrowdfundingLine[];
  childrenPeaTotalEur: number;
  childrenPeaAccounts: TransmissionPdfChildAccountLine[];
  closedOrUnlinkedAccounts: TransmissionPdfClosedOrUnlinkedLine[];
  externalEntries: TransmissionPdfExternalLine[];
  fiscalNotice: {
    bodyText: string;
    newsNote?: string;
    lastVerifiedAtFr?: string;
    isStale: boolean;
    officialLinks: string[];
  };
}

const ACCOUNT_TYPE_LABELS_FR: Record<LedgerAccount['type'], string> = {
  STOCK_PORTFOLIO: 'Portefeuille Boursier',
  SAVINGS: 'Épargne / Liquidités',
  LIFE_INSURANCE: 'Assurance Vie',
  CRYPTO: 'Cryptomonnaies',
  CROWDFUNDING: 'Crowdfunding',
  OTHER: 'Autre enveloppe',
};

const EXTERNAL_CATEGORY_LABELS_FR: Record<TransmissionExternalEntry['category'], string> = {
  bank: 'Banque courante',
  savings: 'Épargne réglementée',
  loan: 'Crédit / Emprunt',
  advisor: 'Contact clé / Notaire',
  other: 'Autre information',
};

const PER_NAME_REGEX = /\bper\b|plan\s+d['’]?[eé]pargne\s+retraite/i;

function resolveFont(candidates: string[], fallback: string): string {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return fallback;
}

const FONT_REGULAR = resolveFont(
  [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    'C:\\Windows\\Fonts\\arial.ttf',
    'C:\\Windows\\Fonts\\segoeui.ttf',
  ],
  'Helvetica'
);
const FONT_BOLD = resolveFont(
  [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    'C:\\Windows\\Fonts\\arialbd.ttf',
    'C:\\Windows\\Fonts\\segoeuib.ttf',
  ],
  'Helvetica-Bold'
);
const FONT_MONO = resolveFont(
  [
    '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Regular.ttf',
    'C:\\Windows\\Fonts\\consola.ttf',
  ],
  'Courier'
);

const USES_BUILT_IN_HELVETICA = FONT_REGULAR === 'Helvetica';

/**
 * Normalise certains glyphes Unicode pour le fallback Helvetica WinAnsi (ex. Alpine sans TTF)
 * afin d'éviter tout caractère corrompu dans le PDF.
 */
function sanitizePdfText(raw: string | undefined): string {
  const input = String(raw ?? '');
  if (!input) return '';
  const commonCleaned = input
    .replace(/\u2212/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u202f|\u00a0/g, ' ');
  if (!USES_BUILT_IN_HELVETICA) {
    return commonCleaned;
  }
  return commonCleaned
    .replace(/\u2022/g, '*')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/\u20ac/g, 'EUR');
}

function formatEurPdf(value: number): string {
  const rounded = round2(value);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const formatted = abs.toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return sanitizePdfText(`${sign}${formatted} €`);
}

function formatIsoDateToFr(isoDate?: string): string {
  if (!isoDate) return '';
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function resolveFiscalKey(accountId: string): EnvelopeFiscalKey | null {
  switch (accountId) {
    case 'pea_principal':
      return 'PEA';
    case 'pea_france':
      return 'PEA_FRANCE';
    case 'pea_pme':
      return 'PEA_PME';
    case 'pea_cassio':
      return 'PEA_CASSIO';
    case 'pea_orphee':
      return 'PEA_ORPHEE';
    default:
      return null;
  }
}

function resolveFiscalKind(account: LedgerAccount): FiscalEnvelopeKind {
  if (account.id === 'pea_pme') return 'PEA_PME';
  if (account.type === 'STOCK_PORTFOLIO' && account.id.toLowerCase().includes('pea')) return 'PEA';
  if (account.type === 'LIFE_INSURANCE') return 'LIFE_INSURANCE';
  return 'OTHER';
}

function formatNumDisplay(raw: string | undefined, maskAccountNumbers: boolean): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return 'Non renseigné';
  if (maskAccountNumbers) {
    return sanitizePdfText(maskAccountNumber(trimmed));
  }
  return sanitizePdfText(trimmed);
}

function computeAccountLiquiditySplit(params: {
  account: LedgerAccount;
  ledger: LedgerData;
  summary: UnifiedPatrimoineSummary;
  fxRates: Readonly<Record<string, number>>;
}): { totalValueEur: number; availableEur: number; blockedEur: number } {
  const { account, ledger, summary, fxRates } = params;
  const val = summary.accountsById[account.id];
  let availableEur = 0;
  let blockedEur = 0;

  if (account.type === 'STOCK_PORTFOLIO') {
    for (const pos of val?.positions ?? []) {
      const bucket = classifyPositionLiquidity({
        accountType: account.type,
        positionKind: 'equity',
        envelopeLabel: account.name,
      });
      if (bucket === 'available') availableEur += pos.valueEur;
      else blockedEur += pos.valueEur;
    }
    const cashEur = val?.cashEur ?? 0;
    if (Math.abs(cashEur) >= 0.005) {
      const cashBucket = classifyPositionLiquidity({
        accountType: account.type,
        positionKind: 'cash',
        envelopeLabel: account.name,
      });
      if (cashBucket === 'available') availableEur += cashEur;
      else blockedEur += cashEur;
    }
  } else if (account.type === 'CRYPTO') {
    const bucket = classifyPositionLiquidity({
      accountType: account.type,
      positionKind: 'crypto',
      envelopeLabel: account.name,
    });
    const total = val?.totalValueEur ?? 0;
    if (bucket === 'available') availableEur += total;
    else blockedEur += total;
  } else if (account.type === 'CROWDFUNDING') {
    const activeProjects = ledger.crowdfundingProjects
      .filter((p) => p.accountId === account.id)
      .map(normalizeCrowdfundingProject)
      .filter((p) => p.status === 'ACTIVE' && p.remainingCapital > 0.005);

    for (const proj of activeProjects) {
      const bucket = classifyPositionLiquidity({
        accountType: account.type,
        positionKind: 'crowdfunding_project',
        envelopeLabel: account.name,
      });
      if (bucket === 'available') availableEur += proj.remainingCapital;
      else blockedEur += proj.remainingCapital;
    }

    const cashOrigin = computeCashPocketOrigin(ledger.transactions, account.id);
    const cashEur = convertOriginToEur(cashOrigin, account.currency, fxRates);
    if (Math.abs(cashEur) >= 0.005) {
      const cashBucket = classifyPositionLiquidity({
        accountType: account.type,
        positionKind: 'crowdfunding_cash',
        envelopeLabel: account.name,
      });
      if (cashBucket === 'available') availableEur += cashEur;
      else blockedEur += cashEur;
    }
  } else if (account.type === 'LIFE_INSURANCE') {
    const bucket = classifyPositionLiquidity({
      accountType: account.type,
      positionKind: 'life_insurance',
      envelopeLabel: account.name,
    });
    const total = val?.totalValueEur ?? 0;
    if (bucket === 'available') availableEur += total;
    else blockedEur += total;
  } else if (account.type === 'SAVINGS') {
    const bucket = classifyPositionLiquidity({
      accountType: account.type,
      positionKind: 'cash',
      envelopeLabel: account.name,
    });
    const total = val?.totalValueEur ?? 0;
    if (bucket === 'available') availableEur += total;
    else blockedEur += total;
  } else {
    const isPer = PER_NAME_REGEX.test(account.name);
    const bucket = classifyPositionLiquidity({
      accountType: account.type,
      positionKind: isPer ? 'per' : account.locked ? 'locked_fund' : 'other',
      envelopeLabel: account.name,
      isContractuallyLocked: isPer || account.locked,
    });
    const total = val?.totalValueEur ?? 0;
    if (bucket === 'available') availableEur += total;
    else blockedEur += total;
  }

  return {
    totalValueEur: round2(availableEur + blockedEur),
    availableEur: round2(availableEur),
    blockedEur: round2(blockedEur),
  };
}

/**
 * Assemble de manière pure le modèle structuré du Livret PDF « Conjoint & Transmission ».
 * Garantit l'isolation stricte des PEA Enfants hors Total Foyer et la parité Disponible/Bloqué.
 */
export function assembleTransmissionPdfModel(params: {
  vault: TransmissionVault;
  ledger: LedgerData;
  summary: UnifiedPatrimoineSummary;
  marketData?: ValuationMarketData;
  fiscalOverrides?: EnvelopeFiscalOverridesMap;
  options?: {
    maskAccountNumbers?: boolean;
    now?: Date;
    sections?: Partial<TransmissionPdfSections>;
  };
}): TransmissionPdfModel {
  const { vault, ledger, summary, marketData, fiscalOverrides } = params;
  const now = params.options?.now ?? new Date();
  const maskNumbers = params.options?.maskAccountNumbers !== false;
  const sections: TransmissionPdfSections = {
    ...DEFAULT_TRANSMISSION_PDF_SECTIONS,
    ...(params.options?.sections ?? {}),
  };
  const fxRates = marketData?.fxRates ?? { EUR: 1 };

  const activeAccountIds = new Set<string>();
  const householdAccounts: TransmissionPdfAccountLine[] = [];
  const childrenPeaAccounts: TransmissionPdfChildAccountLine[] = [];

  let householdTotalEur = 0;
  let householdAvailableEur = 0;
  let householdBlockedEur = 0;
  let childrenPeaTotalEur = 0;

  for (const acc of ledger.accounts) {
    if (acc.status !== 'active') continue;
    activeAccountIds.add(acc.id);

    const sheetEntry: TransmissionAccountEntry | undefined = vault.accounts[acc.id];
    const fiscalKey = resolveFiscalKey(acc.id);
    const openingDate =
      sheetEntry?.fiscalOpeningDate ??
      (fiscalKey
        ? fiscalOverrides?.[fiscalKey]?.openingMonth ??
          DEFAULT_ENVELOPE_FISCAL_SPECS[fiscalKey]?.defaultOpeningMonth
        : undefined);
    const fiscal = evaluateFiscalConstraint({
      envelopeKind: resolveFiscalKind(acc),
      openingDate,
      now,
    });

    if (acc.scope === 'family_children') {
      const val = summary.accountsById[acc.id];
      const totalValueEur = round2(val?.totalValueEur ?? 0);
      childrenPeaTotalEur = round2(childrenPeaTotalEur + totalValueEur);
      childrenPeaAccounts.push({
        accountId: acc.id,
        name: acc.name,
        institution: sheetEntry?.institution || 'Non renseigné',
        accountNumberDisplay: formatNumDisplay(sheetEntry?.accountNumber, maskNumbers),
        holder: sheetEntry?.holder || 'Non renseigné',
        contactInfo: sheetEntry?.contactInfo,
        portalUrl: sheetEntry?.portalUrl,
        notes: sheetEntry?.notes,
        totalValueEur,
        stocksValueEur: round2(val?.stocksValueEur ?? 0),
        cashEur: round2(val?.cashEur ?? 0),
        hasFiscalConstraint: fiscal.hasFiscalConstraint,
        fiscalConstraintNote: fiscal.fiscalConstraintNote,
      });
      continue;
    }

    const split = computeAccountLiquiditySplit({ account: acc, ledger, summary, fxRates });
    householdTotalEur = round2(householdTotalEur + split.totalValueEur);
    householdAvailableEur = round2(householdAvailableEur + split.availableEur);
    householdBlockedEur = round2(householdBlockedEur + split.blockedEur);

    let liquidityLabel: string;
    if (split.availableEur > 0 && split.blockedEur > 0) {
      liquidityLabel = 'Mixte (Disponible + Bloqué)';
    } else if (split.blockedEur > 0) {
      liquidityLabel = getLiquidityLabelFr('blocked');
    } else {
      liquidityLabel = getLiquidityLabelFr('available');
    }

    householdAccounts.push({
      accountId: acc.id,
      name: acc.name,
      typeLabel: ACCOUNT_TYPE_LABELS_FR[acc.type] ?? acc.type,
      institution: sheetEntry?.institution || 'Non renseigné',
      accountNumberDisplay: formatNumDisplay(sheetEntry?.accountNumber, maskNumbers),
      holder: sheetEntry?.holder || 'Non renseigné',
      beneficiaryClause: sheetEntry?.beneficiaryClause,
      contactInfo: sheetEntry?.contactInfo,
      portalUrl: sheetEntry?.portalUrl,
      notes: sheetEntry?.notes,
      totalValueEur: split.totalValueEur,
      availableEur: split.availableEur,
      blockedEur: split.blockedEur,
      liquidityLabel,
      hasFiscalConstraint: fiscal.hasFiscalConstraint,
      fiscalConstraintNote: fiscal.fiscalConstraintNote,
    });
  }

  // Comptes clôturés ou non rattachés encore conservés dans le coffre
  const ledgerById = new Map<string, LedgerAccount>();
  for (const acc of ledger.accounts) {
    ledgerById.set(acc.id, acc);
  }

  const closedOrUnlinkedAccounts: TransmissionPdfClosedOrUnlinkedLine[] = [];
  for (const [accountId, entry] of Object.entries(vault.accounts)) {
    if (activeAccountIds.has(accountId)) continue;
    const ledgerAcc = ledgerById.get(accountId);
    closedOrUnlinkedAccounts.push({
      accountId,
      statusLabel: ledgerAcc
        ? `Compte clos (${ledgerAcc.name})`
        : `Fiche non rattachée (${accountId})`,
      institution: entry.institution || 'Non renseigné',
      accountNumberDisplay: formatNumDisplay(entry.accountNumber, maskNumbers),
      holder: entry.holder || 'Non renseigné',
      beneficiaryClause: entry.beneficiaryClause,
      contactInfo: entry.contactInfo,
      portalUrl: entry.portalUrl,
      notes: entry.notes,
    });
  }

  // Projets Crowdfunding en cours
  const todayMidnightMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const crowdfundingProjects: TransmissionPdfCrowdfundingLine[] = ledger.crowdfundingProjects
    .map(normalizeCrowdfundingProject)
    .filter((p) => p.status === 'ACTIVE' && p.remainingCapital > 0.005)
    .map((p) => {
      const endMs = Date.parse(`${p.endDate}T00:00:00Z`);
      const isOverdue = Number.isFinite(endMs) && endMs < todayMidnightMs;
      const daysOverdue = isOverdue
        ? Math.max(1, Math.round((todayMidnightMs - endMs) / 86_400_000))
        : 0;
      return {
        name: p.name,
        platform: p.platform,
        remainingCapitalEur: round2(p.remainingCapital),
        annualRatePct: round2(p.annualRate),
        endDateFr: formatIsoDateToFr(p.endDate),
        isOverdue,
        daysOverdue,
      };
    })
    .sort((a, b) => Number(b.isOverdue) - Number(a.isOverdue) || b.daysOverdue - a.daysOverdue);

  const externalEntries: TransmissionPdfExternalLine[] = vault.externalEntries.map((ext) => ({
    categoryLabel: EXTERNAL_CATEGORY_LABELS_FR[ext.category],
    label: ext.label,
    institution: ext.institution || 'Non renseigné',
    accountNumberDisplay: formatNumDisplay(ext.accountNumber, maskNumbers),
    holder: ext.holder,
    contactInfo: ext.contactInfo,
    portalUrl: ext.portalUrl,
    notes: ext.notes,
  }));

  const isoToday = now.toISOString().slice(0, 10);

  return {
    generatedAtIso: now.toISOString(),
    generatedDateFr: formatIsoDateToFr(isoToday),
    maskAccountNumbers: maskNumbers,
    sections,
    familyHeader: vault.familyHeader,
    householdTotalEur,
    householdAvailableEur,
    householdBlockedEur,
    householdAccounts,
    crowdfundingProjects,
    childrenPeaTotalEur,
    childrenPeaAccounts,
    closedOrUnlinkedAccounts,
    externalEntries,
    fiscalNotice: {
      bodyText: vault.fiscalNotice.bodyText,
      newsNote: vault.fiscalNotice.newsNote,
      lastVerifiedAtFr: formatIsoDateToFr(vault.fiscalNotice.lastVerifiedAt),
      isStale: isFiscalNoticeStale(vault.fiscalNotice.lastVerifiedAt, now),
      officialLinks: [...vault.fiscalNotice.officialLinks],
    },
  };
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 42;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 50;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

const PDF_COLORS = {
  ink: '#0F172A',
  body: '#1E293B',
  muted: '#64748B',
  border: '#CBD5E1',
  borderLight: '#E2E8F0',
  emerald: '#059669',
  emeraldDark: '#065F46',
  cardBg: '#F8FAFC',
  warnBg: '#FFFBEB',
  warnBorder: '#F59E0B',
  warnText: '#92400E',
  childBg: '#F0F9FF',
  childBorder: '#0284C7',
};

function ensurePdfSpace(doc: PDFKit.PDFDocument, neededHeight: number): void {
  if (doc.y + neededHeight > PAGE_HEIGHT - MARGIN_BOTTOM) {
    doc.addPage();
    doc.y = MARGIN_TOP;
  }
}

function drawSectionHeading(doc: PDFKit.PDFDocument, title: string): void {
  ensurePdfSpace(doc, 38);
  doc.y += 6;
  doc
    .font(FONT_BOLD)
    .fontSize(12.5)
    .fillColor(PDF_COLORS.ink)
    .text(sanitizePdfText(title), MARGIN_X, doc.y, { width: CONTENT_WIDTH });
  const lineY = doc.y + 3;
  doc
    .moveTo(MARGIN_X, lineY)
    .lineTo(MARGIN_X + CONTENT_WIDTH, lineY)
    .lineWidth(1.2)
    .strokeColor(PDF_COLORS.emerald)
    .stroke();
  doc.y = lineY + 8;
}

function drawKeyValueRow(
  doc: PDFKit.PDFDocument,
  label: string,
  value: string,
  highlight = false
): void {
  const safeLabel = sanitizePdfText(label);
  const safeValue = sanitizePdfText(value);
  doc.font(FONT_REGULAR).fontSize(8.8);
  const h = Math.max(
    14,
    doc.heightOfString(safeValue, { width: CONTENT_WIDTH - 140, lineGap: 1.5 }) + 2
  );
  ensurePdfSpace(doc, h + 4);
  const y = doc.y;
  doc
    .font(FONT_BOLD)
    .fontSize(8.5)
    .fillColor(PDF_COLORS.muted)
    .text(safeLabel, MARGIN_X + 8, y, { width: 128 });
  doc
    .font(highlight ? FONT_BOLD : FONT_REGULAR)
    .fontSize(8.8)
    .fillColor(highlight ? PDF_COLORS.emeraldDark : PDF_COLORS.ink)
    .text(safeValue, MARGIN_X + 138, y, { width: CONTENT_WIDTH - 146, lineGap: 1.5 });
  doc.y = Math.max(doc.y, y + h);
}

/**
 * Génère le Livret PDF « Conjoint & Transmission » 100 % en mémoire (Buffer),
 * sans aucune écriture temporaire ou définitive sur disque.
 */
export function buildTransmissionPdfBuffer(params: {
  vault: TransmissionVault;
  ledger: LedgerData;
  summary: UnifiedPatrimoineSummary;
  marketData?: ValuationMarketData;
  fiscalOverrides?: EnvelopeFiscalOverridesMap;
  options?: {
    maskAccountNumbers?: boolean;
    now?: Date;
    sections?: Partial<TransmissionPdfSections>;
  };
}): Promise<Buffer> {
  const model = assembleTransmissionPdfModel(params);

  const doc = new PDFDocument({
    size: 'A4',
    margins: {
      top: MARGIN_TOP,
      bottom: MARGIN_BOTTOM,
      left: MARGIN_X,
      right: MARGIN_X,
    },
    bufferPages: true,
    info: {
      Title: `Livret Conjoint & Transmission — FinDash (${model.generatedDateFr})`,
      Author: 'FinDash (Local NAS)',
      Subject: 'Cartographie patrimoniale et coordonnées de transmission',
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  // En-tête de couverture sobre
  doc.rect(0, 0, PAGE_WIDTH, 118).fill('#0F172A');
  doc.rect(0, 118, PAGE_WIDTH, 3).fill(PDF_COLORS.emerald);

  doc
    .font(FONT_MONO)
    .fontSize(8.5)
    .fillColor('#34D399')
    .text(
      sanitizePdfText(`FINDASH · DOCUMENT CONFIDENTIEL DE TRANSMISSION · ÉDITÉ LE ${model.generatedDateFr}`),
      MARGIN_X,
      30
    );

  doc
    .font(FONT_BOLD)
    .fontSize(20)
    .fillColor('#FFFFFF')
    .text(sanitizePdfText('Livret Conjoint & Transmission'), MARGIN_X, 50, {
      width: CONTENT_WIDTH,
    });

  doc
    .font(FONT_REGULAR)
    .fontSize(9.5)
    .fillColor('#CBD5E1')
    .text(
      sanitizePdfText(
        `Repères pratiques, cartographie des enveloppes et contacts utiles — Numéros de compte ${
          model.maskAccountNumbers ? 'partiellement masqués' : 'complets (usage coffre papier)'
        }`
      ),
      MARGIN_X,
      82,
      { width: CONTENT_WIDTH }
    );

  doc.y = 136;

  // Bandeau permanent anti-mot de passe
  doc
    .roundedRect(MARGIN_X, doc.y, CONTENT_WIDTH, 28, 4)
    .fillAndStroke(PDF_COLORS.warnBg, PDF_COLORS.warnBorder);
  doc
    .font(FONT_BOLD)
    .fontSize(8.5)
    .fillColor(PDF_COLORS.warnText)
    .text(
      sanitizePdfText(
        'Document strictement informatif : aucun mot de passe, code PIN, code 2FA ou clé privée ne figure dans ce livret.'
      ),
      MARGIN_X + 10,
      doc.y + 9,
      { width: CONTENT_WIDTH - 20 }
    );
  doc.y += 38;

  // 1. En-tête familial & 3 premiers réflexes
  if (model.sections.familyHeader) {
    drawSectionHeading(doc, '1. En-tête familial & premiers réflexes');
    if (model.familyHeader.spouseName) {
      drawKeyValueRow(doc, 'Destinataire', model.familyHeader.spouseName, true);
    }
    if (model.familyHeader.matrimonialRegime) {
      drawKeyValueRow(doc, 'Régime matrimonial', model.familyHeader.matrimonialRegime);
    }
    if (model.familyHeader.notaryContact) {
      drawKeyValueRow(doc, 'Notaire principal', model.familyHeader.notaryContact, true);
    }
    if (model.familyHeader.introNote) {
      drawKeyValueRow(doc, 'Message personnel', model.familyHeader.introNote);
    }
    doc.y += 6;
  }

  // 2. Synthèse Patrimoine Foyer & Cartographie des comptes FinDash
  if (model.sections.householdAndAccounts) {
    drawSectionHeading(doc, '2. Patrimoine Foyer & Comptes suivis dans FinDash');

    ensurePdfSpace(doc, 54);
    const boxY = doc.y;
    doc
      .roundedRect(MARGIN_X, boxY, CONTENT_WIDTH, 46, 5)
      .fillAndStroke(PDF_COLORS.cardBg, PDF_COLORS.border);
    const colW = CONTENT_WIDTH / 3;
    const kpis: Array<[string, string]> = [
      ['Patrimoine Foyer (brut)', formatEurPdf(model.householdTotalEur)],
      ['Part Disponible', formatEurPdf(model.householdAvailableEur)],
      ['Part Bloquée', formatEurPdf(model.householdBlockedEur)],
    ];
    kpis.forEach(([lbl, val], idx) => {
      const kx = MARGIN_X + idx * colW + 10;
      doc.font(FONT_BOLD).fontSize(8).fillColor(PDF_COLORS.muted).text(sanitizePdfText(lbl), kx, boxY + 9);
      doc.font(FONT_BOLD).fontSize(11).fillColor(PDF_COLORS.ink).text(val, kx, boxY + 23);
    });
    doc.y = boxY + 56;

    if (model.householdAccounts.length === 0) {
      doc
        .font(FONT_REGULAR)
        .fontSize(9)
        .fillColor(PDF_COLORS.muted)
        .text(sanitizePdfText('Aucun compte Foyer actif dans le ledger.'), MARGIN_X, doc.y);
      doc.y += 16;
    } else {
      for (const acc of model.householdAccounts) {
        ensurePdfSpace(doc, 96);
        const startY = doc.y;
        doc
          .font(FONT_BOLD)
          .fontSize(10)
          .fillColor(PDF_COLORS.ink)
          .text(
            sanitizePdfText(`${acc.name} — ${acc.typeLabel} · ${formatEurPdf(acc.totalValueEur)}`),
            MARGIN_X,
            startY,
            { width: CONTENT_WIDTH }
          );
        doc.y += 3;
        drawKeyValueRow(doc, 'Établissement', acc.institution);
        drawKeyValueRow(doc, 'N° de compte / contrat', acc.accountNumberDisplay);
        drawKeyValueRow(doc, 'Titulaire(s)', acc.holder);
        drawKeyValueRow(doc, 'Disponibilité', acc.liquidityLabel);
        if (acc.hasFiscalConstraint && acc.fiscalConstraintNote) {
          drawKeyValueRow(doc, 'Contrainte fiscale', acc.fiscalConstraintNote, true);
        }
        if (acc.beneficiaryClause) {
          drawKeyValueRow(doc, 'Clause bénéficiaire', acc.beneficiaryClause, true);
        }
        if (acc.contactInfo) {
          drawKeyValueRow(doc, 'Contact / Conseiller', acc.contactInfo);
        }
        if (acc.portalUrl) {
          drawKeyValueRow(doc, 'Espace client', acc.portalUrl);
        }
        if (acc.notes) {
          drawKeyValueRow(doc, 'Notes pratiques', acc.notes);
        }
        doc
          .moveTo(MARGIN_X, doc.y + 3)
          .lineTo(MARGIN_X + CONTENT_WIDTH, doc.y + 3)
          .lineWidth(0.5)
          .strokeColor(PDF_COLORS.borderLight)
          .stroke();
        doc.y += 9;
      }
    }
  }

  // 3. Projets Crowdfunding en cours
  if (model.sections.crowdfunding && model.crowdfundingProjects.length > 0) {
    drawSectionHeading(doc, '3. Projets Crowdfunding en cours');
    for (const proj of model.crowdfundingProjects) {
      ensurePdfSpace(doc, 38);
      const statusSuffix = proj.isOverdue
        ? `RETARD ${proj.daysOverdue} j (échéance ${proj.endDateFr})`
        : `Échéance ${proj.endDateFr}`;
      doc
        .font(FONT_BOLD)
        .fontSize(9.2)
        .fillColor(PDF_COLORS.ink)
        .text(sanitizePdfText(`${proj.name} (${proj.platform})`), MARGIN_X, doc.y, {
          width: CONTENT_WIDTH,
        });
      doc
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .fillColor(proj.isOverdue ? PDF_COLORS.warnText : PDF_COLORS.body)
        .text(
          sanitizePdfText(
            `Capital restant : ${formatEurPdf(proj.remainingCapitalEur)} · Taux annuel : ${proj.annualRatePct
              .toFixed(2)
              .replace('.', ',')} % · ${statusSuffix}`
          ),
          MARGIN_X + 8,
          doc.y + 1,
          { width: CONTENT_WIDTH - 8 }
        );
      doc.y += 6;
    }
  }

  // 4. Section dédiée PEA Enfants (strictement hors total Foyer)
  if (model.sections.childrenPea && model.childrenPeaAccounts.length > 0) {
    drawSectionHeading(doc, '4. Section dédiée — PEA Enfants (strictement hors Patrimoine Foyer)');
    ensurePdfSpace(doc, 28);
    doc
      .roundedRect(MARGIN_X, doc.y, CONTENT_WIDTH, 22, 4)
      .fillAndStroke(PDF_COLORS.childBg, PDF_COLORS.childBorder);
    doc
      .font(FONT_BOLD)
      .fontSize(8.5)
      .fillColor(PDF_COLORS.ink)
      .text(
        sanitizePdfText(
          `Encours cumulé des comptes enfants (non inclus dans le Total Foyer) : ${formatEurPdf(
            model.childrenPeaTotalEur
          )}`
        ),
        MARGIN_X + 10,
        doc.y + 6,
        { width: CONTENT_WIDTH - 20 }
      );
    doc.y += 30;

    for (const child of model.childrenPeaAccounts) {
      ensurePdfSpace(doc, 64);
      doc
        .font(FONT_BOLD)
        .fontSize(9.5)
        .fillColor(PDF_COLORS.ink)
        .text(
          sanitizePdfText(`${child.name} · ${formatEurPdf(child.totalValueEur)}`),
          MARGIN_X,
          doc.y,
          { width: CONTENT_WIDTH }
        );
      drawKeyValueRow(doc, 'Établissement', child.institution);
      drawKeyValueRow(doc, 'N° de compte', child.accountNumberDisplay);
      drawKeyValueRow(doc, 'Titulaire', child.holder);
      if (child.hasFiscalConstraint && child.fiscalConstraintNote) {
        drawKeyValueRow(doc, 'Contrainte fiscale', child.fiscalConstraintNote);
      }
      if (child.contactInfo) drawKeyValueRow(doc, 'Contact', child.contactInfo);
      if (child.portalUrl) drawKeyValueRow(doc, 'Espace client', child.portalUrl);
      if (child.notes) drawKeyValueRow(doc, 'Notes', child.notes);
      doc.y += 6;
    }
  }

  // 5. Comptes clôturés / non rattachés & entrées hors-FinDash (sans solde)
  if (
    model.sections.externalAndClosed &&
    (model.externalEntries.length > 0 || model.closedOrUnlinkedAccounts.length > 0)
  ) {
    drawSectionHeading(doc, '5. Comptes & contacts hors-FinDash (informatifs, sans solde)');
    for (const ext of model.externalEntries) {
      ensurePdfSpace(doc, 48);
      doc
        .font(FONT_BOLD)
        .fontSize(9.3)
        .fillColor(PDF_COLORS.ink)
        .text(sanitizePdfText(`[${ext.categoryLabel}] ${ext.label}`), MARGIN_X, doc.y, {
          width: CONTENT_WIDTH,
        });
      drawKeyValueRow(doc, 'Établissement', ext.institution);
      if (ext.accountNumberDisplay !== 'Non renseigné') {
        drawKeyValueRow(doc, 'Référence', ext.accountNumberDisplay);
      }
      if (ext.holder) drawKeyValueRow(doc, 'Titulaire', ext.holder);
      if (ext.contactInfo) drawKeyValueRow(doc, 'Contact', ext.contactInfo);
      if (ext.portalUrl) drawKeyValueRow(doc, 'Espace client', ext.portalUrl);
      if (ext.notes) drawKeyValueRow(doc, 'Notes', ext.notes);
      doc.y += 6;
    }

    if (model.closedOrUnlinkedAccounts.length > 0) {
      ensurePdfSpace(doc, 24);
      doc
        .font(FONT_BOLD)
        .fontSize(9.5)
        .fillColor(PDF_COLORS.muted)
        .text(sanitizePdfText('Comptes clôturés ou fiches non rattachées conservées :'), MARGIN_X, doc.y);
      doc.y += 4;
      for (const closed of model.closedOrUnlinkedAccounts) {
        ensurePdfSpace(doc, 42);
        doc
          .font(FONT_BOLD)
          .fontSize(9)
          .fillColor(PDF_COLORS.ink)
          .text(sanitizePdfText(closed.statusLabel), MARGIN_X, doc.y);
        drawKeyValueRow(doc, 'Établissement', closed.institution);
        drawKeyValueRow(doc, 'N° de compte', closed.accountNumberDisplay);
        if (closed.notes) drawKeyValueRow(doc, 'Notes', closed.notes);
        doc.y += 4;
      }
    }
  }

  // 6. Repères fiscaux éditables
  if (model.sections.fiscalNotice) {
    drawSectionHeading(doc, '6. Repères fiscaux & vérification périodique');

    if (model.fiscalNotice.isStale) {
      ensurePdfSpace(doc, 28);
      doc
        .roundedRect(MARGIN_X, doc.y, CONTENT_WIDTH, 24, 4)
        .fillAndStroke(PDF_COLORS.warnBg, PDF_COLORS.warnBorder);
      doc
        .font(FONT_BOLD)
        .fontSize(8.3)
        .fillColor(PDF_COLORS.warnText)
        .text(
          sanitizePdfText(
            model.fiscalNotice.lastVerifiedAtFr
              ? `Repères fiscaux vérifiés le ${model.fiscalNotice.lastVerifiedAtFr} (> 6 mois) — à contrôler sur service-public.fr.`
              : 'Date de vérification fiscale non renseignée — à contrôler sur service-public.fr.'
          ),
          MARGIN_X + 10,
          doc.y + 7,
          { width: CONTENT_WIDTH - 20 }
        );
      doc.y += 30;
    } else if (model.fiscalNotice.lastVerifiedAtFr) {
      drawKeyValueRow(doc, 'Dernière vérification', model.fiscalNotice.lastVerifiedAtFr);
    }

    const paragraphs = model.fiscalNotice.bodyText.split(/\r?\n\s*\r?\n/);
    for (const para of paragraphs) {
      const cleanPara = sanitizePdfText(para.trim());
      if (!cleanPara) continue;
      doc.font(FONT_REGULAR).fontSize(8.8);
      const estH = doc.heightOfString(cleanPara, { width: CONTENT_WIDTH, lineGap: 2.2 }) + 6;
      ensurePdfSpace(doc, estH);
      doc.fillColor(PDF_COLORS.body).text(cleanPara, MARGIN_X, doc.y, {
        width: CONTENT_WIDTH,
        lineGap: 2.2,
      });
      doc.y += 5;
    }

    if (model.fiscalNotice.newsNote) {
      drawKeyValueRow(doc, 'Note du notaire', model.fiscalNotice.newsNote, true);
    }
    if (model.fiscalNotice.officialLinks.length > 0) {
      drawKeyValueRow(doc, 'Sources officielles', model.fiscalNotice.officialLinks.join(' · '));
    }
  }

  // Pied de page sur chaque page
  const pageRange = doc.bufferedPageRange();
  const totalPages = pageRange.count;
  for (let p = 0; p < totalPages; p += 1) {
    doc.switchToPage(p);
    const prevBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const footerY = PAGE_HEIGHT - 32;
    doc
      .moveTo(MARGIN_X, footerY - 6)
      .lineTo(MARGIN_X + CONTENT_WIDTH, footerY - 6)
      .lineWidth(0.5)
      .strokeColor(PDF_COLORS.borderLight)
      .stroke();
    doc
      .font(FONT_REGULAR)
      .fontSize(7.5)
      .fillColor(PDF_COLORS.muted)
      .text(
        sanitizePdfText('FinDash — Livret Conjoint & Transmission (document confidentiel local)'),
        MARGIN_X,
        footerY,
        { width: CONTENT_WIDTH - 90, lineBreak: false }
      );
    doc
      .font(FONT_MONO)
      .fontSize(7.5)
      .fillColor(PDF_COLORS.ink)
      .text(`Page ${p + 1} / ${totalPages}`, MARGIN_X + CONTENT_WIDTH - 85, footerY, {
        width: 85,
        align: 'right',
        lineBreak: false,
      });
    doc.page.margins.bottom = prevBottom;
  }

  return new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}
