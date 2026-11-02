import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Layers,
  Search,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  Globe2,
} from 'lucide-react';
import {
  fetchSheetData,
  parseNumericString,
  parseFinancialDate,
} from '../services/googleSheets';
import { fetchStockQuotes, fetchMarketSummary } from '../services/marketApi';
import { loadPEAFrancePortfolio } from '../services/peaJournalParser';
import {
  classifyEquityAsset,
  computeNetFiscalMetrics,
  calculateXIRR,
  CashflowEntry,
  FiscalRegime,
} from '../services/financeAnalytics';
import { usePrivacy, formatEURGlobal, formatUSDGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';

interface BrokerHoldingSlice {
  envelope: 'PEA Principal' | 'PEA France' | 'PEA-PME' | 'CTO' | 'Revolut';
  regime: FiscalRegime;
  path: string;
  shares: number;
  valueEur: number;
  investedEur: number;
  valueOriginalCurrency?: number;
  currency: 'EUR' | 'USD';
}

interface ConsolidatedHolding {
  canonicalKey: string;
  ticker: string;
  name: string;
  sector: string;
  region: string;
  assetType: 'Action' | 'ETF' | 'BDC';
  currency: 'EUR' | 'USD';
  indexTheme?: string;
  totalShares: number;
  totalValueEur: number;
  totalInvestedEur: number;
  latentGainEur: number;
  latentGainPct: number;
  weightPct: number;
  slices: BrokerHoldingSlice[];
}

export default function ActionsConsolidees() {
  const { taxMode } = usePrivacy();
  const { syncVersion } = usePortfolioTotals();
  const [includeSpousePea, setIncludeSpousePea] = useState(true);
  const [loading, setLoading] = useState(true);
  const [rawHoldings, setRawHoldings] = useState<BrokerHoldingSliceAndMeta[]>([]);
  const [cashflowsPersonal, setCashflowsPersonal] = useState<CashflowEntry[]>([]);
  const [cashflowsSpouse, setCashflowsSpouse] = useState<CashflowEntry[]>([]);
  const [eurUsdRate, setEurUsdRate] = useState(1.085);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'Action' | 'ETF' | 'USD'>('ALL');

  interface BrokerHoldingSliceAndMeta extends BrokerHoldingSlice {
    rawTicker: string;
    rawName: string;
  }

  useEffect(() => {
    let mounted = true;
    const loadAll = async () => {
      if (rawHoldings.length === 0) setLoading(true);
      try {
        const [
          peaRows,
          ctoPmeRows,
          revolutRows,
          peaTxRows,
          ctoTxRows,
          peaFrancePf,
          marketSum,
        ] = await Promise.all([
          fetchSheetData('Travail_PEA').catch(() => []),
          fetchSheetData('Travail_CTO_PEAPME').catch(() => []),
          fetchSheetData('Revolut_action_data').catch(() => []),
          fetchSheetData('Actions PEA').catch(() => []),
          fetchSheetData('Actions_CTO_PEA_PME').catch(() => []),
          loadPEAFrancePortfolio().catch(() => null),
          fetchMarketSummary().catch(() => null),
        ]);

        const fx = marketSum?.eurUsd?.rate || 1.085;
        const collected: BrokerHoldingSliceAndMeta[] = [];

        // 1. PEA Principal
        peaRows.forEach((r: any) => {
          const shares = Number(parseNumericString(r['Nombre Actions']) || 0);
          const val = Number(parseNumericString(r['Valeur Totale']) || 0);
          const pru = Number(parseNumericString(r['PRU'] ?? r['Prix Revient']) || 0);
          const gainCol = parseNumericString(r['Gain/Perte'] ?? r['Plus-Value']);
          const nom = String(r['Nom'] || r['Société'] || r['Ticker'] || '').trim();
          const ticker = String(r['Ticker'] || r['Symbole'] || nom).trim();
          if (shares > 0.0001 && val > 0 && nom && !nom.toLowerCase().includes('chargement')) {
            const invested =
              pru > 0
                ? shares * pru
                : typeof gainCol === 'number'
                ? val - gainCol
                : val;
            collected.push({
              envelope: 'PEA Principal',
              regime: 'PEA',
              path: '/pea',
              rawTicker: ticker,
              rawName: nom,
              shares,
              valueEur: val,
              investedEur: invested,
              currency: 'EUR',
            });
          }
        });

        // 2. CTO & PEA-PME
        ctoPmeRows.forEach((r: any) => {
          const shares = Number(parseNumericString(r['Nombre Actions']) || 0);
          const val = Number(parseNumericString(r['Valeur Totale']) || 0);
          const pru = Number(parseNumericString(r['PRU'] ?? r['Prix Revient']) || 0);
          const compte = String(r['Compte'] || '').toLowerCase();
          const nom = String(r['Nom'] || r['Société'] || r['Ticker'] || '').trim();
          const ticker = String(r['Ticker'] || r['Symbole'] || nom).trim();
          if (shares > 0.0001 && val > 0 && nom && !nom.toLowerCase().includes('chargement')) {
            const isPme = compte.includes('pme') || compte.includes('pea pme');
            collected.push({
              envelope: isPme ? 'PEA-PME' : 'CTO',
              regime: isPme ? 'PEA' : 'CTO_PFU',
              path: isPme ? '/pea-pme' : '/cto',
              rawTicker: ticker,
              rawName: nom,
              shares,
              valueEur: val,
              investedEur: pru > 0 ? shares * pru : val,
              currency: 'EUR',
            });
          }
        });

        // 3. Revolut (US & EU stocks with live quotes)
        const revAcc: Record<
          string,
          { shares: number; costEur: number; costOrig: number; isUsd: boolean; fallbackValEur: number }
        > = {};
        const revFlows: CashflowEntry[] = [];

        revolutRows.forEach((r: any) => {
          const ticker = String(r['Ticker'] || '').trim().toUpperCase();
          if (!ticker) return;
          const type = String(r['Type transaction'] || r['Type'] || '').toUpperCase();
          const qty = Math.abs(Number(parseNumericString(r['Quantité'] ?? r['Nombre Actions'] ?? 0) || 0));
          const amtOrig = Math.abs(Number(parseNumericString(r['Montant Total'] ?? r['Total'] ?? r['Cout total'] ?? 0) || 0));
          const rowFx = Number(parseNumericString(r['Taux de change (FX)'] ?? r['FX']) || fx);
          const dev = String(r['Devise'] || '').toUpperCase();
          const isEur = ticker === 'DXSA' || ticker === 'EXSG' || dev.includes('EUR');
          const amtEur = isEur ? amtOrig : rowFx > 0 ? amtOrig / rowFx : amtOrig;
          const dObj = parseFinancialDate(r['DAte'] || r['Date'], r['DAte fichier'] || r['Date fichier']);

          if (!revAcc[ticker]) {
            revAcc[ticker] = { shares: 0, costEur: 0, costOrig: 0, isUsd: !isEur, fallbackValEur: 0 };
          }

          if (type.includes('ACHAT') || type.includes('BUY')) {
            revAcc[ticker].shares += qty;
            revAcc[ticker].costEur += amtEur;
            revAcc[ticker].costOrig += amtOrig;
            if (amtEur > 0) revFlows.push({ date: dObj.timestamp, amount: -amtEur });
          } else if (type.includes('VENTE') || type.includes('SELL')) {
            const pruEur = revAcc[ticker].shares > 0 ? revAcc[ticker].costEur / revAcc[ticker].shares : 0;
            const pruOrig = revAcc[ticker].shares > 0 ? revAcc[ticker].costOrig / revAcc[ticker].shares : 0;
            revAcc[ticker].shares = Math.max(0, revAcc[ticker].shares - qty);
            revAcc[ticker].costEur = revAcc[ticker].shares * pruEur;
            revAcc[ticker].costOrig = revAcc[ticker].shares * pruOrig;
            if (amtEur > 0) revFlows.push({ date: dObj.timestamp, amount: amtEur });
          } else if (type.includes('DIV') && amtEur > 0) {
            revFlows.push({ date: dObj.timestamp, amount: amtEur });
          }

          const valEurCol = Number(parseNumericString(r['Valeur actuelle EUR'] ?? r['Valeur Totale EUR'] ?? r['Valeur EUR']) || 0);
          if (valEurCol > 0) revAcc[ticker].fallbackValEur = valEurCol;
        });

        const activeRevTickers = Object.keys(revAcc).filter((t) => revAcc[t].shares > 0.0001);
        const revQuotes = activeRevTickers.length > 0 ? await fetchStockQuotes(activeRevTickers).catch(() => ({})) : {};

        activeRevTickers.forEach((ticker) => {
          const item = revAcc[ticker];
          const q = revQuotes[ticker];
          let valueEur = item.fallbackValEur || item.costEur;
          let valueOrig = item.costOrig;
          if (q && q.price > 0) {
            valueOrig = item.shares * q.price;
            valueEur = item.isUsd ? (fx > 0 ? valueOrig / fx : valueOrig) : valueOrig;
          }
          collected.push({
            envelope: 'Revolut',
            regime: 'CTO_PFU',
            path: '/revolut',
            rawTicker: ticker,
            rawName: q?.name || ticker,
            shares: item.shares,
            valueEur,
            investedEur: item.costEur || valueEur,
            valueOriginalCurrency: valueOrig,
            currency: item.isUsd ? 'USD' : 'EUR',
          });
        });

        // 4. PEA France (Spouse)
        const spouseFlows: CashflowEntry[] = [];
        if (peaFrancePf) {
          peaFrancePf.positions.forEach((pos) => {
            collected.push({
              envelope: 'PEA France',
              regime: 'PEA',
              path: '/pea-france',
              rawTicker: pos.ticker,
              rawName: pos.name,
              shares: pos.shares,
              valueEur: pos.totalValue,
              investedEur: pos.totalInvested,
              currency: 'EUR',
            });
          });
          peaFrancePf.transactions.forEach((tx) => {
            if (tx.type === 'Achat' && tx.totalAmount > 0) {
              spouseFlows.push({ date: tx.timestamp, amount: -tx.totalAmount });
            } else if ((tx.type === 'Vente' || tx.type === 'Dividende') && tx.totalAmount > 0) {
              spouseFlows.push({ date: tx.timestamp, amount: tx.totalAmount });
            }
          });
        }

        // 5. Personal Cashflows from Actions PEA & Actions_CTO_PEA_PME for XIRR
        const persFlows: CashflowEntry[] = [...revFlows];
        [peaTxRows, ctoTxRows].forEach((txSheet) => {
          txSheet.forEach((r: any) => {
            const t = String(r['Type'] || '').trim().toLowerCase();
            const dObj = parseFinancialDate(r['Date'] || r['DAte']);
            if (dObj.year < 2005) return;
            const totalCol = Math.abs(
              Number(
                parseNumericString(
                  r['Total Cost'] ?? r['Montant Total'] ?? r['Total'] ?? r['Dividende'] ?? 0
                ) || 0
              )
            );
            const qty = Math.abs(Number(parseNumericString(r['Transacted Units'] ?? r['Quantité'] ?? r['Nombre'] ?? 0) || 0));
            const price = Math.abs(Number(parseNumericString(r['Cost per Unit'] ?? r['Prix'] ?? r['Cours'] ?? 0) || 0));
            const amt = totalCol > 0 ? totalCol : qty * price;
            if (amt <= 0) return;

            if (t === 'buy' || t.includes('achat')) {
              persFlows.push({ date: dObj.timestamp, amount: -amt });
            } else if (t === 'sell' || t.includes('vente') || t.startsWith('div')) {
              persFlows.push({ date: dObj.timestamp, amount: amt });
            }
          });
        });

        if (mounted) {
          setEurUsdRate(fx);
          setRawHoldings(collected);
          setCashflowsPersonal(persFlows);
          setCashflowsSpouse(spouseFlows);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    loadAll();
    return () => {
      mounted = false;
    };
  }, [syncVersion]);

  const {
    consolidatedList,
    totalGrossEur,
    totalNetEur,
    totalInvestedEur,
    totalLatentGainGross,
    totalLatentGainNet,
    usdSharePct,
    usdTotalOrig,
    sectorBreakdown,
    regionBreakdown,
    duplicateAlerts,
    xirrPct,
  } = useMemo(() => {
    const activeSlices = rawHoldings.filter(
      (h) => includeSpousePea || h.envelope !== 'PEA France'
    );

    const map = new Map<string, ConsolidatedHolding>();
    let sumGross = 0;
    let sumInvested = 0;
    let sumUsdEur = 0;
    let sumUsdOrig = 0;

    // Envelope-level gain aggregation for accurate fiscal net calculation
    const envTotals: Record<string, { gross: number; gain: number; regime: FiscalRegime }> = {};

    activeSlices.forEach((slice) => {
      const cls = classifyEquityAsset(slice.rawTicker, slice.rawName, slice.currency);
      sumGross += slice.valueEur;
      sumInvested += slice.investedEur;
      if (slice.currency === 'USD') {
        sumUsdEur += slice.valueEur;
        sumUsdOrig += slice.valueOriginalCurrency || slice.valueEur * eurUsdRate;
      }

      if (!envTotals[slice.envelope]) {
        envTotals[slice.envelope] = { gross: 0, gain: 0, regime: slice.regime };
      }
      envTotals[slice.envelope].gross += slice.valueEur;
      envTotals[slice.envelope].gain += slice.valueEur - slice.investedEur;

      let existing = map.get(cls.canonicalKey);
      if (!existing) {
        existing = {
          canonicalKey: cls.canonicalKey,
          ticker: cls.cleanTicker,
          name: cls.cleanName,
          sector: cls.sector,
          region: cls.region,
          assetType: cls.assetType,
          currency: cls.currency,
          indexTheme: cls.indexTheme,
          totalShares: 0,
          totalValueEur: 0,
          totalInvestedEur: 0,
          latentGainEur: 0,
          latentGainPct: 0,
          weightPct: 0,
          slices: [],
        };
        map.set(cls.canonicalKey, existing);
      }

      existing.totalShares += slice.shares;
      existing.totalValueEur += slice.valueEur;
      existing.totalInvestedEur += slice.investedEur;
      existing.slices.push(slice);
    });

    const list = Array.from(map.values()).map((item) => {
      const gain = item.totalValueEur - item.totalInvestedEur;
      return {
        ...item,
        latentGainEur: gain,
        latentGainPct: item.totalInvestedEur > 0 ? (gain / item.totalInvestedEur) * 100 : 0,
        weightPct: sumGross > 0 ? (item.totalValueEur / sumGross) * 100 : 0,
      };
    });

    list.sort((a, b) => b.totalValueEur - a.totalValueEur);

    let totalEstimatedTax = 0;
    Object.values(envTotals).forEach((env) => {
      totalEstimatedTax += computeNetFiscalMetrics(env.gross, env.gain, env.regime).estimatedTax;
    });

    const sectorMap = new Map<string, number>();
    const regionMap = new Map<string, number>();
    const indexThemeMap = new Map<string, ConsolidatedHolding[]>();

    list.forEach((h) => {
      sectorMap.set(h.sector, (sectorMap.get(h.sector) || 0) + h.totalValueEur);
      regionMap.set(h.region, (regionMap.get(h.region) || 0) + h.totalValueEur);
      if (h.indexTheme) {
        const arr = indexThemeMap.get(h.indexTheme) || [];
        arr.push(h);
        indexThemeMap.set(h.indexTheme, arr);
      }
    });

    const sectors = Array.from(sectorMap.entries())
      .map(([name, val]) => ({ name, value: val, pct: sumGross > 0 ? (val / sumGross) * 100 : 0 }))
      .sort((a, b) => b.value - a.value);

    const regions = Array.from(regionMap.entries())
      .map(([name, val]) => ({ name, value: val, pct: sumGross > 0 ? (val / sumGross) * 100 : 0 }))
      .sort((a, b) => b.value - a.value);

    // Duplicate & Overlap alerts
    const alerts: Array<{
      id: string;
      kind: 'Même valeur multi-courtiers' | 'Chevauchement indiciel ETF';
      title: string;
      envelopes: string;
      totalEur: number;
      weightPct: number;
    }> = [];

    list.forEach((h) => {
      const uniqueEnvs = Array.from(new Set(h.slices.map((s) => s.envelope)));
      if (uniqueEnvs.length > 1) {
        alerts.push({
          id: `dup-${h.canonicalKey}`,
          kind: 'Même valeur multi-courtiers',
          title: `${h.name} (${h.ticker})`,
          envelopes: uniqueEnvs.join(' · '),
          totalEur: h.totalValueEur,
          weightPct: h.weightPct,
        });
      }
    });

    indexThemeMap.forEach((items, theme) => {
      if (items.length > 1) {
        const combinedVal = items.reduce((acc, i) => acc + i.totalValueEur, 0);
        const envs = Array.from(new Set(items.flatMap((i) => i.slices.map((s) => s.envelope)))).join(' · ');
        alerts.push({
          id: `theme-${theme}`,
          kind: 'Chevauchement indiciel ETF',
          title: `Indice ${theme} (${items.map((i) => i.ticker).join(', ')})`,
          envelopes: envs,
          totalEur: combinedVal,
          weightPct: sumGross > 0 ? (combinedVal / sumGross) * 100 : 0,
        });
      }
    });

    // Global Equity XIRR
    const flows: CashflowEntry[] = [
      ...cashflowsPersonal,
      ...(includeSpousePea ? cashflowsSpouse : []),
    ];
    if (sumGross > 0) {
      flows.push({ date: Date.now(), amount: sumGross });
    }
    const computedXirr = calculateXIRR(flows);

    const grossGain = sumGross - sumInvested;

    return {
      consolidatedList: list,
      totalGrossEur: sumGross,
      totalNetEur: Math.max(0, sumGross - totalEstimatedTax),
      totalInvestedEur: sumInvested,
      totalLatentGainGross: grossGain,
      totalLatentGainNet: grossGain - totalEstimatedTax,
      usdSharePct: sumGross > 0 ? (sumUsdEur / sumGross) * 100 : 0,
      usdTotalOrig: sumUsdOrig,
      sectorBreakdown: sectors,
      regionBreakdown: regions,
      duplicateAlerts: alerts,
      xirrPct: computedXirr,
    };
  }, [rawHoldings, includeSpousePea, eurUsdRate, cashflowsPersonal, cashflowsSpouse]);

  const filteredHoldings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return consolidatedList.filter((h) => {
      if (typeFilter === 'Action' && h.assetType !== 'Action' && h.assetType !== 'BDC') return false;
      if (typeFilter === 'ETF' && h.assetType !== 'ETF') return false;
      if (typeFilter === 'USD' && h.currency !== 'USD') return false;
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        h.ticker.toLowerCase().includes(q) ||
        h.sector.toLowerCase().includes(q) ||
        h.region.toLowerCase().includes(q) ||
        h.slices.some((s) => s.envelope.toLowerCase().includes(q))
      );
    });
  }, [consolidatedList, searchQuery, typeFilter]);

  if (loading && rawHoldings.length === 0) {
    return <DashboardPageSkeleton rows={8} />;
  }

  const displayedTotal = taxMode === 'net' ? totalNetEur : totalGrossEur;
  const displayedGain = taxMode === 'net' ? totalLatentGainNet : totalLatentGainGross;
  const gainPct = totalInvestedEur > 0 ? (displayedGain / totalInvestedEur) * 100 : 0;
  const top10 = consolidatedList.slice(0, 10);

  return (
    <div className="space-y-8">
      {/* Header & Scope Toggle */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100 flex items-center gap-2.5">
            <Layers className="w-6 h-6 text-emerald-400 shrink-0" />
            <span>Toutes mes Actions & ETF</span>
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Vue consolidée multi-courtiers ({includeSpousePea ? 'PEA · PEA France · PEA-PME · CTO · Revolut' : 'PEA · PEA-PME · CTO · Revolut'}) · Comptes enfants exclus
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 w-fit">
          <button
            type="button"
            onClick={() => setIncludeSpousePea(false)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              !includeSpousePea ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Périmètre Personnel
          </button>
          <button
            type="button"
            onClick={() => setIncludeSpousePea(true)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              includeSpousePea ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Foyer (+ PEA France)
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            Encours Boursier Consolidé ({taxMode === 'net' ? 'Net fiscal' : 'Brut'})
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
            {formatEURGlobal(displayedTotal)}
          </div>
          <div className="text-xs text-zinc-500 font-mono tabular-nums">
            {consolidatedList.length} lignes uniques · PRU : {formatEURGlobal(totalInvestedEur)}
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            Plus-Value Latente ({taxMode === 'net' ? 'Après PS/PFU' : 'Brute'})
          </div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums flex items-center gap-1.5 ${
              displayedGain >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {displayedGain >= 0 ? (
              <TrendingUp className="w-5 h-5 shrink-0" />
            ) : (
              <TrendingDown className="w-5 h-5 shrink-0" />
            )}
            <span>{formatEURGlobal(displayedGain, { showSign: true })}</span>
          </div>
          <div className="text-xs font-mono tabular-nums text-zinc-400">
            {gainPct >= 0 ? '+' : ''}
            {gainPct.toFixed(2)} % sur capital investi
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
            <Globe2 className="w-3.5 h-3.5 text-zinc-400" />
            <span>Exposition Devises (EUR / USD)</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
            {(100 - usdSharePct).toFixed(1)} % EUR · {usdSharePct.toFixed(1)} % USD
          </div>
          <div className="text-xs text-zinc-500 font-mono tabular-nums">
            Poche USD : {formatUSDGlobal(usdTotalOrig)} (FX {eurUsdRate.toFixed(3)})
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            TRI Annualisé Réel (XIRR Actions)
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
            {xirrPct !== null ? `${xirrPct >= 0 ? '+' : ''}${xirrPct.toFixed(2)} % / an` : `${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(2)} %`}
          </div>
          <div className="text-xs text-zinc-500">
            {xirrPct !== null
              ? 'Pondéré par les dates exactes de flux'
              : 'Rendement global sur PRU'}
          </div>
        </div>
      </div>

      {/* Top 10 Convictions + Sector / Geography Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Top 10 Convictions */}
        <div className="lg:col-span-7 bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between mb-5">
              <h2 className="text-base font-semibold text-zinc-100">
                Top 10 Convictions Tous Courtiers
              </h2>
              <span className="text-xs font-mono tabular-nums text-zinc-400">
                {top10.reduce((s, i) => s + i.weightPct, 0).toFixed(1)} % du portefeuille actions
              </span>
            </div>

            <div className="space-y-3.5">
              {top10.map((item, index) => (
                <div key={item.canonicalKey} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono tabular-nums text-zinc-500 w-5 shrink-0">
                        {String(index + 1).padStart(2, '0')}.
                      </span>
                      <span className="font-medium text-zinc-100 truncate">{item.name}</span>
                      <span className="text-zinc-500 truncate hidden sm:inline">
                        · {Array.from(new Set(item.slices.map((s) => s.envelope))).join(', ')}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                      <span className="text-zinc-200 font-medium">
                        {formatEURGlobal(item.totalValueEur, { decimals: 0 })}
                      </span>
                      <span className="text-emerald-400 w-12 text-right">
                        {item.weightPct.toFixed(1)} %
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-800/90 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500/80"
                      style={{ width: `${Math.min(100, item.weightPct * 3)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Sector & Geography Allocation */}
        <div className="lg:col-span-5 bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-6 space-y-6">
          <div>
            <h2 className="text-base font-semibold text-zinc-100 mb-4">
              Exposition Sectorielle
            </h2>
            <div className="space-y-2.5">
              {sectorBreakdown.slice(0, 6).map((sec) => (
                <div key={sec.name} className="flex items-center justify-between text-xs gap-3">
                  <span className="text-zinc-300 truncate">{sec.name}</span>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-zinc-400">{formatEURGlobal(sec.value, { decimals: 0 })}</span>
                    <span className="text-zinc-100 w-12 text-right font-medium">
                      {sec.pct.toFixed(1)} %
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-5 border-t border-zinc-800/80">
            <h2 className="text-base font-semibold text-zinc-100 mb-4">
              Répartition Géographique Réelle
            </h2>
            <div className="space-y-2.5">
              {regionBreakdown.map((reg) => (
                <div key={reg.name} className="flex items-center justify-between text-xs gap-3">
                  <span className="text-zinc-300">{reg.name}</span>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-zinc-400">{formatEURGlobal(reg.value, { decimals: 0 })}</span>
                    <span className="text-zinc-100 w-12 text-right font-medium">
                      {reg.pct.toFixed(1)} %
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Duplicate & ETF Overlap Detector */}
      {duplicateAlerts.length > 0 && (
        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Doublons inter-courtiers & chevauchements d'indices détectés ({duplicateAlerts.length})
            </span>
          </div>
          <div className="divide-y divide-zinc-800/60">
            {duplicateAlerts.map((al) => (
              <div
                key={al.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-medium text-zinc-200">{al.title}</span>
                  <span className="text-zinc-500"> · {al.kind} · {al.envelopes}</span>
                </div>
                <div className="font-mono tabular-nums text-zinc-300 shrink-0">
                  {formatEURGlobal(al.totalEur, { decimals: 0 })} ({al.weightPct.toFixed(1)} %)
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Full Consolidated Equity Ledger */}
      <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-950 border border-zinc-800 w-fit">
            {(['ALL', 'Action', 'ETF', 'USD'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTypeFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  typeFilter === tab
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab === 'ALL'
                  ? `Toutes (${consolidatedList.length})`
                  : tab === 'Action'
                  ? 'Actions vives'
                  : tab === 'ETF'
                  ? 'ETF Indiciels'
                  : 'Valeurs USD'}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrer par nom, secteur, enveloppe…"
              className="h-8 pl-8 pr-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-600"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-[11px] font-medium text-zinc-400 border-b border-zinc-800/80 bg-zinc-950/40">
              <tr>
                <th className="py-3 px-5">Titre & Métadonnées</th>
                <th className="py-3 px-4">Enveloppe(s)</th>
                <th className="py-3 px-4 text-right">Quantité Totale</th>
                <th className="py-3 px-4 text-right">Valorisation EUR</th>
                <th className="py-3 px-4 text-right">+/- Value</th>
                <th className="py-3 px-5 text-right">Poids</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {filteredHoldings.map((h) => (
                <tr key={h.canonicalKey} className="hover:bg-zinc-800/30 transition-colors">
                  <td className="py-3.5 px-5">
                    <div className="font-medium text-zinc-100">{h.name}</div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      <span className="font-mono">{h.ticker}</span> · {h.sector} · {h.region} · {h.currency}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-zinc-300">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {h.slices.map((s, i) => (
                        <React.Fragment key={`${s.envelope}-${i}`}>
                          {i > 0 && <span className="text-zinc-600">·</span>}
                          <Link
                            to={s.path}
                            className="hover:text-emerald-400 hover:underline transition-colors whitespace-nowrap"
                          >
                            {s.envelope}
                          </Link>
                        </React.Fragment>
                      ))}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-zinc-200">
                    {h.totalShares.toLocaleString('fr-FR', { maximumFractionDigits: 3 })}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-zinc-100">
                    {formatEURGlobal(h.totalValueEur)}
                  </td>
                  <td
                    className={`py-3.5 px-4 text-right font-mono tabular-nums ${
                      h.latentGainEur >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    <div>{formatEURGlobal(h.latentGainEur, { showSign: true })}</div>
                    <div className="text-[11px]">
                      {h.latentGainPct >= 0 ? '+' : ''}
                      {h.latentGainPct.toFixed(1)} %
                    </div>
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono tabular-nums text-zinc-400">
                    {h.weightPct.toFixed(2)} %
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
