import React, { Suspense, lazy, useEffect, useId, useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  fetchMultipleSheetsData,
  fetchSheetData,
  parseNumericString,
  apiFetch,
} from '../services/googleSheets';
import type { SheetRow } from '../services/financialParsers';
import {
  computeHistoryContributionsSeries,
  extractEquityContributionCashflows,
  type ContributionCashflow,
} from '../services/historyContributions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
import {
  Loader2,
  TrendingUp,
  TrendingDown,
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles,
  RefreshCw,
  Download,
  Search,
  CheckCircle2,
  Clock,
  Activity,
  Award,
  ShieldCheck,
  ChevronRight,
  SlidersHorizontal,
  ChevronUp,
  ChevronDown,
  Scale,
  Save,
  Database,
  PiggyBank,
} from 'lucide-react';
import BenchmarkComparisonCard from '../components/BenchmarkComparisonCard';
import { MonthlyReturnsHeatmapCard } from '../components/charts/PrivateBankVisuals';
import {
  computeMonthlyHeatmapFromLedger,
  computeMonthlyHeatmapFromSeries,
  type AnalyticsLedgerInput,
} from '../services/analyticsMetrics';
const WealthGrowthProjectionModal = React.lazy(
  () => import('../components/WealthGrowthProjectionModal')
);
import { SnapshotPatrimoineModal } from '../components/SnapshotPatrimoineModal';
import { DashboardPageSkeleton, SkeletonBlock } from '../components/ui/Skeleton';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import { useUiPreferences } from '../context/UiPreferencesContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import {
  mapHistoryBucket,
  normalizeHistoryComparisonRows,
} from '../services/patrimoineConsolidationEngine';

const ContributionsVsPerformanceChart = lazy(
  () => import('../components/ContributionsVsPerformanceChart')
);

interface HistoryPoint {
  rawDate: string;
  timestamp: number;
  dateFormatted: string;
  dateShort: string;
  timeFormatted: string;
  value: number;
  deltaPrevEur: number;
  deltaPrevPct: number;
  deltaTotalEur: number;
  deltaTotalPct: number;
}

function parseDateString(dateStr: string): { timestamp: number; dateFormatted: string; dateShort: string; timeFormatted: string } {
  // Format typically: "07/05/2026 22:55:05" or "07/05/2026"
  const parts = dateStr.trim().split(' ');
  const dateParts = parts[0].split(/[\/\-]/);
  const day = parseInt(dateParts[0], 10) || 1;
  const month = parseInt(dateParts[1], 10) - 1 || 0;
  const year = parseInt(dateParts[2], 10) || new Date().getFullYear();

  let hours = 12;
  let minutes = 0;
  let seconds = 0;
  if (parts[1]) {
    const timeParts = parts[1].split(':');
    hours = parseInt(timeParts[0], 10) || 0;
    minutes = parseInt(timeParts[1], 10) || 0;
    seconds = parseInt(timeParts[2], 10) || 0;
  }

  const d = new Date(year, month, day, hours, minutes, seconds);
  const timestamp = isNaN(d.getTime()) ? Date.now() : d.getTime();

  const dateFormatted = new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);

  const dateShort = new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
  }).format(d);

  const timeFormatted = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

  return { timestamp, dateFormatted, dateShort, timeFormatted };
}

function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean }): string {
  return formatEURGlobal(val, { ...options, decimals: options?.compact ? 1 : 0 });
}

interface ArchiveAssetRow {
  dateRaw: string;
  timestamp: number;
  dateLabel: string;
  nom: string;
  type: string;
  isBlocked: boolean;
  valeur: number;
}

interface HistoryLedgerSummaryPayload {
  success: boolean;
  dataSourceMode: 'sheets' | 'local_master';
  marketData?: { fxRates?: Record<string, number> };
  ledger: {
    accounts: Array<{
      id: string;
      name: string;
      scope: 'household' | 'family_children';
      type: AnalyticsLedgerInput['ledger']['accounts'][number]['type'];
      locked: boolean;
      currency: string;
      status: 'active' | 'closed';
    }>;
    transactions: Array<{
      id: string;
      accountId: string;
      universe: 'BOURSE' | 'CRYPTO' | 'CROWD' | 'CASH';
      date: string;
      opType: string;
      ticker?: string;
      name?: string;
      qty?: number;
      price?: number;
      fee?: number;
      totalAmount?: number;
      currency: string;
      fxRate?: number;
      interestReceived?: number;
    }>;
    crowdfundingProjects?: AnalyticsLedgerInput['ledger']['crowdfundingProjects'];
    monthlySnapshots: Array<{
      id: string;
      date: string;
      timestampStr?: string;
      netWorthEur: number;
      lines: Array<{
        name: string;
        valueEur: number;
        isBlocked: boolean;
        type: string;
        accountId?: string;
      }>;
    }>;
  };
  summary: {
    household: {
      totalValueEur: number;
    };
  };
}

