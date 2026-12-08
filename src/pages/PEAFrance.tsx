import React, { useEffect, useState, useMemo } from 'react';
import {
  Search,
  TrendingUp,
  TrendingDown,
  Wallet,
  CheckCircle2,
  ArrowUpDown,
} from 'lucide-react';
import { loadPEAFrancePortfolio, ReconstructedPEAPortfolio, ReconstructedPosition } from '../services/peaJournalParser';
import {
  computeEnvelopeFiscalProfile,
  loadEnvelopeFiscalOverrides,
  EnvelopeFiscalOverridesMap,
} from '../services/financeAnalytics';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';
import FiscalPEACard from '../components/FiscalPEACard';
import AssetDetailDrawer from '../components/AssetDetailDrawer';
import EnvelopeCashBanner from '../components/EnvelopeCashBanner';
import PortfolioDailyPulseCard from '../components/PortfolioDailyPulseCard';
import { deriveDayChangeEurFromPct } from '../services/dailyPulseDomain';

export default function PEAFrance() {
  const { isPrivate, taxMode } = usePrivacy();
  const { syncVersion, overviewTotal } = usePortfolioTotals();
  const [portfolio, setPortfolio] = useState<ReconstructedPEAPortfolio | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'positions' | 'transactions'>('positions');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'value' | 'gain' | 'gainPct' | 'weight'>('value');
  const [selectedPosition, setSelectedPosition] = useState<ReconstructedPosition | null>(null);
  const [fiscalOverrides, setFiscalOverrides] = useState<EnvelopeFiscalOverridesMap>(() => loadEnvelopeFiscalOverrides());

  useEffect(() => {
    const onFiscalUpdate = () => setFiscalOverrides(loadEnvelopeFiscalOverrides());
    window.addEventListener('findash:fiscal-config-updated', onFiscalUpdate);
    return () => window.removeEventListener('findash:fiscal-config-updated', onFiscalUpdate);
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!portfolio) setLoading(true);
      try {
        const data = await loadPEAFrancePortfolio(undefined, false);
        if (mounted) setPortfolio(data);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [syncVersion]);

  const fiscal = useMemo(() => {
    if (!portfolio) return null;
    const stocksProfile = computeEnvelopeFiscalProfile(
      'PEA_FRANCE',
      portfolio.stocksLiveTotal,
      portfolio.latentGainTotal,
      fiscalOverrides
    );
    const totalAccountGross = portfolio.accountTotalValue;
    const totalAccountNet = Math.max(0, totalAccountGross - stocksProfile.estimatedTaxNow);
    const totalAccountNetAt5Years = Math.max(
      0,
      totalAccountGross - Math.max(0, portfolio.latentGainTotal) * 0.172
    );
    return {
      ...stocksProfile,
      totalAccountGross,
      totalAccountNet,
      totalAccountNetAt5Years,
    };
  }, [portfolio, fiscalOverrides]);

  const filteredPositions = useMemo(() => {
    if (!portfolio) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = portfolio.positions.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.ticker.toLowerCase().includes(q) ||
        p.sector.toLowerCase().includes(q)
    );
    return list.toSorted((a, b) => {
      if (sortBy === 'gain') return b.latentGain - a.latentGain;
      if (sortBy === 'gainPct') return b.latentGainPercent - a.latentGainPercent;
      if (sortBy === 'weight') return b.weightPercent - a.weightPercent;
      return b.totalValue - a.totalValue;
    });
  }, [portfolio, searchQuery, sortBy]);

  const filteredTransactions = useMemo(() => {
    if (!portfolio) return [];
    const q = searchQuery.trim().toLowerCase();
    return portfolio.transactions.filter(
      (tx) =>
        !q ||
        tx.name.toLowerCase().includes(q) ||
        tx.ticker.toLowerCase().includes(q) ||
        tx.type.toLowerCase().includes(q)
    );
  }, [portfolio, searchQuery]);

  if (loading && !portfolio) {
    return <DashboardPageSkeleton rows={5} />;
  }

  if (!portfolio || !fiscal) {
    return (
      <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-8 text-center text-sm text-zinc-400">
        Aucune donnée disponible dans l'onglet <span className="font-mono text-zinc-200">PEA_France</span>.
      </div>
    );
  }

  const displayedAccountTotal =
    taxMode === 'net' ? fiscal.totalAccountNet : fiscal.totalAccountGross;
  const displayedStocksValue =
    taxMode === 'net' ? fiscal.netValueNow : portfolio.stocksLiveTotal;
  const displayedLatentGain =
    taxMode === 'net' ? portfolio.latentGainTotal - fiscal.estimatedTaxNow : portfolio.latentGainTotal;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100">
            PEA France — Portefeuille Conjoint
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Reconstruction en direct depuis le journal <span className="font-mono text-zinc-300">PEA_France</span> · Réconcilié sans double comptage avec la ligne « PEA France » du bilan Patrimoine
          </p>
        </div>
        <div className="text-xs text-zinc-400 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Inclus dans Patrimoine Foyer (1 seule fois)</span>
        </div>
      </div>

      {/* Poche Cash PEA France (toujours visible en haut de page) */}
      <EnvelopeCashBanner
        pocketKey="PEA_FRANCE"
        stocksTotalEur={portfolio.stocksLiveTotal}
        sheetReconciledCash={portfolio.estimatedCash}
      />

      {/* Pouls du jour (barres % + double jauge vs CAC 40 + impact €) */}
      <PortfolioDailyPulseCard
        portfolioLabel="PEA France (Épouse)"
        defaultBenchmark="CAC40"
        storageKey="findash_daily_pulse_open_pea_france_v1"
        holdings={portfolio.positions.map((pos) => ({
          id: pos.id,
          ticker: pos.ticker,
          name: pos.name,
          currentValueEur: pos.totalValue,
          dayChangePct: pos.dayChangePercent,
          dayChangeEur: deriveDayChangeEurFromPct(pos.totalValue, pos.dayChangePercent),
          unitPrice: pos.currentPrice,
          weightPct: pos.weightPercent,
        }))}
      />

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            Valeur Totale du Compte ({taxMode === 'net' ? `Nette ${fiscal.isMature5Years ? 'PS 17,2 %' : 'PFU 30 % < 5 ans'}` : 'Brute'})
          </div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums ${
              isPrivate ? 'text-amber-400' : 'text-zinc-100'
            }`}
          >
            {formatEURGlobal(displayedAccountTotal)}
          </div>
          <div className="text-xs text-zinc-500 font-mono tabular-nums">
            {taxMode === 'net' && !fiscal.isMature5Years ? (
              <span className="text-emerald-400/90">
                À 5 ans ({fiscal.maturityLabelFr}) : {formatEURGlobal(fiscal.totalAccountNetAt5Years)} (+{formatEURGlobal(fiscal.taxSavingsAtMaturity)})
              </span>
            ) : (
              <>Réf. Patrimoine : {formatEURGlobal(portfolio.patrimoineReportedTotal || portfolio.accountTotalValue)}</>
            )}
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            Actions Cotées ({portfolio.positions.length} {portfolio.positions.length > 1 ? 'lignes' : 'ligne'})
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
            {formatEURGlobal(displayedStocksValue)}
          </div>
          <div className="text-xs text-zinc-500 font-mono tabular-nums">
            PRU investi : {formatEURGlobal(portfolio.totalInvestedActive)}
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-zinc-400" />
            <span>Liquidités Espèces Déduites</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
            {formatEURGlobal(portfolio.estimatedCash)}
          </div>
          <div className="text-xs text-zinc-500">
            {portfolio.accountTotalValue > 0
              ? `${((portfolio.estimatedCash / portfolio.accountTotalValue) * 100).toFixed(1)} % de poche espèces`
              : 'Solde espèces réconcilié'}
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            Plus-Value Latente & TRI (XIRR)
          </div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums flex items-center gap-1.5 ${
              displayedLatentGain >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {displayedLatentGain >= 0 ? (
              <TrendingUp className="w-5 h-5 shrink-0" />
            ) : (
              <TrendingDown className="w-5 h-5 shrink-0" />
            )}
            <span>{formatEURGlobal(displayedLatentGain, { showSign: true })}</span>
          </div>
          <div className="text-xs text-zinc-400 font-mono tabular-nums">
            {portfolio.latentGainPercent >= 0 ? '+' : ''}
            {portfolio.latentGainPercent.toFixed(2)} %
            {portfolio.xirrPct !== null && (
              <> · TRI : {portfolio.xirrPct >= 0 ? '+' : ''}{portfolio.xirrPct.toFixed(2)} %/an</>
            )}
          </div>
        </div>
      </div>

      {/* Accounting Reconciliation Bar */}
      <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="font-medium text-zinc-300">
            Ventilation comptable du compte PEA France
          </span>
          <span className="font-mono tabular-nums text-zinc-400">
            Actions ({formatEURGlobal(portfolio.stocksLiveTotal)}) + Espèces ({formatEURGlobal(portfolio.estimatedCash)}) = {formatEURGlobal(portfolio.accountTotalValue)}
          </span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-zinc-800 overflow-hidden flex">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{
              width: `${
                portfolio.accountTotalValue > 0
                  ? Math.min(100, (portfolio.stocksLiveTotal / portfolio.accountTotalValue) * 100)
                  : 100
              }%`,
            }}
          />
          <div
            className="h-full bg-sky-500/70 transition-all duration-300"
            style={{
              width: `${
                portfolio.accountTotalValue > 0
                  ? Math.max(0, (portfolio.estimatedCash / portfolio.accountTotalValue) * 100)
                  : 0
              }%`,
            }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-zinc-500">
          <span>Actions Euronext valorisées en temps réel · Versements nets : {formatEURGlobal(portfolio.netExternalCashInvested || portfolio.totalInvestedActive)}</span>
          <span>
            Dividendes perçus : {formatEURGlobal(portfolio.dividendsTotal)} · Frais cumulés : {formatEURGlobal(portfolio.feesTotal)}
          </span>
        </div>
      </div>

      {/* Plafond Légal 150 k€ & Cap Fiscal 5 Ans (06/2026 -> 06/2031) */}
      <FiscalPEACard
        accountType="PEA_FRANCE"
        totalInvested={portfolio.netExternalCashInvested || portfolio.totalInvestedActive}
        currentValuation={portfolio.accountTotalValue}
        latentGain={portfolio.latentGainTotal}
        customMaxLimit={150000}
      />

      {/* Main Table Card */}
      <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Segmented Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-950 border border-zinc-800 w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('positions')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'positions'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Positions en portefeuille ({portfolio.positions.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('transactions')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'transactions'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Journal des opérations ({portfolio.transactions.length})
            </button>
          </div>

          {/* Search + Sort */}
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrer un titre…"
                className="h-8 pl-8 pr-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-600"
              />
            </div>

            {activeTab === 'positions' && (
              <button
                type="button"
                onClick={() =>
                  setSortBy((prev) =>
                    prev === 'value' ? 'gain' : prev === 'gain' ? 'gainPct' : 'value'
                  )
                }
                className="h-8 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300 hover:text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                title="Changer le critère de tri"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400" />
                <span>
                  Tri : {sortBy === 'value' ? 'Valorisation' : sortBy === 'gain' ? 'P&L €' : 'P&L %'}
                </span>
              </button>
            )}
          </div>
        </div>

        {activeTab === 'positions' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-[11px] font-medium text-zinc-400 border-b border-zinc-800/80 bg-zinc-950/40">
                <tr>
                  <th className="py-3 px-5">Valeur</th>
                  <th className="py-3 px-4 text-right">Quantité</th>
                  <th className="py-3 px-4 text-right">PRU</th>
                  <th className="py-3 px-4 text-right">Cours Live</th>
                  <th className="py-3 px-4 text-right">Valorisation</th>
                  <th className="py-3 px-4 text-right">+/- Value</th>
                  <th className="py-3 px-5 text-right">Poids</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {filteredPositions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-zinc-500">
                      Aucune position active ne correspond à votre filtre.
                    </td>
                  </tr>
                ) : (
                  filteredPositions.map((pos) => (
                    <tr
                      key={pos.id}
                      onClick={() => setSelectedPosition(pos)}
                      className="hover:bg-zinc-800/40 transition-colors cursor-pointer group"
                    >
                      <td className="py-3.5 px-5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPosition(pos);
                          }}
                          className="text-left font-medium text-zinc-100 group-hover:text-emerald-400 transition-colors cursor-pointer"
                        >
                          {pos.name}
                        </button>
                        <div className="text-xs text-zinc-500 mt-0.5">
                          <span className="font-mono">{pos.ticker}</span> · {pos.sector}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-zinc-200">
                        {pos.shares.toLocaleString('fr-FR', { maximumFractionDigits: 4 })}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-zinc-400">
                        {formatEURGlobal(pos.pru)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <div className="text-zinc-200">{formatEURGlobal(pos.currentPrice, { bypassPrivacy: false })}</div>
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
                        className={`py-3.5 px-4 text-right font-mono tabular-nums ${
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
                      <td className="py-3.5 px-5 text-right font-mono tabular-nums text-zinc-400">
                        {pos.weightPercent.toFixed(1)} %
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
                  <th className="py-3 px-4">Opération</th>
                  <th className="py-3 px-4">Valeur</th>
                  <th className="py-3 px-4 text-right">Quantité</th>
                  <th className="py-3 px-4 text-right">Prix unitaire</th>
                  <th className="py-3 px-4 text-right">Frais</th>
                  <th className="py-3 px-5 text-right">Montant total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-zinc-500">
                      Aucune opération enregistrée.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-zinc-800/30 transition-colors">
                      <td className="py-3 px-5 font-mono tabular-nums text-xs text-zinc-300">
                        {tx.dateFormatted}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        <span
                          className={
                            tx.type === 'Achat'
                              ? 'text-sky-400'
                              : tx.type === 'Vente'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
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
                        {tx.quantity > 0 ? tx.quantity.toLocaleString('fr-FR') : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-400">
                        {tx.unitPrice > 0 ? formatEURGlobal(tx.unitPrice) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-500">
                        {tx.fees > 0 ? formatEURGlobal(tx.fees) : '0,00 €'}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-medium text-zinc-100">
                        {formatEURGlobal(tx.totalAmount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AssetDetailDrawer
        isOpen={!!selectedPosition}
        onClose={() => setSelectedPosition(null)}
        totalHouseholdNetWorthEur={overviewTotal}
        asset={
          selectedPosition
            ? {
                ticker: selectedPosition.ticker,
                name: selectedPosition.name,
                currency: 'EUR',
                sector: selectedPosition.sector,
                shares: selectedPosition.shares,
                pruEur: selectedPosition.pru,
                currentPriceEur: selectedPosition.currentPrice,
                totalValueEur: selectedPosition.totalValue,
                totalInvestedEur: selectedPosition.totalInvested,
                latentGainEur: selectedPosition.latentGain,
                latentGainPct: selectedPosition.latentGainPercent,
                dividendsReceivedEur: 0,
                envelopes: [
                  {
                    envelope: 'PEA France (Conjoint)',
                    shares: selectedPosition.shares,
                    valueEur: selectedPosition.totalValue,
                    investedEur: selectedPosition.totalInvested,
                    gainEur: selectedPosition.latentGain,
                    gainPct: selectedPosition.latentGainPercent,
                  },
                ],
                transactions: portfolio.transactions
                  .filter(
                    (tx) =>
                      tx.ticker.toUpperCase() === selectedPosition.ticker.toUpperCase() ||
                      tx.name.toLowerCase() === selectedPosition.name.toLowerCase()
                  )
                  .map((tx) => ({
                    date: tx.dateFormatted,
                    type: tx.type,
                    envelope: 'PEA France',
                    quantity: tx.quantity > 0 ? tx.quantity : undefined,
                    unitPrice: tx.unitPrice > 0 ? tx.unitPrice : undefined,
                    totalEur: tx.totalAmount,
                  })),
              }
            : null
        }
      />
    </div>
  );
}
