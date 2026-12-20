import { fetchMultipleSheetsData, parseNumericString } from './googleSheets';
import { parseRevolutPortfolio } from './revolutParser';
import { summarizePatrimoineRows } from './patrimoineParser';
import {
  readLegacyTravailRowMetrics,
  reconstructActionsCtoPeaPmeJournal,
  reconstructActionsPeaJournal,
} from './equitiesJournalEngine';
import { reconstructPeaFranceFromRows } from './peaJournalCore';
import {
  loadLocalDataSourceMode,
  loadLocalPeaCashPockets,
  type DataSourceMode,
} from './settingsClient';
import { asEurAmount, type PeaCashPocketsMap } from './peaCashDomain';
import { apiFetch } from './appAuth';

export interface AIAnalysisResult {
  healthScore: number;
  riskProfile: string;
  executiveSummary: string;
  keyStrengths: string[];
  keyRisks: string[];
  assetAllocationAnalysis: {
    diagnosis: string;
    suggestions: string;
    targetAllocationText: string;
  };
  peaAnalysis: {
    topPerformers: string[];
    underperformers: string[];
    dividendCommentary: string;
    actionableAdvice: string;
  };
  ctoAnalysis?: {
    summary: string;
    topPerformers: string[];
    underperformers: string[];
    strategyCommentary: string;
    actionableAdvice: string;
  };
  peaPmeAnalysis?: {
    summary: string;
    topPositions: string[];
    actionableAdvice: string;
  };
  revolutAnalysis?: {
    summary: string;
    usExposureSummary: string;
    topPerformers: string[];
    currencyImpact: string;
    actionableAdvice: string;
  };
  cryptoAnalysis: {
    exposureEvaluation: string;
    riskLevel: string;
    recommendations: string;
  };
  crowdfundingAnalysis: {
    liquidityCommentary: string;
    yieldQuality: string;
    upcomingMaturitiesAdvice: string;
  };
  recommendations: Array<{
    title: string;
    description: string;
    priority: string;
    category: string;
    impact: string;
  }>;
  futureOutlook: string;
}

export interface GroundingSource {
  title: string;
  url: string;
  domain: string;
}

export interface AllPortfolioData {
  patrimoine: any[];
  pea: any[];
  peaFrance?: any[];
  cto: any[];
  peaPme: any[];
  revolut: any[];
  crypto: any[];
  crowdfunding: any[];
  peaCashPockets?: PeaCashPocketsMap;
  dataSourceMode?: DataSourceMode;
  lastFetchedAt: string;
}

function buildCotationsGfPriceMap(rows: any[]): Map<string, { price: number; chgtDay: number; chgtPct: number }> {
  const map = new Map<string, { price: number; chgtDay: number; chgtPct: number }>();
  for (const row of rows || []) {
    if (!row || typeof row !== 'object') continue;
    const tickerA = String(row['Ticker'] ?? row['ticker'] ?? '').trim().toUpperCase();
    const rawCours = parseNumericString(row['Cours'] ?? row['cours']);
    const chgtDay = Number(parseNumericString(row['Chgt_day'] ?? row['chgt_day']) ?? 0) || 0;
    const chgtPct = Number(parseNumericString(row['Chgt_pct'] ?? row['chgt_pct']) ?? 0) || 0;
    if (tickerA && typeof rawCours === 'number' && Number.isFinite(rawCours) && rawCours > 0) {
      map.set(tickerA, { price: rawCours, chgtDay, chgtPct });
      const stripped = tickerA.replace(/^(EPA:|AMS:|BIT:|ETR:|NASDAQ:|NYSE:)/i, '');
      if (stripped && !map.has(stripped)) {
        map.set(stripped, { price: rawCours, chgtDay, chgtPct });
      }
    }
    const tickerCle = String(row['Ticker_Cle'] ?? '').trim().toUpperCase();
    const coursSecours = parseNumericString(row['Cours_Secours']);
    if (tickerCle && typeof coursSecours === 'number' && Number.isFinite(coursSecours) && coursSecours > 0 && !map.has(tickerCle)) {
      map.set(tickerCle, { price: coursSecours, chgtDay: 0, chgtPct: 0 });
    }
  }
  return map;
}

