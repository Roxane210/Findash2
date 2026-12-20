import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  AlertTriangle,
  CheckCircle2,
  HandCoins,
  Building2,
  ArrowRight,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
import {
  apiFetch,
  fetchMultipleSheetsData,
  parseNumericString,
  parseFinancialDate,
} from '../services/googleSheets';
import {
  fetchMarketSummary,
  fetchUpcomingDividends,
  getCachedMarketSummary,
} from '../services/marketApi';
import { consolidatePatrimoinePortfolio } from '../services/patrimoineConsolidationEngine';
import { normalizeTickerRoot, PEA_PS_RATE, PFU_FLAT_TAX_RATE } from '../services/financeAnalytics';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import {
  buildFrontendPriceSnapshot,
  usePortfolioTotals,
} from '../context/PortfolioTotalsContext';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';

interface CashflowScheduleEvent {
  id: string;
  isoDate: string;
  dateFormatted: string;
  timestamp: number;
  monthKey: string; // YYYY-MM
  kind: 'Dividende' | 'Crowdfunding';
  title: string;
  envelope: string;
  grossAmountEur: number;
  netAmountEur: number;
  capitalEur?: number;
  interestEur?: number;
  ratePct?: number;
  status: 'À venir' | 'Estimé' | 'En retard';
  daysOverdue?: number;
}

