import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import { reconstructPeaFranceFromRows } from '../src/services/peaJournalCore';
import {
  computePortfolioTotalsFromInputs,
  collectFrontendQuoteSymbols,
} from '../src/context/PortfolioTotalsContext';
import { buildAgentSnapshotFromData } from '../server/agentPortfolioService';
import { mapAccountToDividendBucket } from '../src/pages/DividendsPEA';

describe('FinDash v4.9.2 — Consolidation des dividendes PEA France', () => {
  it('mapAccountToDividendBucket distingue PEA France de PEA Principal, PEA PME, CTO et Revolut', () => {
    assert.equal(mapAccountToDividendBucket({ id: 'pea_principal', name: 'PEA Principal' }), 'PEA');
    assert.equal(mapAccountToDividendBucket({ id: 'pea_france', name: 'PEA France' }), 'PEA France');
    assert.equal(mapAccountToDividendBucket({ id: 'custom_spouse', name: 'PEA France (Bourso)' }), 'PEA France');
    assert.equal(mapAccountToDividendBucket({ id: 'pea_pme', name: 'PEA-PME' }), 'PEA PME');
    assert.equal(mapAccountToDividendBucket({ id: 'cto', name: 'Compte Titres' }), 'CTO');
    assert.equal(mapAccountToDividendBucket({ id: 'revolut', name: 'Revolut Actions' }), 'Revolut');
  });

  it('reconstructPeaFranceFromRows parse les dividendes aux formats legacy (Total dividende) et FinDash_Master (Div/Rompus, Qté)', () => {
    const legacyRows = [
      {
        Date: '2026-01-10',
        Type: 'Achat',
        Ticker: 'EPA:AI',
        Nom: 'Air Liquide',
        Quantité: '10',
        Cours: '160',
        Frais: '2',
        'Total Cost': '1602',
      },
      {
        Date: '2026-05-20',
        Type: 'Div',
        Ticker: 'EPA:AI',
        Nom: 'Air Liquide',
        'Total dividende': '33,50',
      },
    ];

    const masterExportRows = [
      {
        Date: '2026-01-10',
        Type: 'Buy',
        Ticker: 'EPA:SAN',
        Nom: 'Sanofi',
        Qté: 12,
        Prix: 95,
        Frais: 1,
        'Qté signée': 12,
        'Div/Rompus': 0,
        'Coût total': 1141,
      },
      {
        Date: '2026-05-22',
        Type: 'Div',
        Ticker: 'EPA:SAN',
        Nom: 'Sanofi',
        Qté: 0,
        Prix: 0,
        Frais: 0,
        'Qté signée': 0,
        'Div/Rompus': 46.32,
        'Coût total': 0,
      },
    ];

    const legacyRes = reconstructPeaFranceFromRows(legacyRows, 0, {});
    assert.equal(legacyRes.dividendsTotal, 33.5);
    assert.equal(
      legacyRes.transactions.filter((tx) => tx.type === 'Dividende').length,
      1
    );

    const masterRes = reconstructPeaFranceFromRows(masterExportRows, 0, {});
    assert.equal(masterRes.positions.length, 1);
    assert.equal(masterRes.positions[0]?.shares, 12);
    assert.equal(masterRes.dividendsTotal, 46.32);
    assert.equal(
      masterRes.transactions.find((tx) => tx.type === 'Dividende')?.totalAmount,
      46.32
    );
  });

  it('computePortfolioTotalsFromInputs et buildAgentSnapshotFromData incluent les dividendes PEA_France et excluent les PEA Enfants', () => {
    const nowDate = new Date('2026-06-15T12:00:00Z');
    const sheets = {
      actionsPeaRows: [
        {
          Date: '2026-05-10',
          Type: 'Div',
          Ticker: 'EPA:TTE',
          Nom: 'TotalEnergies',
          Dividende: '100',
        },
      ],
      peaFranceRows: [
        {
          Date: '2026-01-15',
          Type: 'Buy',
          Ticker: 'EPA:SAN',
          Nom: 'Sanofi',
          Qté: 10,
          Prix: 95,
          Frais: 0,
          'Div/Rompus': 0,
          'Coût total': 950,
        },
        {
          Date: '2026-05-25',
          Type: 'Div',
          Ticker: 'EPA:SAN',
          Nom: 'Sanofi',
          Qté: 0,
          Prix: 0,
          Frais: 0,
          'Div/Rompus': 38.6,
          'Coût total': 0,
        },
      ],
      actionsCtoPmeRows: [
        {
          Date: '2026-04-12',
          Type: 'Div',
          Compte: 'Ordinaire',
          Ticker: 'EPA:CD9',
          Nom: 'Amundi High Div',
          Dividende: '50',
        },
      ],
      peaCassioRows: [
        {
          'Date de la transaction': '2026-05-15',
          Action: 'Dividende',
          Symbole: 'EPA:AI Air Liquide',
          Total: '999',
        },
      ],
      revolutRows: [],
      cryptoRows: [],
      crowdfundingRows: [],
      patrimoineRows: [],
    };

    const priceSnapshot = {
      capturedAtIso: nowDate.toISOString(),
      eurUsdRate: 1.08,
      quotes: {},
      crypto: {},
    };

    const frontendTotals = computePortfolioTotalsFromInputs({
      dataSourceMode: 'journal_first',
      priceSnapshot,
      nowDate,
      sheets,
    });

    assert.equal(frontendTotals.payload.currentYearDividends, 188.6);
    assert.equal(frontendTotals.payload.trailing12MonthsDividends, 188.6);

    const agentSnapshot = buildAgentSnapshotFromData({
      dataSourceMode: 'journal_first',
      priceSnapshot,
      nowDate,
      sheets,
    });

    assert.equal(agentSnapshot.householdSummary.currentYearDividendsEur, 188.6);
    assert.equal(agentSnapshot.householdSummary.trailing12MonthsDividendsEur, 188.6);

    const symbols = collectFrontendQuoteSymbols({
      actionsPeaRows: sheets.actionsPeaRows,
      peaFranceRows: sheets.peaFranceRows,
    });
    assert.ok(symbols.includes('EPA:SAN'));
  });

  it('DividendsPEA et RetirementDividendForecastCard exposent bien le périmètre PEA France avec boutons accessibles', async () => {
    const dividendsSrc = await fs.readFile(
      path.resolve(process.cwd(), 'src', 'pages', 'DividendsPEA.tsx'),
      'utf8'
    );
    const retirementCardSrc = await fs.readFile(
      path.resolve(process.cwd(), 'src', 'components', 'RetirementDividendForecastCard.tsx'),
      'utf8'
    );

    assert.ok(dividendsSrc.includes("'PEA_France'"));
    assert.ok(dividendsSrc.includes('Consolidé (PEA, PEA France, CTO, PEA PME, Revolut)'));
    assert.ok(dividendsSrc.includes("aria-pressed={selectedAccountFilter === 'PEA France'}"));
    assert.ok(dividendsSrc.includes('peaFranceTotal={consolidatedForecast.peaFranceAnnual}'));
    assert.ok(dividendsSrc.includes('<option value="PEA France">Compte PEA France</option>'));
    assert.ok(retirementCardSrc.includes('peaFranceTotal = 0'));
    assert.ok(retirementCardSrc.includes('dataKey="PEA France"'));
  });
});
