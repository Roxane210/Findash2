import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  canCloseAccount,
  collectActiveLedgerQuoteSymbols,
  computeAccountValuation,
  computeCashPocketOrigin,
  computeStockAccountValuation,
  computeUnifiedPatrimoineSummary,
  normalizeCrowdfundingProject,
  replayBourseTicker,
  replayCryptoAsset,
  resolveQuoteForTicker,
  sanitizeSheetTabName,
  simulateTransactionMutation,
  type LedgerAccount,
  type LedgerData,
  type LedgerTransaction,
  type ValuationMarketData,
} from '../portfolioEngine';

function buildBaseLedger(): LedgerData {
  return {
    version: 1,
    updatedAt: '2026-12-18T10:00:00.000Z',
    accounts: [],
    transactions: [],
    offMarketBalances: [],
    crowdfundingProjects: [],
    monthlySnapshots: [],
  };
}

describe('Jalon 2 — Moteur unifié server/portfolioEngine.ts', () => {
  it('applique l’ordre intrajournalier déterministe et calcule PRU, OST gratuite, Split, Regroupement, Vente & Dividende', () => {
    // Même date 2026-06-10 avec insertion volontairement désordonnée : VENTE avant ACHAT avant SPLIT avant SOLDE_INITIAL
    const txs: LedgerTransaction[] = [
      {
        id: 'tx-div',
        accountId: 'pea_1',
        universe: 'BOURSE',
        date: '2026-06-10',
        createdAt: '2026-06-10T08:00:00.000Z',
        opType: 'DIVIDENDE',
        ticker: 'AI',
        totalAmount: 150,
        currency: 'EUR',
      },
      {
        id: 'tx-sell',
        accountId: 'pea_1',
        universe: 'BOURSE',
        date: '2026-06-10',
        createdAt: '2026-06-10T08:01:00.000Z',
        opType: 'VENTE',
        ticker: 'AI',
        qty: 5,
        price: 180,
        fee: 0,
        totalAmount: 900,
        currency: 'EUR',
      },
      {
        id: 'tx-buy',
        accountId: 'pea_1',
        universe: 'BOURSE',
        date: '2026-06-10',
        createdAt: '2026-06-10T08:02:00.000Z',
        opType: 'ACHAT',
        ticker: 'AI',
        qty: 5,
        price: 160,
        fee: 5,
        // Montant total édité manuellement (absorbe TTF/arrondi) au lieu de 805
        totalAmount: 810,
        currency: 'EUR',
      },
      {
        id: 'tx-ost',
        accountId: 'pea_1',
        universe: 'BOURSE',
        date: '2026-06-10',
        createdAt: '2026-06-10T08:03:00.000Z',
        opType: 'OST_GRATUIT',
        ticker: 'AI',
        qty: 2,
        currency: 'EUR',
      },
      {
        id: 'tx-split',
        accountId: 'pea_1',
        universe: 'BOURSE',
        date: '2026-06-10',
        createdAt: '2026-06-10T08:04:00.000Z',
        opType: 'SPLIT',
        ticker: 'AI',
        ratio: 2,
        currency: 'EUR',
      },
      {
        id: 'tx-init',
        accountId: 'pea_1',
        universe: 'BOURSE',
        date: '2026-06-10',
        createdAt: '2026-06-10T08:05:00.000Z',
        opType: 'SOLDE_INITIAL',
        ticker: 'AI',
        name: 'Air Liquide',
        tickerYahoo: 'AI.PA',
        qty: 10,
        price: 140,
        fee: 0,
        totalAmount: 1400,
        currency: 'EUR',
      },
    ];

    // Rejeu attendu :
    // 1. SOLDE_INITIAL: qty=10, cost=1400
    // 2. SPLIT x2: qty=20, cost=1400
    // 3. OST_GRATUIT +2: qty=22, cost=1400
    // 4. ACHAT +5 (totalAmount édité 810): qty=27, cost=2210 (PRU = 81.851852)
    // 5. VENTE -5: cmp=2210/27, qty=22, cost=2210 - 5*(2210/27) = 1800.74
    // 6. DIVIDENDE +150: qty=22, cost=1800.74, dividends=150
    const res = replayBourseTicker(txs, 'pea_1', 'AI');
    assert.equal(res.ok, true);
    assert.equal(res.qty, 22);
    assert.equal(res.costOrigin, 1800.74);
    assert.equal(res.dividendsOrigin, 150);

    // Regroupement 3 -> 1 avec arrondi à 6 décimales
    const grouped = replayBourseTicker(
      [
        ...txs,
        {
          id: 'tx-regroup',
          accountId: 'pea_1',
          universe: 'BOURSE',
          date: '2026-06-11',
          createdAt: '2026-06-11T09:00:00.000Z',
          opType: 'REGROUPEMENT',
          ticker: 'AI',
          ratio: 3,
          currency: 'EUR',
        },
      ],
      'pea_1',
      'AI'
    );
    assert.equal(grouped.ok, true);
    assert.equal(grouped.qty, 7.333333);
    assert.equal(grouped.costOrigin, 1800.74);
  });

  it('bloque toute création, modification ou suppression générant un stock négatif', () => {
    const ledger = buildBaseLedger();
    ledger.accounts.push({
      id: 'pea_1',
      name: 'PEA Principal',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: true,
      currency: 'EUR',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      sheetTabName: 'Actions PEA',
    });
    ledger.transactions.push(
      {
        id: 'buy-1',
        accountId: 'pea_1',
        universe: 'BOURSE',
        date: '2026-03-01',
        createdAt: '2026-03-01T10:00:00.000Z',
        opType: 'ACHAT',
        ticker: 'MC',
        qty: 10,
        price: 600,
        totalAmount: 6000,
        currency: 'EUR',
      },
      {
        id: 'sell-1',
        accountId: 'pea_1',
        universe: 'BOURSE',
        date: '2026-08-14',
        createdAt: '2026-08-14T10:00:00.000Z',
        opType: 'VENTE',
        ticker: 'MC',
        qty: 6,
        price: 640,
        totalAmount: 3840,
        currency: 'EUR',
      }
    );

    // 1. Création d'une vente supérieure au stock (reste 4)
    const createOversell = simulateTransactionMutation(ledger, {
      mode: 'create',
      candidateTx: {
        id: 'sell-2',
        accountId: 'pea_1',
        universe: 'BOURSE',
        date: '2026-09-01',
        createdAt: '2026-09-01T10:00:00.000Z',
        opType: 'VENTE',
        ticker: 'MC',
        qty: 5,
        price: 650,
        totalAmount: 3250,
        currency: 'EUR',
      },
    });
    assert.equal(createOversell.ok, false);
    assert.match(createOversell.errors[0], /MC.*2026-09-01/);

    // 2. Modification de buy-1 (10 -> 4) rendant sell-1 négatif le 2026-08-14
    const editBuy = simulateTransactionMutation(ledger, {
      mode: 'update',
      targetTxId: 'buy-1',
      candidateTx: {
        ...ledger.transactions[0],
        qty: 4,
        totalAmount: 2400,
      },
    });
    assert.equal(editBuy.ok, false);
    assert.match(editBuy.errors[0], /MC.*2026-08-14/);

    // 3. Suppression de buy-1 rendant sell-1 négatif le 2026-08-14
    const delBuy = simulateTransactionMutation(ledger, {
      mode: 'delete',
      targetTxId: 'buy-1',
    });
    assert.equal(delBuy.ok, false);
    assert.match(delBuy.errors[0], /MC.*2026-08-14/);
  });

  it('gère les poches de cash en devise d’origine sans modification auto, FX en € et variation jour (cash = 0 €, garde-fou <= 0)', () => {
    const ledger = buildBaseLedger();
    const revAccount: LedgerAccount = {
      id: 'revolut',
      name: 'Revolut Actions',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: false,
      currency: 'USD',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      sheetTabName: 'Revolut_action_data',
    };
    const emptyAccount: LedgerAccount = {
      id: 'pea_neuf',
      name: 'PEA-2',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: false,
      currency: 'EUR',
      status: 'active',
      createdAt: '2026-12-01T00:00:00.000Z',
      sheetTabName: 'PEA-2',
    };
    ledger.accounts.push(revAccount, emptyAccount);

    ledger.transactions.push(
      {
        id: 'rev-cash-init',
        accountId: 'revolut',
        universe: 'CASH',
        date: '2026-01-05',
        createdAt: '2026-01-05T09:00:00.000Z',
        opType: 'SOLDE_INITIAL',
        totalAmount: 1000,
        currency: 'USD',
      },
      {
        id: 'rev-cash-apport',
        accountId: 'revolut',
        universe: 'CASH',
        date: '2026-02-01',
        createdAt: '2026-02-01T09:00:00.000Z',
        opType: 'APPORT',
        totalAmount: 500,
        currency: 'USD',
      },
      {
        id: 'rev-cash-retrait',
        accountId: 'revolut',
        universe: 'CASH',
        date: '2026-03-01',
        createdAt: '2026-03-01T09:00:00.000Z',
        opType: 'RETRAIT',
        totalAmount: 150,
        currency: 'USD',
      },
      // Achat boursier AAPL : ne doit JAMAIS toucher à la poche de cash (1350 USD)
      {
        id: 'rev-aapl-buy',
        accountId: 'revolut',
        universe: 'BOURSE',
        date: '2026-04-10',
        createdAt: '2026-04-10T15:00:00.000Z',
        opType: 'ACHAT',
        ticker: 'AAPL',
        name: 'Apple',
        tickerYahoo: 'AAPL',
        qty: 10,
        price: 180,
        fee: 0,
        totalAmount: 1800,
        currency: 'USD',
      }
    );

    assert.equal(computeCashPocketOrigin(ledger.transactions, 'revolut'), 1350);

    const marketData: ValuationMarketData = {
      fxRates: { EUR: 1, USD: 1.08 },
      quotes: {
        AAPL: { price: 216, currency: 'USD', change: 5.4 },
      },
    };

    const val = computeStockAccountValuation(ledger, revAccount, marketData);
    // Titres : 10 * 216 USD = 2160 USD -> / 1.08 = 2000 €
    // Cash : 1350 USD -> / 1.08 = 1250 €
    // Total : 3250 €
    // Variation jour : 10 * 5.4 USD = 54 USD -> / 1.08 = 50 € (cash contribue strictement 0 €)
    // Veille : 3250 - 50 = 3200 € -> +50 / 3200 = +1.56 %
    assert.equal(val.stocksValueEur, 2000);
    assert.equal(val.cashOrigin, 1350);
    assert.equal(val.cashEur, 1250);
    assert.equal(val.totalValueEur, 3250);
    assert.equal(val.dailyChangeEur, 50);
    assert.equal(val.dailyChangePct, 1.56);
    assert.equal(val.positions[0].pruOrigin, 180);

    // Garde-fou compte neuf à 0 € -> dailyChangePct === null (affichage —)
    const emptyVal = computeStockAccountValuation(ledger, emptyAccount, marketData);
    assert.equal(emptyVal.totalValueEur, 0);
    assert.equal(emptyVal.dailyChangeEur, 0);
    assert.equal(emptyVal.dailyChangePct, null);
  });

  it('gère Crypto (BUY_DCA, SELL_CMP, SET_BALANCE), Crowdfunding (REPAID auto) et exclusion foyer de PEA Enfants', () => {
    const ledger = buildBaseLedger();
    ledger.accounts.push(
      {
        id: 'crypto',
        name: 'Crypto',
        type: 'CRYPTO',
        scope: 'household',
        locked: false,
        currency: 'EUR',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        sheetTabName: 'Crypto',
      },
      {
        id: 'cf',
        name: 'Crowdfunding',
        type: 'CROWDFUNDING',
        scope: 'household',
        locked: false,
        currency: 'EUR',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        sheetTabName: 'Crowdfunding',
      },
      {
        id: 'pea_cassio',
        name: 'PEA Cassio',
        type: 'STOCK_PORTFOLIO',
        scope: 'family_children',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        sheetTabName: 'PEA_Cassio',
      },
      {
        id: 'pea_orphee',
        name: 'PEA Orphée',
        type: 'STOCK_PORTFOLIO',
        scope: 'family_children',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        sheetTabName: 'PEA_Orphee',
      }
    );

    ledger.transactions.push(
      {
        id: 'c-1',
        accountId: 'crypto',
        universe: 'CRYPTO',
        date: '2026-01-10',
        createdAt: '2026-01-10T10:00:00.000Z',
        opType: 'BUY_DCA',
        ticker: 'BTC',
        qty: 2,
        totalAmount: 100000,
        currency: 'EUR',
      },
      {
        id: 'c-2',
        accountId: 'crypto',
        universe: 'CRYPTO',
        date: '2026-02-10',
        createdAt: '2026-02-10T10:00:00.000Z',
        opType: 'SELL_CMP',
        ticker: 'BTC',
        qty: 0.5,
        currency: 'EUR',
      },
      {
        id: 'c-3',
        accountId: 'crypto',
        universe: 'CRYPTO',
        date: '2026-03-10',
        createdAt: '2026-03-10T10:00:00.000Z',
        opType: 'SET_BALANCE',
        ticker: 'BTC',
        qty: 1.6,
        currency: 'EUR',
      },
      {
        id: 'kid-1',
        accountId: 'pea_cassio',
        universe: 'CASH',
        date: '2026-01-10',
        createdAt: '2026-01-10T10:00:00.000Z',
        opType: 'SOLDE_INITIAL',
        totalAmount: 500,
        currency: 'EUR',
      },
      {
        id: 'kid-2',
        accountId: 'pea_orphee',
        universe: 'CASH',
        date: '2026-01-10',
        createdAt: '2026-01-10T10:00:00.000Z',
        opType: 'SOLDE_INITIAL',
        totalAmount: 700,
        currency: 'EUR',
      }
    );

    const cryptoReplay = replayCryptoAsset(ledger.transactions, 'crypto', 'BTC');
    assert.equal(cryptoReplay.ok, true);
    assert.equal(cryptoReplay.qty, 1.6);
    // Après vente 0.5 sur 2 (reste 1.5/2 = 75%), coût = 75000 ; SET_BALANCE ne modifie pas le coût
    assert.equal(cryptoReplay.costEur, 75000);

    // Crowdfunding : passage automatique en REPAID à 0 €
    const cfActive = normalizeCrowdfundingProject({
      id: 'p1',
      accountId: 'cf',
      name: 'Projet A',
      platform: 'Raizers',
      initialAmount: 3000,
      startDate: '2025-01-01',
      annualRate: 10,
      endDate: '2027-01-01',
      realizedInterest: 300,
      expectedInterest: 600,
      remainingCapital: 3000,
      status: 'ACTIVE',
    });
    const cfRepaid = normalizeCrowdfundingProject({
      ...cfActive,
      id: 'p2',
      remainingCapital: 0,
      realizedInterest: 450,
    });
    assert.equal(cfRepaid.status, 'REPAID');
    assert.equal(cfRepaid.realizedInterest, 450);
    ledger.crowdfundingProjects.push(cfActive, cfRepaid);

    const summary = computeUnifiedPatrimoineSummary(ledger, {
      fxRates: { EUR: 1 },
      quotes: {},
      crypto: { BTC: { priceEur: 90000, change24hPct: 0 } },
    });

    // Crypto = 1.6 * 90000 = 144000, Crowdfunding = 3000 -> Foyer = 147000
    // PEA Cassio (500) + PEA Orphée (700) = 1200 strictement exclus du Foyer & Bilan Vivant
    assert.equal(summary.household.totalValueEur, 147000);
    assert.equal(summary.familyChildren.totalValueEur, 1200);
    assert.equal(
      summary.household.bilanVivantEnvelopes.some(
        (e) => e.account.id === 'pea_cassio' || e.account.id === 'pea_orphee'
      ),
      false
    );
  });

  it('normalise et garantit l’unicité insensible à la casse de sheetTabName et contrôle canCloseAccount', () => {
    const existing = ['Actions PEA', 'PEA-2'];
    assert.equal(sanitizeSheetTabName('  PEA:Test/1?[a]*  ', []), 'PEA_Test_1_a_');
    assert.equal(sanitizeSheetTabName('a'.repeat(130), []).length, 100);
    assert.equal(sanitizeSheetTabName('actions pea', existing), 'actions pea_2');
    // Collision après normalisation (`PEA 2` vs `PEA-2`)
    assert.equal(sanitizeSheetTabName('PEA 2', existing), 'PEA 2_2');

    const ledger = buildBaseLedger();
    ledger.accounts.push({
      id: 'acc-open',
      name: 'CTO Test',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: false,
      currency: 'EUR',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      sheetTabName: 'CTO_Test',
    });
    ledger.transactions.push({
      id: 'cash-1',
      accountId: 'acc-open',
      universe: 'CASH',
      date: '2026-01-01',
      createdAt: '2026-01-01T00:00:00.000Z',
      opType: 'APPORT',
      totalAmount: 100,
      currency: 'EUR',
    });

    assert.equal(canCloseAccount(ledger, 'acc-open').canClose, false);

    ledger.transactions.push({
      id: 'cash-2',
      accountId: 'acc-open',
      universe: 'CASH',
      date: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
      opType: 'RETRAIT',
      totalAmount: 100,
      currency: 'EUR',
    });
    assert.equal(canCloseAccount(ledger, 'acc-open').canClose, true);
  });

  it('résout les alias de tickers (EPA:X <-> X.PA, AMS:X <-> X.AS, EPA:FDJ <-> FDJU.PA, BRK.B <-> BRK-B) et gère le split additif Revolut', () => {
    const quotes: ValuationMarketData['quotes'] = {
      'AI.PA': { price: 170, currency: 'EUR', change: 1.5 },
      'ASML.AS': { price: 720, currency: 'EUR', change: 5 },
      'FDJU.PA': { price: 39, currency: 'EUR', change: 0.2 },
      'BRK-B': { price: 460, currency: 'USD', change: 3 },
      'DXSA.DE': { price: 95, currency: 'EUR', change: 0.4 },
    };

    assert.equal(resolveQuoteForTicker(quotes, 'EPA:AI', 'EPA:AI')?.price, 170);
    assert.equal(resolveQuoteForTicker(quotes, 'AMS:ASML', 'AMS:ASML')?.price, 720);
    assert.equal(resolveQuoteForTicker(quotes, 'EPA:FDJ', 'EPA:FDJ')?.price, 39);
    assert.equal(resolveQuoteForTicker(quotes, 'BRK.B', 'BRK.B')?.price, 460);
    assert.equal(resolveQuoteForTicker(quotes, 'DXSA', 'DXSA')?.price, 95);

    const ledger = buildBaseLedger();
    ledger.accounts.push({
      id: 'revolut',
      name: 'Revolut Actions',
      type: 'STOCK_PORTFOLIO',
      scope: 'household',
      locked: false,
      currency: 'USD',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      sheetTabName: 'Revolut_action_data',
    });
    ledger.transactions.push(
      {
        id: 'rev-buy',
        accountId: 'revolut',
        universe: 'BOURSE',
        date: '2025-01-01',
        createdAt: '2025-01-01T10:00:00.000Z',
        opType: 'ACHAT',
        ticker: 'BRK.B',
        qty: 2,
        price: 400,
        totalAmount: 800,
        currency: 'USD',
      },
      {
        id: 'rev-split',
        accountId: 'revolut',
        universe: 'BOURSE',
        date: '2025-06-01',
        createdAt: '2025-06-01T10:00:00.000Z',
        opType: 'SPLIT',
        ticker: 'BRK.B',
        qty: 2,
        currency: 'USD',
      }
    );

    const activeSymbols = collectActiveLedgerQuoteSymbols(ledger);
    assert.ok(activeSymbols.includes('BRK.B'));

    const val = computeAccountValuation(ledger, ledger.accounts[0], {
      quotes,
      fxRates: { EUR: 1, USD: 1.08 },
    });
    assert.equal(val.positions.length, 1);
    assert.equal(val.positions[0].qty, 4);
    assert.equal(val.stocksValueEur, Math.round(((4 * 460) / 1.08) * 100) / 100);
    assert.equal(val.hasStaleQuote, false);
  });
});