function formatIsoDateToFrTimestamp(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]} 23:59:00`;
}

export default function History() {
  const navigate = useNavigate();
  const { isPrivate } = usePrivacy();
  const { overviewTotal, patrimoineSnapshotItems, syncVersion } = usePortfolioTotals();
  const [rawData, setRawData] = useState<any[]>([]);
  const [archiveRaw, setArchiveRaw] = useState<any[]>([]);
  const [localLedgerPayload, setLocalLedgerPayload] = useState<HistoryLedgerSummaryPayload | null>(
    null
  );
  const [freezingSnapshot, setFreezingSnapshot] = useState(false);
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & display options
  const [historyViewMode, setHistoryViewMode] = useState<'patrimoine' | 'contributions' | 'benchmark' | 'archives'>('patrimoine');
  const [historyChartBreakdown, setHistoryChartBreakdown] = useState<'curve' | 'type' | 'liquidity'>('curve');
  const [journalSheets, setJournalSheets] = useState<Record<string, SheetRow[]>>({});
  const [loadingJournals, setLoadingJournals] = useState(false);
  const [journalsSyncVersion, setJournalsSyncVersion] = useState<number | null>(null);
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [timeRange, setTimeRange] = useState<'1W' | '1M' | '3M' | 'ALL'>('ALL');
  const [curveType, setCurveType] = useState<'monotone' | 'linear'>('monotone');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [showReferenceLines, setShowReferenceLines] = useState(true);
  const [isForecastOpen, setIsForecastOpen] = useState(false);
  const [isSnapshotOpen, setIsSnapshotOpen] = useState(false);
  const [selectedArchiveDate, setSelectedArchiveDate] = useState<string>('');
  const [compareDateA, setCompareDateA] = useState<string>('');
  const [compareDateB, setCompareDateB] = useState<string>('');
  const [archiveSearch, setArchiveSearch] = useState<string>('');
  const { resolvedTheme } = useUiPreferences();
  const isLight = resolvedTheme === 'light';
  const journalCaptionId = useId();
  const archiveCaptionId = useId();
  const comparatorCaptionId = useId();
  const archiveSelectId = useId();
  const archiveSearchId = useId();
  const journalSearchId = useId();
  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    setJournalsSyncVersion(null);
    try {
      let localPayload: HistoryLedgerSummaryPayload | null = null;
      try {
        const res = await apiFetch('/api/ledger/summary');
        if (res.ok) {
          const json = (await res.json()) as HistoryLedgerSummaryPayload;
          if (
            json.success &&
            (json.dataSourceMode === 'local_master' || json.ledger.monthlySnapshots.length > 0)
          ) {
            localPayload = json;
          }
        }
      } catch {
        // Fallback vers Google Sheets si endpoint indisponible
      }

      if (localPayload) {
        setLocalLedgerPayload(localPayload);
        const sortedSnaps = localPayload.ledger.monthlySnapshots.toSorted((a, b) =>
          a.date.localeCompare(b.date)
        );
        const sheetData = sortedSnaps.map((snap) => ({
          Date: snap.timestampStr || formatIsoDateToFrTimestamp(snap.date),
          'Total Patrimoine': snap.netWorthEur,
        }));
        const tableauData: Array<Record<string, unknown>> = [];
        for (const snap of sortedSnaps) {
          const snapDateLabel = snap.timestampStr || formatIsoDateToFrTimestamp(snap.date);
          for (const line of snap.lines ?? []) {
            tableauData.push({
              Date_Enregistrement: snapDateLabel,
              Nom: line.name,
              Type: line.type,
              Bloqué: line.isBlocked ? 'TRUE' : 'FALSE',
              Valeur: line.valueEur,
            });
          }
        }
        setRawData(sheetData);
        setArchiveRaw(tableauData);
      } else {
        setLocalLedgerPayload(null);
        const [sheetData, tableauData] = await Promise.all([
          fetchSheetData('Historique'),
          fetchSheetData('Historique_Tableau').catch(() => []),
        ]);
        setRawData(sheetData);
        setArchiveRaw(tableauData || []);
      }
    } catch (err: any) {
      setError(err.message || "Erreur lors du chargement de l'historique");
    } finally {
      setLoading(false);
    }
  };

  const isLocalLedgerActive = Boolean(localLedgerPayload);

  const handleFreezeLocalSnapshot = async () => {
    setFreezingSnapshot(true);
    setSnapshotNotice(null);
    try {
      const res = await apiFetch('/api/sheets/snapshot-cron-run', { method: 'POST' });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || json.success === false) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      window.dispatchEvent(new CustomEvent('findash:ledger-updated'));
      setSnapshotNotice('Arrêté enregistré dans monthlySnapshots local (et mis en file pour FinDash_Master).');
    } catch (err: unknown) {
      setSnapshotNotice(
        err instanceof Error ? err.message : 'Erreur lors de l’enregistrement de l’arrêté local.'
      );
    } finally {
      setFreezingSnapshot(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [syncVersion]);

  useEffect(() => {
    const onLedgerUpdated = () => {
      void loadData();
    };
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    return () => window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
  }, []);

  useEffect(() => {
    if (isLocalLedgerActive) {
      setJournalsSyncVersion(syncVersion);
      return;
    }
    if (historyViewMode !== 'contributions' || journalsSyncVersion === syncVersion) {
      return;
    }
    let cancelled = false;
    setLoadingJournals(true);
    fetchMultipleSheetsData([
      'Actions PEA',
      'Actions_CTO_PEA_PME',
      'Revolut_action_data',
      'PEA_France',
    ])
      .then((sheets) => {
        if (cancelled) return;
        setJournalSheets(sheets as Record<string, SheetRow[]>);
        setJournalsSyncVersion(syncVersion);
      })
      .catch(() => {
        if (!cancelled) {
          setJournalsSyncVersion(syncVersion);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingJournals(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [historyViewMode, journalsSyncVersion, syncVersion, isLocalLedgerActive]);

  // Process & clean historical points
  const historyPoints: HistoryPoint[] = useMemo(() => {
    if (!rawData || rawData.length === 0) return [];

    const validRows = rawData
      .map((row) => {
        const rawDate = String(row['Date'] || row['date'] || '').trim();
        let rawVal = row['Total Patrimoine'] ?? row['Total Patrimoine '] ?? row['Valeur'] ?? row['Montant'] ?? 0;
        if (typeof rawVal !== 'number') {
          rawVal = parseNumericString(rawVal);
        }
        const value = typeof rawVal === 'number' && !isNaN(rawVal) ? rawVal : 0;

        if (!rawDate || value <= 0) return null;
        const { timestamp, dateFormatted, dateShort, timeFormatted } = parseDateString(rawDate);

        return {
          rawDate,
          timestamp,
          dateFormatted,
          dateShort,
          timeFormatted,
          value,
          deltaPrevEur: 0,
          deltaPrevPct: 0,
          deltaTotalEur: 0,
          deltaTotalPct: 0,
        };
      })
      .filter((item): item is HistoryPoint => item !== null)
      .sort((a, b) => a.timestamp - b.timestamp);

    if (validRows.length === 0) return [];

    const firstValue = validRows[0].value;

    return validRows.map((item, idx, arr) => {
      const prev = idx > 0 ? arr[idx - 1] : null;
      const deltaPrevEur = prev ? item.value - prev.value : 0;
      const deltaPrevPct = prev && prev.value > 0 ? ((item.value - prev.value) / prev.value) * 100 : 0;
      const deltaTotalEur = item.value - firstValue;
      const deltaTotalPct = firstValue > 0 ? ((item.value - firstValue) / firstValue) * 100 : 0;

      return {
        ...item,
        deltaPrevEur,
        deltaPrevPct,
        deltaTotalEur,
        deltaTotalPct,
      };
    });
  }, [rawData]);

  const { cashflowsCount, contributionsSummary, extractedCashflows } = useMemo(() => {
    if (isLocalLedgerActive && localLedgerPayload) {
      const householdStockAccounts = new Set(
        localLedgerPayload.ledger.accounts
          .filter((a) => a.scope === 'household' && a.type === 'STOCK_PORTFOLIO')
          .map((a) => a.id)
      );
      const fxRates = localLedgerPayload.marketData?.fxRates ?? {};
      const extracted: ContributionCashflow[] = [];

      for (const tx of localLedgerPayload.ledger.transactions) {
        if (tx.universe !== 'BOURSE' || !householdStockAccounts.has(tx.accountId)) continue;
        if (tx.opType !== 'ACHAT' && tx.opType !== 'VENTE') continue;
        const ts = new Date(`${tx.date}T12:00:00`).getTime();
        if (!Number.isFinite(ts)) continue;
        const rawOrigin =
          typeof tx.totalAmount === 'number'
            ? Math.abs(tx.totalAmount)
            : Math.abs((tx.qty ?? 0) * (tx.price ?? 0));
        if (rawOrigin <= 0.005) continue;
        const cur = (tx.currency || 'EUR').toUpperCase();
        const fx = tx.fxRate && tx.fxRate > 0 ? tx.fxRate : fxRates[cur] || 1;
        const amountEur = cur === 'EUR' ? rawOrigin : rawOrigin / fx;
        const source: ContributionCashflow['source'] =
          tx.accountId === 'revolut'
            ? 'Revolut_action_data'
            : tx.accountId === 'pea_france'
              ? 'PEA_France'
              : tx.accountId === 'cto' || tx.accountId === 'pea_pme'
                ? 'Actions_CTO_PEA_PME'
                : 'Actions PEA';
        extracted.push({
          timestamp: ts,
          amountEur: Math.round((tx.opType === 'VENTE' ? -amountEur : amountEur) * 100) / 100,
          source,
          label: tx.ticker || tx.name,
        });
      }
      extracted.sort((a, b) => a.timestamp - b.timestamp);
      return {
        cashflowsCount: extracted.length,
        contributionsSummary: computeHistoryContributionsSeries(historyPoints, extracted),
        extractedCashflows: extracted,
      };
    }

    const extracted = extractEquityContributionCashflows({
      actionsPeaRows: journalSheets['Actions PEA'],
      actionsCtoPeaPmeRows: journalSheets['Actions_CTO_PEA_PME'],
      revolutRows: journalSheets['Revolut_action_data'],
      peaFranceRows: journalSheets['PEA_France'],
    });
    return {
      cashflowsCount: extracted.length,
      contributionsSummary: computeHistoryContributionsSeries(historyPoints, extracted),
      extractedCashflows: extracted,
    };
  }, [historyPoints, journalSheets, isLocalLedgerActive, localLedgerPayload]);

  const realHeatmapData = useMemo(() => {
    if (isLocalLedgerActive && localLedgerPayload) {
      return computeMonthlyHeatmapFromLedger({
        ledger: {
          ...localLedgerPayload.ledger,
          crowdfundingProjects: localLedgerPayload.ledger.crowdfundingProjects ?? [],
        },
        currentHouseholdTotalEur: localLedgerPayload.summary.household.totalValueEur,
        fxRates: localLedgerPayload.marketData?.fxRates,
      });
    }

    const snapshots = historyPoints.map((p) => {
      const d = new Date(p.timestamp);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return { date: `${y}-${m}-${day}`, valueEur: p.value };
    });

    const cashflows = extractedCashflows.map((cf) => {
      const d = new Date(cf.timestamp);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return { date: `${y}-${m}-${day}`, amountEur: cf.amountEur };
    });

    return computeMonthlyHeatmapFromSeries({
      snapshots,
      cashflows,
      currentHouseholdTotalEur: overviewTotal > 0 ? overviewTotal : undefined,
    });
  }, [isLocalLedgerActive, localLedgerPayload, historyPoints, extractedCashflows, overviewTotal]);

  // Filtered dataset according to time range
  const filteredPoints = useMemo(() => {
    if (historyPoints.length === 0) return [];
    if (timeRange === 'ALL') return historyPoints;

    const latestTimestamp = historyPoints[historyPoints.length - 1].timestamp;
    let daysToSubtract = 7;
    if (timeRange === '1W') daysToSubtract = 7;
    if (timeRange === '1M') daysToSubtract = 30;
    if (timeRange === '3M') daysToSubtract = 90;

    const cutoffTimestamp = latestTimestamp - daysToSubtract * 24 * 60 * 60 * 1000;
    const subset = historyPoints.filter((p) => p.timestamp >= cutoffTimestamp);

    return subset.length > 0 ? subset : historyPoints;
  }, [historyPoints, timeRange]);

  // Compute key statistics
  const stats = useMemo(() => {
    if (historyPoints.length === 0) return null;

    const latest = historyPoints[historyPoints.length - 1];
    const initial = historyPoints[0];

    // Filtered range metrics
    const rangeStart = filteredPoints[0] || initial;
    const rangeEnd = filteredPoints[filteredPoints.length - 1] || latest;
    const rangeDeltaEur = rangeEnd.value - rangeStart.value;
    const rangeDeltaPct = rangeStart.value > 0 ? (rangeDeltaEur / rangeStart.value) * 100 : 0;

    // All-time metrics
    const allTimeDeltaEur = latest.value - initial.value;
    const allTimeDeltaPct = initial.value > 0 ? (allTimeDeltaEur / initial.value) * 100 : 0;

    // ATH & ATL
    let ath = historyPoints[0];
    let atl = historyPoints[0];
    let sumValue = 0;

    historyPoints.forEach((p) => {
      if (p.value > ath.value) ath = p;
      if (p.value < atl.value) atl = p;
      sumValue += p.value;
    });

    const averageValue = sumValue / historyPoints.length;
    const diffFromAthEur = latest.value - ath.value;
    const diffFromAthPct = ath.value > 0 ? (diffFromAthEur / ath.value) * 100 : 0;

    // Daily average progression
    const totalDays = Math.max(1, (latest.timestamp - initial.timestamp) / (1000 * 60 * 60 * 24));
    const dailyPace = allTimeDeltaEur / totalDays;
    const monthlyPace = dailyPace * 30.5;

    // Min and Max for Chart Y-Axis bounds with graceful padding
    const filteredValues = filteredPoints.map((p) => p.value);
    const minVal = Math.min(...filteredValues);
    const maxVal = Math.max(...filteredValues);
    const delta = maxVal - minVal;
    const padding = delta > 0 ? Math.max(delta * 0.1, 5000) : 10000;
    const step = delta > 100000 ? 20000 : delta > 30000 ? 10000 : 5000;
    const yAxisMin = Math.max(0, Math.floor((minVal - padding) / step) * step);
    const yAxisMax = Math.ceil((maxVal + padding) / step) * step;

    return {
      latest,
      initial,
      rangeDeltaEur,
      rangeDeltaPct,
      allTimeDeltaEur,
      allTimeDeltaPct,
      ath,
      atl,
      averageValue,
      diffFromAthEur,
      diffFromAthPct,
      totalDays: Math.round(totalDays),
      totalSnapshots: historyPoints.length,
      monthlyPace,
      yAxisMin,
      yAxisMax,
    };
  }, [historyPoints, filteredPoints]);

  // Filtered and sorted table rows
  const tableRows = useMemo(() => {
    return [...historyPoints]
      .filter((p) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          p.rawDate.toLowerCase().includes(q) ||
          p.dateFormatted.toLowerCase().includes(q) ||
          p.value.toString().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortOrder === 'desc') return b.timestamp - a.timestamp;
        return a.timestamp - b.timestamp;
      });
  }, [historyPoints, searchQuery, sortOrder]);

  // Export to CSV (UTF-8 BOM + neutralisation anti-injection de formule)
  const handleExportCSV = () => {
    if (historyPoints.length === 0) return;
    const escapeCsv = (raw: string | number): string => {
      const str = String(raw ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(str.trimStart()) ? `'${str}` : str;
      return `"${neutralized.replaceAll('"', '""')}"`;
    };
    const headers = [
      'Date',
      'Heure',
      'Total_Patrimoine_EUR',
      'Delta_Jour_EUR',
      'Delta_Jour_PCT',
      'Delta_Total_EUR',
      'Delta_Total_PCT',
    ];
    const rows = historyPoints.map((p) =>
      [
        p.dateFormatted,
        p.timeFormatted,
        p.value.toFixed(2).replace('.', ','),
        p.deltaPrevEur.toFixed(2).replace('.', ','),
        p.deltaPrevPct.toFixed(2).replace('.', ','),
        p.deltaTotalEur.toFixed(2).replace('.', ','),
        p.deltaTotalPct.toFixed(2).replace('.', ','),
      ]
        .map(escapeCsv)
        .join(';')
    );

    const csvContent = `\uFEFF${headers.map(escapeCsv).join(';')}\r\n${rows.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `historique_patrimoine_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  // Group Historique_Tableau rows by snapshot date
  const archiveSnapshots = useMemo(() => {
    if (!archiveRaw || archiveRaw.length === 0) return [];
    const grouped = new Map<string, { dateRaw: string; timestamp: number; dateLabel: string; rows: ArchiveAssetRow[]; total: number }>();

    archiveRaw.forEach((r) => {
      const dateRaw = String(
        r['Date_Enregistrement'] || r['Date Enregistrement'] || r['Date'] || r['Horodatage'] || ''
      ).trim();
      const nom = String(r['Nom'] || r['Actif'] || r['Libellé'] || '').trim();
      if (!dateRaw || !nom) return;

      let rawVal = r['Valeur'] ?? r['Montant'] ?? r['Total'] ?? 0;
      if (typeof rawVal !== 'number') rawVal = parseNumericString(rawVal) || 0;
      const valeur = typeof rawVal === 'number' && !isNaN(rawVal) ? rawVal : 0;

      const type = String(r['Type'] || r['Catégorie'] || 'Actif').trim();
      const rawBlocked = r['Bloqué'] ?? r['Bloque'];
      const isBlocked =
        rawBlocked === true || rawBlocked === 'TRUE' || rawBlocked === 'true' || rawBlocked === 'VRAI' || rawBlocked === 1;

      const parsed = parseDateString(dateRaw);
      const dateLabel = `${parsed.dateFormatted} · ${parsed.timeFormatted}`;

      if (!grouped.has(dateRaw)) {
        grouped.set(dateRaw, {
          dateRaw,
          timestamp: parsed.timestamp,
          dateLabel,
          rows: [],
          total: 0,
        });
      }
      const snap = grouped.get(dateRaw)!;
      snap.rows.push({
        dateRaw,
        timestamp: parsed.timestamp,
        dateLabel,
        nom,
        type,
        isBlocked,
        valeur,
      });
      snap.total += valeur;
    });

    return Array.from(grouped.values()).sort((a, b) => b.timestamp - a.timestamp);
  }, [archiveRaw]);

  useEffect(() => {
    if (archiveSnapshots.length > 0 && !selectedArchiveDate) {
      setSelectedArchiveDate(archiveSnapshots[0].dateRaw);
    }
    if (archiveSnapshots.length >= 2) {
      if (!compareDateB) setCompareDateB(archiveSnapshots[0].dateRaw);
      if (!compareDateA) setCompareDateA(archiveSnapshots[1].dateRaw);
    }
  }, [archiveSnapshots, selectedArchiveDate, compareDateA, compareDateB]);

  const activeArchiveSnapshot = useMemo(() => {
    if (archiveSnapshots.length === 0) return null;
    return archiveSnapshots.find((s) => s.dateRaw === selectedArchiveDate) || archiveSnapshots[0];
  }, [archiveSnapshots, selectedArchiveDate]);

  const filteredArchiveRows = useMemo(() => {
    if (!activeArchiveSnapshot) return [];
    const q = archiveSearch.trim().toLowerCase();
    return [...activeArchiveSnapshot.rows]
      .filter((r) => !q || r.nom.toLowerCase().includes(q) || r.type.toLowerCase().includes(q))
      .sort((a, b) => Math.abs(b.valeur) - Math.abs(a.valeur));
  }, [activeArchiveSnapshot, archiveSearch]);

  // Stacked chronological breakdown (Par Type & Disponible vs Bloqué) from Historique_Tableau
  const { stackedTypeHistory, stackedLiquidityHistory } = useMemo(() => {
    if (archiveSnapshots.length === 0) {
      return { stackedTypeHistory: [], stackedLiquidityHistory: [] };
    }
    const chronological = archiveSnapshots.toReversed();
    type ChartTypeBucket =
      | 'Actions'
      | 'Cash & Livrets'
      | 'Assurance vie'
      | 'Immobilier & Crowdfunding'
      | 'Crypto'
      | 'Passif'
      | 'Autre';

    const mapBucket = (rawType: string, value: number): ChartTypeBucket => {
      const bucket = mapHistoryBucket(rawType, value);
      if (bucket === 'Passif') return 'Passif';
      if (bucket === 'Actions') return 'Actions';
      if (bucket === 'Cash') return 'Cash & Livrets';
      if (bucket === 'Assurance Vie') return 'Assurance vie';
      if (bucket === 'Crypto') return 'Crypto';
      if (bucket === 'Immobilier / Crowdfunding') return 'Immobilier & Crowdfunding';
      return 'Autre';
    };

    const typeRows = chronological.map((snap) => {
      const parsed = parseDateString(snap.dateRaw);
      const buckets: Record<ChartTypeBucket, number> = {
        Actions: 0,
        'Cash & Livrets': 0,
        'Assurance vie': 0,
        'Immobilier & Crowdfunding': 0,
        Crypto: 0,
        Passif: 0,
        Autre: 0,
      };
      snap.rows.forEach((r) => {
        const b = mapBucket(r.type || r.nom, r.valeur);
        if (b === 'Passif') {
          buckets.Passif -= Math.abs(r.valeur);
        } else if (r.valeur > 0) {
          buckets[b] += r.valeur;
        }
      });
      return {
        dateShort: parsed.dateShort,
        dateFormatted: snap.dateLabel,
        ...buckets,
      };
    });

    const liqRows = chronological.map((snap) => {
      const parsed = parseDateString(snap.dateRaw);
      let disponible = 0;
      let bloque = 0;
      snap.rows.forEach((r) => {
        if (r.valeur > 0) {
          if (r.isBlocked) bloque += r.valeur;
          else disponible += r.valeur;
        }
      });
      return {
        dateShort: parsed.dateShort,
        dateFormatted: snap.dateLabel,
        Disponible: Math.round(disponible),
        Bloqué: Math.round(bloque),
      };
    });

    return { stackedTypeHistory: typeRows, stackedLiquidityHistory: liqRows };
  }, [archiveSnapshots]);

  // Date A vs Date B Snapshot Comparator (avec table d'alias Lot 2 et agrégation virtuelle PEA France)
  const snapshotComparison = useMemo(() => {
    if (archiveSnapshots.length < 2) return null;
    const snapA = archiveSnapshots.find((s) => s.dateRaw === compareDateA) || archiveSnapshots[1];
    const snapB = archiveSnapshots.find((s) => s.dateRaw === compareDateB) || archiveSnapshots[0];
    if (!snapA || !snapB) return null;

    const normalized = normalizeHistoryComparisonRows(
      snapA.rows.map((r) => ({
        name: r.nom,
        value: r.valeur,
        type: r.type,
        isBlocked: r.isBlocked,
      })),
      snapB.rows.map((r) => ({
        name: r.nom,
        value: r.valeur,
        type: r.type,
        isBlocked: r.isBlocked,
      }))
    );

    const mapA = new Map(normalized.rowsA.map((r) => [r.name.toLowerCase(), r]));
    const mapB = new Map(normalized.rowsB.map((r) => [r.name.toLowerCase(), r]));

    const allKeys = Array.from(new Set([...mapA.keys(), ...mapB.keys()]));
    const rows = allKeys
      .map((k) => {
        const a = mapA.get(k);
        const b = mapB.get(k);
        const valA = a?.value ?? 0;
        const valB = b?.value ?? 0;
        const deltaEur = valB - valA;
        const deltaPct = valA !== 0 ? (deltaEur / Math.abs(valA)) * 100 : null;
        return {
          nom: b?.name || a?.name || k,
          type: b?.type || a?.type || '—',
          valA,
          valB,
          deltaEur,
          deltaPct,
        };
      })
      .sort((x, y) => Math.abs(y.deltaEur) - Math.abs(x.deltaEur));

    const totalDeltaEur = snapB.total - snapA.total;
    const totalDeltaPct = snapA.total !== 0 ? (totalDeltaEur / Math.abs(snapA.total)) * 100 : 0;

    return {
      snapA,
      snapB,
      rows,
      totalDeltaEur,
      totalDeltaPct,
      mergedPeaFrance: normalized.mergedPeaFrance,
    };
  }, [archiveSnapshots, compareDateA, compareDateB]);

  if (loading && rawData.length === 0) {
    return <DashboardPageSkeleton rows={6} />;
  }

  if (error || !stats) {
    return (
      <div
        role="alert"
        className="p-6 text-rose-400 bg-rose-500/10 rounded-2xl border border-rose-500/30 max-w-xl mx-auto space-y-3"
      >
        <h1 className="font-semibold flex items-center gap-2 text-base text-zinc-100">
          <span>Erreur de chargement de l&apos;onglet Historique</span>
        </h1>
        <p className="text-sm text-zinc-300">{error || 'Aucune donnée historique trouvée.'}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={loadData}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-900/40 hover:bg-red-900/60 text-red-200 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Réessayer
          </button>
          {isLocalLedgerActive && (
            <button
              type="button"
              disabled={freezingSnapshot}
              onClick={() => void handleFreezeLocalSnapshot()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {freezingSnapshot ? 'Enregistrement…' : 'Créer le 1er arrêté local'}
            </button>
          )}
        </div>
      </div>
    );
  }

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.08,
        delayChildren: 0.05,
      },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 14 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.45,
        ease: [0.25, 0.1, 0.25, 1],
      },
    },
  };

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="space-y-8 pb-16"
    >
      {/* 1. Header with fast period toggle and actions */}
      <motion.div variants={itemVariants} className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Évolution du Patrimoine</h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-400" /> {stats.totalSnapshots} relevés enregistrés
            </span>
          </div>
          <p className="text-sm text-zinc-400 mt-1">
            Trajectoire historique de votre valeur nette globale du{' '}
            <strong className="text-zinc-200">{stats.initial.dateFormatted}</strong> au{' '}
            <strong className="text-zinc-200">{stats.latest.dateFormatted}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={freezingSnapshot}
            onClick={() => {
              if (isLocalLedgerActive) {
                void handleFreezeLocalSnapshot();
              } else {
                setIsSnapshotOpen(true);
              }
            }}
            className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-white/10 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            title={
              isLocalLedgerActive
                ? 'Enregistrer un arrêté daté dans monthlySnapshots local et FinDash_Master'
                : 'Enregistrer un arrêté daté du patrimoine dans Google Sheets'
            }
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{freezingSnapshot ? 'Enregistrement…' : 'Figer le patrimoine'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/ai-analysis')}
            className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.25)] transition-all cursor-pointer whitespace-nowrap active:scale-95"
          >
            <Sparkles className="w-3.5 h-3.5 fill-zinc-950" aria-hidden="true" />
            <span>Analyser la dynamique</span>
          </button>
        </div>
      </motion.div>

      {snapshotNotice && (
        <div
          role="status"
          aria-live="polite"
          className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-2"
        >
          <span>{snapshotNotice}</span>
          <button
            type="button"
            onClick={() => setSnapshotNotice(null)}
            className="underline text-[11px] min-h-[28px] px-2 py-1 rounded hover:bg-emerald-500/10 cursor-pointer"
          >
            Fermer
          </button>
        </div>
      )}

      {/* 2. Top Metric Cards (Performance Summary) */}
      <motion.div variants={itemVariants} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Latest Value Card */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-5 rounded-2xl bg-zinc-900/60 border border-white/10 relative overflow-hidden flex flex-col justify-between"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
              <span>Dernier Relevé Net</span>
              <span className="text-[11px] font-normal text-zinc-400">{stats.latest.dateShort}</span>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-white mt-1.5">
              {formatEUR(stats.latest.value)}
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
            <span className="text-zinc-400">Progression globale :</span>
            <span className={`font-mono font-bold flex items-center gap-1 ${stats.allTimeDeltaEur >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {stats.allTimeDeltaEur >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
              {formatEUR(stats.allTimeDeltaEur, { showSign: true })} ({stats.allTimeDeltaPct >= 0 ? '+' : ''}{stats.allTimeDeltaPct.toFixed(2)}%)
            </span>
          </div>
        </motion.div>

        {/* Selected Period Performance */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-5 rounded-2xl bg-zinc-900/60 border border-white/10 flex flex-col justify-between"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
              <span>Variation sur la période</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                {timeRange === 'ALL' ? 'Tout' : timeRange}
              </span>
            </div>
            <div className={`text-2xl sm:text-3xl font-black mt-1.5 flex items-baseline gap-2 ${stats.rangeDeltaEur >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              <span>{formatEUR(stats.rangeDeltaEur, { showSign: true })}</span>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
            <span className="text-zinc-400">Rendement période :</span>
            <span className={`font-mono font-bold ${stats.rangeDeltaPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {stats.rangeDeltaPct >= 0 ? '+' : ''}{stats.rangeDeltaPct.toFixed(2)}%
            </span>
          </div>
        </motion.div>

        {/* All-Time High (ATH) Card */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-5 rounded-2xl bg-zinc-900/60 border border-white/10 flex flex-col justify-between"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
              <span>Plus Haut Historique (ATH)</span>
              <Award className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-amber-300/90 mt-1.5">
              {formatEUR(stats.ath.value)}
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
            <span className="text-zinc-400">Atteint le {stats.ath.dateShort} :</span>
            <span className="font-mono text-zinc-300">
              {stats.diffFromAthEur === 0 ? (
                <span className="text-emerald-400 font-semibold">Record actuel !</span>
              ) : (
                `${formatEUR(stats.diffFromAthEur)} (${stats.diffFromAthPct.toFixed(2)}%)`
              )}
            </span>
          </div>
        </motion.div>

        {/* Dynamic Growth Velocity Card */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-5 rounded-2xl bg-zinc-900/60 border border-white/10 flex flex-col justify-between"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
              <span>Rythme Moyen Mensuel</span>
              <Activity className="w-3.5 h-3.5 text-blue-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-blue-400 mt-1.5">
              {formatEUR(stats.monthlyPace, { showSign: true, compact: true })}/mois
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
            <span className="text-zinc-400">Période étudiée :</span>
            <span className="font-mono text-zinc-300 font-semibold">{stats.totalDays} jours</span>
          </div>
        </motion.div>
      </motion.div>

      {/* 3. View Switcher & Main Historical Chart / Benchmark */}
      <motion.div variants={itemVariants} className="space-y-4">
        {/* Toggle Mode */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-1.5 rounded-2xl bg-zinc-900/60 border border-white/10">
          <div
            role="tablist"
            aria-label="Modes d'affichage de l'historique"
            className="flex items-center gap-1.5 p-1 rounded-xl bg-zinc-950/80 border border-zinc-800 overflow-x-auto scrollbar-none"
            onKeyDown={(e) => {
              const modes: Array<'patrimoine' | 'contributions' | 'benchmark' | 'archives'> = [
                'patrimoine',
                'contributions',
                'benchmark',
                'archives',
              ];
              const idx = modes.indexOf(historyViewMode);
              let nextIdx: number | null = null;
              if (e.key === 'ArrowRight') nextIdx = (idx + 1) % modes.length;
              else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + modes.length) % modes.length;
              else if (e.key === 'Home') nextIdx = 0;
              else if (e.key === 'End') nextIdx = modes.length - 1;
              if (nextIdx !== null) {
                e.preventDefault();
                setHistoryViewMode(modes[nextIdx]);
                const targetBtn = tabButtonRefs.current[nextIdx];
                targetBtn?.focus();
                targetBtn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              }
            }}
          >
            <button
              ref={(el) => {
                tabButtonRefs.current[0] = el;
              }}
              id="history-tab-patrimoine"
              type="button"
              role="tab"
              aria-selected={historyViewMode === 'patrimoine'}
              tabIndex={historyViewMode === 'patrimoine' ? 0 : -1}
              onClick={() => setHistoryViewMode('patrimoine')}
              className={`relative shrink-0 flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap border-b-2 ${
                historyViewMode === 'patrimoine'
                  ? 'bg-zinc-800 text-white border-emerald-400'
                  : 'text-zinc-400 hover:text-zinc-200 border-transparent'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Valeur Nette (€)</span>
            </button>
            <button
              ref={(el) => {
                tabButtonRefs.current[1] = el;
              }}
              id="history-tab-contributions"
              type="button"
              role="tab"
              aria-selected={historyViewMode === 'contributions'}
              tabIndex={historyViewMode === 'contributions' ? 0 : -1}
              onClick={() => setHistoryViewMode('contributions')}
              className={`relative shrink-0 flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap border-b-2 ${
                historyViewMode === 'contributions'
                  ? 'bg-zinc-800 text-white border-emerald-400'
                  : 'text-zinc-400 hover:text-zinc-200 border-transparent'
              }`}
            >
              <PiggyBank className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
              <span>Épargne vs Perf.</span>
            </button>
            <button
              ref={(el) => {
                tabButtonRefs.current[2] = el;
              }}
              id="history-tab-benchmark"
              type="button"
              role="tab"
              aria-selected={historyViewMode === 'benchmark'}
              tabIndex={historyViewMode === 'benchmark' ? 0 : -1}
              onClick={() => setHistoryViewMode('benchmark')}
              className={`relative shrink-0 flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap border-b-2 ${
                historyViewMode === 'benchmark'
                  ? 'bg-zinc-800 text-emerald-400 border-emerald-400'
                  : 'text-zinc-400 hover:text-zinc-200 border-transparent'
              }`}
            >
              <Scale className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Benchmark &amp; Indices (%)</span>
            </button>
            <button
              ref={(el) => {
                tabButtonRefs.current[3] = el;
              }}
              id="history-tab-archives"
              type="button"
              role="tab"
              aria-selected={historyViewMode === 'archives'}
              tabIndex={historyViewMode === 'archives' ? 0 : -1}
              onClick={() => setHistoryViewMode('archives')}
              className={`relative shrink-0 flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap border-b-2 ${
                historyViewMode === 'archives'
                  ? 'bg-zinc-800 text-sky-300 border-emerald-400'
                  : 'text-zinc-400 hover:text-zinc-200 border-transparent'
              }`}
            >
              <Database className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Archives Détaillées ({archiveSnapshots.length})</span>
            </button>
          </div>

          <span className="text-xs text-zinc-400 px-2 hidden md:inline">
            {historyViewMode === 'patrimoine'
              ? 'Trajectoire historique en montant net consolidé (€)'
              : historyViewMode === 'contributions'
              ? 'Décomposition apports cumulés vs performance boursière'
              : historyViewMode === 'benchmark'
              ? 'Comparaison directe de la performance relative du patrimoine vs indices boursiers'
              : 'Exploration ligne par ligne des arrêtés enregistrés dans Historique_Tableau'}
          </span>
        </div>

        <div
          role="tabpanel"
          aria-labelledby={`history-tab-${historyViewMode}`}
        >
        {historyViewMode === 'archives' ? (
          <Card className="bg-zinc-900/60 border-white/10">
            <CardHeader className="pb-4">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <CardTitle className="text-base font-semibold flex items-center gap-2 text-white">
                    <Database className="w-4 h-4 text-sky-400" />
                    Explorateur d'Arrêtés Détaillés (Historique_Tableau)
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400 mt-0.5">
                    {activeArchiveSnapshot
                      ? `Photographie complète du ${activeArchiveSnapshot.dateLabel} · ${activeArchiveSnapshot.rows.length} lignes enregistrées`
                      : "Aucun arrêté détaillé trouvé dans l'onglet Historique_Tableau"}
                  </CardDescription>
                </div>

                {archiveSnapshots.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label htmlFor={archiveSelectId} className="sr-only">
                      Sélectionner un arrêté détaillé
                    </label>
                    <select
                      id={archiveSelectId}
                      value={activeArchiveSnapshot?.dateRaw || ''}
                      onChange={(e) => setSelectedArchiveDate(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 font-mono focus:border-sky-500/50 cursor-pointer"
                    >
                      {archiveSnapshots.map((s) => (
                        <option key={s.dateRaw} value={s.dateRaw}>
                          {s.dateLabel} ({s.rows.length} actifs)
                        </option>
                      ))}
                    </select>
                    <div className="relative">
                      <label htmlFor={archiveSearchId} className="sr-only">
                        Filtrer un actif dans l&apos;arrêté
                      </label>
                      <Search
                        className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400"
                        aria-hidden="true"
                      />
                      <input
                        id={archiveSearchId}
                        type="text"
                        placeholder="Filtrer un actif..."
                        value={archiveSearch}
                        onChange={(e) => setArchiveSearch(e.target.value)}
                        className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 placeholder-zinc-400 focus:border-sky-500/50 w-44"
                      />
                    </div>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {activeArchiveSnapshot ? (
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={archiveCaptionId}
                  className="overflow-x-auto custom-scrollbar rounded-xl border border-white/5 max-h-[460px] overflow-y-auto"
                >
                  <table className="w-full text-left text-xs text-zinc-300">
                    <caption id={archiveCaptionId} className="sr-only">
                      Détail des actifs de l&apos;arrêté {activeArchiveSnapshot.dateLabel}
                    </caption>
                    <thead className="bg-zinc-950/90 sticky top-0 text-[11px] font-semibold text-zinc-400 border-b border-white/5 z-10">
                      <tr>
                        <th scope="col" className="px-4 py-3">Actif / Ligne</th>
                        <th scope="col" className="px-4 py-3">Type</th>
                        <th scope="col" className="px-4 py-3">Disponibilité</th>
                        <th scope="col" className="px-4 py-3 text-right">Valeur Enregistrée</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredArchiveRows.map((r, i) => (
                        <tr key={`${r.nom}-${i}`} className="hover:bg-zinc-800/30 transition-colors">
                          <td className="px-4 py-2.5 font-medium text-zinc-100">{r.nom}</td>
                          <td className="px-4 py-2.5 text-zinc-400">{r.type || '—'}</td>
                          <td className="px-4 py-2.5 text-zinc-400">
                            {r.isBlocked ? 'Bloqué' : 'Disponible'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-zinc-100">
                            {formatEUR(r.valeur)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-zinc-950/90 border-t border-zinc-800 font-semibold">
                      <tr>
                        <td colSpan={3} className="px-4 py-3 text-zinc-200">
                          Total Arrêté ({activeArchiveSnapshot.dateLabel})
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-400">
                          {formatEUR(activeArchiveSnapshot.total)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-zinc-400 space-y-3">
                  <p>Aucun relevé ligne par ligne n'est encore présent dans Historique_Tableau.</p>
                  <button
                    onClick={() => setIsSnapshotOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 text-zinc-950 font-semibold cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Enregistrer un premier arrêté détaillé</span>
                  </button>
                </div>
              )}

              {/* Snapshot Comparator (Date A vs Date B) */}
              {snapshotComparison && (
                <div className="mt-6 pt-5 border-t border-zinc-800 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                        <Scale className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                        Comparateur d&apos;Arrêtés (Date A vs Date B)
                      </h3>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Variation nette entre les deux arrêtés :{' '}
                        <span
                          className={`font-mono font-semibold ${
                            snapshotComparison.totalDeltaEur >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {formatEUR(snapshotComparison.totalDeltaEur, { showSign: true })} ({snapshotComparison.totalDeltaPct >= 0 ? '+' : ''}
                          {snapshotComparison.totalDeltaPct.toFixed(2)} %)
                        </span>
                        {snapshotComparison.mergedPeaFrance && (
                          <span className="ml-2 text-zinc-400">
                            · Alias actifs + agrégation <span className="font-mono text-zinc-200">PEA France (titres + cash)</span>
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <select
                        value={snapshotComparison.snapA.dateRaw}
                        onChange={(e) => setCompareDateA(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 font-mono"
                        aria-label="Date A"
                      >
                        {archiveSnapshots.map((s) => (
                          <option key={`cmpA-${s.dateRaw}`} value={s.dateRaw}>
                            A : {s.dateLabel}
                          </option>
                        ))}
                      </select>
                      <span className="text-zinc-400">→</span>
                      <select
                        value={snapshotComparison.snapB.dateRaw}
                        onChange={(e) => setCompareDateB(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 font-mono"
                        aria-label="Date B"
                      >
                        {archiveSnapshots.map((s) => (
                          <option key={`cmpB-${s.dateRaw}`} value={s.dateRaw}>
                            B : {s.dateLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby={comparatorCaptionId}
                    className="overflow-x-auto custom-scrollbar rounded-xl border border-white/5 max-h-[320px] overflow-y-auto"
                  >
                    <table className="w-full text-left text-xs text-zinc-300">
                      <caption id={comparatorCaptionId} className="sr-only">
                        Comparaison des actifs entre deux arrêtés datés
                      </caption>
                      <thead className="bg-zinc-950/90 sticky top-0 text-[11px] font-semibold text-zinc-400 border-b border-white/5">
                        <tr>
                          <th scope="col" className="px-4 py-2.5">Actif / Support</th>
                          <th scope="col" className="px-3 py-2.5">Type</th>
                          <th scope="col" className="px-3 py-2.5 text-right">Date A</th>
                          <th scope="col" className="px-3 py-2.5 text-right">Date B</th>
                          <th scope="col" className="px-3 py-2.5 text-right">Δ €</th>
                          <th scope="col" className="px-4 py-2.5 text-right">Δ %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {snapshotComparison.rows.map((row) => (
                          <tr key={`cmp-row-${row.nom}`} className="hover:bg-zinc-800/30">
                            <td className="px-4 py-2 font-medium text-zinc-100">{row.nom}</td>
                            <td className="px-3 py-2 text-zinc-400">{row.type}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-400">
                              {formatEUR(row.valA)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-100">
                              {formatEUR(row.valB)}
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                                row.deltaEur >= 0 ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {formatEUR(row.deltaEur, { showSign: true })}
                            </td>
                            <td
                              className={`px-4 py-2 text-right font-mono tabular-nums ${
                                (row.deltaPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {row.deltaPct !== null
                                ? `${row.deltaPct >= 0 ? '+' : ''}${row.deltaPct.toFixed(1)} %`
                                : 'Nouveau'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        ) : historyViewMode === 'contributions' ? (
          <Suspense
            fallback={
              <div className="p-6 rounded-2xl bg-zinc-900/60 border border-white/10 space-y-4">
                <SkeletonBlock className="h-5 w-72" />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <SkeletonBlock className="h-24 w-full rounded-xl" />
                  <SkeletonBlock className="h-24 w-full rounded-xl" />
                  <SkeletonBlock className="h-24 w-full rounded-xl" />
                </div>
                <SkeletonBlock className="h-[340px] w-full rounded-xl" />
              </div>
            }
          >
            <ContributionsVsPerformanceChart
              summary={contributionsSummary}
              isLoading={loadingJournals && journalsSyncVersion !== syncVersion}
              hasCashflowData={cashflowsCount > 0}
            />
          </Suspense>
        ) : historyViewMode === 'benchmark' ? (
          <BenchmarkComparisonCard
            accountName="Patrimoine Global"
            accountPerformancePct={stats.allTimeDeltaPct}
            historicalPoints={historyPoints}
            defaultBenchmarkKey="CAC40GR"
          />
        ) : (
          <Card className="bg-zinc-900/60 border-white/10">
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  Courbe d'Évolution de la Valeur Nette
                </CardTitle>
                <CardDescription>
                  Relevés périodiques consolidés depuis la première mesure ({stats.initial.dateFormatted})
                </CardDescription>
              </div>

              {/* Controls: Breakdown mode, Time filters & Curve settings */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Breakdown Sub-Mode */}
                <div
                  role="group"
                  aria-label="Mode d'affichage de la courbe"
                  className="flex flex-wrap items-center gap-0.5 p-1 rounded-xl bg-zinc-950/80 border border-white/10"
                >
                  <button
                    type="button"
                    aria-pressed={historyChartBreakdown === 'curve'}
                    onClick={() => setHistoryChartBreakdown('curve')}
                    className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                      historyChartBreakdown === 'curve'
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Courbe Globale
                  </button>
                  <button
                    type="button"
                    aria-pressed={historyChartBreakdown === 'type'}
                    onClick={() => setHistoryChartBreakdown('type')}
                    className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                      historyChartBreakdown === 'type'
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Par Type
                  </button>
                  <button
                    type="button"
                    aria-pressed={historyChartBreakdown === 'liquidity'}
                    onClick={() => setHistoryChartBreakdown('liquidity')}
                    className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                      historyChartBreakdown === 'liquidity'
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Disponible vs Bloqué
                  </button>
                </div>

                {historyChartBreakdown === 'curve' && (
                  <>
                    {/* Range Selector */}
                    <div
                      role="group"
                      aria-label="Période de la courbe"
                      className="flex items-center gap-0.5 p-1 rounded-xl bg-zinc-950/80 border border-white/10"
                    >
                      {(['1W', '1M', '3M', 'ALL'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          aria-pressed={timeRange === r}
                          onClick={() => setTimeRange(r)}
                          className={`min-h-[30px] px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                            timeRange === r
                              ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {r === '1W' ? '1 Sem' : r === '1M' ? '1 Mois' : r === '3M' ? '3 Mois' : 'Tout'}
                        </button>
                      ))}
                    </div>

                    {/* Curve Style */}
                    <button
                      type="button"
                      aria-pressed={curveType === 'linear'}
                      onClick={() => setCurveType(curveType === 'monotone' ? 'linear' : 'monotone')}
                      className="min-h-[30px] px-2.5 py-1.5 text-xs font-medium rounded-xl bg-zinc-950/80 border border-white/10 text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                      title="Basculer courbe lissée / linéaire"
                    >
                      {curveType === 'monotone' ? 'Lissée' : 'Linéaire'}
                    </button>

                    {/* Toggle ATH line */}
                    <button
                      type="button"
                      aria-pressed={showReferenceLines}
                      onClick={() => setShowReferenceLines(!showReferenceLines)}
                      className={`min-h-[30px] px-2.5 py-1.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                        showReferenceLines
                          ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                          : 'bg-zinc-950/80 text-zinc-400 border-white/10'
                      }`}
                      title="Afficher/Masquer le repère ATH"
                    >
                      ATH
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setIsForecastOpen(true)}
                  className="min-h-[30px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-zinc-950/80 hover:bg-zinc-800 text-emerald-400 border border-emerald-500/30 transition-all cursor-pointer whitespace-nowrap"
                  title="Générer une projection de la croissance du patrimoine sur 12 mois"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Projection 12 Mois</span>
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            {historyChartBreakdown === 'type' ? (
              stackedTypeHistory.length < 2 ? (
                <div className="h-[340px] flex flex-col items-center justify-center text-center text-xs text-zinc-400 space-y-2">
                  <p>Enregistrez au moins 2 arrêtés détaillés dans <span className="font-mono text-zinc-200">Historique_Tableau</span> (« Figer le patrimoine ») pour afficher l'empilement chronologique par Type.</p>
                  <button
                    type="button"
                    onClick={() => setIsSnapshotOpen(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 font-semibold cursor-pointer"
                  >
                    Figer un arrêté maintenant
                  </button>
                </div>
              ) : (
                <div className="h-[380px] w-full min-w-0 pt-2">
                  <ChartContainer>
                    <AreaChart data={stackedTypeHistory} margin={{ top: 10, right: 15, left: 10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="dateShort" fontSize={11} />
                      <YAxis
                        fontSize={11}
                        width={85}
                        tickFormatter={(val) =>
                          isPrivate
                            ? '•••'
                            : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(val)
                        }
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: isLight ? '#ffffff' : '#18181b',
                          borderColor: isLight ? '#cbd5e1' : '#3f3f46',
                          color: isLight ? '#0f172a' : '#f4f4f5',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                        formatter={(val: any) => [formatEUR(Number(val)), '']}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <ReferenceLine y={0} stroke="#52525b" />
                      <Area type="monotone" dataKey="Actions" stackId="1" stroke="#10b981" fill="#10b981" fillOpacity={0.55} />
                      <Area type="monotone" dataKey="Cash & Livrets" stackId="1" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.55} />
                      <Area type="monotone" dataKey="Assurance vie" stackId="1" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.55} />
                      <Area type="monotone" dataKey="Immobilier & Crowdfunding" stackId="1" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.55} />
                      <Area type="monotone" dataKey="Crypto" stackId="1" stroke="#ec4899" fill="#ec4899" fillOpacity={0.55} />
                      <Area type="monotone" dataKey="Autre" stackId="1" stroke="#71717a" fill="#71717a" fillOpacity={0.45} />
                      <Area type="monotone" dataKey="Passif" stackId="passif" stroke="#ef4444" fill="#ef4444" fillOpacity={0.35} />
                    </AreaChart>
                  </ChartContainer>
                </div>
              )
            ) : historyChartBreakdown === 'liquidity' ? (
              stackedLiquidityHistory.length < 2 ? (
                <div className="h-[340px] flex flex-col items-center justify-center text-center text-xs text-zinc-400 space-y-2">
                  <p>Enregistrez au moins 2 arrêtés détaillés dans <span className="font-mono text-zinc-200">Historique_Tableau</span> pour suivre l'évolution Disponible vs Bloqué.</p>
                </div>
              ) : (
                <div className="h-[380px] w-full min-w-0 pt-2">
                  <ChartContainer>
                    <AreaChart data={stackedLiquidityHistory} margin={{ top: 10, right: 15, left: 10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="dateShort" fontSize={11} />
                      <YAxis
                        fontSize={11}
                        width={85}
                        tickFormatter={(val) =>
                          isPrivate
                            ? '•••'
                            : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(val)
                        }
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: isLight ? '#ffffff' : '#18181b',
                          borderColor: isLight ? '#cbd5e1' : '#3f3f46',
                          color: isLight ? '#0f172a' : '#f4f4f5',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                        formatter={(val: any) => [formatEUR(Number(val)), '']}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Area type="monotone" dataKey="Disponible" stackId="1" stroke="#10b981" fill="#10b981" fillOpacity={0.55} />
                      <Area type="monotone" dataKey="Bloqué" stackId="1" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.55} />
                    </AreaChart>
                  </ChartContainer>
                </div>
              )
            ) : (
            <div className="h-[380px] w-full min-w-0 pt-4">
                <ChartContainer>
                  <AreaChart data={filteredPoints} margin={{ top: 10, right: 15, left: 10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="historyColor" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>

                    <CartesianGrid strokeDasharray="3 3" vertical={false} />

                    <XAxis
                      dataKey="dateShort"
                      tickLine={false}
                      axisLine={{ stroke: isLight ? '#cbd5e1' : '#27272a' }}
                      fontSize={11}
                      minTickGap={24}
                    />

                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      width={85}
                      domain={[stats.yAxisMin, stats.yAxisMax]}
                      tickFormatter={(val) =>
                        isPrivate
                          ? '•••'
                          : new Intl.NumberFormat('fr-FR', {
                              style: 'currency',
                              currency: 'EUR',
                              maximumFractionDigits: 0,
                            }).format(val)
                      }
                    />

                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const data = payload[0].payload as HistoryPoint;
                          const isUp = data.deltaPrevEur >= 0;
                          return (
                            <div className="p-3.5 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl text-xs space-y-1.5">
                              <div className="flex items-center justify-between gap-4 border-b border-zinc-800 pb-1.5">
                                <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                                  <Calendar className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                                  {data.dateFormatted}
                                </span>
                                <span className="text-[10px] text-zinc-400 font-mono flex items-center gap-1">
                                  <Clock className="w-3 h-3" aria-hidden="true" />
                                  {data.timeFormatted}
                                </span>
                              </div>

                              <div>
                                <div className="text-[11px] text-zinc-400">Total Patrimoine Net</div>
                                <div className="text-base font-bold text-white font-mono">{formatEUR(data.value)}</div>
                              </div>

                              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-zinc-800/80 text-[11px]">
                                <div>
                                  <span className="text-zinc-400">Var. 24h/Relevé :</span>
                                  <div className={`font-mono font-semibold flex items-center gap-0.5 ${isUp ? 'text-emerald-400' : 'text-red-400'}`}>
                                    {isUp ? <ArrowUpRight className="w-3 h-3" aria-hidden="true" /> : <ArrowDownRight className="w-3 h-3" aria-hidden="true" />}
                                    {formatEUR(data.deltaPrevEur, { showSign: true })}
                                  </div>
                                </div>
                                <div>
                                  <span className="text-zinc-400">Gain Cumulé :</span>
                                  <div className="font-mono font-semibold text-zinc-200">
                                    {data.deltaTotalPct >= 0 ? '+' : ''}{data.deltaTotalPct.toFixed(2)}%
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />

                    {showReferenceLines && (
                      <ReferenceLine
                        y={stats.ath.value}
                        stroke={isLight ? '#b45309' : '#fbbf24'}
                        strokeDasharray="4 4"
                        label={{
                          value: `ATH : ${formatEUR(stats.ath.value, { compact: true })}`,
                          fill: isLight ? '#b45309' : '#fbbf24',
                          fontSize: 10,
                          position: 'insideTopRight',
                        }}
                      />
                    )}

                    <Area
                      type={curveType}
                      dataKey="value"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#historyColor)"
                      isAnimationActive={!prefersReducedMotion}
                      animationDuration={850}
                      animationEasing="ease-out"
                    />
                  </AreaChart>
                </ChartContainer>
            </div>
            )}
          </CardContent>
        </Card>
        )}
        </div>
      </motion.div>

      {/* Heatmap mensuelle des rendements (Base EUR — Modified Dietz) */}
      <motion.div variants={itemVariants}>
        <MonthlyReturnsHeatmapCard data={realHeatmapData} />
      </motion.div>

      {/* 4. Detailed History Table / Log of Snapshots */}
      <motion.div variants={itemVariants} className="cv-auto">
        <Card className="bg-zinc-900/60 border-white/10">
          <CardHeader>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-emerald-400" />
                  Journal des Relevés Historiques
                </CardTitle>
                <CardDescription>
                  {tableRows.length} mesure{tableRows.length > 1 ? 's' : ''} enregistrée{tableRows.length > 1 ? 's' : ''}
                </CardDescription>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Search */}
                <div className="relative min-w-[200px]">
                  <label htmlFor={journalSearchId} className="sr-only">
                    Rechercher un relevé par date ou valeur
                  </label>
                  <Search
                    className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
                    aria-hidden="true"
                  />
                  <input
                    id={journalSearchId}
                    type="text"
                    placeholder="Rechercher par date..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-200 placeholder-zinc-400 focus:border-emerald-500/50"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-950/60 hover:bg-zinc-800 text-zinc-200 border border-white/10 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Exporter CSV</span>
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <span className="sr-only" role="status" aria-live="polite">
              Trié par date et heure, {sortOrder === 'asc' ? 'croissant' : 'décroissant'}, {tableRows.length} relevés
            </span>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={journalCaptionId}
              className="overflow-x-auto custom-scrollbar rounded-xl border border-white/5 max-h-[460px] overflow-y-auto"
            >
              <table className="w-full text-left text-xs text-zinc-300">
                <caption id={journalCaptionId} className="sr-only">
                  Journal des relevés historiques du patrimoine net
                </caption>
                <thead className="bg-zinc-950/80 sticky top-0 uppercase text-[10px] font-semibold text-zinc-400 border-b border-white/5 z-10">
                  <tr>
                    <th
                      scope="col"
                      aria-sort={sortOrder === 'asc' ? 'ascending' : 'descending'}
                      className="p-0"
                    >
                      <button
                        type="button"
                        aria-description="Triable"
                        onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
                        className="w-full min-h-[36px] px-4 py-3 inline-flex items-center gap-1.5 uppercase font-semibold hover:text-zinc-100 cursor-pointer"
                      >
                        <span>Date &amp; Heure</span>
                        {sortOrder === 'desc' ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">Valeur Nette</th>
                    <th scope="col" className="px-4 py-3 text-right">Variation Étape</th>
                    <th scope="col" className="px-4 py-3 text-right">Variation %</th>
                    <th scope="col" className="px-4 py-3 text-right">Gain Total Cumulé</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-sans">
                  {tableRows.map((row) => {
                    const isPositive = row.deltaPrevEur >= 0;
                    const isAth = row.value === stats.ath.value;

                    return (
                      <tr key={`${row.timestamp}-${row.rawDate}`} className="hover:bg-zinc-800/25 transition-colors">
                        <td className="px-4 py-3 font-medium text-zinc-100 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <Calendar className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                            <span>{row.dateFormatted}</span>
                            <span className="text-[10px] text-zinc-400 font-mono">({row.timeFormatted})</span>
                            {isAth && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                ATH
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-zinc-100 whitespace-nowrap">
                          {formatEUR(row.value)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold whitespace-nowrap">
                          {row.deltaPrevEur === 0 ? (
                            <span className="text-zinc-400">—</span>
                          ) : (
                            <span className={isPositive ? 'text-emerald-400' : 'text-red-400'}>
                              {formatEUR(row.deltaPrevEur, { showSign: true })}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                          {row.deltaPrevPct === 0 ? (
                            <span className="text-zinc-400">—</span>
                          ) : (
                            <span className={isPositive ? 'text-emerald-400 font-medium' : 'text-red-400 font-medium'}>
                              {isPositive ? '+' : ''}{row.deltaPrevPct.toFixed(2)}%
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                          <span className={`font-semibold ${row.deltaTotalEur >= 0 ? 'text-emerald-400/90' : 'text-red-400/90'}`}>
                            {formatEUR(row.deltaTotalEur, { showSign: true })} ({row.deltaTotalPct >= 0 ? '+' : ''}{row.deltaTotalPct.toFixed(2)}%)
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* 12-Month Gemini Wealth Growth Projection Modal (lazy-loaded when opened) */}
      {isForecastOpen && (
        <React.Suspense fallback={null}>
          <WealthGrowthProjectionModal
            isOpen={isForecastOpen}
            onClose={() => setIsForecastOpen(false)}
            historyRaw={rawData}
            currentNetWorth={stats.latest.value}
          />
        </React.Suspense>
      )}

      {/* 1-Click Confirmed Google Sheets Snapshot Modal */}
      <SnapshotPatrimoineModal
        isOpen={isSnapshotOpen}
        onClose={() => setIsSnapshotOpen(false)}
        netWorth={
          (isLocalLedgerActive && localLedgerPayload
            ? localLedgerPayload.summary.household.totalValueEur
            : overviewTotal) || stats.latest.value
        }
        items={patrimoineSnapshotItems}
        onSaved={loadData}
      />
    </motion.div>
  );
}
