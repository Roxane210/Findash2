import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CASH_RECONCILIATION_STATE,
  cashReconciliationStatePatchSchema,
  cashReconciliationStateSchema,
  computeCashPocketAfterMovement,
  computeLookbackIsoDate,
  detectPendingCashDrifts,
  extractCashMovementsFromJournals,
  mergeAcknowledgedDriftIds,
} from '../src/services/cashReconciliationDomain';

describe('cashReconciliationDomain — Option 3 Radar Cash ↔ Google Sheets', () => {
  it('extrait correctement achats (-), ventes (+) et dividendes (+) sur PEA, PEA-PME, CTO, Revolut, PEA France et Enfants', () => {
    const movements = extractCashMovementsFromJournals({
      actionsPeaRows: [
        { Date: '06/12/2026', Type: 'Buy', Ticker: 'EPA:TTE', Nom: 'TotalEnergies', 'Cout Achat': '620,50 €' },
        { Date: '05/12/2026', Type: 'Div', Ticker: 'EPA:TTE', Nom: 'TotalEnergies', Dividende: '48,20 €' },
        { Date: '04/12/2026', Type: 'Buy', Ticker: 'EPA:AI', Nom: 'Air Liquide gratuit', Nbre: '1', Prix: '0', 'Cout Achat': '0 €' },
      ],
      actionsCtoPmeRows: [
        { Date: '06/12/2026', Type: 'Buy', Compte: 'PEA_PME', Ticker: 'EPA:AL2SI', Nom: '2CRSi', 'Total cost of Transaction': '300' },
        { Date: '06/12/2026', Type: 'Sell', Compte: 'Ordinaire', Ticker: 'EPA:CW8', Nom: 'MSCI World', 'Total cost of Transaction': '550' },
      ],
      revolutRows: [
        { Date: '2026-12-06T14:00:00Z', Ticker: 'KO', Type: 'BUY - MARKET', Quantity: '4', 'Price per share': 'USD 60', 'Total Amount': 'USD 240', Currency: 'USD', 'FX Rate': '1.2' },
        { Date: '2026-12-05T14:00:00Z', Ticker: 'KO', Type: 'DIVIDEND', 'Total Amount': 'USD 12', Currency: 'USD', 'FX Rate': '1.2' },
      ],
      peaFranceRows: [
        { Date: '06/12/2026', Type: 'Buy', Ticker: 'EPA:VIE', 'Transacted Units': '10', 'Cost per Unit': '35', Fees: '2', 'Total Cost': '352' },
      ],
      peaCassioRows: [
        { 'Date de la transaction': '06/12/2026', Symbole: 'EPA:SAN Sanofi', Action: 'Achat', Cours: '80', Quantité: '2', Total: '160' },
        { 'Date de la transaction': '03/12/2026', Symbole: 'EPA:AI Air Liquide', Action: 'Achat', Cours: '0', Quantité: '1', Total: '0' },
      ],
    });

    const peaBuy = movements.find((m) => m.pocketKey === 'PEA' && m.kind === 'buy');
    assert.ok(peaBuy);
    assert.equal(peaBuy.cashDeltaEur, -620.5);
    assert.equal(peaBuy.isChildAccount, false);

    const peaDiv = movements.find((m) => m.pocketKey === 'PEA' && m.kind === 'dividend');
    assert.ok(peaDiv);
    assert.equal(peaDiv.cashDeltaEur, 48.2);

    // Action gratuite à 0 € ne doit pas impacter le cash
    assert.equal(movements.some((m) => m.label.includes('Air Liquide gratuit')), false);

    const pmeBuy = movements.find((m) => m.pocketKey === 'PEA_PME');
    assert.ok(pmeBuy);
    assert.equal(pmeBuy.cashDeltaEur, -300);

    const ctoSell = movements.find((m) => m.pocketKey === 'CTO');
    assert.ok(ctoSell);
    assert.equal(ctoSell.cashDeltaEur, 550);

    const revBuy = movements.find((m) => m.pocketKey === 'REVOLUT' && m.kind === 'buy');
    assert.ok(revBuy);
    assert.equal(revBuy.cashDeltaEur, -200);

    const franceBuy = movements.find((m) => m.pocketKey === 'PEA_FRANCE');
    assert.ok(franceBuy);
    assert.equal(franceBuy.cashDeltaEur, -352);

    const cassioDrifts = movements.filter((m) => m.pocketKey === 'PEA_CASSIO');
    assert.equal(cassioDrifts.length, 1);
    assert.equal(cassioDrifts[0].cashDeltaEur, -160);
    assert.equal(cassioDrifts[0].isChildAccount, true);
  });

  it('applique la baseline du jour par défaut (anti-bruit historique) et filtre les mouvements acquittés', () => {
    const movements = extractCashMovementsFromJournals({
      actionsPeaRows: [
        { Date: '01/11/2026', Type: 'Buy', Ticker: 'EPA:TTE', Nom: 'Ancien', 'Cout Achat': '500' },
        { Date: '08/12/2026', Type: 'Buy', Ticker: 'EPA:AI', Nom: 'Récent', 'Cout Achat': '400' },
      ],
      peaOrpheeRows: [
        { 'Date de la transaction': '08/12/2026', Symbole: 'EPA:AIR Airbus', Action: 'Achat', Total: '200' },
      ],
    });

    const refDate = new Date(2026, 11, 8, 15, 0, 0);
    const defaultResult = detectPendingCashDrifts(movements, DEFAULT_CASH_RECONCILIATION_STATE, refDate);
    assert.equal(defaultResult.effectiveBaselineIsoDate, '2026-12-08');
    assert.equal(defaultResult.householdDrifts.length, 1);
    assert.equal(defaultResult.childrenDrifts.length, 1);

    // Après acquittement de l'opération foyer, seul l'enfant reste en attente
    const afterAck = detectPendingCashDrifts(
      movements,
      {
        baselineIsoDate: '2026-12-08',
        acknowledgedIds: [defaultResult.householdDrifts[0].id],
      },
      refDate
    );
    assert.equal(afterAck.householdDrifts.length, 0);
    assert.equal(afterAck.childrenDrifts.length, 1);

    // Scan des 30 derniers jours remonte l'ordre du 01/11 ? non (>30j), testons 40j
    const lookback30 = computeLookbackIsoDate(30, refDate);
    assert.equal(lookback30, '2026-11-08');
  });

  it('ajuste les poches cash sans descendre sous 0 € et valide les schémas Zod', () => {
    const movements = extractCashMovementsFromJournals({
      actionsPeaRows: [
        { Date: '08/12/2026', Type: 'Buy', Ticker: 'EPA:AI', Nom: 'Air Liquide', 'Cout Achat': '700' },
      ],
    });
    assert.equal(computeCashPocketAfterMovement(500, movements[0]), 0);
    assert.equal(computeCashPocketAfterMovement(1000, movements[0]), 300);

    const parsed = cashReconciliationStateSchema.parse({});
    assert.equal(parsed.baselineIsoDate, '');
    assert.deepEqual(parsed.acknowledgedIds, []);

    assert.throws(() => cashReconciliationStatePatchSchema.parse({}));

    const merged = mergeAcknowledgedDriftIds(['a', 'b'], ['b', 'c']);
    assert.deepEqual(merged, ['a', 'b', 'c']);
  });

  it('exclut 100 % des types techniques (SOLDE_INITIAL, OST_GRATUIT, SPLIT, FUSION_*) et types inconnus sur les 6 journaux sans faux positif Radar Cash', () => {
    const movements = extractCashMovementsFromJournals({
      actionsPeaRows: [
        { Date: '08/12/2026', Type: 'SOLDE_INITIAL', Ticker: 'EPA:AI', Nbre: '10', 'Cout Achat': '1500' },
        { Date: '08/12/2026', Type: 'OST_GRATUIT', Ticker: 'EPA:AI', Nbre: '1', 'Cout Achat': '150' },
        { Date: '08/12/2026', Type: 'SPLIT', Ticker: 'EPA:MC', Nbre: '5', 'Cout Achat': '500' },
        { Date: '08/12/2026', Type: 'REGROUPEMENT', Ticker: 'EPA:OR', Nbre: '0,1', 'Cout Achat': '100' },
        { Date: '08/12/2026', Type: 'FUSION_SORTIE', Ticker: 'EPA:OLD', Nbre: '5', 'Cout Achat': '500' },
        { Date: '08/12/2026', Type: 'FUSION_ENTREE', Ticker: 'EPA:NEW', Nbre: '5', 'Cout Achat': '500' },
        { Date: '08/12/2026', Type: 'TYPE_INCONNU', Ticker: 'EPA:TTE', Nbre: '2', 'Cout Achat': '120' },
        { Date: '08/12/2026', Type: 'ROMPUS', Ticker: 'EPA:SAN', Nbre: '0', 'Cout Achat': '14,50 €' },
        { Date: '08/12/2026', Type: 'ACHAT', Ticker: 'EPA:TTE', Nbre: '2', 'Cout Achat': '120,00 €' },
      ],
      actionsCtoPmeRows: [
        { Date: '08/12/2026', Compte: 'Ordinaire', Type: 'SOLDE_INITIAL', Ticker: 'EPA:SU', 'Total cost of Transaction': '900' },
        { Date: '08/12/2026', Compte: 'PEA-PME', Type: 'FUSION_ENTREE', Ticker: 'EPA:ES', 'Total cost of Transaction': '400' },
        { Date: '08/12/2026', Compte: '', Type: 'ACHAT', Ticker: 'EPA:AIR', 'Total cost of Transaction': '300' },
      ],
      peaFranceRows: [
        { Date: '08/12/2026', Type: 'SOLDE_INITIAL', Ticker: 'EPA:VIE', 'Transacted Units': '10', 'Total Cost': '300' },
        { Date: '08/12/2026', Type: 'OST_GRATUIT', Ticker: 'EPA:VIE', 'Transacted Units': '1', 'Total Cost': '30' },
        { Date: '08/12/2026', Type: 'INCONNU_XYZ', Ticker: 'EPA:VIE', 'Transacted Units': '5', 'Total Cost': '150' },
      ],
      peaCassioRows: [
        { 'Date de la transaction': '08/12/2026', Symbole: 'EPA:SAN Sanofi', Action: 'SOLDE_INITIAL', Quantité: '5', Total: '450' },
        { 'Date de la transaction': '08/12/2026', Symbole: 'EPA:SAN Sanofi', Action: 'FUSION_SORTIE', Quantité: '2', Total: '180' },
        { 'Date de la transaction': '08/12/2026', Symbole: 'EPA:SAN Sanofi', Action: 'ACTION_BIZARRE', Quantité: '3', Total: '270' },
      ],
      peaOrpheeRows: [
        { 'Date de la transaction': '08/12/2026', Symbole: 'EPA:CW8 World', Action: 'SPLIT', Quantité: '10', Total: '500' },
      ],
    });

    assert.equal(movements.length, 2);

    const rompusCredit = movements.find((m) => m.kind === 'sell');
    assert.ok(rompusCredit);
    assert.equal(rompusCredit.pocketKey, 'PEA');
    assert.equal(rompusCredit.cashDeltaEur, 14.5);
    assert.equal(rompusCredit.id, 'PEA|2026-12-08|sell|EPASAN|1450|0');

    const normalBuy = movements.find((m) => m.kind === 'buy');
    assert.ok(normalBuy);
    assert.equal(normalBuy.pocketKey, 'PEA');
    assert.equal(normalBuy.cashDeltaEur, -120);
    assert.equal(normalBuy.id, 'PEA|2026-12-08|buy|EPATTE|12000|0');
  });
});
