import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  computeCryptoPortfolio,
  CRYPTO_METADATA,
} from '../src/services/cryptoCalculator';
import {
  FINDASH_MASTER_TABS,
  OPTIONAL_CLIENT_LEGACY_SHEETS,
} from '../src/services/googleSheets';
import {
  buildCanonicalSnapshotRows,
  consolidatePatrimoinePortfolio,
  mapHistoryBucket,
  normalizeHistoryComparisonRows,
  type PriceSnapshot,
} from '../src/services/patrimoineConsolidationEngine';
import {
  isDuplicateBoursePatrimoineLabel,
  isPatrimoineDuplicateName,
  summarizePatrimoineRows,
} from '../src/services/patrimoineParser';
import type { StockQuote } from '../src/services/marketApi';

function makeQuote(ticker: string, priceEur: number, name = ticker): StockQuote {
  return {
    ticker,
    name,
    price: priceEur,
    priceEur,
    change: 0,
    changePercent: 0,
    currency: 'EUR',
    dayHigh: priceEur,
    dayLow: priceEur,
    previousClose: priceEur,
    timestamp: Date.UTC(2026, 11, 9, 10, 0, 0),
    source: 'gf',
    asOfIso: '2026-12-09T10:00:00.000Z',
    isStale: false,
  };
}

