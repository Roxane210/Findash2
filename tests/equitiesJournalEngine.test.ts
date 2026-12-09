import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyJournalOperationType,
  readLegacyTravailRowMetrics,
  reconstructActionsCtoPeaPmeJournal,
  reconstructActionsPeaJournal,
} from '../src/services/equitiesJournalEngine';
import {
  parseChildPeaState,
  parsePeaFranceState,
} from '../src/services/peaJournalCore';
import type { SheetRow } from '../src/services/financialParsers';

describe('equitiesJournalEngine — Moteur pur isomorphe (Lot 2 v4.3.0)', () => {
  it('ignore silencieusement les lignes vierges pré-remplies (0 / €0,00) et accepte les anciens fonds sans EPA: ainsi que Nom avec espace et Ticker_Yahoo', () => {
    const rows: SheetRow[] = [
      {
        Date: '',
        Type: '',
        Ticker: '',
        'Cout Achat': '0',
        'Total Transacted (+ or -)': '€0,00',
      },
      {
        Date: '',
        Type: '',
        Ticker: '€0,00',
        'Cout Achat': '0,00 €',
      },
      {
        Date: '15/03/2012',
        Type: 'ACHAT',
        Ticker: 'Axa Small Europe',
        'Nom ': 'AXA France Small Cap',
        Nbre: '10',
        Prix: '95,00 €',
        Fee: '99,00 €', // doit être ignoré au profit de Cout Achat > 0
        'Cout Achat': '960,00 €',
      },
      {
        Date: '10/01/2024',
        Type: 'BUY',
        Ticker: 'EPA:CEU2-EUR',
        Ticker_Yahoo: 'CEU2.PA',
        'Nom ': 'Amundi Euro Stoxx',
        Nbre: '20',
        Prix: '25,00 €',
        Fee: '2,50 €',
      },
    ];

    const res = reconstructActionsPeaJournal(rows);
    assert.equal(res.anomalies.length, 0);
    assert.equal(res.positions.length, 2);

    const fund = res.positionsByKey['PEA::AXA SMALL EUROPE'];
    assert.ok(fund);
    assert.equal(fund.isLegacyFundLabel, true);
    assert.equal(fund.name, 'AXA France Small Cap');
    assert.equal(fund.shares, 10);
    assert.equal(fund.totalCostEur, 960);
    assert.equal(fund.pruEur, 96);

    const ceu2 = res.positionsByKey['PEA::EPA:CEU2-EUR'];
    assert.ok(ceu2);
    assert.equal(ceu2.tickerYahoo, 'CEU2.PA');
    assert.equal(ceu2.shares, 20);
    assert.equal(ceu2.totalCostEur, 502.5);
    assert.ok(Math.abs(ceu2.pruEur - 25.125) < 1e-6);
  });

  it('agrège Actions_CTO_PEA_PME par clé composite (Compte, Ticker) et rejette Compte vide/inconnu', () => {
    const rows: SheetRow[] = [
      {
        Date: '10/01/2025',
        Compte: 'Ordinaire',
        Type: 'ACHAT',
        Ticker: 'EPA:SU',
        Nom: 'Schneider Electric',
        Nbre: '5',
        Prix: '200,00 €',
        'Total cost of Transaction': '1 005,00 €',
      },
      {
        Date: '12/01/2025',
        Compte: 'PEA-PME',
        Type: 'ACHAT',
        Ticker: 'EPA:SU',
        Nom: 'Schneider Electric',
        Nbre: '10',
        Prix: '210,00 €',
        'Total cost of Transaction': '2 110,00 €',
      },
      {
        Date: '15/01/2025',
        Compte: '',
        Type: 'ACHAT',
        Ticker: 'EPA:AIR',
        Nbre: '3',
        Prix: '150,00 €',
      },
      {
        Date: '16/01/2025',
        Compte: 'Compte inconnu',
        Type: 'ACHAT',
        Ticker: 'EPA:MC',
        Nbre: '1',
        Prix: '600,00 €',
      },
    ];

    const res = reconstructActionsCtoPeaPmeJournal(rows);
    assert.equal(res.positions.length, 2);
    assert.equal(res.positionsByKey['CTO::EPA:SU'].shares, 5);
    assert.equal(res.positionsByKey['CTO::EPA:SU'].totalCostEur, 1005);
    assert.equal(res.positionsByKey['PEA_PME::EPA:SU'].shares, 10);
    assert.equal(res.positionsByKey['PEA_PME::EPA:SU'].totalCostEur, 2110);

    const accountErrors = res.anomalies.filter((a) => a.code === 'MISSING_OR_INVALID_ACCOUNT');
    assert.equal(accountErrors.length, 2);
    assert.equal(accountErrors.every((a) => a.severity === 'error'), true);
  });

  it('gère SOLDE_INITIAL, OST_GRATUIT, ACHAT à 0 € (warning) vs ACHAT sans prix ni coût (error) et type inconnu', () => {
    const rows: SheetRow[] = [
      {
        Date: '02/01/2018',
        Type: 'SOLDE_INITIAL',
        Ticker: 'AI',
        Nom: 'Air Liquide',
        Nbre: '10',
        Prix: '100,00 €',
        'Cout Achat': '1 000,00 €',
      },
      {
        Date: '01/06/2024',
        Type: 'OST_GRATUIT',
        Ticker: 'AI',
        Nbre: '1',
        Prix: '0',
        'Cout Achat': '0',
      },
      {
        Date: '01/06/2025',
        Type: 'ACHAT',
        Ticker: 'AI',
        Nbre: '1',
        Prix: '0,00 €',
        'Cout Achat': '0,00 €',
      },
      {
        Date: '01/07/2025',
        Type: 'ACHAT',
        Ticker: 'AI',
        Nbre: '2',
        Prix: '',
        'Cout Achat': '',
      },
      {
        Date: '02/07/2025',
        Type: 'AJUSTEMENT_MANUEL',
        Ticker: 'AI',
        Nbre: '5',
        Prix: '150,00 €',
      },
    ];

    const res = reconstructActionsPeaJournal(rows);
    const ai = res.positionsByKey['PEA::EPA:AI'];
    assert.ok(ai);
    // 10 (SOLDE_INITIAL) + 1 (OST_GRATUIT) + 1 (ACHAT 0€ warning) = 12 (les 2 lignes en erreur sont ignorées)
    assert.equal(ai.shares, 12);
    assert.equal(ai.bonusShares, 2);
    assert.equal(ai.totalCostEur, 1000);
    assert.ok(Math.abs(ai.pruEur - 1000 / 12) < 1e-6);

    assert.equal(res.anomalies.some((a) => a.code === 'ACHAT_ZERO_TO_OST_GRATUIT' && a.severity === 'warning'), true);
    assert.equal(res.anomalies.some((a) => a.code === 'ACHAT_MISSING_PRICE_AND_COST' && a.severity === 'error'), true);
    assert.equal(res.anomalies.some((a) => a.code === 'UNKNOWN_OPERATION_TYPE' && a.severity === 'error'), true);
    assert.equal(classifyJournalOperationType('SOLDE_INITIAL'), 'SOLDE_INITIAL');
    assert.equal(classifyJournalOperationType('FOOBAR'), 'UNKNOWN');
  });

  it('calcule VENTE (-Math.abs(Q)), CMP inchangé, PV réalisée et détecte un stock négatif', () => {
    const rows: SheetRow[] = [
      {
        Date: '10/01/2025',
        Type: 'ACHAT',
        Ticker: 'TTE',
        Nbre: '10',
        Prix: '50,00 €',
        'Cout Achat': '500,00 €',
      },
      {
        Date: '15/02/2025',
        Type: 'VENTE',
        Ticker: 'TTE',
        Nbre: '-4', // même si saisi négatif dans la feuille
        Prix: '60,00 €',
        'Cout Achat': '240,00 €',
      },
      {
        Date: '20/02/2025',
        Type: 'VENTE',
        Ticker: 'TTE',
        Nbre: '10', // dépasse le stock restant de 6
        Prix: '65,00 €',
        'Cout Achat': '650,00 €',
      },
    ];

    const res = reconstructActionsPeaJournal(rows);
    const tte = res.positionsByKey['PEA::EPA:TTE'];
    assert.ok(tte);
    assert.equal(tte.shares, 0);
    assert.equal(tte.isActive, false);
    assert.equal(tte.totalCostEur, 0);
    // PV1 = 240 - 4*50 = 40 ; PV2 = 650 - 6*50 = 350 -> total 390
    assert.equal(tte.realizedGainEur, 390);
    assert.equal(res.anomalies.some((a) => a.code === 'NEGATIVE_STOCK' && a.severity === 'error'), true);
  });

  it('gère SPLIT / REGROUPEMENT, ROMPUS (avec et sans fraction) et FUSION_SORTIE / FUSION_ENTREE (valide et orpheline)', () => {
    const rows: SheetRow[] = [
      // Split 10 pour 1 puis Rompus avec et sans fraction
      {
        Date: '01/01/2024',
        Type: 'ACHAT',
        Ticker: 'EPA:SAN',
        Nbre: '2',
        Prix: '100,00 €',
        'Cout Achat': '200,00 €',
      },
      {
        Date: '01/03/2024',
        Type: 'SPLIT',
        Ticker: 'EPA:SAN',
        Nbre: '10', // 20 titres à PRU 10 €
      },
      {
        Date: '05/03/2024',
        Type: 'ROMPUS',
        Ticker: 'EPA:SAN',
        Nbre: '0',
        'Cout Achat': '12,00 €', // crédit cash pur, quantité inchangée
      },
      {
        Date: '10/03/2024',
        Type: 'ROMPUS',
        Ticker: 'EPA:SAN',
        Nbre: '0,5',
        'Cout Achat': '8,00 €', // fraction cédée : 19.5 titres, coût réduit de 0.5*10 = 5 €, PV +3 €
      },
      // Fusion valide même date
      {
        Date: '01/04/2024',
        Type: 'ACHAT',
        Ticker: 'EPA:OLD',
        Nbre: '10',
        Prix: '30,00 €',
        'Cout Achat': '300,00 €',
      },
      {
        Date: '15/05/2024',
        Type: 'FUSION_ENTREE', // volontairement placée avant FUSION_SORTIE dans la feuille pour tester le tri déterministe
        Ticker: 'EPA:NEW',
        Nbre: '5',
      },
      {
        Date: '15/05/2024',
        Type: 'FUSION_SORTIE',
        Ticker: 'EPA:OLD',
        Nbre: '10',
      },
      // Fusion sortie orpheline
      {
        Date: '20/06/2024',
        Type: 'FUSION_SORTIE',
        Ticker: 'EPA:ORPHAN',
        Nbre: '1',
      },
    ];

    const res = reconstructActionsPeaJournal(rows);
    const san = res.positionsByKey['PEA::EPA:SAN'];
    assert.equal(san.shares, 19.5);
    assert.equal(san.totalCostEur, 195);
    assert.equal(san.pruEur, 10);
    assert.equal(san.realizedGainEur, 15); // 12 + (8 - 5)

    const oldPos = res.positionsByKey['PEA::EPA:OLD'];
    const newPos = res.positionsByKey['PEA::EPA:NEW'];
    assert.equal(oldPos.shares, 0);
    assert.equal(oldPos.realizedGainEur, 0);
    assert.equal(newPos.shares, 5);
    assert.equal(newPos.totalCostEur, 300);
    assert.equal(newPos.pruEur, 60);

    assert.equal(
      res.anomalies.some((a) => a.code === 'ORPHAN_FUSION_SORTIE' && a.ticker === 'EPA:ORPHAN'),
      true
    );
  });

  it('respecte le tri déterministe à date identique (SOLDE_INITIAL -> SPLIT -> FUSION -> ACHAT -> VENTE -> DIVIDENDE)', () => {
    const rows: SheetRow[] = [
      // Saisie volontairement inversée à la même date
      { Date: '10/05/2025', Type: 'VENTE', Ticker: 'EPA:OR', Nbre: '5', Prix: '400,00 €', 'Cout Achat': '2 000,00 €' },
      { Date: '10/05/2025', Type: 'DIVIDENDE', Ticker: 'EPA:OR', Dividende: '50,00 €' },
      { Date: '10/05/2025', Type: 'ACHAT', Ticker: 'EPA:OR', Nbre: '5', Prix: '360,00 €', 'Cout Achat': '1 800,00 €' },
      { Date: '10/05/2025', Type: 'SOLDE_INITIAL', Ticker: 'EPA:OR', Nbre: '10', Prix: '300,00 €', 'Cout Achat': '3 000,00 €' },
    ];

    const res = reconstructActionsPeaJournal(rows);
    assert.equal(res.anomalies.length, 0);
    const pos = res.positionsByKey['PEA::EPA:OR'];
    // (10 * 300 + 5 * 360) / 15 = 320 € CMP avant vente de 5 -> reste 10 à 320 € = 3200 €
    assert.equal(pos.shares, 10);
    assert.equal(pos.totalCostEur, 3200);
    assert.equal(pos.pruEur, 320);
    assert.equal(pos.realizedGainEur, 400); // 2000 - 5*320
    assert.equal(pos.dividendsEur, 50);
  });

  it('lit correctement les en-têtes réels Travail_CTO_PEAPME via readLegacyTravailRowMetrics', () => {
    const metrics = readLegacyTravailRowMetrics({
      Compte: 'PEA-PME',
      Ticker: 'EPA:AL2SI',
      'Nom ': '2CRSi',
      "Nombre d'actions": '150',
      'Cours action jour': '4,20 €',
      'Valeur Totale du jour': '630,00 €',
      'SUM de Total cost of Transaction': '480,00 €',
      'Dividendes Totaux': '12,00 €',
      'Changement total jour': '15,00 €',
      'pourcentage Changement Day': '2,44 %',
    });

    assert.equal(metrics.account, 'PEA_PME');
    assert.equal(metrics.ticker, 'EPA:AL2SI');
    assert.equal(metrics.name, '2CRSi');
    assert.equal(metrics.shares, 150);
    assert.equal(metrics.unitPrice, 4.2);
    assert.equal(metrics.totalValue, 630);
    assert.equal(metrics.totalCost, 480);
    assert.equal(metrics.dividends, 12);
    assert.equal(metrics.dayChange, 15);
    assert.equal(metrics.dayChangePercent, 2.44);
  });

  it('durcit peaJournalCore (SOLDE_INITIAL, OST_GRATUIT, FUSION_* sans fausser netExternalCashInvested, et rejet type inconnu)', () => {
    const france = parsePeaFranceState([
      {
        Date: '01/01/2026',
        Type: 'SOLDE_INITIAL',
        Ticker: 'AI',
        Nom: 'Air Liquide',
        'Transacted Units': '5',
        'Cost per Unit': '160',
        'Total Cost': '800',
      },
      {
        Date: '01/06/2026',
        Type: 'OST_GRATUIT',
        Ticker: 'AI',
        'Transacted Units': '1',
      },
      {
        Date: '15/06/2026',
        Type: 'MYSTERE_INCONNU',
        Ticker: 'AI',
        'Transacted Units': '99',
        'Total Cost': '9999',
      },
    ]);

    assert.equal(france.rawPositions[0].shares, 6);
    assert.equal(france.rawPositions[0].bonusShares, 1);
    assert.equal(france.rawPositions[0].totalCost, 800);
    // Ni SOLDE_INITIAL, ni OST_GRATUIT, ni MYSTERE_INCONNU ne gonflent netExternalCashInvested
    assert.equal(france.netExternalCashInvested, 0);
    assert.equal(france.anomalies.some((a) => a.code === 'UNKNOWN_OPERATION_TYPE'), true);

    const child = parseChildPeaState(
      [
        {
          'Date de la transaction': '01/01/2026',
          Symbole: 'EPA:CW8 MSCI World',
          Action: 'SOLDE_INITIAL',
          Quantité: '4',
          Cours: '500',
          Total: '2000',
        },
        {
          'Date de la transaction': '02/01/2026',
          Symbole: 'EPA:CW8 MSCI World',
          Action: 'INCONNU',
          Quantité: '50',
          Total: '25000',
        },
      ],
      'PEA_Cassio'
    );
    assert.equal(child.rawPositions[0].shares, 4);
    assert.equal(child.netExternalCashInvested, 0);
    assert.equal(child.anomalies.some((a) => a.code === 'UNKNOWN_OPERATION_TYPE'), true);
  });
});