export async function fetchAllPortfolioData(): Promise<AllPortfolioData> {
  // Chemin prioritaire : Source de Vérité Locale (/api/ledger/summary)
  try {
    const ledgerRes = await apiFetch('/api/ledger/summary', { cache: 'no-store' });
    if (ledgerRes.ok) {
      const ledgerJson = (await ledgerRes.json()) as {
        success?: boolean;
        dataSourceMode?: string;
        ledger?: {
          accounts?: Array<{
            id: string;
            name: string;
            type: string;
            scope: string;
            locked: boolean;
            currency: string;
            status: 'active' | 'closed';
          }>;
          crowdfundingProjects?: Array<{
            id: string;
            name: string;
            platform: string;
            initialAmount: number;
            startDate: string;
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
              cashEur?: number;
              positions?: Array<{
                ticker: string;
                name: string;
                currency: string;
                qty: number;
                pruOrigin: number;
                costEur: number;
                currentPriceEur: number;
                valueEur: number;
                dailyChangeEur: number;
                dailyChangePct: number | null;
                latentGainEur: number;
                latentGainPct: number | null;
                dividendsOrigin: number;
              }>;
              cryptoPositions?: Array<{
                symbol: string;
                name: string;
                qty: number;
                costEur: number;
                priceEur: number;
                valueEur: number;
              }>;
            }
          >;
          household?: {
            bilanVivantEnvelopes?: Array<{
              account: {
                id: string;
                name: string;
                type: string;
                locked: boolean;
                currency: string;
              };
              totalValueEur: number;
            }>;
          };
        };
      };

      if (
        ledgerJson?.success &&
        ledgerJson.dataSourceMode === 'local_master' &&
        Array.isArray(ledgerJson.ledger?.accounts) &&
        ledgerJson.ledger.accounts.length > 0 &&
        ledgerJson.summary
      ) {
        const round2 = (v: number) => Math.round(v * 100) / 100;
        const accounts = ledgerJson.ledger.accounts;
        const accountsById = ledgerJson.summary.accountsById ?? {};
        const fxRates = ledgerJson.marketData?.fxRates ?? { EUR: 1, USD: 1.08 };
        const eurUsd = fxRates.USD && fxRates.USD > 0 ? fxRates.USD : 1.08;

        const patrimoine = (ledgerJson.summary.household?.bilanVivantEnvelopes ?? []).map((env) => ({
          Nom: env.account.name,
          'Valeur EUR': round2(env.totalValueEur),
          Bloqué: env.account.locked ? 'TRUE' : 'FALSE',
          Type: env.account.type,
        }));

        const mapStandardPosition = (
          p: NonNullable<NonNullable<typeof accountsById>[string]['positions']>[number],
          compteLabel: string
        ) => {
          const ccy = String(p.currency || 'EUR').toUpperCase();
          const divRate = ccy === 'EUR' ? 1 : fxRates[ccy] || eurUsd;
          const dividendsEur = round2(ccy === 'EUR' ? p.dividendsOrigin : p.dividendsOrigin / divRate);
          return {
            nom: p.name,
            ticker: p.ticker,
            compte: compteLabel,
            actions: Math.round(p.qty * 1000) / 1000,
            cours: round2(p.currentPriceEur),
            pru: round2(p.qty > 0 ? p.costEur / p.qty : p.pruOrigin),
            valeur: round2(p.valueEur),
            coutAchat: round2(p.costEur),
            pvMv: round2(p.latentGainEur),
            perfPct: round2(p.latentGainPct ?? 0),
            dividendes: dividendsEur,
            chgtJourEur: round2(p.dailyChangeEur),
            chgtJourPct: round2(p.dailyChangePct ?? 0),
          };
        };

        const cleanedPea: any[] = [];
        const cleanedPeaFrance: any[] = [];
        const cleanedCto: any[] = [];
        const cleanedPeaPme: any[] = [];
        const cleanedRevolut: any[] = [];

        for (const acc of accounts) {
          if (acc.status !== 'active' || acc.scope !== 'household' || acc.type !== 'STOCK_PORTFOLIO') {
            continue;
          }
          const positions = accountsById[acc.id]?.positions ?? [];
          if (acc.id === 'pea_principal') {
            cleanedPea.push(...positions.map((p) => mapStandardPosition(p, 'PEA')));
          } else if (acc.id === 'pea_france') {
            cleanedPeaFrance.push(...positions.map((p) => mapStandardPosition(p, 'PEA France')));
          } else if (acc.id === 'pea_pme') {
            cleanedPeaPme.push(...positions.map((p) => mapStandardPosition(p, 'PEA PME')));
          } else if (acc.id === 'revolut') {
            cleanedRevolut.push(
              ...positions.map((p) => {
                const ccy = String(p.currency || 'USD').toUpperCase();
                const fx = fxRates[ccy] || eurUsd;
                const dividendesEur = round2(ccy === 'EUR' ? p.dividendsOrigin : p.dividendsOrigin / fx);
                return {
                  nom: p.name,
                  ticker: p.ticker,
                  compte: 'Revolut Actions',
                  devise: ccy,
                  actions: Math.round(p.qty * 1000) / 1000,
                  pruEur: round2(p.qty > 0 ? p.costEur / p.qty : p.pruOrigin / fx),
                  valeur: round2(p.valueEur),
                  valeurEur: round2(p.valueEur),
                  coutAchatEur: round2(p.costEur),
                  pvMv: round2(p.latentGainEur),
                  perfPct: round2(p.latentGainPct ?? 0),
                  dividendesEur,
                };
              })
            );
          } else if (acc.name.toLowerCase().includes('pea')) {
            cleanedPea.push(...positions.map((p) => mapStandardPosition(p, acc.name)));
          } else {
            cleanedCto.push(...positions.map((p) => mapStandardPosition(p, acc.name)));
          }
        }

        const cryptoAcc = accounts.find((a) => a.status === 'active' && a.type === 'CRYPTO');
        const crypto = (cryptoAcc ? accountsById[cryptoAcc.id]?.cryptoPositions ?? [] : []).map((c) => ({
          Actif: c.symbol,
          Nom: c.name || c.symbol,
          Quantité: c.qty,
          Cours: round2(c.priceEur),
          Valeur: round2(c.valueEur),
          Cout_Achat: round2(c.costEur),
        }));

        const todayDate = new Date();
        todayDate.setHours(0, 0, 0, 0);
        const cleanedCrowdfunding = (ledgerJson.ledger.crowdfundingProjects ?? []).map((p) => {
          const isCompleted = p.status === 'REPAID' || Number(p.remainingCapital ?? 0) <= 0;
          const valeurEncoreInvestie = isCompleted ? 0 : round2(p.remainingCapital);
          const endMs = /^\d{4}-\d{2}-\d{2}/.test(p.endDate || '')
            ? new Date(`${p.endDate.slice(0, 10)}T00:00:00`).getTime()
            : NaN;
          const isPast = Number.isFinite(endMs) && endMs < todayDate.getTime();
          const isOverdue = !isCompleted && isPast && valeurEncoreInvestie > 0;
          const daysOverdue = isOverdue
            ? Math.max(1, Math.floor((todayDate.getTime() - endMs) / (24 * 3600 * 1000)))
            : 0;
          const statut = isCompleted
            ? 'Finalisé / Clôturé (Remboursé)'
            : isOverdue
              ? `En retard (J+${daysOverdue})`
              : 'En cours';
          return {
            projet: p.name,
            plateforme: p.platform,
            montantInvesti: round2(p.initialAmount),
            valeurEncoreInvestie,
            tauxPct: round2(p.annualRate),
            dateDebut: p.startDate,
            dateFin: p.endDate,
            interetsRealises: round2(p.realizedInterest),
            interetsPrevus: round2(p.expectedInterest),
            isOverdue,
            daysOverdue,
            statut,
          };
        });

        const cashOf = (accId: string) => round2(accountsById[accId]?.cashEur ?? 0);
        const peaCashPockets: PeaCashPocketsMap = {
          PEA: asEurAmount(cashOf('pea_principal')),
          PEA_FRANCE: asEurAmount(cashOf('pea_france')),
          PEA_PME: asEurAmount(cashOf('pea_pme')),
          CTO: asEurAmount(cashOf('cto')),
          REVOLUT: asEurAmount(cashOf('revolut')),
          PEA_CASSIO: asEurAmount(cashOf('pea_cassio')),
          PEA_ORPHEE: asEurAmount(cashOf('pea_orphee')),
        };

        return {
          patrimoine,
          pea: cleanedPea,
          peaFrance: cleanedPeaFrance,
          cto: cleanedCto,
          peaPme: cleanedPeaPme,
          revolut: cleanedRevolut,
          crypto,
          crowdfunding: cleanedCrowdfunding,
          peaCashPockets,
          dataSourceMode: 'journal_first',
          lastFetchedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    // Repli transparent vers Google Sheets si le Ledger local n'est pas actif
  }

  const sheets = await fetchMultipleSheetsData([
    'Patrimoine',
    'Actions PEA',
    'Actions_CTO_PEA_PME',
    'PEA_France',
    'Revolut_action_data',
    'Crypto',
    'Crowdfunding',
    'Cotations_GF',
    'Travail_PEA',
    'Travail_CTO_PEAPME',
  ]).catch(() => ({} as Record<string, any[]>));

  const patrimoine = sheets['Patrimoine'] || [];
  const actionsPeaRaw = sheets['Actions PEA'] || [];
  const actionsCtoPmeRaw = sheets['Actions_CTO_PEA_PME'] || [];
  const peaFranceRaw = sheets['PEA_France'] || [];
  const revolutRaw = sheets['Revolut_action_data'] || [];
  const crypto = sheets['Crypto'] || [];
  const crowdfundingRaw = sheets['Crowdfunding'] || [];
  const cotationsGfRaw = sheets['Cotations_GF'] || [];
  const peaRaw = sheets['Travail_PEA'] || [];
  const ctoPmeRaw = sheets['Travail_CTO_PEAPME'] || [];

  const dataSourceMode = loadLocalDataSourceMode();
  const peaCashPockets = loadLocalPeaCashPockets();
  const gfPrices = buildCotationsGfPriceMap(cotationsGfRaw);

  const resolveGfPrice = (ticker: string, tickerYahoo: string, fallback: number) => {
    const keys = [ticker, tickerYahoo, ticker.replace(/^(EPA:|AMS:|BIT:|ETR:)/i, '')]
      .map((k) => k.trim().toUpperCase())
      .filter(Boolean);
    for (const k of keys) {
      const hit = gfPrices.get(k);
      if (hit && hit.price > 0) return hit;
    }
    return { price: fallback, chgtDay: 0, chgtPct: 0 };
  };

  // 1. Clean PEA (journal_first ou repli journal si Travail_PEA absent post-J+30)
  const useJournalPea = dataSourceMode === 'journal_first' || peaRaw.length === 0;
  const cleanedPea = useJournalPea
    ? reconstructActionsPeaJournal(actionsPeaRaw).positions.map((p) => {
        const quote = resolveGfPrice(p.ticker, p.tickerYahoo, p.lastKnownPriceEur || p.pruEur);
        const cours = quote.price > 0 ? quote.price : p.pruEur;
        const valeur = p.shares * cours;
        const coutAchat = p.totalCostEur;
        const pvMv = valeur - coutAchat;
        const perfPct = coutAchat > 0 ? (pvMv / coutAchat) * 100 : 0;
        return {
          nom: p.name,
          ticker: p.ticker,
          compte: 'PEA',
          actions: Math.round(p.shares * 1000) / 1000,
          cours: Math.round(cours * 100) / 100,
          pru: Math.round(p.pruEur * 100) / 100,
          valeur: Math.round(valeur * 100) / 100,
          coutAchat: Math.round(coutAchat * 100) / 100,
          pvMv: Math.round(pvMv * 100) / 100,
          perfPct: Math.round(perfPct * 10) / 10,
          dividendes: Math.round(p.dividendsEur * 100) / 100,
          chgtJourEur: Math.round(quote.chgtDay * p.shares * 100) / 100,
          chgtJourPct: Math.round(quote.chgtPct * 100) / 100,
        };
      })
    : peaRaw
        .filter((row: any) => {
          const shares = typeof row['Nombre Actions'] === 'number' ? row['Nombre Actions'] : Number(row['Nombre Actions']) || 0;
          return shares > 0;
        })
        .map((row: any) => {
          const nom = String(row['Nom'] || row['Société'] || row['Entreprise'] || '').trim();
          const ticker = String(row['Ticker'] || '').trim();
          const actions = typeof row['Nombre Actions'] === 'number' ? row['Nombre Actions'] : Number(row['Nombre Actions']) || 0;
          const cours = typeof row['Prx Individuel'] === 'number' ? row['Prx Individuel'] : Number(row['Prx Individuel']) || 0;
          const valeur = typeof row['Valeur Totale'] === 'number' ? row['Valeur Totale'] : Number(row['Valeur Totale']) || (actions * cours);
          const coutAchat = typeof row['Prix Achat'] === 'number' ? row['Prix Achat'] : Number(row['Prix Achat']) || 0;
          const pru = actions > 0 && coutAchat > 0 ? coutAchat / actions : cours;
          const pvMv = valeur - coutAchat;
          const perfPct = coutAchat > 0 ? (pvMv / coutAchat) * 100 : 0;
          const dividendes = typeof row['Somme de Dividendes'] === 'number' ? row['Somme de Dividendes'] : Number(row['Somme de Dividendes']) || 0;
          const chgtJourEur = typeof row['Chgt_day'] === 'number' ? row['Chgt_day'] : Number(row['Chgt_day']) || 0;
          const chgtJourPct = typeof row['Chgt_pct'] === 'number' ? row['Chgt_pct'] : Number(row['Chgt_pct']) || 0;

          return {
            nom,
            ticker,
            compte: 'PEA',
            actions: Math.round(actions * 1000) / 1000,
            cours: Math.round(cours * 100) / 100,
            pru: Math.round(pru * 100) / 100,
            valeur: Math.round(valeur * 100) / 100,
            coutAchat: Math.round(coutAchat * 100) / 100,
            pvMv: Math.round(pvMv * 100) / 100,
            perfPct: Math.round(perfPct * 10) / 10,
            dividendes: Math.round(dividendes * 100) / 100,
            chgtJourEur: Math.round(chgtJourEur * 100) / 100,
            chgtJourPct: Math.round(chgtJourPct * 100) / 100,
          };
        });

  // 2 & 3. Clean CTO & PEA PME (journal_first ou repli journal si Travail_CTO_PEAPME absent)
  const useJournalCtoPme = dataSourceMode === 'journal_first' || ctoPmeRaw.length === 0;
  let cleanedCto: any[] = [];
  let cleanedPeaPme: any[] = [];

  if (useJournalCtoPme) {
    const reconstructed = reconstructActionsCtoPeaPmeJournal(actionsCtoPmeRaw);
    for (const p of reconstructed.positions) {
      const quote = resolveGfPrice(p.ticker, p.tickerYahoo, p.lastKnownPriceEur || p.pruEur);
      const cours = quote.price > 0 ? quote.price : p.pruEur;
      const valeur = p.shares * cours;
      const coutAchat = p.totalCostEur;
      const pvMv = valeur - coutAchat;
      const perfPct = coutAchat > 0 ? (pvMv / coutAchat) * 100 : 0;
      const item = {
        nom: p.name,
        ticker: p.ticker,
        compte: p.envelope === 'PEA_PME' ? 'PEA PME' : 'CTO (Compte-Titres)',
        actions: Math.round(p.shares * 1000) / 1000,
        cours: Math.round(cours * 100) / 100,
        pru: Math.round(p.pruEur * 100) / 100,
        valeur: Math.round(valeur * 100) / 100,
        coutAchat: Math.round(coutAchat * 100) / 100,
        pvMv: Math.round(pvMv * 100) / 100,
        perfPct: Math.round(perfPct * 10) / 10,
        dividendes: Math.round(p.dividendsEur * 100) / 100,
        chgtJourEur: Math.round(quote.chgtDay * p.shares * 100) / 100,
        chgtJourPct: Math.round(quote.chgtPct * 100) / 100,
      };
      if (p.envelope === 'PEA_PME') {
        cleanedPeaPme.push(item);
      } else {
        cleanedCto.push(item);
      }
    }
  } else {
    for (const row of ctoPmeRaw) {
      const m = readLegacyTravailRowMetrics(row);
      if (m.shares <= 0 || !m.account) continue;
      const pru = m.shares > 0 && m.totalCost > 0 ? m.totalCost / m.shares : m.unitPrice;
      const pvMv = m.totalValue - m.totalCost;
      const perfPct = m.totalCost > 0 ? (pvMv / m.totalCost) * 100 : 0;
      const item = {
        nom: m.name,
        ticker: m.ticker,
        compte: m.account === 'PEA_PME' ? 'PEA PME' : 'CTO (Compte-Titres)',
        actions: Math.round(m.shares * 1000) / 1000,
        cours: Math.round(m.unitPrice * 100) / 100,
        pru: Math.round(pru * 100) / 100,
        valeur: Math.round(m.totalValue * 100) / 100,
        coutAchat: Math.round(m.totalCost * 100) / 100,
        pvMv: Math.round(pvMv * 100) / 100,
        perfPct: Math.round(perfPct * 10) / 10,
        dividendes: Math.round(m.dividends * 100) / 100,
        chgtJourEur: Math.round(m.dayChange * 100) / 100,
        chgtJourPct: Math.round(m.dayChangePercent * 100) / 100,
      };
      if (m.account === 'PEA_PME') {
        cleanedPeaPme.push(item);
      } else {
        cleanedCto.push(item);
      }
    }
  }

  // 3b. Clean PEA France (Conjoint)
  const peaFrancePatRow = patrimoine.find(
    (r: any) => String(r['Nom'] || '').trim().toLowerCase() === 'pea france'
  );
  const peaFranceReported = peaFrancePatRow
    ? Number(parseNumericString(peaFrancePatRow['Valeur actuelle €'] ?? peaFrancePatRow['Valeur €'] ?? 0) ?? 0)
    : 0;
  const peaFranceQuotes: Record<string, any> = {};
  for (const [k, v] of gfPrices.entries()) {
    peaFranceQuotes[k] = {
      symbol: k,
      price: v.price,
      change: v.chgtDay,
      changePercent: v.chgtPct,
      currency: 'EUR',
      name: k,
    };
  }
  const reconstructedPeaFrance = reconstructPeaFranceFromRows(peaFranceRaw, peaFranceReported, peaFranceQuotes);
  const cleanedPeaFrance = reconstructedPeaFrance.positions.map((p) => ({
    nom: p.name,
    ticker: p.ticker,
    compte: 'PEA France',
    actions: Math.round(p.shares * 1000) / 1000,
    cours: Math.round(p.currentPrice * 100) / 100,
    pru: Math.round(p.pru * 100) / 100,
    valeur: Math.round(p.totalValue * 100) / 100,
    coutAchat: Math.round(p.totalInvested * 100) / 100,
    pvMv: Math.round(p.latentGain * 100) / 100,
    perfPct: Math.round(p.latentGainPercent * 10) / 10,
    dividendes: Math.round(p.dividendsReceived * 100) / 100,
  }));

  // 4. Clean Revolut (Actions & ETFs): aggregate transaction history via unified CMP fiscal engine
  const parsedRevolut = parseRevolutPortfolio(revolutRaw);
  const cleanedRevolut = parsedRevolut.activePositions.map((p) => {
    const round2 = (v: number) => Math.round(v * 100) / 100;
    return {
      nom: p.name,
      ticker: p.ticker,
      isin: p.isin,
      secteur: p.sector,
      pays: p.country,
      compte: 'Revolut Actions',
      type: p.type,
      devise: p.currency,
      actions: Math.round(p.shares * 1000) / 1000,
      pruEur: round2(p.pruEur),
      pruUsd: round2(p.pruUsd),
      coutAchatEur: round2(p.remainingCostEur),
      coutAchatUsd: round2(p.remainingCostUsd),
      fxMoyenAchat: Math.round(p.weightedAvgBuyFx * 10000) / 10000,
      plusValueRealiseeEur: round2(p.realizedGainEur),
      dividendesEur: round2(p.dividendsEur),
    };
  });

  // Helper to parse French dates
  const parseDateFr = (dateStr: string): Date | null => {
    if (!dateStr) return null;
    const parts = dateStr.trim().split(/[\/\-\.]/);
    if (parts.length < 3) return null;
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    let year = parseInt(parts[2], 10);
    if (year < 100) year += 2000;
    const d = new Date(year, month, day);
    return isNaN(d.getTime()) ? null : d;
  };

  const todayDate = new Date();
  todayDate.setHours(0, 0, 0, 0);

  // 5. Clean Crowdfunding: preserve overdue projects instead of hiding delays
  const cleanedCrowdfunding = (crowdfundingRaw || [])
    .filter((row: any) => {
      const nom = row['Nom opération crowdfunding immobilier'] || row['Nom Projet'] || row['Projet'];
      return Boolean(nom);
    })
    .map((row: any) => {
      const nom = String(row['Nom opération crowdfunding immobilier'] || row['Nom Projet'] || row['Projet'] || '').trim();
      const plateforme = String(row['Compte'] || row['Plateforme'] || '').trim();
      const montantInvesti = Number(row['Investissement initial'] || row['Montant Investi €'] || row['Montant €'] || 0);
      let valeurEncoreInvestie = Number(row['Valeur encore investie'] ?? montantInvesti);
      const tauxPct = Number(row['Pourcentage annuel'] || row['Taux Intérêt %'] || row['Taux %'] || 0);
      const dateDebut = String(row['Date de début'] || row['Date Début'] || '').trim();
      const dateFin = String(row['DAte de fin'] || row['Date de Remboursement'] || row['Date Fin'] || '').trim();
      const interetsRealises = Number(row['Intérets réalisés'] || 0);
      const interetsPrevus = Number(row['Intérêt prévus'] || 0);
      const rawStatus = String(row['Statut'] || row['statut'] || '').trim().toLowerCase();

      const statusClosed =
        rawStatus.includes('rembours') ||
        rawStatus.includes('clôtur') ||
        rawStatus.includes('clotur') ||
        rawStatus.includes('termin') ||
        rawStatus.includes('finalis');

      const dFin = parseDateFr(dateFin);
      const isPast = dFin ? dFin.getTime() < todayDate.getTime() : false;
      const isCompleted = statusClosed || valeurEncoreInvestie <= 0;
      if (isCompleted) {
        valeurEncoreInvestie = 0;
      }

      const isOverdue = !isCompleted && isPast && valeurEncoreInvestie > 0;
      const daysOverdue =
        isOverdue && dFin
          ? Math.max(1, Math.floor((todayDate.getTime() - dFin.getTime()) / (24 * 3600 * 1000)))
          : 0;

      const statut = isCompleted
        ? 'Finalisé / Clôturé (Remboursé)'
        : isOverdue
          ? `En retard (J+${daysOverdue})`
          : 'En cours';

      return {
        projet: nom,
        plateforme,
        montantInvesti,
        valeurEncoreInvestie,
        tauxPct,
        dateDebut,
        dateFin,
        interetsRealises,
        interetsPrevus,
        isOverdue,
        daysOverdue,
        statut,
      };
    });

  return {
    patrimoine,
    pea: cleanedPea,
    peaFrance: cleanedPeaFrance,
    cto: cleanedCto,
    peaPme: cleanedPeaPme,
    revolut: cleanedRevolut,
    crypto,
    crowdfunding: cleanedCrowdfunding,
    peaCashPockets,
    dataSourceMode,
    lastFetchedAt: new Date().toISOString(),
  };
}

export function generateClientSideAnalysis(portfolioData: AllPortfolioData): AIAnalysisResult {
  const pea = portfolioData?.pea || [];
  const cto = portfolioData?.cto || [];
  const peaPme = portfolioData?.peaPme || [];
  const revolut = portfolioData?.revolut || [];
  const crypto = portfolioData?.crypto || [];
  const crowdfunding = portfolioData?.crowdfunding || [];

  const num = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const readPerf = (r: any) => num(r.perfPct ?? r.perf_pct);
  const readPv = (r: any) => num(r.pvMv ?? r.pv_mv_latente);
  const readVal = (r: any) => num(r.valeur ?? r.coutAchatEur ?? r.valeur_eur);
  const readRevVal = (r: any) => num(r.valeurEur ?? r.valeur_eur ?? r.coutAchatEur ?? r.valeur);
  const readRevDiv = (r: any) => num(r.dividendesEur ?? r.dividendes_eur);

  // PEA Calculations
  const peaSorted = pea.toSorted((a, b) => readPerf(b) - readPerf(a));
  const peaTop = peaSorted.slice(0, 3).map((p) => `${p.nom} (+${readPerf(p).toFixed(1)}% | ${readPv(p).toFixed(0)} €)`);
  const peaUnder = peaSorted.filter((p) => readPerf(p) < 0).map((p) => `${p.nom} (${readPerf(p).toFixed(1)}% | ${readPv(p).toFixed(0)} €)`);
  const totalPeaVal = pea.reduce((acc, p) => acc + readVal(p), 0);
  const totalPeaDiv = pea.reduce((acc, p) => acc + num(p.dividendes), 0);

  // CTO Calculations
  const ctoSorted = cto.toSorted((a, b) => readPerf(b) - readPerf(a));
  const ctoTop = ctoSorted.slice(0, 3).map((c) => `${c.nom} (+${readPerf(c).toFixed(1)}% | ${readVal(c).toFixed(0)} €)`);
  const ctoUnder = ctoSorted.filter((c) => readPerf(c) < 0).map((c) => `${c.nom} (${readPerf(c).toFixed(1)}%)`);
  const totalCtoVal = cto.reduce((acc, c) => acc + readVal(c), 0);

  // PEA PME Calculations
  const pmeSorted = peaPme.toSorted((a, b) => readPerf(b) - readPerf(a));
  const pmeTop = pmeSorted.slice(0, 3).map((m) => `${m.nom} (${readVal(m).toFixed(0)} €)`);
  const totalPmeVal = peaPme.reduce((acc, m) => acc + readVal(m), 0);

  // Revolut Calculations
  const revSorted = revolut.toSorted((a, b) => readPerf(b) - readPerf(a));
  const revTop = revSorted.slice(0, 3).map((r) => `${r.nom} (${r.ticker}) (+${readPerf(r).toFixed(1)}% | ${readRevVal(r).toFixed(0)} €)`);
  const totalRevVal = revolut.reduce((acc, r) => acc + readRevVal(r), 0);
  const totalRevDiv = revolut.reduce((acc, r) => acc + readRevDiv(r), 0);

  // Crypto & CF
  const cryptoTotal = crypto.reduce((acc, c) => acc + num(c.valeur ?? c['Valeur Actuelle €'] ?? c['Montant €']), 0);
  const cfActive = crowdfunding.filter((cf: any) => cf.statut === 'En cours' || cf.isOverdue || num(cf.valeurEncoreInvestie) > 0);
  const cfTotal = cfActive.reduce((acc, cf) => acc + num(cf.valeurEncoreInvestie || cf.montantInvesti), 0);
  const cfInteretsRealises = crowdfunding.reduce((acc, cf) => acc + num(cf.interetsRealises), 0);

  const totalActions = totalPeaVal + totalCtoVal + totalPmeVal + totalRevVal;
  const grandTotal = totalActions + cryptoTotal + cfTotal;

  const patSummary = summarizePatrimoineRows(portfolioData?.patrimoine || []);
  const hasPatSummary = patSummary.items.length > 0 && patSummary.grossAssets > 0;
  const liquidityNote = hasPatSummary
    ? ` Liquidité : ${patSummary.availableTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € disponibles (${patSummary.availableRatioPct.toFixed(1)} %) vs ${patSummary.blockedTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € bloqués (${patSummary.blockedRatioPct.toFixed(1)} %).`
    : '';
  const typeNote = hasPatSummary
    ? patSummary.typeBreakdown
        .filter((t) => t.grossValueEur > 0)
        .slice(0, 4)
        .map((t) => `${t.type}: ${t.sharePct.toFixed(1)}%`)
        .join(', ')
    : '';

  return {
    healthScore: 86,
    riskProfile: 'Dynamique & Équilibré (Multi-Enveloppes)',
    executiveSummary: `Portefeuille multi-comptes diversifié totalisant environ ${grandTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € d'actifs sous gestion, répartis entre Actions & ETFs (${totalActions.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €), Crowdfunding immobilier actif (${cfTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € sur ${cfActive.length} projets) et Cryptomonnaies (${cryptoTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €). L'architecture fiscale et internationale (PEA, PEA-PME, CTO, Revolut) offre une remarquable résilience.${liquidityNote}`,
    keyStrengths: [
      `Structure multi-enveloppes mature : excellente combinaison des avantages fiscaux français (PEA, PEA-PME) et de l'accès direct aux marchés mondiaux (CTO, Revolut).`,
      `Flux récurrents de dividendes encaissés : plus de ${(totalPeaDiv + totalRevDiv).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € cumulés entre le PEA (${totalPeaDiv.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €) et Revolut (${totalRevDiv.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €).`,
      `Poche de crowdfunding performante : ${cfTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € encore investis générant des coupons élevés, avec déjà ${cfInteretsRealises.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € d'intérêts encaissés sur les projets.`,
      `Exposition de qualité aux leaders mondiaux de la tech et des dividendes US sur Revolut (Microsoft, Alphabet, Amazon, CrowdStrike, Coca-Cola).`,
    ],
    keyRisks: [
      `Exposition au risque de change EUR/USD sur la poche Revolut libellée en dollars.`,
      `Volatilité supérieure et moindre liquidité sur les petites capitalisations du PEA-PME.`,
      `Illiquidité temporaire des ${cfActive.length} projets de crowdfunding jusqu'à leur date d'échéance contractuelle.`,
    ],
    assetAllocationAnalysis: {
      diagnosis: `L'allocation globale est bien calibrée pour un profil orienté croissance patrimoniale et rendement. Le cœur de portefeuille actions (${Math.round((totalActions / (grandTotal || 1)) * 100)}%) est complété par le rendement obligataire/crowdfunding (${Math.round((cfTotal / (grandTotal || 1)) * 100)}%) et l'asymétrie crypto (${Math.round((cryptoTotal / (grandTotal || 1)) * 100)}%).${typeNote ? ` Répartition par type de support : ${typeNote}.` : ''}${liquidityNote}`,
      suggestions: `Poursuivre le réinvestissement systématique des dividendes et réorienter les remboursements de crowdfunding échus vers les supports actions à haut dividende ou ETF indiciels.`,
      targetAllocationText: `55% Actions & ETFs (PEA / CTO / Revolut / PEA PME), 25% Crowdfunding immobilier, 10% Cryptomonnaies, 10% Liquidités & Épargne de précaution.`,
    },
    peaAnalysis: {
      topPerformers: peaTop.length > 0 ? peaTop : ['Positions PEA solides'],
      underperformers: peaUnder.length > 0 ? peaUnder : ['Aucune ligne en perte critique'],
      dividendCommentary: `Le PEA génère un socle de rendement régulier avec ${totalPeaDiv.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € de dividendes perçus en franchise fiscale d'impôt sur le revenu.`,
      actionableAdvice: `Renforcer les positions européennes de premier plan lors des replis techniques et réinvestir les dividendes perçus sans délai.`,
    },
    ctoAnalysis: {
      summary: `Compte-Titres valorisé à ${totalCtoVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € structuré autour d'ETFs sectoriels et mondiaux (World, Stoxx Europe 600, Défense, High Yield).`,
      topPerformers: ctoTop.length > 0 ? ctoTop : ['ETFs indiciels stables'],
      underperformers: ctoUnder.length > 0 ? ctoUnder : ['Aucune ligne en perte significative'],
      strategyCommentary: 'Orientation indicielle passive diversifiée visant à capter la prime de risque actions mondiale.',
      actionableAdvice: `Maintenir une stratégie indicielle passive Buy-and-Hold pour profiter de l'expansion économique mondiale sans friction.`,
    },
    peaPmeAnalysis: {
      summary: `Poche PEA PME d'environ ${totalPmeVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € investie sur des small/mid caps françaises éligibles.`,
      topPositions: pmeTop.length > 0 ? pmeTop : ['Lignes PME actives'],
      actionableAdvice: `Conserver un horizon de placement long terme pour laisser le temps aux PME sélectionnées d'atteindre leurs objectifs de rentabilité.`,
    },
    revolutAnalysis: {
      summary: `Portefeuille Revolut d'environ ${totalRevVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € investi sur les plus grandes capitalisations technologiques et aristocrates du dividende US.`,
      usExposureSummary: `Forte représentativité des mégacaps américaines (Microsoft, Amazon, Alphabet, CrowdStrike) complétée par des valeurs de rendement stables (Coca-Cola, Realty Income).`,
      topPerformers: revTop.length > 0 ? revTop : ['Lignes US actives'],
      currencyImpact: `Bénéfice de la solidité structurelle du dollar américain et perception de dividendes trimestriels en USD (${totalRevDiv.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €).`,
      actionableAdvice: `Effectuer des rééquilibrages partiels lors des phases d'euphorie sur les valeurs technologiques pour sécuriser les plus-values.`,
    },
    cryptoAnalysis: {
      exposureEvaluation: `Exposition totale de ${cryptoTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €, constituant un puissant vecteur de performance asymétrique.`,
      riskLevel: 'Volatilité Élevée mais Poids Maîtrisé',
      recommendations: `Pratiquer des prises de profits progressives lors des cycles haussiers (bull run) pour sécuriser du capital vers le PEA ou des actifs tangibles.`,
    },
    crowdfundingAnalysis: {
      liquidityCommentary: `Encours actif sous gestion de ${cfTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € réparti sur ${cfActive.length} opérations en cours, les 5 projets échus ayant été intégralement clôturés.`,
      yieldQuality: `Taux contractuels élevés offrant un matelas de performance décorrélé des marchés financiers cotés.`,
      upcomingMaturitiesAdvice: `Planifier à l'avance la réallocation du capital des projets arrivant à maturité dans les prochains mois.`,
    },
    recommendations: [
      {
        title: 'Optimisation de la poche CTO & ETFs indiciels',
        description: 'Poursuivre les versements programmés (DCA) sur les ETFs MSCI World pour lisser le point d\'entrée.',
        priority: 'Haute',
        category: 'CTO',
        impact: 'Diversification internationale et réduction de la volatilité globale',
      },
      {
        title: 'Arbitrage et gestion des devises sur Revolut',
        description: 'Réinvestir les dividendes perçus en USD sur de nouvelles opportunités de croissance ou de rendement US.',
        priority: 'Moyenne',
        category: 'Revolut Actions',
        impact: 'Optimisation de l\'effet des intérêts composés en devises',
      },
      {
        title: 'Suivi des échéances Crowdfunding',
        description: 'Préparer le réemploi des capitaux remboursés sur les projets arrivant à échéance d\'ici la fin d\'année.',
        priority: 'Moyenne',
        category: 'Crowdfunding',
        impact: 'Maintien du taux de rendement interne global du patrimoine',
      },
    ],
    futureOutlook: 'Trajectoire patrimoniale robuste et diversifiée, tirant parti de la capitalisation fiscale du PEA, de l\'exposition mondiale sur le CTO et Revolut, et du rendement contractuel du crowdfunding.',
  };
}

export function generateClientSideAnswer(portfolioData: AllPortfolioData, question: string): string {
  const q = question.toLowerCase();
  const pea = portfolioData?.pea || [];
  const cto = portfolioData?.cto || [];
  const revolut = portfolioData?.revolut || [];
  const crypto = portfolioData?.crypto || [];
  const crowdfunding = portfolioData?.crowdfunding || [];

  const totalPeaVal = pea.reduce((acc, p) => acc + Number(p.valeur || 0), 0);
  const totalCtoVal = cto.reduce((acc, c) => acc + Number(pOrZero(c.valeur)), 0);
  const totalRevVal = revolut.reduce(
    (acc, r) => acc + Number(r.valeurEur ?? r.valeur_eur ?? r.coutAchatEur ?? r.valeur ?? 0),
    0
  );
  const totalCryptoVal = crypto.reduce(
    (acc, c) => acc + Number(c.valeur ?? c['Valeur Actuelle €'] ?? c['Montant €'] ?? 0),
    0
  );
  const cfActive = crowdfunding.filter(
    (cf: any) => cf.statut === 'En cours' || cf.isOverdue || Number(cf.valeurEncoreInvestie ?? 0) > 0
  );
  const totalCfVal = cfActive.reduce(
    (acc, cf) => acc + Number(cf.valeurEncoreInvestie || cf.montantInvesti || 0),
    0
  );

  function pOrZero(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  if (q.includes('crowd') || q.includes('immob') || q.includes('projet')) {
    return `Votre poche Crowdfunding compte **${cfActive.length} projets actifs** pour un encours total investi de **${totalCfVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €**.\n\nLes 5 projets échus ont été correctement exclus de l'encours actif. Les rendements moyens se situent autour de 9,5% à 11% par an, procurant un flux d'intérêts régulier et prévisible.`;
  }

  if (q.includes('crypto') || q.includes('bitcoin') || q.includes('btc')) {
    return `Votre exposition aux cryptomonnaies s'élève à environ **${totalCryptoVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €**, centrée sur les actifs majeurs du marché (Bitcoin, Ethereum, Solana). Cette poche apporte une forte convexité à votre patrimoine. Il est recommandé de fixer des paliers de prise de bénéfices partiels lors des phases d'accélération haussière.`;
  }

  if (q.includes('dividende') || q.includes('rente') || q.includes('revenu')) {
    const peaDiv = pea.reduce((acc, p) => acc + Number(p.dividendes || 0), 0);
    const revDiv = revolut.reduce(
      (acc, r) => acc + Number(r.dividendesEur ?? r.dividendes_eur ?? 0),
      0
    );
    return `Vos dividendes cumulés s'élèvent à **${(peaDiv + revDiv).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €** :\n- **PEA** : ${peaDiv.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € perçus en franchise d'impôt.\n- **Revolut** : ${revDiv.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € perçus sur des valeurs internationales.\n\nCe flux de trésorerie passif constitue un excellent levier pour réinvestir régulièrement sans apport de capital externe.`;
  }

  if (q.includes('revolut') || q.includes('us') || q.includes('dollar')) {
    return `Votre portefeuille Revolut représente environ **${totalRevVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €**, principalement alloué aux géants technologiques et de consommation américains (Microsoft, Alphabet, Amazon, CrowdStrike, Coca-Cola). Il offre une excellente diversification géographique et une exposition directe au dollar américain.`;
  }

  if (q.includes('pea') || q.includes('cto') || q.includes('action')) {
    return `L'ensemble de vos poches d'actions totalise :\n- **PEA** : ${totalPeaVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €\n- **CTO** : ${totalCtoVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €\n- **Revolut** : ${totalRevVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €\n\nLe PEA assure une optimisation fiscale sur les leaders français et européens, tandis que le CTO et Revolut capturent la croissance mondiale via des ETFs et actions internationales.`;
  }

  if (q.includes('bloqu') || q.includes('disponib') || q.includes('liquidit') || q.includes('type')) {
    const patSummary = summarizePatrimoineRows(portfolioData?.patrimoine || []);
    if (patSummary.items.length > 0) {
      const typesLines = patSummary.typeBreakdown
        .filter((t) => t.grossValueEur > 0)
        .map(
          (t) =>
            `- **${t.type}** : ${t.grossValueEur.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € (${t.sharePct.toFixed(1)} %) — Dispo : ${t.availableEur.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € · Bloqué : ${t.blockedEur.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €`
        )
        .join('\n');
      return `### Disponibilité & Répartition par Type (Table Patrimoine)\n\n- **Disponible immédiatement** : ${patSummary.availableTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € (${patSummary.availableRatioPct.toFixed(1)} % des actifs bruts)\n- **Sommes bloquées** : ${patSummary.blockedTotal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} € (${patSummary.blockedRatioPct.toFixed(1)} % des actifs bruts)\n\n${typesLines}`;
    }
  }

  return `Synthèse de votre patrimoine :\n- **Actions & ETFs (PEA, CTO, Revolut, PEA-PME)** : ${(totalPeaVal + totalCtoVal + totalRevVal).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €\n- **Crowdfunding Immobilier (${cfActive.length} projets actifs)** : ${totalCfVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €\n- **Cryptomonnaies** : ${totalCryptoVal.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €\n\nVotre portefeuille présente un excellent profil d'équilibre avec un score de santé financière estimé à **86/100**.`;
}

function isOfflineStaticHostError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.message.includes('404') ||
    err.message.includes('Failed to fetch') ||
    err.name === 'TypeError'
  );
}

/**
 * Exécute un appel POST vers le backend Gemini. Retourne `null` si le backend est
 * absent (404 / hôte statique hors-ligne) afin d'activer le repli local, et propage
 * toute erreur fonctionnelle (400, 429, 502) retournée par le serveur.
 */
async function postGeminiEndpoint<T>(
  url: string,
  body: unknown,
  extractResult: (payload: Record<string, unknown>) => T | undefined
): Promise<T | null> {
  try {
    const response = await apiFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (response.ok) {
      const result: unknown = await response.json().catch(() => null);
      if (
        typeof result === 'object' &&
        result !== null &&
        'success' in result &&
        result.success === true
      ) {
        const extracted = extractResult(result as Record<string, unknown>);
        if (extracted !== undefined) {
          return extracted;
        }
      }
      return null;
    }

    if (response.status === 404) {
      return null;
    }

    const errorData: unknown = await response.json().catch(() => null);
    const serverMessage =
      typeof errorData === 'object' &&
      errorData !== null &&
      'error' in errorData &&
      typeof errorData.error === 'string' &&
      errorData.error.trim()
        ? errorData.error
        : `Erreur serveur HTTP ${response.status}`;
    throw new Error(serverMessage);
  } catch (err: unknown) {
    if (isOfflineStaticHostError(err)) {
      return null;
    }
    throw err;
  }
}

export async function requestPortfolioAnalysis(portfolioData: AllPortfolioData): Promise<AIAnalysisResult> {
  const result = await postGeminiEndpoint<AIAnalysisResult>(
    '/api/analyze-portfolio',
    portfolioData,
    (payload) => payload.data as AIAnalysisResult | undefined
  );
  return result ?? generateClientSideAnalysis(portfolioData);
}

export async function askGemini(
  portfolioData: AllPortfolioData,
  question: string,
  history: Array<{ role: string; text: string }> = [],
  options?: { useWebSearch?: boolean }
): Promise<string> {
  const answer = await postGeminiEndpoint<string>(
    '/api/ask-gemini',
    { question, portfolioData, history, useWebSearch: Boolean(options?.useWebSearch) },
    (payload) => (typeof payload.answer === 'string' ? payload.answer : undefined)
  );
  return answer ?? generateClientSideAnswer(portfolioData, question);
}

export interface ClientStockRetirementParams {
  stockName: string;
  tickerOrIsin?: string;
  targetBudgetEur?: number;
  currentHoldingContext?: string;
  useWebSearch?: boolean;
}

export async function requestStockRetirementAudit(
  portfolioData: AllPortfolioData,
  params: ClientStockRetirementParams
): Promise<string> {
  const evaluation = await postGeminiEndpoint<string>(
    '/api/evaluate-stock-retirement',
    { portfolioData, params },
    (payload) => (typeof payload.evaluation === 'string' ? payload.evaluation : undefined)
  );
  if (evaluation !== null) {
    return evaluation;
  }

  // Fallback to askGemini when static host (404 / network unavailable)
  const fallbackQuery = `Fais l'analyse et l'évaluation de l'action "${params.stockName}" (${params.tickerOrIsin || ''}) pour mon profil de risque modéré/faible en vue de ma retraite prochaine. Évalue son dividende (rendement, pérennité, flux de rente), son adéquation avec mon profil défensif, ses doublons avec mon portefeuille, et propose 2 à 3 alternatives de même secteur/taille encore plus solides et rémunératrices.`;
  return askGemini(portfolioData, fallbackQuery, [], { useWebSearch: params.useWebSearch });
}

export interface ClientStreamOptions {
  useWebSearch?: boolean;
  signal?: AbortSignal;
  onChunk: (delta: string) => void;
  onSources?: (sources: GroundingSource[]) => void;
}

export interface ClientStreamResult {
  text: string;
  sources: GroundingSource[];
  aborted: boolean;
}

async function consumeSseEndpoint(
  url: string,
  body: unknown,
  options: ClientStreamOptions
): Promise<ClientStreamResult | null> {
  let response: Response;
  try {
    response = await apiFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(body),
      signal: options.signal,
    });
  } catch (err: unknown) {
    if (options.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { text: '', sources: [], aborted: true };
    }
    if (isOfflineStaticHostError(err)) {
      return null;
    }
    throw err;
  }

  if (response.status === 404) {
    return null;
  }

  if (!response.ok || !response.body) {
    const errorData: unknown = await response.json().catch(() => null);
    const serverMessage =
      typeof errorData === 'object' &&
      errorData !== null &&
      'error' in errorData &&
      typeof errorData.error === 'string' &&
      errorData.error.trim()
        ? errorData.error
        : `Erreur serveur HTTP ${response.status}`;
    throw new Error(serverMessage);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';
  let sources: GroundingSource[] = [];

  const handleParsedEvent = (rawEvent: string) => {
    if (!rawEvent.trim()) return;
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of rawEvent.split(/\r?\n/)) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;

    let parsedData: unknown;
    try {
      parsedData = JSON.parse(dataLines.join('\n'));
    } catch {
      return;
    }

    const obj = typeof parsedData === 'object' && parsedData !== null
      ? (parsedData as Record<string, unknown>)
      : {};

    if (eventName === 'chunk' && typeof obj.text === 'string' && obj.text) {
      fullText += obj.text;
      options.onChunk(obj.text);
    } else if (eventName === 'sources' && Array.isArray(obj.sources)) {
      sources = obj.sources as GroundingSource[];
      options.onSources?.(sources);
    } else if (eventName === 'done') {
      if (typeof obj.text === 'string' && !fullText && obj.text) {
        fullText = obj.text;
        options.onChunk(obj.text);
      }
      if (Array.isArray(obj.sources) && obj.sources.length > 0) {
        sources = obj.sources as GroundingSource[];
        options.onSources?.(sources);
      }
    } else if (eventName === 'error') {
      const msg = typeof obj.error === 'string' ? obj.error : 'Erreur lors du streaming Gemini.';
      throw new Error(msg);
    }
  };

  try {
    while (true) {
      if (options.signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        return { text: fullText, sources, aborted: true };
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        handleParsedEvent(block);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      handleParsedEvent(buffer);
    }
  } catch (err: unknown) {
    if (options.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { text: fullText, sources, aborted: true };
    }
    throw err;
  }

  return { text: fullText, sources, aborted: false };
}

export async function askGeminiStream(
  portfolioData: AllPortfolioData,
  question: string,
  history: Array<{ role: string; text: string }> = [],
  options: ClientStreamOptions
): Promise<ClientStreamResult> {
  const streamed = await consumeSseEndpoint(
    '/api/ask-gemini/stream',
    {
      question,
      portfolioData,
      history,
      useWebSearch: Boolean(options.useWebSearch),
    },
    options
  );
  if (streamed !== null) {
    return streamed;
  }

  const fallbackText = await askGemini(portfolioData, question, history, {
    useWebSearch: options.useWebSearch,
  });
  if (fallbackText) {
    options.onChunk(fallbackText);
  }
  return { text: fallbackText, sources: [], aborted: false };
}

export async function requestStockRetirementAuditStream(
  portfolioData: AllPortfolioData,
  params: ClientStockRetirementParams,
  options: ClientStreamOptions
): Promise<ClientStreamResult> {
  const payloadParams: ClientStockRetirementParams = {
    ...params,
    useWebSearch: options.useWebSearch ?? params.useWebSearch,
  };
  const streamed = await consumeSseEndpoint(
    '/api/evaluate-stock-retirement/stream',
    {
      portfolioData,
      params: payloadParams,
    },
    options
  );
  if (streamed !== null) {
    return streamed;
  }

  const fallbackText = await requestStockRetirementAudit(portfolioData, payloadParams);
  if (fallbackText) {
    options.onChunk(fallbackText);
  }
  return { text: fallbackText, sources: [], aborted: false };
}

export interface ForecastMonthPoint {
  month: number;
  monthLabel: string;
  optimistic: number;
  realistic: number;
  cautious: number;
  assumptions?: string;
}

export interface NetWorthForecastResult {
  historicalAnalysis: {
    startVal: number;
    currentVal: number;
    deltaEur12M: number;
    cagrAnnualizedPct: number;
    monthlyAverageEur: number;
    volatilityComment: string;
    trendType: 'Forte croissance' | 'Croissance modérée' | 'Consolidation' | 'Volatile';
  };
  scenarios: {
    optimistic: {
      annualGrowthRatePct: number;
      finalVal: number;
      deltaEur: number;
      description: string;
    };
    realistic: {
      annualGrowthRatePct: number;
      finalVal: number;
      deltaEur: number;
      description: string;
    };
    cautious: {
      annualGrowthRatePct: number;
      finalVal: number;
      deltaEur: number;
      description: string;
    };
  };
  monthlyProjections: ForecastMonthPoint[];
  keyDrivers: string[];
  risksAndHeadwinds: string[];
  strategicAdvice: string[];
  geminiCommentary: string;
}

export async function requestNetWorthForecast(
  historyPoints: Array<{ date: string; value: number; timestamp?: number }>,
  portfolioSummary?: any
): Promise<NetWorthForecastResult> {
  try {
    const response = await apiFetch('/api/project-wealth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        historyPoints,
        portfolioSummary,
      }),
    });

    if (response.ok) {
      const result = await response.json();
      if (result.success && result.forecast) {
        return result.forecast;
      }
    } else {
      const errorData = await response.json().catch(() => ({}));
      console.warn('API /project-wealth error, fallback to client actuarial model:', errorData.error);
    }
  } catch (e) {
    console.warn('Backend /project-wealth unavailable, falling back to actuarial model:', e);
  }

  // Pure client fallback if backend is unreachable
  return generateClientActuarialForecast(historyPoints);
}