describe('Lot 2 Jalon 4 — patrimoineConsolidationEngine, Crypto unifié & Continuité /history', () => {
  it('vérifie la parité exacte (<= 0,02 €) entre legacy_travail et journal_first, neutralise les doublons et isole les enfants à 0,00 €', () => {
    const priceSnapshot: PriceSnapshot = {
      capturedAtIso: '2026-12-09T10:30:00.000Z',
      eurUsdRate: 1.1,
      quotes: {
        'EPA:AI': makeQuote('EPA:AI', 170, 'Air Liquide'),
        'EPA:SU': makeQuote('EPA:SU', 220, 'Schneider Electric'),
        'EPA:ES': makeQuote('EPA:ES', 45, 'Esso'),
        'EPA:VIE': makeQuote('EPA:VIE', 30, 'Veolia'),
        'EPA:CW8': makeQuote('EPA:CW8', 520, 'MSCI World'),
        AAPL: {
          ...makeQuote('AAPL', 220, 'Apple'),
          price: 220,
          priceEur: 200,
          currency: 'USD',
          source: 'yahoo',
        },
      },
      crypto: {
        BTC: { priceEur: 80000, priceUsd: 88000, source: 'yahoo', isStale: false },
        ETH: { priceEur: 3000, priceUsd: 3300, source: 'yahoo', isStale: false },
        SOL: { priceEur: 200, priceUsd: 220, source: 'yahoo', isStale: false },
      },
    };

    // Valeurs attendues :
    // PEA : 10 AI * 170 = 1700
    // CTO : 5 SU * 220 = 1100
    // PEA-PME : 20 ES * 45 = 900
    // PEA France : 10 VIE * 30 = 300 + Cash PEA_FRANCE 200 = 500
    // Revolut : 2 AAPL * 200 = 400
    // Crypto : 0.5 BTC * 80000 = 40000
    // Crowdfunding : 5000
    // 5 Poches Cash Foyer : PEA 150 + PEA_FRANCE 200 + PEA_PME 100 + CTO 80 + REVOLUT 70 = 600
    // Hors-bourse : Revolut Robo 4850 (Bloqué false), Compte courant Bourso 7240 (false), Maison 200000 (true), Emprunt Immobilier -50000
    // PEA Enfants (isolés à 0 €) : Cassio 10 CW8 * 520 + 300 cash = 5500 ; Orphee 5 CW8 * 520 + 150 cash = 2750

    const sheets = {
      actionsPeaRows: [
        { Date: '01/01/2025', Type: 'ACHAT', Ticker: 'EPA:AI', Nom: 'Air Liquide', Nbre: '10', Prix: '150', 'Cout Achat': '1500' },
      ],
      actionsCtoPmeRows: [
        { Date: '01/01/2025', Compte: 'Ordinaire', Type: 'ACHAT', Ticker: 'EPA:SU', Nom: 'Schneider', Nbre: '5', Prix: '200', 'Total cost of Transaction': '1000' },
        { Date: '01/01/2025', Compte: 'PEA-PME', Type: 'ACHAT', Ticker: 'EPA:ES', Nom: 'Esso', Nbre: '20', Prix: '40', 'Total cost of Transaction': '800' },
      ],
      peaFranceRows: [
        { Date: '01/01/2025', Type: 'Buy', Ticker: 'EPA:VIE', Nom: 'Veolia', 'Transacted Units': '10', 'Cost per Unit': '28', 'Total Cost': '280' },
      ],
      peaCassioRows: [
        { 'Date de la transaction': '01/01/2025', Symbole: 'EPA:CW8 MSCI World', Action: 'Achat', Quantité: '10', Cours: '500', Total: '5000' },
      ],
      peaOrpheeRows: [
        { 'Date de la transaction': '01/01/2025', Symbole: 'EPA:CW8 MSCI World', Action: 'Achat', Quantité: '5', Cours: '500', Total: '2500' },
      ],
      revolutRows: [
        { Date: '2025-01-01T12:00:00Z', Ticker: 'AAPL', Type: 'BUY - MARKET', Quantity: '2', 'Price per share': 'USD 200', 'Total Amount': 'USD 400', Currency: 'USD', 'FX Rate': '1.1' },
      ],
      cryptoRows: [
        { Nom: 'BTC', Nombre: '0,5', Cout_Achat: '25000' },
      ],
      crowdfundingRows: [
        { Nom: 'Projet Immo Paris', Statut: 'En cours', 'Valeur encore investie': '5000' },
      ],
      patrimoineRows: [
        // Doublons historiques présents avant nettoyage
        { Nom: 'PEA', Type: 'Actions', Valeur: '1700', Bloqué: 'TRUE' },
        { Nom: 'PEA France', Type: 'Actions', Valeur: '500', Bloqué: 'TRUE' },
        { Nom: 'PEA PME', Type: 'Actions', Valeur: '900', Bloqué: 'TRUE' },
        { Nom: 'Compte Ordi Bourso', Type: 'Actions', Valeur: '1100', Bloqué: 'FALSE' },
        { Nom: 'Invested actions revolut', Type: 'Actions', Valeur: '400', Bloqué: 'FALSE' },
        { Nom: 'Crowdfunding', Type: 'Crowdfunding', Valeur: '5000', Bloqué: 'TRUE' },
        { Nom: 'Crypto', Type: 'Crypto', Valeur: '40000', Bloqué: 'FALSE' },
        // Hors-bourse légitimes (dont "Revolut Robo" qui ne doit JAMAIS être neutralisé par .includes())
        { Nom: 'Revolut Robo', Type: 'Épargne', Valeur: '4850', Bloqué: 'FALSE' },
        { Nom: 'Compte courant Bourso', Type: 'Cash', Valeur: '7240', Bloqué: 'FALSE' },
        { Nom: 'Maison', Type: 'Immobilier', Valeur: '200000', Bloqué: 'TRUE' },
        { Nom: 'Emprunt Immobilier', Type: 'Emprunt', Valeur: '50000', Bloqué: 'FALSE' },
        // Ligne enfant dans Patrimoine à exclure
        { Nom: 'PEA Cassio', Type: 'Actions', Valeur: '5500', Bloqué: 'TRUE' },
      ],
      travailPeaRows: [
        { Ticker: 'EPA:AI', Nom: 'Air Liquide', 'Nombre Actions': '10', 'Prx Individuel': '170', 'Valeur Totale': '1700', 'Cout Achat': '1500' },
      ],
      travailCtoPmeRows: [
        { Compte: 'Ordinaire', Ticker: 'EPA:SU', Nom: 'Schneider', "Nombre d'actions": '5', 'Cours action jour': '220', 'Valeur Totale du jour': '1100', 'SUM de Total cost of Transaction': '1000' },
        { Compte: 'PEA-PME', Ticker: 'EPA:ES', Nom: 'Esso', "Nombre d'actions": '20', 'Cours action jour': '45', 'Valeur Totale du jour': '900', 'SUM de Total cost of Transaction': '800' },
      ],
    };

    const peaCashPockets = {
      PEA: 150,
      PEA_FRANCE: 200,
      PEA_PME: 100,
      CTO: 80,
      REVOLUT: 70,
      PEA_CASSIO: 300,
      PEA_ORPHEE: 150,
    };

    const legacy = consolidatePatrimoinePortfolio({
      dataSourceMode: 'legacy_travail',
      peaCashPockets,
      priceSnapshot,
      nowDate: new Date('2026-12-09T12:00:00Z'),
      sheets,
    });

    const journalFirst = consolidatePatrimoinePortfolio({
      dataSourceMode: 'journal_first',
      peaCashPockets,
      priceSnapshot,
      nowDate: new Date('2026-12-09T12:00:00Z'),
      sheets,
    });

    const deltaNetWorth = Math.abs(legacy.household.netWorthBrutEur - journalFirst.household.netWorthBrutEur);
    assert.ok(deltaNetWorth <= 0.02, `Écart attendu <= 0,02 €, reçu ${deltaNetWorth}`);

    // Vérification exacte du montant foyer :
    // 1700 + 300 + 900 + 1100 + 400 + 40000 + 5000 + 600 (cash foyer) + 4850 + 7240 + 200000 - 50000 = 212090
    assert.equal(journalFirst.household.netWorthBrutEur, 212090);
    assert.equal(journalFirst.household.totalDebtsEur, 50000);

    // Doublons neutralisés en journal_first, Revolut Robo et Compte courant Bourso conservés
    assert.equal(journalFirst.neutralizedDuplicates.length, 7);
    assert.ok(journalFirst.household.offMarketItems.some((i) => i.name === 'Revolut Robo'));
    assert.ok(journalFirst.household.offMarketItems.some((i) => i.name === 'Compte courant Bourso'));
    assert.equal(
      journalFirst.household.offMarketItems.find((i) => i.name === 'Emprunt Immobilier')?.canonicalType,
      'Passif / Dette'
    );

    // Enfants strictement isolés à 0 € dans le foyer, mais calculés dans children
    assert.equal(journalFirst.children.householdContributionEur, 0);
    assert.equal(journalFirst.children.PEA_Cassio.totalValueEur, 5500);
    assert.equal(journalFirst.children.PEA_Orphee.totalValueEur, 2750);

    // Lignes d'arrêté canoniques sans aucune ligne enfant
    const snapshotRows = buildCanonicalSnapshotRows(journalFirst);
    assert.equal(snapshotRows.some((r) => r.name.toLowerCase().includes('cassio')), false);
    assert.equal(snapshotRows.some((r) => r.name.toLowerCase().includes('orphee')), false);
    assert.equal(snapshotRows.find((r) => r.name === 'Cash PEA France')?.isBlocked, true);
    assert.equal(snapshotRows.find((r) => r.name === 'Cash CTO')?.isBlocked, false);
    assert.equal(snapshotRows.find((r) => r.name === 'Emprunt Immobilier')?.type, 'Passif / Dette');
    assert.equal(snapshotRows.find((r) => r.name === 'Emprunt Immobilier')?.value, -50000);

    const snapshotSum = snapshotRows.reduce((s, r) => s + r.value, 0);
    assert.equal(Math.round(snapshotSum * 100) / 100, journalFirst.household.netWorthBrutEur);
  });

  it('neutralise les doublons uniquement par égalité stricte et jamais .includes()', () => {
    assert.equal(isPatrimoineDuplicateName('PEA'), true);
    assert.equal(isPatrimoineDuplicateName('PEA France'), true);
    assert.equal(isPatrimoineDuplicateName('PEA_France'), true);
    assert.equal(isPatrimoineDuplicateName('PEA France (Bourso)'), true);
    assert.equal(isPatrimoineDuplicateName('PEA France(Bourso)'), true);
    assert.equal(isPatrimoineDuplicateName('PEA_France Bourso'), true);
    assert.equal(isPatrimoineDuplicateName('Compte Ordi Bourso'), true);
    assert.equal(isPatrimoineDuplicateName('Revolut Robo'), false);
    assert.equal(isPatrimoineDuplicateName('Compte courant Bourso'), false);
    assert.equal(isPatrimoineDuplicateName('Assurance Vie Linxea'), false);

    assert.equal(isDuplicateBoursePatrimoineLabel('REVOLUT', 'Cash'), false);
    assert.equal(isDuplicateBoursePatrimoineLabel('REVOLUT', 'Actions'), true);
    assert.equal(isDuplicateBoursePatrimoineLabel('REVOLUT Robo', 'Épargne'), false);
    assert.equal(isDuplicateBoursePatrimoineLabel('Compte epargne bourso', 'Cash'), false);
    assert.equal(isDuplicateBoursePatrimoineLabel('BITCOIN', 'Crypto'), true);
    assert.equal(isDuplicateBoursePatrimoineLabel('SOLANA', 'Crypto'), true);
    assert.equal(isDuplicateBoursePatrimoineLabel('ETHER', 'Crypto'), true);
    assert.equal(isDuplicateBoursePatrimoineLabel('Mon Token Custom', 'Crypto'), true);

    const summary = summarizePatrimoineRows(
      [
        { Nom: 'REVOLUT', Type: 'Cash', Valeur: '10370', Bloqué: 'FALSE' },
        { Nom: 'Invested actions revolut', Type: 'Actions', Valeur: '28840,07', Bloqué: 'FALSE' },
        { Nom: 'BITCOIN', Type: 'Crypto', Valeur: '20000', Bloqué: 'FALSE' },
        { Nom: 'SOLANA', Type: 'Crypto', Valeur: '4000', Bloqué: 'FALSE' },
        { Nom: 'ETHER', Type: 'Crypto', Valeur: '2376,74', Bloqué: 'FALSE' },
        { Nom: 'PEA France (Bourso)', Type: 'Actions', Valeur: '16093,37', Bloqué: 'TRUE' },
        { Nom: 'REVOLUT Robo', Type: 'Épargne', Valeur: '4850', Bloqué: 'FALSE' },
        { Nom: 'Compte epargne bourso', Type: 'Cash', Valeur: '15000', Bloqué: 'FALSE' },
        { Nom: 'Compte courant Bourso', Type: 'Cash', Valeur: '7240', Bloqué: 'FALSE' },
        { Nom: 'Prêt Travaux', Type: 'Crédit', Valeur: '8000', Bloqué: 'FALSE' },
      ],
      { neutralizeDuplicates: true }
    );
    assert.equal(summary.neutralizedDuplicates.length, 5);
    assert.deepEqual(
      summary.neutralizedDuplicates.map((d) => d.name),
      ['Invested actions revolut', 'BITCOIN', 'SOLANA', 'ETHER', 'PEA France (Bourso)']
    );
    assert.deepEqual(
      summary.items.map((i) => i.name),
      ['REVOLUT', 'REVOLUT Robo', 'Compte epargne bourso', 'Compte courant Bourso', 'Prêt Travaux']
    );
    assert.equal(summary.items[4].canonicalType, 'Passif / Dette');
    assert.equal(summary.items[4].value, -8000);

    // Vérification bout-en-bout en mode journal_first : écart <= 0,02 € avec PEA France (Bourso)
    const qualifiedPriceSnapshot: PriceSnapshot = {
      capturedAtIso: '2026-12-09T10:30:00.000Z',
      eurUsdRate: 1.1,
      quotes: {
        'EPA:VIE': makeQuote('EPA:VIE', 30, 'Veolia'),
      },
      crypto: {},
    };
    const qualifiedSheets = {
      peaFranceRows: [
        { Date: '01/01/2025', Type: 'Buy', Ticker: 'EPA:VIE', Nom: 'Veolia', 'Transacted Units': '10', 'Cost per Unit': '28', 'Total Cost': '280' },
      ],
      patrimoineRows: [
        { Nom: 'PEA France (Bourso)', Type: 'Actions', Valeur: '500', Bloqué: 'TRUE' },
        { Nom: 'Revolut Robo', Type: 'Épargne', Valeur: '4850', Bloqué: 'FALSE' },
        { Nom: 'Compte courant Bourso', Type: 'Cash', Valeur: '7240', Bloqué: 'FALSE' },
      ],
    };
    const qualifiedCashPockets = {
      PEA: 0,
      PEA_FRANCE: 200,
      PEA_PME: 0,
      CTO: 0,
      REVOLUT: 0,
      PEA_CASSIO: 0,
      PEA_ORPHEE: 0,
    };
    const journalFirstExact = consolidatePatrimoinePortfolio({
      dataSourceMode: 'journal_first',
      peaCashPockets: qualifiedCashPockets,
      priceSnapshot: qualifiedPriceSnapshot,
      nowDate: new Date('2026-12-09T12:00:00Z'),
      sheets: qualifiedSheets,
    });
    const legacyBaseline = consolidatePatrimoinePortfolio({
      dataSourceMode: 'legacy_travail',
      peaCashPockets: qualifiedCashPockets,
      priceSnapshot: qualifiedPriceSnapshot,
      nowDate: new Date('2026-12-09T12:00:00Z'),
      sheets: {
        ...qualifiedSheets,
        patrimoineRows: qualifiedSheets.patrimoineRows.map((row) =>
          row.Nom === 'PEA France (Bourso)' ? { ...row, Nom: 'PEA France' } : row
        ),
      },
    });
    assert.equal(journalFirstExact.household.netWorthBrutEur, 12590);
    assert.ok(
      Math.abs(journalFirstExact.household.netWorthBrutEur - legacyBaseline.household.netWorthBrutEur) <= 0.02
    );
    assert.ok(journalFirstExact.household.offMarketItems.some((i) => i.name === 'Revolut Robo'));
    assert.ok(journalFirstExact.household.offMarketItems.some((i) => i.name === 'Compte courant Bourso'));
    assert.ok(
      journalFirstExact.neutralizedDuplicates.some((d) => d.name === 'PEA France (Bourso)')
    );
  });

  it('normalise les alias /history Date A vs Date B et agrège PEA France + Cash PEA France quand asymétrique', () => {
    const oldSnapshot = [
      { name: 'Compte Ordi Bourso', value: 11000, type: 'Actions' },
      { name: 'PEA PME', value: 6000, type: 'Actions' },
      { name: 'Invested actions revolut', value: 9500, type: 'Actions' },
      { name: 'PEA France', value: 14500, type: 'Actions' },
      { name: 'Emprunt Immobilier', value: -50000, type: 'Passif / Dette' },
    ];

    const newSnapshot = [
      { name: 'CTO', value: 11500, type: 'Actions' },
      { name: 'PEA-PME', value: 6300, type: 'Actions' },
      { name: 'Revolut', value: 9900, type: 'Actions' },
      { name: 'PEA France', value: 13000, type: 'Actions' },
      { name: 'Cash PEA France', value: 1800, type: 'Cash' },
      { name: 'Emprunt Immobilier', value: -49500, type: 'Passif / Dette' },
    ];

    const normalized = normalizeHistoryComparisonRows(oldSnapshot, newSnapshot);
    assert.equal(normalized.mergedPeaFrance, true);
    assert.equal(normalized.rowsA.find((r) => r.name === 'CTO')?.value, 11000);
    assert.equal(normalized.rowsA.find((r) => r.name === 'PEA-PME')?.value, 6000);
    assert.equal(normalized.rowsA.find((r) => r.name === 'Revolut')?.value, 9500);
    assert.equal(
      normalized.rowsA.find((r) => r.name === 'PEA France (titres + cash)')?.value,
      14500
    );
    assert.equal(
      normalized.rowsB.find((r) => r.name === 'PEA France (titres + cash)')?.value,
      14800
    );
    assert.equal(mapHistoryBucket('Passif / Dette', -49500), 'Passif');
  });

  it('unifie cryptoCalculator sans quantités codées en dur et distingue Cout_Achat vide (null) vs 0 explicite', () => {
    assert.equal(CRYPTO_METADATA.BTC.defaultQty, 0);
    assert.equal(CRYPTO_METADATA.ETH.defaultQty, 0);
    assert.equal(CRYPTO_METADATA.SOL.defaultQty, 0);

    const computed = computeCryptoPortfolio({
      rawData: [
        { Nom: 'BTC', Nombre: '0,5', Cout_Achat: '30000' },
        { Nom: 'ETH', Nombre: '2', Cout_Achat: '' }, // vide -> costBasisEur = null + warning
        { Nom: 'SOL', Nombre: '10', Cout_Achat: '0' }, // 0 explicite -> PV 100 % sans warning
      ],
      patrimoineData: [],
      bannerEurUsdRate: 1.1,
      usePatrimoineFallback: false,
      liveCryptoQuotes: {
        BTC: { priceEur: 80000, source: 'yahoo', isStale: false },
        ETH: { priceEur: 3000, source: 'disk_cache', isStale: true },
        SOL: { priceEur: 200, source: 'yahoo', isStale: false },
      },
    });

    const btc = computed.positions.find((p) => p.symbol === 'BTC')!;
    const eth = computed.positions.find((p) => p.symbol === 'ETH')!;
    const sol = computed.positions.find((p) => p.symbol === 'SOL')!;

    assert.equal(btc.valueEUR, 40000);
    assert.equal(btc.costBasisEur, 30000);
    assert.equal(btc.latentGainEur, 10000);

    assert.equal(eth.valueEUR, 6000);
    assert.equal(eth.costBasisEur, null);
    assert.equal(eth.latentGainEur, null);
    assert.equal(eth.isStaleQuote, true);

    assert.equal(sol.valueEUR, 2000);
    assert.equal(sol.costBasisEur, 0);
    assert.equal(sol.latentGainEur, 2000);
    assert.equal(sol.latentGainPct, 100);

    assert.equal(
      computed.warnings.some((w) => w.symbol === 'ETH' && w.code === 'MISSING_COST_BASIS'),
      true
    );
    assert.equal(
      computed.warnings.some((w) => w.symbol === 'ETH' && w.code === 'STALE_QUOTE'),
      true
    );
    assert.equal(
      computed.warnings.some((w) => w.symbol === 'SOL' && w.code === 'MISSING_COST_BASIS'),
      false
    );
  });

  it('tolère la suppression de Travail_PEA / Travail_CTO_PEAPME et référence Cotations_GF', () => {
    assert.equal(FINDASH_MASTER_TABS.includes('Cotations_GF'), true);
    assert.equal(FINDASH_MASTER_TABS.length, 12);
    assert.equal(OPTIONAL_CLIENT_LEGACY_SHEETS.has('Travail_PEA'), true);
    assert.equal(OPTIONAL_CLIENT_LEGACY_SHEETS.has('Travail_CTO_PEAPME'), true);
    assert.equal(OPTIONAL_CLIENT_LEGACY_SHEETS.has('Cotations_GF'), true);
  });
});