export default function Echeancier() {
  const { isPrivate, taxMode } = usePrivacy();
  const { syncVersion, dataSourceMode, peaCashPockets } = usePortfolioTotals();
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<CashflowScheduleEvent[]>([]);
  const [filter, setFilter] = useState<'ALL' | 'OVERDUE' | 'DIVIDENDS' | 'CROWDFUNDING'>('ALL');

  useEffect(() => {
    let mounted = true;
    const loadSchedule = async () => {
      if (events.length === 0) setLoading(true);
      try {
        const ledgerToday = new Date();
        ledgerToday.setHours(0, 0, 0, 0);
        const ledgerHorizonEnd = new Date(ledgerToday);
        ledgerHorizonEnd.setMonth(ledgerHorizonEnd.getMonth() + 12);
        const ledgerOneYearAgo = new Date(ledgerToday);
        ledgerOneYearAgo.setFullYear(ledgerOneYearAgo.getFullYear() - 1);

        const [ledgerJson, upcomingDivsCatalog] = await Promise.all([
          apiFetch('/api/ledger/summary', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null) as Promise<{
            success?: boolean;
            dataSourceMode?: string;
            ledger?: {
              accounts?: Array<{
                id: string;
                name: string;
                type: string;
                scope: string;
                status: 'active' | 'closed';
              }>;
              transactions?: Array<{
                id: string;
                accountId: string;
                universe: string;
                date: string;
                opType: string;
                ticker?: string;
                name?: string;
                totalAmount?: number;
                currency?: string;
              }>;
              crowdfundingProjects?: Array<{
                id: string;
                accountId: string;
                name: string;
                platform: string;
                initialAmount: number;
                annualRate: number;
                endDate: string;
                realizedInterest: number;
                expectedInterest: number;
                remainingCapital: number;
                status: 'ACTIVE' | 'REPAID';
              }>;
            };
            marketData?: { fxRates?: Record<string, number> };
            summary?: {
              accountsById?: Record<
                string,
                {
                  positions?: Array<{
                    ticker: string;
                    name: string;
                    qty: number;
                  }>;
                }
              >;
            };
          } | null>,
          fetchUpcomingDividends().catch(() => []),
        ]);

        // Chemin prioritaire : Source de Vérité Locale (findash-ledger.json)
        if (
          ledgerJson?.success &&
          ledgerJson.dataSourceMode === 'local_master' &&
          Array.isArray(ledgerJson.ledger?.accounts) &&
          ledgerJson.ledger.accounts.length > 0
        ) {
          const list: CashflowScheduleEvent[] = [];
          const activeHouseholdStockAccounts = ledgerJson.ledger.accounts.filter(
            (a) => a.status === 'active' && a.scope === 'household' && a.type === 'STOCK_PORTFOLIO'
          );
          const stockAccountById = new Map(activeHouseholdStockAccounts.map((a) => [a.id, a]));
          const fxRates = ledgerJson.marketData?.fxRates ?? { EUR: 1, USD: 1.08 };

          // 1. Crowdfunding depuis le Ledger local (prorogations & clôtures manuelles prises en compte)
          for (const p of ledgerJson.ledger.crowdfundingProjects ?? []) {
            if (p.status === 'REPAID' || Number(p.remainingCapital ?? 0) <= 0 || !p.endDate) {
              continue;
            }
            const dEnd = parseFinancialDate(p.endDate);
            if (dEnd.year < 2019) continue;

            const isOverdue = dEnd.timestamp < ledgerToday.getTime();
            const daysOverdue = isOverdue
              ? Math.max(1, Math.floor((ledgerToday.getTime() - dEnd.timestamp) / (1000 * 3600 * 24)))
              : 0;
            const remainingCap = Number(p.remainingCapital);
            const pendingInterest = Math.max(
              0,
              Number(p.expectedInterest ?? 0) - Number(p.realizedInterest ?? 0)
            );
            const grossTotal = remainingCap + pendingInterest;
            const netTotal = remainingCap + pendingInterest * (1 - PFU_FLAT_TAX_RATE);

            list.push({
              id: `cf-sched-${p.id}`,
              isoDate: dEnd.isoDate,
              dateFormatted: dEnd.formatted,
              timestamp: dEnd.timestamp,
              monthKey: `${dEnd.year}-${String(dEnd.month).padStart(2, '0')}`,
              kind: 'Crowdfunding',
              title: p.name,
              envelope: p.platform || 'Crowdfunding',
              grossAmountEur: grossTotal,
              netAmountEur: netTotal,
              capitalEur: remainingCap,
              interestEur: pendingInterest,
              ratePct: Number(p.annualRate ?? 0),
              status: isOverdue ? 'En retard' : 'À venir',
              daysOverdue: isOverdue ? daysOverdue : undefined,
            });
          }

          // 2. Positions actions foyer actives
          const heldByRoot = new Map<
            string,
            Array<{ name: string; shares: number; envelope: string; isPea: boolean }>
          >();
          const registerHolding = (
            rawTicker: string,
            rawName: string,
            shares: number,
            envelope: string,
            isPea: boolean
          ) => {
            if (shares <= 0.0001) return;
            const root = normalizeTickerRoot(rawTicker);
            if (!root) return;
            const arr = heldByRoot.get(root) || [];
            arr.push({ name: rawName || root, shares, envelope, isPea });
            heldByRoot.set(root, arr);
          };

          for (const acc of activeHouseholdStockAccounts) {
            const isPea =
              acc.id.includes('pea') || acc.name.toLowerCase().includes('pea');
            const positions = ledgerJson.summary?.accountsById?.[acc.id]?.positions ?? [];
            for (const pos of positions) {
              registerHolding(pos.ticker, pos.name, pos.qty, acc.name, isPea);
            }
          }

          const addedDivKeys = new Set<string>();
          upcomingDivsCatalog.forEach((div, idx) => {
            const root = normalizeTickerRoot(div.ticker);
            const holders = heldByRoot.get(root);
            if (!holders || holders.length === 0) return;

            let payParsed = parseFinancialDate(div.payDate || div.exDate);
            while (payParsed.timestamp < ledgerToday.getTime()) {
              const nextDate = new Date(payParsed.timestamp);
              if (div.frequency === 'Trimestriel') nextDate.setMonth(nextDate.getMonth() + 3);
              else if (div.frequency === 'Semestriel') nextDate.setMonth(nextDate.getMonth() + 6);
              else nextDate.setFullYear(nextDate.getFullYear() + 1);
              payParsed = parseFinancialDate(nextDate);
            }
            if (payParsed.timestamp > ledgerHorizonEnd.getTime()) return;

            holders.forEach((h) => {
              const gross = h.shares * div.amountEur;
              if (gross < 1) return;
              const net = gross * (1 - (h.isPea ? PEA_PS_RATE : PFU_FLAT_TAX_RATE));
              const key = `${root}-${h.envelope}-${payParsed.year}-${payParsed.month}`;
              if (addedDivKeys.has(key)) return;
              addedDivKeys.add(key);

              list.push({
                id: `div-cat-${idx}-${h.envelope}`,
                isoDate: payParsed.isoDate,
                dateFormatted: payParsed.formatted,
                timestamp: payParsed.timestamp,
                monthKey: `${payParsed.year}-${String(payParsed.month).padStart(2, '0')}`,
                kind: 'Dividende',
                title: `${div.name} (${div.amountEur.toFixed(2)} € / action)`,
                envelope: h.envelope,
                grossAmountEur: gross,
                netAmountEur: net,
                status: div.status === 'Confirmé' ? 'À venir' : 'Estimé',
              });
            });
          });

          for (const tx of ledgerJson.ledger.transactions ?? []) {
            if (
              tx.universe !== 'BOURSE' ||
              (tx.opType !== 'DIVIDENDE' && tx.opType !== 'ROMPUS')
            ) {
              continue;
            }
            const acc = stockAccountById.get(tx.accountId);
            if (!acc) continue;
            const rawAmount = Number(tx.totalAmount ?? 0);
            if (rawAmount <= 0) continue;
            const ccy = String(tx.currency || 'EUR').trim().toUpperCase();
            const rate = ccy === 'EUR' ? 1 : fxRates[ccy] || 1.086;
            const amountEur = ccy === 'EUR' ? rawAmount : rawAmount / rate;
            if (amountEur < 1) continue;

            const dOrig = parseFinancialDate(tx.date);
            if (dOrig.timestamp < ledgerOneYearAgo.getTime() || dOrig.timestamp > ledgerToday.getTime()) {
              continue;
            }
            const root = normalizeTickerRoot(tx.ticker || '');
            if (root && heldByRoot.size > 0 && !heldByRoot.has(root)) continue;

            const nextYearDate = new Date(
              Date.UTC(dOrig.year + 1, dOrig.month - 1, Math.min(28, dOrig.day))
            );
            if (
              nextYearDate.getTime() < ledgerToday.getTime() ||
              nextYearDate.getTime() > ledgerHorizonEnd.getTime()
            ) {
              continue;
            }
            const projParsed = parseFinancialDate(nextYearDate);
            const dedupKey = `${root || tx.name || tx.ticker}-${acc.name}-${projParsed.year}-${projParsed.month}`;
            if (addedDivKeys.has(dedupKey)) continue;
            addedDivKeys.add(dedupKey);

            const isPea =
              acc.id.includes('pea') || acc.name.toLowerCase().includes('pea');
            list.push({
              id: `div-proj-${tx.id}`,
              isoDate: projParsed.isoDate,
              dateFormatted: projParsed.formatted,
              timestamp: projParsed.timestamp,
              monthKey: `${projParsed.year}-${String(projParsed.month).padStart(2, '0')}`,
              kind: 'Dividende',
              title: `${tx.name || tx.ticker || root} (projection N+1)`,
              envelope: acc.name,
              grossAmountEur: amountEur,
              netAmountEur: amountEur * (1 - (isPea ? PEA_PS_RATE : PFU_FLAT_TAX_RATE)),
              status: 'Estimé',
            });
          }

          list.sort((a, b) => a.timestamp - b.timestamp);
          if (mounted) setEvents(list);
          return;
        }

        // Repli Google Sheets hérité uniquement si local_master non actif
        const [sheets, marketSum] = await Promise.all([
          fetchMultipleSheetsData(
            [
              'Crowdfunding',
              'Actions PEA',
              'Actions_CTO_PEA_PME',
              'Revolut_action_data',
              'PEA_France',
              'Travail_PEA',
              'Travail_CTO_PEAPME',
              'Cotations_GF',
            ],
            false
          ),
          fetchMarketSummary().catch(() => getCachedMarketSummary()),
        ]);

        const cfRows = sheets['Crowdfunding'] || [];
        const peaTxRows = sheets['Actions PEA'] || [];
        const ctoTxRows = sheets['Actions_CTO_PEA_PME'] || [];
        const revRows = sheets['Revolut_action_data'] || [];
        const peaFranceRows = sheets['PEA_France'] || [];
        const peaRows = sheets['Travail_PEA'] || [];
        const ctoPmeRows = sheets['Travail_CTO_PEAPME'] || [];

        const effectiveMode =
          dataSourceMode === 'legacy_travail' &&
          peaRows.length === 0 &&
          ctoPmeRows.length === 0 &&
          (peaTxRows.length > 0 || ctoTxRows.length > 0)
            ? 'journal_first'
            : dataSourceMode;

        const consolidated = consolidatePatrimoinePortfolio({
          dataSourceMode: effectiveMode,
          peaCashPockets,
          priceSnapshot: buildFrontendPriceSnapshot(marketSum, {}),
          sheets: {
            actionsPeaRows: peaTxRows,
            actionsCtoPmeRows: ctoTxRows,
            revolutRows: revRows,
            peaFranceRows,
            travailPeaRows: peaRows,
            travailCtoPmeRows: ctoPmeRows,
          },
        });

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const horizonEnd = new Date(today);
        horizonEnd.setMonth(horizonEnd.getMonth() + 12);

        const list: CashflowScheduleEvent[] = [];

        // 1. Crowdfunding maturities & Overdue Radar
        cfRows.forEach((r: any, idx: number) => {
          const nom = String(
            r['Nom opération crowdfunding immobilier'] ?? r['Opération'] ?? r['Projet'] ?? r['Nom'] ?? ''
          ).trim();
          if (!nom || nom.toLowerCase().includes('total')) return;

          const statut = String(r['Statut'] || r['État'] || '').toLowerCase();
          const hasRemCol =
            r['Valeur encore investie'] !== undefined &&
            r['Valeur encore investie'] !== null &&
            String(r['Valeur encore investie']).trim() !== '';
          const valEncore = Number(
            parseNumericString(r['Valeur encore investie'] ?? r['En cours'] ?? r['Montant investi']) || 0
          );
          const gainsReels = Number(parseNumericString(r['Gains réels'] ?? 0) || 0);
          const gainsEst = Number(parseNumericString(r['Gains estimés'] ?? 0) || 0);
          const taux = Number(parseNumericString(r['Rendement annuel'] ?? r['Taux'] ?? 0) || 0);
          const plateforme = String(r['Compte'] ?? r['Plateforme'] ?? 'Crowdfunding').trim();
          const rawEnd = r['Date de fin'] ?? r['Échéance'] ?? r['Fin'] ?? '';

          const isCompleted =
            statut.includes('rembours') ||
            statut.includes('termin') ||
            statut.includes('clos') ||
            statut.includes('soldé') ||
            (hasRemCol && valEncore <= 0 && gainsReels > 0);

          if (isCompleted || valEncore <= 0 || !rawEnd) return;

          const dEnd = parseFinancialDate(rawEnd);
          if (dEnd.year < 2019) return;

          const isOverdue = dEnd.timestamp < today.getTime();
          const daysOverdue = isOverdue
            ? Math.max(1, Math.floor((today.getTime() - dEnd.timestamp) / (1000 * 3600 * 24)))
            : 0;

          const grossTotal = valEncore + Math.max(0, gainsEst);
          const netTotal = valEncore + Math.max(0, gainsEst) * (1 - PFU_FLAT_TAX_RATE);
          const monthKey = `${dEnd.year}-${String(dEnd.month).padStart(2, '0')}`;

          list.push({
            id: `cf-sched-${idx}`,
            isoDate: dEnd.isoDate,
            dateFormatted: dEnd.formatted,
            timestamp: dEnd.timestamp,
            monthKey,
            kind: 'Crowdfunding',
            title: nom,
            envelope: plateforme,
            grossAmountEur: grossTotal,
            netAmountEur: netTotal,
            capitalEur: valEncore,
            interestEur: Math.max(0, gainsEst),
            ratePct: taux,
            status: isOverdue ? 'En retard' : 'À venir',
            daysOverdue: isOverdue ? daysOverdue : undefined,
          });
        });

        // 2. Active Share Counts by Ticker Root + Envelope
        const heldByRoot = new Map<
          string,
          Array<{ name: string; shares: number; envelope: string; isPea: boolean }>
        >();

        const registerHolding = (rawTicker: string, rawName: string, shares: number, envelope: string, isPea: boolean) => {
          if (shares <= 0.0001) return;
          const root = normalizeTickerRoot(rawTicker);
          if (!root) return;
          const arr = heldByRoot.get(root) || [];
          arr.push({ name: rawName || root, shares, envelope, isPea });
          heldByRoot.set(root, arr);
        };

        consolidated.details.peaPositions.forEach((pos) => {
          registerHolding(pos.ticker, pos.name, pos.shares, 'PEA Principal', true);
        });
        consolidated.details.ctoPositions.forEach((pos) => {
          registerHolding(pos.ticker, pos.name, pos.shares, 'CTO', false);
        });
        consolidated.details.peaPmePositions.forEach((pos) => {
          registerHolding(pos.ticker, pos.name, pos.shares, 'PEA-PME', true);
        });
        consolidated.details.revolut.activePositions.forEach((pos) => {
          registerHolding(pos.ticker, pos.name, pos.shares, 'Revolut', false);
        });
        consolidated.details.peaFrance.positions.forEach((pos) => {
          registerHolding(pos.ticker, pos.name, pos.shares, 'PEA France', true);
        });

        // Project 12-month forward dividends from historical dividend rows + upcoming catalog
        const addedDivKeys = new Set<string>();

        // 2a. Match confirmed/estimated upcoming dividends catalog against held shares
        upcomingDivsCatalog.forEach((div, idx) => {
          const root = normalizeTickerRoot(div.ticker);
          const holders = heldByRoot.get(root);
          if (!holders || holders.length === 0) return;

          let payParsed = parseFinancialDate(div.payDate || div.exDate);
          // Roll forward to next occurrence if date already passed
          while (payParsed.timestamp < today.getTime()) {
            const nextDate = new Date(payParsed.timestamp);
            if (div.frequency === 'Trimestriel') nextDate.setMonth(nextDate.getMonth() + 3);
            else if (div.frequency === 'Semestriel') nextDate.setMonth(nextDate.getMonth() + 6);
            else nextDate.setFullYear(nextDate.getFullYear() + 1);
            payParsed = parseFinancialDate(nextDate);
          }

          if (payParsed.timestamp > horizonEnd.getTime()) return;

          holders.forEach((h) => {
            const gross = h.shares * div.amountEur;
            if (gross < 1) return;
            const net = gross * (1 - (h.isPea ? PEA_PS_RATE : PFU_FLAT_TAX_RATE));
            const key = `${root}-${h.envelope}-${payParsed.year}-${payParsed.month}`;
            if (addedDivKeys.has(key)) return;
            addedDivKeys.add(key);

            list.push({
              id: `div-cat-${idx}-${h.envelope}`,
              isoDate: payParsed.isoDate,
              dateFormatted: payParsed.formatted,
              timestamp: payParsed.timestamp,
              monthKey: `${payParsed.year}-${String(payParsed.month).padStart(2, '0')}`,
              kind: 'Dividende',
              title: `${div.name} (${div.amountEur.toFixed(2)} € / action)`,
              envelope: h.envelope,
              grossAmountEur: gross,
              netAmountEur: net,
              status: div.status === 'Confirmé' ? 'À venir' : 'Estimé',
            });
          });
        });

        // 2b. Project annual/quarterly recurring dividends from last 12 months of actual dividend receipts
        const oneYearAgo = new Date(today);
        oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

        const projectHistoricalDiv = (
          rawTicker: string,
          rawName: string,
          rawDate: any,
          amountEur: number,
          envelope: string,
          isPea: boolean,
          idxKey: string
        ) => {
          if (amountEur < 1) return;
          const dOrig = parseFinancialDate(rawDate);
          if (dOrig.timestamp < oneYearAgo.getTime() || dOrig.timestamp > today.getTime()) return;

          const root = normalizeTickerRoot(rawTicker);
          // Only project if position is still held (or ticker unknown in dividend line)
          if (root && heldByRoot.size > 0 && !heldByRoot.has(root)) return;

          const nextYearDate = new Date(Date.UTC(dOrig.year + 1, dOrig.month - 1, Math.min(28, dOrig.day)));
          if (nextYearDate.getTime() < today.getTime() || nextYearDate.getTime() > horizonEnd.getTime()) return;

          const projParsed = parseFinancialDate(nextYearDate);
          const dedupKey = `${root || rawName}-${envelope}-${projParsed.year}-${projParsed.month}`;
          if (addedDivKeys.has(dedupKey)) return;
          addedDivKeys.add(dedupKey);

          list.push({
            id: `div-proj-${idxKey}`,
            isoDate: projParsed.isoDate,
            dateFormatted: projParsed.formatted,
            timestamp: projParsed.timestamp,
            monthKey: `${projParsed.year}-${String(projParsed.month).padStart(2, '0')}`,
            kind: 'Dividende',
            title: `${rawName || root} (projection N+1)`,
            envelope,
            grossAmountEur: amountEur,
            netAmountEur: amountEur * (1 - (isPea ? PEA_PS_RATE : PFU_FLAT_TAX_RATE)),
            status: 'Estimé',
          });
        };

        consolidated.details.actionsPeaJournal.operations.forEach((op, idx) => {
          if (op.kind !== 'DIVIDENDE' || op.ignored || op.amountEur <= 0) return;
          projectHistoricalDiv(
            op.ticker,
            op.name || op.ticker || 'Dividende PEA',
            op.isoDate || op.dateFormatted,
            op.amountEur,
            'PEA Principal',
            true,
            `pea-${idx}`
          );
        });

        consolidated.details.actionsCtoPmeJournal.operations.forEach((op, idx) => {
          if (op.kind !== 'DIVIDENDE' || op.ignored || op.amountEur <= 0) return;
          const isPme = op.envelope === 'PEA_PME';
          projectHistoricalDiv(
            op.ticker,
            op.name || op.ticker || 'Dividende',
            op.isoDate || op.dateFormatted,
            op.amountEur,
            isPme ? 'PEA-PME' : 'CTO',
            isPme,
            `cto-${idx}`
          );
        });

        consolidated.details.revolut.transactionsChronological.forEach((tx, idx) => {
          if (tx.opKind !== 'DIVIDEND' || tx.amountEur <= 0 || !tx.ticker) return;
          projectHistoricalDiv(
            tx.ticker,
            tx.sheetStockName || tx.ticker,
            tx.isoDate || tx.rawDate,
            tx.amountEur,
            'Revolut',
            false,
            `rev-${idx}`
          );
        });

        consolidated.details.peaFrance.transactions.forEach((tx, idx) => {
          if (tx.type !== 'Dividende' || tx.totalAmount <= 0) return;
          projectHistoricalDiv(
            tx.ticker,
            tx.name || tx.ticker,
            tx.isoDate || tx.dateFormatted,
            tx.totalAmount,
            'PEA France',
            true,
            `peaf-${idx}`
          );
        });

        list.sort((a, b) => a.timestamp - b.timestamp);
        if (mounted) setEvents(list);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    loadSchedule();
    const onLedgerUpdated = () => {
      void loadSchedule();
    };
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    return () => {
      mounted = false;
      window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
    };
  }, [syncVersion, dataSourceMode]);

  const {
    overdueProjects,
    overdueCapitalTotal,
    next12mDividends,
    next12mCrowdfunding,
    monthlyChartData,
    filteredEvents,
  } = useMemo(() => {
    const overdue = events.filter((e) => e.status === 'En retard');
    const overdueCap = overdue.reduce((s, e) => s + (e.capitalEur || e.grossAmountEur), 0);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let divSum = 0;
    let cfSum = 0;

    // Build 12 rolling months
    const monthBuckets = new Map<
      string,
      { label: string; dividendes: number; crowdfunding: number }
    >();
    const monthFormatter = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' });

    for (let i = 0; i < 12; i++) {
      const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthBuckets.set(key, {
        label: monthFormatter.format(d),
        dividendes: 0,
        crowdfunding: 0,
      });
    }

    events.forEach((ev) => {
      if (ev.status === 'En retard') return;
      const amt = taxMode === 'net' ? ev.netAmountEur : ev.grossAmountEur;
      if (ev.kind === 'Dividende') divSum += amt;
      else cfSum += amt;

      const bucket = monthBuckets.get(ev.monthKey);
      if (bucket) {
        if (ev.kind === 'Dividende') bucket.dividendes += Math.round(amt);
        else bucket.crowdfunding += Math.round(amt);
      }
    });

    const filtered = events.filter((ev) => {
      if (filter === 'OVERDUE') return ev.status === 'En retard';
      if (filter === 'DIVIDENDS') return ev.kind === 'Dividende';
      if (filter === 'CROWDFUNDING') return ev.kind === 'Crowdfunding';
      return true;
    });

    return {
      overdueProjects: overdue,
      overdueCapitalTotal: overdueCap,
      next12mDividends: divSum,
      next12mCrowdfunding: cfSum,
      monthlyChartData: Array.from(monthBuckets.values()),
      filteredEvents: filtered,
    };
  }, [events, taxMode, filter]);

  if (loading && events.length === 0) {
    return <DashboardPageSkeleton rows={6} />;
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100 flex items-center gap-2.5">
            <CalendarClock className="w-6 h-6 text-emerald-400 shrink-0" />
            <span>Échéancier des Flux & Radar des Retards</span>
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Calendrier unifié sur 12 mois glissants (dividendes boursiers & remboursements Crowdfunding) en vision {taxMode === 'net' ? 'nette de fiscalité' : 'brute'}
          </p>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
            <HandCoins className="w-3.5 h-3.5 text-emerald-400" />
            <span>Dividendes Estimés (12 mois)</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
            {formatEURGlobal(next12mDividends)}
          </div>
          <div className="text-xs text-zinc-500">
            Soit {formatEURGlobal(next12mDividends / 12)} / mois en moyenne
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-indigo-400" />
            <span>Échéances Crowdfunding à venir</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
            {formatEURGlobal(next12mCrowdfunding)}
          </div>
          <div className="text-xs text-zinc-500">
            Capital + intérêts attendus hors retards
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
            {overdueProjects.length > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>Radar des Retards Crowdfunding</span>
          </div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums ${
              overdueProjects.length > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {overdueProjects.length === 0
              ? '0 retard'
              : `${overdueProjects.length} projet${overdueProjects.length > 1 ? 's' : ''} (${formatEURGlobal(overdueCapitalTotal, { decimals: 0 })})`}
          </div>
          <div className="text-xs text-zinc-500">
            Date de fin contractuelle dépassée et non soldée
          </div>
        </div>
      </div>

      {/* Overdue Alert Panel */}
      {overdueProjects.length > 0 && (
        <div className="bg-rose-950/20 border border-rose-500/30 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-300">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                Alerte automatique : {overdueProjects.length} opération{overdueProjects.length > 1 ? 's' : ''} Crowdfunding en dépassement d'échéance
              </span>
            </div>
            <Link
              to="/crowdfunding"
              className="inline-flex items-center gap-1 text-xs font-medium text-rose-300 hover:text-white transition-colors"
            >
              <span>Ouvrir le portefeuille Crowdfunding</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-rose-500/15">
            {overdueProjects.map((proj) => (
              <div
                key={proj.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-medium text-zinc-100">{proj.title}</span>
                  <span className="text-zinc-400">
                    {' '}
                    · {proj.envelope} · Échéance initiale :{' '}
                    <span className="font-mono">{proj.dateFormatted}</span>
                  </span>
                </div>
                <div className="flex items-center gap-4 font-mono tabular-nums shrink-0">
                  <span className="text-rose-400 font-semibold">
                    Retard J+{proj.daysOverdue}
                  </span>
                  <span className="text-zinc-100 font-medium">
                    Capital : {formatEURGlobal(proj.capitalEur || proj.grossAmountEur)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 12-Month Rolling Stacked Bar Chart */}
      <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-zinc-100">
            Projection Mensuelle des Flux Entrants (12 mois)
          </h2>
          <div className="flex items-center gap-4 text-xs text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
              Dividendes Actions
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500 inline-block" />
              Remboursements Crowdfunding
            </span>
          </div>
        </div>

        <div className="h-64 w-full min-w-0">
          <ChartContainer>
            <BarChart data={monthlyChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
              <XAxis
                dataKey="label"
                stroke="#71717a"
                fontSize={11}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                stroke="#71717a"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => (isPrivate ? '•••' : `${Math.round(v / 1000)}k€`)}
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                contentStyle={{
                  backgroundColor: '#18181b',
                  borderColor: '#27272a',
                  borderRadius: '12px',
                  fontSize: '12px',
                }}
                formatter={(value: any, name: string) => [
                  formatEURGlobal(Number(value || 0)),
                  name === 'dividendes' ? 'Dividendes' : 'Crowdfunding',
                ]}
              />
              <Bar dataKey="dividendes" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} />
              <Bar dataKey="crowdfunding" stackId="a" fill="#6366f1" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartContainer>
        </div>
      </div>

      {/* Chronological Agenda Table */}
      <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-zinc-100">
            Agenda Détaillé des Échéances ({filteredEvents.length})
          </h2>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-950 border border-zinc-800">
            {(
              [
                { id: 'ALL', label: 'Tous les flux' },
                { id: 'OVERDUE', label: `En retard (${overdueProjects.length})` },
                { id: 'DIVIDENDS', label: 'Dividendes' },
                { id: 'CROWDFUNDING', label: 'Crowdfunding' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-[11px] font-medium text-zinc-400 border-b border-zinc-800/80 bg-zinc-950/40">
              <tr>
                <th className="py-3 px-5">Date prévue</th>
                <th className="py-3 px-4">Catégorie</th>
                <th className="py-3 px-4">Opération / Valeur</th>
                <th className="py-3 px-4">Enveloppe</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-5 text-right">
                  Montant ({taxMode === 'net' ? 'Net fiscal' : 'Brut'})
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-xs text-zinc-500">
                    Aucune échéance dans cette catégorie.
                  </td>
                </tr>
              ) : (
                filteredEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-zinc-800/30 transition-colors">
                    <td className="py-3.5 px-5 font-mono tabular-nums text-xs text-zinc-200 whitespace-nowrap">
                      {ev.dateFormatted}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-zinc-300 whitespace-nowrap">
                      {ev.kind}
                    </td>
                    <td className="py-3.5 px-4 font-medium text-zinc-100">{ev.title}</td>
                    <td className="py-3.5 px-4 text-xs text-zinc-400 whitespace-nowrap">
                      {ev.envelope}
                    </td>
                    <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                      {ev.status === 'En retard' ? (
                        <span className="text-rose-400 font-semibold font-mono tabular-nums">
                          En retard (J+{ev.daysOverdue})
                        </span>
                      ) : ev.status === 'À venir' ? (
                        <span className="text-emerald-400">Confirmé / Contractuel</span>
                      ) : (
                        <span className="text-zinc-400">Estimé</span>
                      )}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono tabular-nums font-semibold text-zinc-100 whitespace-nowrap">
                      {formatEURGlobal(taxMode === 'net' ? ev.netAmountEur : ev.grossAmountEur)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
