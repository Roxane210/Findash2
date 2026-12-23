import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BarChart3, Lock, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import {
  PatrimoineSankeyCard,
  WealthWaterfallCard,
} from '../components/charts/PrivateBankVisuals';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';
import {
  computeSankeyFromLedger,
  computeWaterfallFromLedger,
  type AnalyticsLedgerInput,
  type WaterfallPeriod,
} from '../services/analyticsMetrics';
import {
  loadEnvelopeFiscalOverrides,
  type EnvelopeFiscalOverridesMap,
} from '../services/financeAnalytics';
import { fetchServerSettings } from '../services/settingsClient';
import { apiFetch } from '../services/appAuth';
import { formatCurrencyGlobal, usePrivacy } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';

interface LedgerSummaryResponse extends AnalyticsLedgerInput {
  success: boolean;
  dataSourceMode: 'sheets' | 'local_master';
}

export default function AnalysisPage() {
  const { isPrivate } = usePrivacy();
  const { syncVersion } = usePortfolioTotals();

  const [sankeyCurrency, setSankeyCurrency] = useState<'EUR' | 'USD'>('EUR');
  const [waterfallPeriod, setWaterfallPeriod] = useState<WaterfallPeriod>('YTD');
  const [ledgerPayload, setLedgerPayload] = useState<LedgerSummaryResponse | null>(null);
  const [fiscalOverrides, setFiscalOverrides] = useState<EnvelopeFiscalOverridesMap>(() =>
    loadEnvelopeFiscalOverrides()
  );
  const [vaultFiscalIndicators, setVaultFiscalIndicators] = useState<
    Record<string, { hasFiscalConstraint: boolean; note?: string }>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, serverSettings, fiscalIndRes] = await Promise.all([
        apiFetch('/api/ledger/summary', { cache: 'no-store' }),
        fetchServerSettings({ emitEvents: false }).catch(() => null),
        apiFetch('/api/transmission/fiscal-indicators', { cache: 'no-store' }).catch(() => null),
      ]);

      if (fiscalIndRes && fiscalIndRes.ok) {
        const indJson = (await fiscalIndRes.json().catch(() => null)) as {
          success?: boolean;
          indicators?: Record<string, { hasFiscalConstraint: boolean; note?: string }>;
        } | null;
        if (indJson?.success && indJson.indicators) {
          setVaultFiscalIndicators(indJson.indicators);
        }
      } else {
        setVaultFiscalIndicators({});
      }

      if (serverSettings?.fiscalOverrides) {
        setFiscalOverrides(serverSettings.fiscalOverrides);
      } else {
        setFiscalOverrides(loadEnvelopeFiscalOverrides());
      }

      if (!summaryRes.ok) {
        throw new Error(`HTTP ${summaryRes.status} lors du chargement du ledger.`);
      }

      const json = (await summaryRes.json()) as LedgerSummaryResponse;
      if (!json.success || !json.ledger || !json.summary) {
        throw new Error('Réponse /api/ledger/summary invalide.');
      }

      setLedgerPayload(json);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Impossible de charger les données patrimoniales.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, syncVersion]);

  useEffect(() => {
    const onLedgerUpdated = () => {
      void loadData();
    };
    const onFiscalUpdated = () => {
      setFiscalOverrides(loadEnvelopeFiscalOverrides());
    };
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    window.addEventListener('findash:fiscal-config-updated', onFiscalUpdated);
    window.addEventListener('findash:transmission-updated', onLedgerUpdated);
    return () => {
      window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
      window.removeEventListener('findash:fiscal-config-updated', onFiscalUpdated);
      window.removeEventListener('findash:transmission-updated', onLedgerUpdated);
    };
  }, [loadData]);

  const activeHouseholdAccountsCount = useMemo(() => {
    if (!ledgerPayload) return 0;
    return ledgerPayload.ledger.accounts.filter(
      (a) => a.status === 'active' && a.scope !== 'family_children'
    ).length;
  }, [ledgerPayload]);

  const sankeyData = useMemo(() => {
    if (!ledgerPayload || activeHouseholdAccountsCount === 0) return null;
    return computeSankeyFromLedger({
      ledger: ledgerPayload.ledger,
      summary: ledgerPayload.summary,
      marketData: ledgerPayload.marketData,
      fiscalOverrides,
      currency: sankeyCurrency,
      vaultFiscalConstraintsByAccountId: vaultFiscalIndicators,
    });
  }, [
    ledgerPayload,
    activeHouseholdAccountsCount,
    fiscalOverrides,
    sankeyCurrency,
    vaultFiscalIndicators,
  ]);

  const waterfallData = useMemo(() => {
    if (!ledgerPayload || activeHouseholdAccountsCount === 0) return null;
    return computeWaterfallFromLedger({
      ledger: ledgerPayload.ledger,
      summary: ledgerPayload.summary,
      marketData: ledgerPayload.marketData,
      period: waterfallPeriod,
    });
  }, [ledgerPayload, activeHouseholdAccountsCount, waterfallPeriod]);

  const liquidityStats = useMemo(() => {
    if (!sankeyData) {
      return {
        totalPositive: 0,
        availableValue: 0,
        availablePct: 0,
        blockedValue: 0,
        blockedPct: 0,
      };
    }
    const availNode = sankeyData.nodes.find((n) => n.id === 'liq_available');
    const blockedNode = sankeyData.nodes.find((n) => n.id === 'liq_blocked');
    const availableValue = availNode?.value ?? 0;
    const blockedValue = blockedNode?.value ?? 0;
    return {
      totalPositive: availableValue + blockedValue,
      availableValue,
      availablePct: availNode?.sharePct ?? 0,
      blockedValue,
      blockedPct: blockedNode?.sharePct ?? 0,
    };
  }, [sankeyData]);

  const formatSankeyMoney = (val: number) => {
    if (isPrivate) {
      return sankeyCurrency === 'USD' ? '•••• $' : '•••• €';
    }
    return formatCurrencyGlobal(val, sankeyCurrency, { decimals: 0, bypassPrivacy: true });
  };

  if (loading && !ledgerPayload) {
    return <DashboardPageSkeleton rows={6} />;
  }

  return (
    <div className="space-y-6 pb-12">
      {/* En-tête de page */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100 flex items-center gap-2.5">
            <BarChart3 className="w-6 h-6 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Analyse « Banque Privée »</span>
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 pretty-text">
            Lecture structurelle des flux de liquidité (Disponible vs Bloqué) et pont de variation patrimoniale (strictement hors PEA Enfants).
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-white/10 transition-colors cursor-pointer self-start sm:self-center disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Actualiser</span>
        </button>
      </div>

      {error ? (
        <div className="p-6 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-3">
          <div className="text-sm font-semibold text-zinc-100">
            Impossible de charger l&apos;analyse patrimoniale
          </div>
          <p className="text-xs text-zinc-300">{error}</p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500 text-zinc-950 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Réessayer</span>
          </button>
        </div>
      ) : !sankeyData || !waterfallData ? (
        <div className="p-6 rounded-2xl bg-zinc-900/60 border border-white/10 space-y-3">
          <div className="text-sm font-semibold text-zinc-100">
            Aucun compte actif dans le ledger local
          </div>
          <p className="text-xs text-zinc-400">
            Initialisez ou migrez votre patrimoine local depuis les paramètres pour afficher le diagramme Sankey et le pont de valeur en temps réel.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/sheets?section=migration"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500 text-zinc-950"
            >
              Configurer / Migrer le ledger
            </Link>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Réessayer</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Bandeau KPI synthétique */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-zinc-900/60 border border-white/10 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                <span>Actifs Foyer analysés</span>
                <Wallet className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              </div>
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-zinc-100">
                {formatSankeyMoney(liquidityStats.totalPositive)}
              </div>
              <div className="text-[11px] text-zinc-400">
                Hors PEA Enfants et hors soldes négatifs isolés
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-zinc-900/60 border border-white/10 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                <span>Patrimoine Disponible</span>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              </div>
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-400">
                {liquidityStats.availablePct.toFixed(1).replace('.', ',')} %
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-300">
                {formatSankeyMoney(liquidityStats.availableValue)} · Actions, AV, Crypto &amp; Cash libre
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-zinc-900/60 border border-white/10 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                <span>Patrimoine Bloqué</span>
                <Lock className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
              </div>
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-blue-400">
                {liquidityStats.blockedPct.toFixed(1).replace('.', ',')} %
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-300">
                {formatSankeyMoney(liquidityStats.blockedValue)} · Projets engagés &amp; PER
              </div>
            </div>
          </div>

          {/* 1. Diagramme de Sankey */}
          <PatrimoineSankeyCard
            data={sankeyData}
            currency={sankeyCurrency}
            onCurrencyChange={setSankeyCurrency}
          />

          {/* 2. Pont de Valeur (Waterfall) */}
          <WealthWaterfallCard
            data={waterfallData}
            period={waterfallPeriod}
            onPeriodChange={setWaterfallPeriod}
          />

          {waterfallData.residualWarning && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Écart résiduel notable détecté sur la période (absorbé dans Gains/Pertes marché). Vérifiez la cohérence des arrêtés et opérations du ledger.
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
