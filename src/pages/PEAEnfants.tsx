import React, { useEffect, useState, useMemo } from 'react';
import {
  Users,
  Search,
  TrendingUp,
  TrendingDown,
  ShieldAlert,
  Gift,
} from 'lucide-react';
import {
  loadChildPEAPortfolio,
  ReconstructedPEAPortfolio,
  ReconstructedPosition,
} from '../services/peaJournalParser';
import {
  computeEnvelopeFiscalProfile,
  loadEnvelopeFiscalOverrides,
  EnvelopeFiscalOverridesMap,
} from '../services/financeAnalytics';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';
import EnvelopeCashBanner from '../components/EnvelopeCashBanner';
import PortfolioDailyPulseCard from '../components/PortfolioDailyPulseCard';
import { deriveDayChangeEurFromPct } from '../services/dailyPulseDomain';

type ActiveScope = 'compare' | 'cassio' | 'orphee';

export default function PEAEnfants() {
  const { taxMode } = usePrivacy();
  const { syncVersion } = usePortfolioTotals();
  const [cassio, setCassio] = useState<ReconstructedPEAPortfolio | null>(null);
  const [orphee, setOrphee] = useState<ReconstructedPEAPortfolio | null>(null);
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<ActiveScope>('compare');
  const [subView, setSubView] = useState<'positions' | 'transactions'>('positions');
  const [searchQuery, setSearchQuery] = useState('');
  const [fiscalOverrides, setFiscalOverrides] = useState<EnvelopeFiscalOverridesMap>(() => loadEnvelopeFiscalOverrides());

  useEffect(() => {
    const onFiscalUpdate = () => setFiscalOverrides(loadEnvelopeFiscalOverrides());
    window.addEventListener('findash:fiscal-config-updated', onFiscalUpdate);
    return () => window.removeEventListener('findash:fiscal-config-updated', onFiscalUpdate);
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!cassio && !orphee) setLoading(true);
      try {
        const [cData, oData] = await Promise.all([
          loadChildPEAPortfolio('PEA_Cassio', false),
          loadChildPEAPortfolio('PEA_Orphee', false),
        ]);
        if (mounted) {
          setCassio(cData);
          setOrphee(oData);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [syncVersion]);

  const combinedRows = useMemo(() => {
    const rows: Array<ReconstructedPosition & { childName: 'Cassio' | 'Orphée' }> = [];
    if ((scope === 'compare' || scope === 'cassio') && cassio) {
      cassio.positions.forEach((p) => rows.push({ ...p, childName: 'Cassio' }));
    }
    if ((scope === 'compare' || scope === 'orphee') && orphee) {
      orphee.positions.forEach((p) => rows.push({ ...p, childName: 'Orphée' }));
    }
    const q = searchQuery.trim().toLowerCase();
    return rows
      .filter(
        (r) =>
          !q ||
          r.name.toLowerCase().includes(q) ||
          r.ticker.toLowerCase().includes(q) ||
          r.childName.toLowerCase().includes(q)
      )
      .sort((a, b) => b.totalValue - a.totalValue);
  }, [cassio, orphee, scope, searchQuery]);

  const combinedTransactions = useMemo(() => {
    const txs: Array<ReconstructedPEAPortfolio['transactions'][number] & { childName: 'Cassio' | 'Orphée' }> = [];
    if ((scope === 'compare' || scope === 'cassio') && cassio) {
      cassio.transactions.forEach((t) => txs.push({ ...t, childName: 'Cassio' }));
    }
    if ((scope === 'compare' || scope === 'orphee') && orphee) {
      orphee.transactions.forEach((t) => txs.push({ ...t, childName: 'Orphée' }));
    }
    const q = searchQuery.trim().toLowerCase();
    return txs
      .filter(
        (t) =>
          !q ||
          t.name.toLowerCase().includes(q) ||
          t.ticker.toLowerCase().includes(q) ||
          t.type.toLowerCase().includes(q) ||
          t.childName.toLowerCase().includes(q)
      )
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [cassio, orphee, scope, searchQuery]);

  if (loading && !cassio && !orphee) {
    return <DashboardPageSkeleton rows={6} />;
  }

  const renderChildSummaryCard = (
    pf: ReconstructedPEAPortfolio | null,
    label: string,
    fiscalKey: 'PEA_CASSIO' | 'PEA_ORPHEE'
  ) => {
    if (!pf) return null;
    const fiscalProfile = computeEnvelopeFiscalProfile(
      fiscalKey,
      pf.stocksLiveTotal,
      pf.latentGainTotal,
      fiscalOverrides
    );
    const displayVal = taxMode === 'net' ? fiscalProfile.netValueNow : pf.stocksLiveTotal;
    const displayGain = taxMode === 'net' ? pf.latentGainTotal - fiscalProfile.estimatedTaxNow : pf.latentGainTotal;
    const bonusCount = pf.positions.reduce((acc, p) => acc + p.bonusShares, 0);

    return (
      <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-zinc-400">Portefeuille Actions</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                  fiscalProfile.isMature5Years
                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                    : 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                }`}
              >
                {fiscalProfile.isMature5Years
                  ? `PS 17,2 % acquis`
                  : `PFU 30 % (< 5 ans) · Cap 5 ans : ${fiscalProfile.maturityLabelFr}`}
              </span>
            </div>
            <h2 className="text-lg font-semibold text-zinc-100 mt-1">{label}</h2>
          </div>
          <div className="text-right">
            <div className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
              {formatEURGlobal(displayVal)}
            </div>
            <div className="text-xs text-zinc-500 font-mono tabular-nums">
              Investi : {formatEURGlobal(pf.totalInvestedActive)}
            </div>
            {!fiscalProfile.isMature5Years && fiscalProfile.taxSavingsAtMaturity > 0 && (
              <div className="text-[11px] font-mono tabular-nums text-emerald-400/90 mt-0.5">
                Gain fiscal à 5 ans : +{formatEURGlobal(fiscalProfile.taxSavingsAtMaturity)}
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 pt-3 border-t border-zinc-800/70 text-xs">
          <div>
            <div className="text-zinc-500">+/- Value Latente</div>
            <div
              className={`font-mono tabular-nums font-semibold mt-1 flex items-center gap-1 ${
                displayGain >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {displayGain >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{formatEURGlobal(displayGain, { showSign: true })}</span>
            </div>
            <div className="font-mono tabular-nums text-[11px] text-zinc-400">
              {pf.latentGainPercent >= 0 ? '+' : ''}
              {pf.latentGainPercent.toFixed(2)} %
            </div>
          </div>

          <div>
            <div className="text-zinc-500">P&L Réalisé (Ventes)</div>
            <div
              className={`font-mono tabular-nums font-semibold mt-1 ${
                pf.realizedGainTotal >= 0 ? 'text-zinc-200' : 'text-rose-400'
              }`}
            >
              {formatEURGlobal(pf.realizedGainTotal, { showSign: pf.realizedGainTotal !== 0 })}
            </div>
            <div className="text-[11px] text-zinc-500">
              {bonusCount > 0 ? `${bonusCount} action(s) gratuite(s)` : `${pf.positions.length} lignes actives`}
            </div>
          </div>

          <div className="text-right">
            <div className="text-zinc-500">TRI Annualisé (XIRR)</div>
            <div className="font-mono tabular-nums font-semibold text-zinc-100 mt-1">
              {pf.xirrPct !== null ? `${pf.xirrPct >= 0 ? '+' : ''}${pf.xirrPct.toFixed(2)} %` : '—'}
            </div>
            <div className="text-[11px] text-zinc-500">{pf.transactions.length} opérations</div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-8">
      {/* Header + Scope Switch */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100 flex items-center gap-2.5">
            <Users className="w-6 h-6 text-sky-400 shrink-0" />
            <span>PEA Enfants — Cassio & Orphée</span>
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Suivi pédagogique en temps réel des portefeuilles Euronext de Cassio et Orphée
          </p>
        </div>

        {/* Portfolio Selector */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 w-fit">
          <button
            type="button"
            onClick={() => setScope('compare')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              scope === 'compare'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Vue Comparée
          </button>
          <button
            type="button"
            onClick={() => setScope('cassio')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              scope === 'cassio'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            PEA Cassio
          </button>
          <button
            type="button"
            onClick={() => setScope('orphee')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              scope === 'orphee'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            PEA Orphée
          </button>
        </div>
      </div>

      {/* Explicit Segregation Notice (Hairline border, no thick left bar) */}
      <div className="px-4 py-3 rounded-xl bg-sky-500/5 border border-sky-500/20 flex items-center gap-3 text-xs text-sky-200/90">
        <ShieldAlert className="w-4 h-4 text-sky-400 shrink-0" />
        <span>
          <strong>Suivi Familial — Hors Patrimoine Personnel :</strong> les encours de{' '}
          <span className="font-mono">PEA_Cassio</span> et <span className="font-mono">PEA_Orphee</span>{' '}
          sont isolés de votre bilan patrimonial global, de la vue Actions consolidées et des sauvegardes Historique.
        </span>
      </div>

      {/* Poches Cash PEA Enfants (toujours visibles en haut de page, strictement isolées) */}
      <EnvelopeCashBanner
        mode="children"
        cassioStocksEur={cassio?.stocksLiveTotal ?? 0}
        orpheeStocksEur={orphee?.stocksLiveTotal ?? 0}
        scope={scope}
      />

      {/* Pouls du jour PEA Enfants (barres % + double jauge vs CAC 40 + impact €) */}
      <PortfolioDailyPulseCard
        portfolioLabel={
          scope === 'cassio'
            ? 'PEA Cassio'
            : scope === 'orphee'
            ? 'PEA Orphée'
            : 'PEA Enfants (Cassio & Orphée)'
        }
        defaultBenchmark="CAC40"
        storageKey="findash_daily_pulse_open_children_v1"
        holdings={combinedRows.map((row) => ({
          id: `${row.childName}-${row.id}`,
          ticker: row.ticker,
          name: scope === 'compare' ? `${row.name} (${row.childName})` : row.name,
          currentValueEur: row.totalValue,
          dayChangePct: row.dayChangePercent,
          dayChangeEur: deriveDayChangeEurFromPct(row.totalValue, row.dayChangePercent),
          unitPrice: row.currentPrice,
          weightPct: row.weightPercent,
        }))}
      />

      {/* Summary Cards */}
      <div className={`grid grid-cols-1 ${scope === 'compare' ? 'lg:grid-cols-2' : ''} gap-5`}>
        {(scope === 'compare' || scope === 'cassio') && renderChildSummaryCard(cassio, 'PEA Cassio', 'PEA_CASSIO')}
        {(scope === 'compare' || scope === 'orphee') && renderChildSummaryCard(orphee, 'PEA Orphée', 'PEA_ORPHEE')}
      </div>

      {/* Positions & Transactions Table */}
      <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-950 border border-zinc-800 w-fit">
            <button
              type="button"
              onClick={() => setSubView('positions')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subView === 'positions'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Lignes Détenues ({combinedRows.length})
            </button>
            <button
              type="button"
              onClick={() => setSubView('transactions')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subView === 'transactions'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Journal des Transactions ({combinedTransactions.length})
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher un titre, symbole…"
              className="h-8 pl-8 pr-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-600"
            />
          </div>
        </div>

        {subView === 'positions' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-[11px] font-medium text-zinc-400 border-b border-zinc-800/80 bg-zinc-950/40">
                <tr>
                  {scope === 'compare' && <th className="py-3 px-5">Titulaire</th>}
                  <th className="py-3 px-5">Valeur & Symbole</th>
                  <th className="py-3 px-4 text-right">Quantité</th>
                  <th className="py-3 px-4 text-right">PRU Dilué</th>
                  <th className="py-3 px-4 text-right">Cours Euronext</th>
                  <th className="py-3 px-4 text-right">Valorisation</th>
                  <th className="py-3 px-5 text-right">+/- Value Latente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {combinedRows.length === 0 ? (
                  <tr>
                    <td colSpan={scope === 'compare' ? 7 : 6} className="py-10 text-center text-xs text-zinc-500">
                      Aucune ligne active trouvée.
                    </td>
                  </tr>
                ) : (
                  combinedRows.map((pos) => (
                    <tr key={`${pos.childName}-${pos.id}`} className="hover:bg-zinc-800/30 transition-colors">
                      {scope === 'compare' && (
                        <td className="py-3.5 px-5 text-xs font-medium text-sky-300 whitespace-nowrap">
                          {pos.childName}
                        </td>
                      )}
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-zinc-100">{pos.name}</div>
                        <div className="text-xs text-zinc-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono">{pos.ticker}</span>
                          <span>·</span>
                          <span>{pos.sector}</span>
                          {pos.bonusShares > 0 && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 text-emerald-400">
                                <Gift className="w-3 h-3" />
                                dont {pos.bonusShares} gratuite{pos.bonusShares > 1 ? 's' : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-zinc-200">
                        {pos.shares.toLocaleString('fr-FR')}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-zinc-400">
                        {formatEURGlobal(pos.pru)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <div className="text-zinc-200">{formatEURGlobal(pos.currentPrice)}</div>
                        {pos.isLiveQuote && (
                          <div
                            className={`text-[11px] ${
                              pos.dayChangePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {pos.dayChangePercent >= 0 ? '+' : ''}
                            {pos.dayChangePercent.toFixed(2)} %
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-zinc-100">
                        {formatEURGlobal(pos.totalValue)}
                      </td>
                      <td
                        className={`py-3.5 px-5 text-right font-mono tabular-nums ${
                          pos.latentGain >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        <div className="font-medium">
                          {formatEURGlobal(pos.latentGain, { showSign: true })}
                        </div>
                        <div className="text-[11px]">
                          {pos.latentGainPercent >= 0 ? '+' : ''}
                          {pos.latentGainPercent.toFixed(2)} %
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-[11px] font-medium text-zinc-400 border-b border-zinc-800/80 bg-zinc-950/40">
                <tr>
                  <th className="py-3 px-5">Date</th>
                  {scope === 'compare' && <th className="py-3 px-4">Compte</th>}
                  <th className="py-3 px-4">Nature</th>
                  <th className="py-3 px-4">Valeur</th>
                  <th className="py-3 px-4 text-right">Quantité</th>
                  <th className="py-3 px-4 text-right">Cours d'exécution</th>
                  <th className="py-3 px-5 text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {combinedTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-zinc-800/30 transition-colors">
                    <td className="py-3 px-5 font-mono tabular-nums text-xs text-zinc-300">
                      {tx.dateFormatted}
                    </td>
                    {scope === 'compare' && (
                      <td className="py-3 px-4 text-xs text-sky-300 font-medium">{tx.childName}</td>
                    )}
                    <td className="py-3 px-4 text-xs font-medium">
                      <span
                        className={
                          tx.type === 'Action gratuite'
                            ? 'text-emerald-400'
                            : tx.type === 'Vente'
                            ? 'text-amber-400'
                            : 'text-zinc-200'
                        }
                      >
                        {tx.type}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-zinc-200 font-medium">{tx.name}</div>
                      <div className="text-[11px] font-mono text-zinc-500">{tx.ticker}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">
                      {tx.quantity.toLocaleString('fr-FR')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-400">
                      {tx.type === 'Action gratuite' ? 'Attribution 0,00 €' : formatEURGlobal(tx.unitPrice)}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-medium text-zinc-100">
                      {formatEURGlobal(tx.totalAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