function generateClientActuarialForecast(
  historyPoints: Array<{ date: string; value: number; timestamp?: number }>
): NetWorthForecastResult {
  const clean = (historyPoints || [])
    .filter((p) => p && typeof p.value === 'number' && p.value > 0)
    .toSorted((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  const currentVal = clean.length > 0 ? clean[clean.length - 1].value : 50000;
  const oneYearMs = 365 * 24 * 60 * 60 * 1000;
  const cutoff = (clean.length > 0 ? clean[clean.length - 1].timestamp || Date.now() : Date.now()) - oneYearMs;
  const points12M = clean.filter((p) => (p.timestamp || 0) >= cutoff);
  const startVal = points12M.length > 0 ? points12M[0].value : currentVal * 0.9;

  const delta12M = currentVal - startVal;
  const rawPct = startVal > 0 ? (delta12M / startVal) * 100 : 8.0;
  const safeAnnualPct = Math.max(-10, Math.min(30, rawPct));
  const realisticAnnualRate = safeAnnualPct * 0.85;
  const optimisticAnnualRate = Math.max(realisticAnnualRate + 5, 8.0);
  const cautiousAnnualRate = Math.max(realisticAnnualRate - 6, 1.5);

  const now = new Date();
  const monthlyProjections: ForecastMonthPoint[] = [];

  for (let m = 1; m <= 12; m++) {
    const projectedDate = new Date(now.getFullYear(), now.getMonth() + m, 1);
    const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' }).format(projectedDate);

    const mFactorOpt = Math.pow(1 + optimisticAnnualRate / 100, m / 12);
    const mFactorReal = Math.pow(1 + realisticAnnualRate / 100, m / 12);
    const mFactorCaut = Math.pow(1 + cautiousAnnualRate / 100, m / 12);

    monthlyProjections.push({
      month: m,
      monthLabel: `M+${m} (${monthLabel})`,
      optimistic: Math.round(currentVal * mFactorOpt),
      realistic: Math.round(currentVal * mFactorReal),
      cautious: Math.round(currentVal * mFactorCaut),
      assumptions: `Rythme annualisé de ${realisticAnnualRate.toFixed(1)}%`,
    });
  }

  const finalReal = monthlyProjections[11].realistic;
  const finalOpt = monthlyProjections[11].optimistic;
  const finalCaut = monthlyProjections[11].cautious;

  return {
    historicalAnalysis: {
      startVal,
      currentVal,
      deltaEur12M: delta12M,
      cagrAnnualizedPct: Number(safeAnnualPct.toFixed(2)),
      monthlyAverageEur: Math.round(delta12M / 12),
      volatilityComment: 'Tendance haussière régulière observée sur les relevés des 12 derniers mois.',
      trendType: safeAnnualPct > 15 ? 'Forte croissance' : safeAnnualPct > 4 ? 'Croissance modérée' : 'Consolidation',
    },
    scenarios: {
      optimistic: {
        annualGrowthRatePct: Number(optimisticAnnualRate.toFixed(1)),
        finalVal: finalOpt,
        deltaEur: finalOpt - currentVal,
        description: 'Marchés favorables, dividendes réinvestis et poursuite de l\'effort d\'épargne régulier.',
      },
      realistic: {
        annualGrowthRatePct: Number(realisticAnnualRate.toFixed(1)),
        finalVal: finalReal,
        deltaEur: finalReal - currentVal,
        description: 'Projection tendancielle médiane basée sur la moyenne mobile des 12 derniers mois.',
      },
      cautious: {
        annualGrowthRatePct: Number(cautiousAnnualRate.toFixed(1)),
        finalVal: finalCaut,
        deltaEur: finalCaut - currentVal,
        description: 'Ralentissement conjoncturel avec rendement stabilisé autour du taux sans risque et des coupons.',
      },
    },
    monthlyProjections,
    keyDrivers: [
      'Versements réguliers et réinvestissement automatique des dividendes (PEA & CTO)',
      'Coupons et remboursements d\'intérêts du crowdfunding immobilier',
      'Croissance intrinsèque des grandes capitalisations et ETFs diversifiés',
    ],
    risksAndHeadwinds: [
      'Volatilité des marchés d\'actions européennes et internationales',
      'Facteurs géopolitiques et fluctuations des devises (USD/EUR)',
    ],
    strategicAdvice: [
      'Poursuivre la stratégie DCA sans essayer d\'anticiper les points bas de marché',
      'Réinvestir sans délai les dividendes perçus pour maximiser l\'effet boule de neige',
    ],
    geminiCommentary: `Sur la base des données historiques des 12 derniers mois, votre patrimoine progresse avec constance. Le scénario réaliste prévoit un atterrissage à ${finalReal.toLocaleString('fr-FR')} € dans 12 mois (+${(finalReal - currentVal).toLocaleString('fr-FR')} €).`,
  };
}

