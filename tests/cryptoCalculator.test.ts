import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  computeCryptoPortfolio,
  CRYPTO_METADATA,
  DEFAULT_EUR_USD_FALLBACK_RATE,
} from '../src/services/cryptoCalculator';

describe('computeCryptoPortfolio', () => {
  it('prioritizes bannerEurUsdRate over Crypto sheet rate and recalculates EUR values from USD', () => {
    const bannerRate = 1.0925;
    const rawData = [
      {
        Nom: 'BTC',
        Nombre: 0.5,
        Cours: 90000,
        Valeur_USD: 45000,
        Valeur_EUR: 38560.25, // stale value calculated with an old 1.167 rate
        'EUR/USD': 1.167,
      },
      {
        Nom: 'ETH',
        Nombre: 2,
        Cours: 3000,
        Valeur_USD: 6000,
        Valeur_EUR: 5141.39,
      },
      {
        Nom: 'SOL',
        Nombre: 10,
        Cours: 150,
        Valeur_USD: 1500,
        Valeur_EUR: 1285.35,
      },
    ];

    const result = computeCryptoPortfolio({
      rawData,
      patrimoineData: [],
      bannerEurUsdRate: bannerRate,
    });

    assert.equal(result.eurUsdRate, bannerRate);

    const btc = result.positions.find((p) => p.symbol === 'BTC');
    assert.ok(btc);
    assert.equal(btc.valueUSD, 45000);
    assert.ok(Math.abs(btc.priceEUR - 90000 / bannerRate) < 1e-6);
    assert.ok(Math.abs(btc.valueEUR - 45000 / bannerRate) < 1e-6);

    const expectedTotalUSD = 45000 + 6000 + 1500;
    const expectedTotalEUR = expectedTotalUSD / bannerRate;
    assert.equal(result.totalUSD, expectedTotalUSD);
    assert.ok(Math.abs(result.totalEUR - expectedTotalEUR) < 1e-6);
    assert.ok(Math.abs(result.totalUSD / result.totalEUR - bannerRate) < 1e-6);
  });

  it('does not apply any hardcoded 51253.55 total override', () => {
    const bannerRate = 1.085;
    // Construct USD total close to 51253.55 * 1.085 so old code would snap to 51253.55
    const rawData = [
      {
        Nom: 'BTC',
        Nombre: 0.6,
        Cours: 80000,
        Valeur_USD: 48000,
      },
      {
        Nom: 'ETH',
        Nombre: 1.5,
        Cours: 2500,
        Valeur_USD: 3750,
      },
      {
        Nom: 'SOL',
        Nombre: 25,
        Cours: 150,
        Valeur_USD: 3750,
      },
    ];

    const result = computeCryptoPortfolio({
      rawData,
      patrimoineData: [],
      bannerEurUsdRate: bannerRate,
    });

    const expectedTotalUSD = 55500;
    const expectedTotalEUR = expectedTotalUSD / bannerRate;
    // 55500 / 1.085 = 51152.0737... which is within 102€ of 51253.55, test exact closeness without override
    assert.ok(Math.abs(result.totalEUR - expectedTotalEUR) < 1e-6);
    assert.notEqual(Math.round(result.totalEUR * 100) / 100, 51253.55);

    // Even closer case: within < 100€ of 51253.55 (e.g. 55600 / 1.085 = 51244.2396€)
    const closerRawData = [
      { Nom: 'BTC', Nombre: 0.6, Cours: 80000, Valeur_USD: 48100 },
      { Nom: 'ETH', Nombre: 1.5, Cours: 2500, Valeur_USD: 3750 },
      { Nom: 'SOL', Nombre: 25, Cours: 150, Valeur_USD: 3750 },
    ];
    const closerResult = computeCryptoPortfolio({
      rawData: closerRawData,
      patrimoineData: [],
      bannerEurUsdRate: bannerRate,
    });
    assert.ok(Math.abs(closerResult.totalEUR - 55600 / bannerRate) < 1e-6);
    assert.notEqual(Math.round(closerResult.totalEUR * 100) / 100, 51253.55);
  });

  it('falls back to sheet rate then DEFAULT_EUR_USD_FALLBACK_RATE when bannerEurUsdRate is absent', () => {
    const withSheetRate = computeCryptoPortfolio({
      rawData: [{ Nom: 'BTC', 'EUR/USD': '1,1200' }],
      patrimoineData: [],
      bannerEurUsdRate: null,
    });
    assert.equal(withSheetRate.eurUsdRate, 1.12);

    const withoutAnyRate = computeCryptoPortfolio({
      rawData: [],
      patrimoineData: [],
      bannerEurUsdRate: undefined,
    });
    assert.equal(withoutAnyRate.eurUsdRate, DEFAULT_EUR_USD_FALLBACK_RATE);

    const btc = withoutAnyRate.positions.find((p) => p.symbol === 'BTC');
    assert.ok(btc);
    assert.equal(btc.amount, CRYPTO_METADATA.BTC.defaultQty);
    assert.equal(btc.priceUSD, CRYPTO_METADATA.BTC.defaultPriceUSD);
  });

  it('uses Patrimoine EUR values converted with bannerEurUsdRate when Crypto sheet has no rows', () => {
    const bannerRate = 1.1;
    const result = computeCryptoPortfolio({
      rawData: [],
      patrimoineData: [
        { Nom: 'Bitcoin Ledger', Valeur: '40 000,00 €' },
        { Nom: 'Ethereum Staking', Valeur: '4 000,00 €' },
        { Nom: 'Solana Phantom', Valeur: '2 000,00 €' },
      ],
      bannerEurUsdRate: bannerRate,
    });

    assert.equal(result.eurUsdRate, bannerRate);
    assert.equal(result.totalEUR, 46000);
    assert.ok(Math.abs(result.totalUSD - 46000 * bannerRate) < 1e-6);
  });
});
