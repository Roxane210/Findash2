import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlock,
  Wallet,
} from 'lucide-react';
import {
  MonthlyReturnsHeatmapCard,
  PatrimoineSankeyCard,
  WealthWaterfallCard,
} from '../components/charts/PrivateBankVisuals';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';
import {
  computeMonthlyHeatmapFromLedger,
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

type AnalysisTabId = 'sankey' | 'waterfall' | 'heatmap';

const ANALYSIS_TABS: ReadonlyArray<{ id: AnalysisTabId; label: string }> = [
  { id: 'sankey', label: 'Flux Sankey' },
  { id: 'waterfall', label: 'Pont de valeur' },
  { id: 'heatmap', label: 'Heatmap mensuelle' },
];

export default function AnalysisPage() {
  const { isPrivate } = usePrivacy();
  const { syncVersion } = usePortfolioTotals();
  const tabBaseId = useId();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const inFlightLoadRef = useRef<Promise<void> | null>(null);
  const lastLoadEndedAtRef = useRef<number>(0);

  const [activeTab, setActiveTab] = useState<AnalysisTabId>('sankey');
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

  const loadData = useCallback(async (options?: { force?: boolean }) => {
    if (inFlightLoadRef.current) {
      return inFlightLoadRef.current;
    }
    if (!options?.force && Date.now() - lastLoadEndedAtRef.current < 400) {
      return;
    }

    const task = (async () => {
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
        lastLoadEndedAtRef.current = Date.now();
        inFlightLoadRef.current = null;
      }
    })();

    inFlightLoadRef.current = task;
    return task;
  }, []);

  useEffect(() => {
    void loadData({ force: true });
  }, [loadData, syncVersion]);

  useEffect(() => {
    const onLedgerUpdated = () => {
      void loadData({ force: true });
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

  const heatmapData = useMemo(() => {
    if (!ledgerPayload || activeHouseholdAccountsCount === 0) return null;
    return computeMonthlyHeatmapFromLedger(ledgerPayload);
  }, [ledgerPayload, activeHouseholdAccountsCount]);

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

  const fiscalNodes = useMemo(() => {
    if (!sankeyData) return [];
    return sankeyData.nodes.filter((n) => n.hasFiscalConstraint);
  }, [sankeyData]);

  const formatSankeyMoney = (val: number) => {
    if (isPrivate) {
      return sankeyCurrency === 'USD' ? '•••• $' : '•••• €';
    }
    return formatCurrencyGlobal(val, sankeyCurrency, { decimals: 0, bypassPrivacy: true });
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % ANALYSIS_TABS.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + ANALYSIS_TABS.length) % ANALYSIS_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = ANALYSIS_TABS.length - 1;
    const nextTab = ANALYSIS_TABS[nextIdx];
    setActiveTab(nextTab.id);
    const btn = tabRefs.current[nextTab.id];
    if (btn) {
      btn.focus();
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  if (loading && !ledgerPayload) {
    return <DashboardPageSkeleton rows={6} />;
  }

  const synthesisPanel = (
    <aside aria-label="Synthèse de l'analyse patrimoniale" className="lg:col-span-4 space-y-4 min-w-0">
      <Card className="bg-zinc-900/60 border-white/10">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Synthèse Analyse</span>
          </CardTitle>
          <CardDescription>
            Actifs foyer consolidés ({sankeyCurrency}) — hors PEA Enfants
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-zinc-400">Actifs analysés</span>
              <span className="text-xl font-bold font-mono tabular-nums text-zinc-100">
                {formatSankeyMoney(liquidityStats.totalPositive)}
              </span>
            </div>

            <div
              className="w-full h-2.5 rounded-full bg-zinc-800 overflow-hidden flex"
              role="img"
              aria-label={`Répartition liquidité : ${liquidityStats.availablePct.toFixed(1)} pour cent disponible, ${liquidityStats.blockedPct.toFixed(1)} pour cent bloqué`}
            >
              {liquidityStats.availablePct > 0 && (
                <div
                  className="h-full bg-emerald-500"
                  style={{ width: `${Math.min(100, liquidityStats.availablePct)}%` }}
                />
              )}
              {liquidityStats.blockedPct > 0 && (
                <div
                  className="h-full bg-blue-500"
                  style={{ width: `${Math.min(100, liquidityStats.blockedPct)}%` }}
                />
              )}
            </div>

            <div className="space-y-2 pt-1 text-xs">
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-zinc-950/50 border border-white/10">
                <span className="flex items-center gap-1.5 text-zinc-300">
                  <Unlock className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Disponible</span>
                </span>
                <span className="font-mono tabular-nums text-right">
                  <strong className="text-emerald-400">
                    {liquidityStats.availablePct.toFixed(1).replace('.', ',')} %
                  </strong>
                  <span className="text-zinc-400 ml-1.5">
                    ({formatSankeyMoney(liquidityStats.availableValue)})
                  </span>
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-zinc-950/50 border border-white/10">
                <span className="flex items-center gap-1.5 text-zinc-300">
                  <Lock className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                  <span>Bloqué</span>
                </span>
                <span className="font-mono tabular-nums text-right">
                  <strong className="text-blue-400">
                    {liquidityStats.blockedPct.toFixed(1).replace('.', ',')} %
                  </strong>
                  <span className="text-zinc-400 ml-1.5">
                    ({formatSankeyMoney(liquidityStats.blockedValue)})
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-white/10 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Contraintes fiscales actives</span>
            </div>

            {fiscalNodes.length === 0 ? (
              <p className="text-xs text-zinc-400">
                Aucune contrainte fiscale active détectée sur vos enveloppes foyer.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {fiscalNodes.map((node) => (
                  <li
                    key={node.id}
                    className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs space-y-0.5"
                  >
                    <div className="font-semibold text-zinc-100">{node.label}</div>
                    <div className="text-amber-300">
                      {node.fiscalConstraintNote || 'Contrainte fiscale active'}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {activeTab !== 'heatmap' && (
            <button
              type="button"
              onClick={() => setActiveTab('heatmap')}
              className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-zinc-950/60 hover:bg-zinc-800 border border-white/10 text-zinc-200 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Ouvrir la heatmap mensuelle</span>
            </button>
          )}
        </CardContent>
      </Card>
    </aside>
  );

  return (
    <div className="space-y-6 pb-12">
      {/* En-tête calme Monarch */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100 flex items-center gap-2.5">
            <BarChart3 className="w-6 h-6 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Analyse Patrimoniale</span>
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 pretty-text">
            Flux de liquidité, pont de valeur et rendements mensuels du foyer (strictement hors PEA Enfants).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <div
            role="group"
            aria-label="Devise d'affichage"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-zinc-950 border border-zinc-800"
          >
            {(['EUR', 'USD'] as const).map((ccy) => {
              const active = sankeyCurrency === ccy;
              return (
                <button
                  key={ccy}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSankeyCurrency(ccy)}
                  className={`min-h-[32px] px-2.5 py-1 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : 'text-zinc-400 hover:text-zinc-100 border border-transparent'
                  }`}
                >
                  {ccy}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void loadData({ force: true })}
            disabled={loading}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-white/10 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {/* Sous-onglets soulignés navigables au clavier */}
      <div className="border-b border-white/10">
        <div
          role="tablist"
          aria-label="Vues d'analyse patrimoniale"
          className="flex items-center gap-1 overflow-x-auto max-w-full scrollbar-none -mb-px"
        >
          {ANALYSIS_TABS.map((tab, idx) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`${tabBaseId}-tab-${tab.id}`}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                onClick={() => {
                  setActiveTab(tab.id);
                  tabRefs.current[tab.id]?.scrollIntoView({
                    block: 'nearest',
                    inline: 'nearest',
                  });
                }}
                className={`flex-none px-4 py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'border-emerald-400 text-emerald-400'
                    : 'border-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="p-6 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-3"
        >
          <div className="text-sm font-semibold text-zinc-100">
            Impossible de charger l&apos;analyse patrimoniale
          </div>
          <p className="text-xs text-zinc-300">{error}</p>
          <button
            type="button"
            onClick={() => void loadData({ force: true })}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500 text-zinc-950 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Réessayer</span>
          </button>
        </div>
      ) : !sankeyData || !waterfallData || !heatmapData ? (
        <div className="p-6 rounded-2xl bg-zinc-900/60 border border-white/10 space-y-3">
          <div className="text-sm font-semibold text-zinc-100">
            Aucun compte actif dans le ledger local
          </div>
          <p className="text-xs text-zinc-400">
            Initialisez ou migrez votre patrimoine local depuis les paramètres pour afficher le diagramme Sankey, le pont de valeur et la heatmap mensuelle.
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
              onClick={() => void loadData({ force: true })}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Réessayer</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-${activeTab}`}
          className="space-y-6"
        >
          {activeTab === 'sankey' && (
            <PatrimoineSankeyCard
              data={sankeyData}
              currency={sankeyCurrency}
              onCurrencyChange={setSankeyCurrency}
            />
          )}

          {activeTab !== 'heatmap' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 space-y-4 min-w-0">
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
              </div>

              {synthesisPanel}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 min-w-0">
                <MonthlyReturnsHeatmapCard data={heatmapData} />
              </div>

              {synthesisPanel}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
