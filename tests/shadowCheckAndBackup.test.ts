import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';

import { apiRouter, setMigrationShadowCheckDepsForTests } from '../server/apiRouter';
import {
  BACKUP_SHEET_NAMES,
  buildPublicSettingsBackup,
  ensureDailyBackup,
  getBackupsStatus,
  runBackupNow,
  setBackupDepsForTests,
} from '../server/backupService';
import type { MarketSummary, StockQuote } from '../server/marketService';
import { DEFAULT_APP_SETTINGS } from '../server/settingsStore';
import type { SheetRow } from '../src/services/financialParsers';
import { asEurAmount, DEFAULT_PEA_CASH_POCKETS } from '../src/services/peaCashDomain';
import type { PriceSnapshot } from '../src/services/patrimoineConsolidationEngine';
import { runShadowCheck, type ShadowCheckSheetsInput } from '../src/services/shadowCheckEngine';

function buildBaseReadyFixture() {
  const nowDate = new Date('2026-12-09T14:00:00Z');
  const priceSnapshot: PriceSnapshot = {
    capturedAtIso: '2026-12-09T14:00:00.000Z',
    eurUsdRate: 1.1,
    quotes: {
      'EPA:AI': {
        ticker: 'AI.PA',
        name: 'Air Liquide',
        price: 170,
        priceEur: 170,
        change: 1.5,
        changePercent: 0.89,
        currency: 'EUR',
        dayHigh: 171,
        dayLow: 168,
        previousClose: 168.5,
        timestamp: nowDate.getTime(),
        source: 'gf',
        asOfIso: '2026-12-09T13:55:00.000Z',
        isStale: false,
      },
      'EPA:SU': {
        ticker: 'SU.PA',
        name: 'Schneider Electric',
        price: 240,
        priceEur: 240,
        change: 2,
        changePercent: 0.84,
        currency: 'EUR',
        dayHigh: 241,
        dayLow: 238,
        previousClose: 238,
        timestamp: nowDate.getTime(),
        source: 'gf',
        asOfIso: '2026-12-09T13:55:00.000Z',
        isStale: false,
      },
      'EPA:ES': {
        ticker: 'ES.PA',
        name: 'Esso',
        price: 100,
        priceEur: 100,
        change: 0.5,
        changePercent: 0.5,
        currency: 'EUR',
        dayHigh: 101,
        dayLow: 99,
        previousClose: 99.5,
        timestamp: nowDate.getTime(),
        source: 'gf',
        asOfIso: '2026-12-09T13:55:00.000Z',
        isStale: false,
      },
      'EPA:SAN': {
        ticker: 'SAN.PA',
        name: 'Sanofi',
        price: 95,
        priceEur: 95,
        change: 0.4,
        changePercent: 0.42,
        currency: 'EUR',
        dayHigh: 96,
        dayLow: 94,
        previousClose: 94.6,
        timestamp: nowDate.getTime(),
        source: 'gf',
        asOfIso: '2026-12-09T13:55:00.000Z',
        isStale: false,
      },
      'EPA:CW8': {
        ticker: 'CW8.PA',
        name: 'Amundi MSCI World',
        price: 520,
        priceEur: 520,
        change: 3.1,
        changePercent: 0.6,
        currency: 'EUR',
        dayHigh: 522,
        dayLow: 518,
        previousClose: 516.9,
        timestamp: nowDate.getTime(),
        source: 'gf',
        asOfIso: '2026-12-09T13:55:00.000Z',
        isStale: false,
      },
      MSFT: {
        ticker: 'MSFT',
        name: 'Microsoft',
        price: 440,
        priceEur: 400,
        change: 4,
        changePercent: 0.92,
        currency: 'USD',
        dayHigh: 442,
        dayLow: 436,
        previousClose: 436,
        timestamp: nowDate.getTime(),
        source: 'yahoo',
        asOfIso: '2026-12-09T13:55:00.000Z',
        isStale: false,
      },
    },
    crypto: {
      BTC: {
        priceEur: 80000,
        priceUsd: 88000,
        isStale: false,
        source: 'yahoo',
      },
    },
  };

  // PEA: 10 AI @170 = 1700 (cost 1500)
  // CTO: 5 SU @240 = 1200 (cost 1000)
  // PEA_PME: 10 ES @100 = 1000 (cost 800)
  // Revolut: 2 MSFT @400 = 800 (cost 600)
  // PEA France: 10 SAN @95 = 950 stocks + 250 cash = 1200 reported in Patrimoine
  // Crypto: 0.1 BTC @80000 = 8000 (Cout_Achat 5000)
  // Crowdfunding: 5000
  // Off-market: Livret A 10000, Emprunt -2000
  // Poches cash foyer: PEA 100, PEA_FRANCE 250, PEA_PME 50, CTO 200, REVOLUT 150
  const sheets: ShadowCheckSheetsInput = {
    actionsPeaRows: [
      {
        Date: '10/01/2024',
        Type: 'ACHAT',
        Ticker: 'EPA:AI',
        Nom: 'Air Liquide',
        Quantité: 10,
        Prix: 150,
        Frais: 0,
        'Cout Achat': 1500,
        Compte: 'PEA',
      },
    ],
    actionsCtoPmeRows: [
      {
        Date: '12/02/2024',
        Compte: 'Ordinaire',
        Type: 'ACHAT',
        Ticker: 'EPA:SU',
        Nom: 'Schneider Electric',
        Quantité: 5,
        Prix: 200,
        Frais: 0,
        'Cout Achat': 1000,
      },
      {
        Date: '15/03/2024',
        Compte: 'PEA-PME',
        Type: 'ACHAT',
        Ticker: 'EPA:ES',
        Nom: 'Esso',
        Quantité: 10,
        Prix: 80,
        Frais: 0,
        'Cout Achat': 800,
      },
    ],
    travailPeaRows: [
      {
        Ticker: 'EPA:AI',
        Nom: 'Air Liquide',
        'Nombre Actions': 10,
        PRU: 150,
        'Cout Achat': 1500,
        'Prx Individuel': 170,
        'Valeur Totale': 1700,
        Chgt_pct: 0.89,
      },
    ],
    travailCtoPmeRows: [
      {
        Compte: 'Ordinaire',
        Ticker: 'EPA:SU',
        Nom: 'Schneider Electric',
        "Nombre d'actions": 5,
        PRU: 200,
        'SUM de Total cost of Transaction': 1000,
        'Cours action jour': 240,
        'Valeur Totale du jour': 1200,
      },
      {
        Compte: 'PEA PME',
        Ticker: 'EPA:ES',
        Nom: 'Esso',
        "Nombre d'actions": 10,
        PRU: 80,
        'SUM de Total cost of Transaction': 800,
        'Cours action jour': 100,
        'Valeur Totale du jour': 1000,
      },
    ],
    revolutRows: [
      {
        DAte: '2024-04-10',
        'Type transaction': 'BUY - MARKET',
        Ticker: 'MSFT',
        'Nom Action': 'Microsoft',
        Quantité: 2,
        Prix: 330,
        'Montant Total': 660,
        'Taux de change (FX)': 1.1,
        Devise: 'USD',
      },
    ],
    peaFranceRows: [
      {
        Date: '2024-05-10',
        Action: 'Achat',
        Symbole: 'EPA:SAN',
        Nom: 'Sanofi',
        Nombre: 10,
        Cours: 85,
        Frais: 0,
        Total: 850,
      },
    ],
    peaCassioRows: [
      {
        Date: '2024-06-01',
        Action: 'Achat',
        Symbole: 'EPA:CW8',
        Nom: 'Amundi MSCI World',
        Nombre: 2,
        Cours: 500,
        Frais: 0,
        Total: 1000,
      },
    ],
    peaOrpheeRows: [
      {
        Date: '2024-06-01',
        Action: 'Achat',
        Symbole: 'EPA:CW8',
        Nom: 'Amundi MSCI World',
        Nombre: 1,
        Cours: 500,
        Frais: 0,
        Total: 500,
      },
    ],
    cryptoRows: [
      {
        Nom: 'BTC',
        Quantité: 0.1,
        Cout_Achat: 5000,
      },
    ],
    crowdfundingRows: [
      {
        Projet: 'Résidence Alpes',
        Plateforme: 'La Première Brique',
        'Valeur encore investie': 5000,
        Statut: 'En cours',
      },
    ],
    patrimoineRows: [
      { Nom: 'PEA', Valeur: 1700, Type: 'Actions', Bloqué: 'TRUE' },
      { Nom: 'PEA France', Valeur: 1200, Type: 'Actions', Bloqué: 'TRUE' },
      { Nom: 'Compte ordi Bourso', Valeur: 1200, Type: 'Actions', Bloqué: 'FALSE' },
      { Nom: 'PEA PME', Valeur: 1000, Type: 'Actions', Bloqué: 'TRUE' },
      { Nom: 'Invested actions revolut', Valeur: 800, Type: 'Actions', Bloqué: 'FALSE' },
      { Nom: 'Crypto', Valeur: 8000, Type: 'Crypto', Bloqué: 'FALSE' },
      { Nom: 'Crowdfunding', Valeur: 5000, Type: 'Crowdfunding', Bloqué: 'TRUE' },
      { Nom: 'Livret A', Valeur: 10000, Type: 'Epargne', Bloqué: 'FALSE' },
      { Nom: 'Emprunt Immo', Valeur: -2000, Type: 'Passif / Dette', Bloqué: 'FALSE' },
    ],
    cotationsGfRows: [
      { Ticker: 'EPA:AI', Cours: 170, Chgt_day: 1.5, Chgt_pct: 0.89, Tradetime: '09/12/2026 14:55:00' },
      { Ticker: 'EPA:SU', Cours: 240, Chgt_day: 2, Chgt_pct: 0.84, Tradetime: '09/12/2026 14:55:00' },
      { Ticker: 'EPA:ES', Cours: 100, Chgt_day: 0.5, Chgt_pct: 0.5, Tradetime: '09/12/2026 14:55:00' },
      { Ticker: 'EPA:SAN', Cours: 95, Chgt_day: 0.4, Chgt_pct: 0.42, Tradetime: '09/12/2026 14:55:00' },
      { Ticker: 'EPA:CW8', Cours: 520, Chgt_day: 3.1, Chgt_pct: 0.6, Tradetime: '09/12/2026 14:55:00' },
    ],
  };

  const peaCashPockets = {
    ...DEFAULT_PEA_CASH_POCKETS,
    PEA: asEurAmount(100),
    PEA_FRANCE: asEurAmount(250),
    PEA_PME: asEurAmount(50),
    CTO: asEurAmount(200),
    REVOLUT: asEurAmount(150),
    PEA_CASSIO: asEurAmount(300),
    PEA_ORPHEE: asEurAmount(400),
  };

  return { nowDate, priceSnapshot, sheets, peaCashPockets };
}

async function startRouterTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Port de test HTTP introuvable.');
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}/api`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

describe('Lot 2 Jalon 8 — shadowCheckEngine, backupService & Routes REST', () => {
  const origSettingsPath = process.env.SETTINGS_FILE_PATH;
  const origAppPassword = process.env.APP_PASSWORD;
  const origBackupsDir = process.env.BACKUPS_DIR;

  let tempDir = '';
  let backupsDir = '';
  let settingsPath = '';

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-j8-test-'));
    backupsDir = path.join(tempDir, 'backups');
    settingsPath = path.join(tempDir, 'findash-settings.json');
    process.env.SETTINGS_FILE_PATH = settingsPath;
    process.env.BACKUPS_DIR = backupsDir;
    delete process.env.APP_PASSWORD;
    setBackupDepsForTests(null);
    setMigrationShadowCheckDepsForTests(null);
  });

  after(async () => {
    setBackupDepsForTests(null);
    setMigrationShadowCheckDepsForTests(null);
    if (origSettingsPath === undefined) delete process.env.SETTINGS_FILE_PATH;
    else process.env.SETTINGS_FILE_PATH = origSettingsPath;
    if (origAppPassword === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = origAppPassword;
    if (origBackupsDir === undefined) delete process.env.BACKUPS_DIR;
    else process.env.BACKUPS_DIR = origBackupsDir;
  });

  describe('Moteur pur shadowCheckEngine (6 contrôles & 4 états)', () => {
    it('retourne READY (6/6 Vert) en legacy_travail lorsque quantités, PRU, continuité, parité, cotations et isolation enfants sont alignés', () => {
      const { nowDate, priceSnapshot, sheets, peaCashPockets } = buildBaseReadyFixture();
      const result = runShadowCheck({
        sheets,
        priceSnapshot,
        settings: {
          dataSourceMode: 'legacy_travail',
          quotePriority: 'gf_first',
          peaCashPockets,
        },
        nowDate,
      });

      assert.equal(result.status, 'READY');
      assert.equal(result.counts.ok, 6);
      assert.equal(result.counts.warning, 0);
      assert.equal(result.counts.error, 0);
      assert.equal(result.counts.archived, 0);
      assert.equal(result.peaFranceReconciliation.needsReport, false);
      assert.equal(result.peaFranceReconciliation.detectedCashEur, 250);
      // Doublons Patrimoine en legacy_travail = Vert/Info (pas Warning)
      assert.equal(
        result.checks[2].issues.some(
          (i) => i.code === 'PATRIMOINE_DUPLICATES_NEUTRALIZED_SIM' && i.severity === 'info'
        ),
        true
      );
      assert.ok(result.markdownReport.includes('PRÊT À BASCULER'));
    });

    it('passe en WARNINGS pour doublons résiduels en journal_first, cash PEA France à reporter, ACHAT à 0 €, Crypto.Cout_Achat vide et titre absent de Cotations_GF', () => {
      const { nowDate, priceSnapshot, sheets, peaCashPockets } = buildBaseReadyFixture();
      // Retire PEA_FRANCE poche (250 € à reporter), ajoute un ACHAT à 0 €, vide Crypto.Cout_Achat, retire EPA:SU de Cotations_GF
      const modifiedSheets: ShadowCheckSheetsInput = {
        ...sheets,
        actionsPeaRows: [
          ...(sheets.actionsPeaRows ?? []),
          {
            Date: '15/06/2024',
            Type: 'ACHAT',
            Ticker: 'EPA:AI',
            Nom: 'Air Liquide',
            Quantité: 0,
            Prix: 0,
            'Cout Achat': 0,
            Compte: 'PEA',
          },
          {
            Date: '16/06/2024',
            Type: 'ACHAT',
            Ticker: 'EPA:AI',
            Nom: 'Air Liquide',
            Quantité: 1,
            Prix: 0,
            'Cout Achat': 0,
            Compte: 'PEA',
          },
        ],
        travailPeaRows: [
          {
            Ticker: 'EPA:AI',
            Nom: 'Air Liquide',
            'Nombre Actions': 11,
            PRU: 136.36,
            'Cout Achat': 1500,
            'Prx Individuel': 170,
            'Valeur Totale': 1870,
          },
        ],
        patrimoineRows: (sheets.patrimoineRows ?? []).map((r) =>
          r['Nom'] === 'PEA' ? { ...r, Valeur: 1870 } : r
        ),
        cryptoRows: [{ Nom: 'BTC', Quantité: 0.1 }],
        cotationsGfRows: (sheets.cotationsGfRows ?? []).filter((r) => r['Ticker'] !== 'EPA:SU'),
      };

      const res = runShadowCheck({
        sheets: modifiedSheets,
        priceSnapshot,
        settings: {
          dataSourceMode: 'journal_first',
          quotePriority: 'gf_first',
          peaCashPockets: { ...peaCashPockets, PEA_FRANCE: asEurAmount(0) },
        },
        nowDate,
      });

      assert.equal(res.status, 'WARNINGS');
      assert.equal(res.counts.error, 0);
      assert.equal(res.peaFranceReconciliation.needsReport, true);
      assert.equal(res.peaFranceReconciliation.deltaEur, 250);
      assert.equal(res.checks[1].status, 'WARNING'); // ACHAT à 0 € -> OST_GRATUIT
      assert.equal(res.checks[2].status, 'WARNING'); // PEA France cash + doublons Patrimoine en journal_first
      assert.equal(res.checks[4].status, 'WARNING'); // Crypto.Cout_Achat vide + EPA:SU absent Cotations_GF
      const ostFix = res.suggestedSheetRows.find((s) => s.actionType === 'OST_GRATUIT');
      assert.ok(ostFix);
      assert.equal(ostFix.lineTsv, 'OST_GRATUIT');
      assert.equal(ostFix.cause.includes('colonne B (Type)'), true);
      assert.equal(
        res.suggestedSheetRows.some((s) => s.actionType === 'CRYPTO_COUT_ACHAT'),
        true
      );
      assert.equal(
        res.suggestedSheetRows.some((s) => s.actionType === 'COTATIONS_GF_BLOCK_A'),
        true
      );
    });

    it('passe en BLOCKED sur stock négatif, fusion orpheline, titre à 0 € / suffixe -EUR non résolu, et fuite PEA Enfant', () => {
      const { nowDate, priceSnapshot, sheets, peaCashPockets } = buildBaseReadyFixture();
      const blockedSheets: ShadowCheckSheetsInput = {
        ...sheets,
        actionsPeaRows: [
          ...(sheets.actionsPeaRows ?? []),
          // Stock négatif sur EPA:AI (vente 25 alors qu'il n'y en a que 10)
          {
            Date: '20/07/2024',
            Type: 'VENTE',
            Ticker: 'EPA:AI',
            Nom: 'Air Liquide',
            Quantité: 25,
            Prix: 170,
            Compte: 'PEA',
          },
          // Titre EPA:CEU2-EUR à 0 € avec suffixe courtier non résolu
          {
            Date: '25/07/2024',
            Type: 'ACHAT',
            Ticker: 'EPA:CEU2-EUR',
            Nom: 'Amundi Stoxx Europe',
            Quantité: 5,
            Prix: 25,
            'Cout Achat': 125,
            Compte: 'PEA',
          },
        ],
        actionsCtoPmeRows: [
          ...(sheets.actionsCtoPmeRows ?? []),
          // Fusion orpheline + type inconnu
          {
            Date: '01/08/2024',
            Compte: 'Ordinaire',
            Type: 'FUSION_SORTIE',
            Ticker: 'EPA:SU',
            Nom: 'Schneider Electric',
            Quantité: 2,
          },
          {
            Date: '02/08/2024',
            Compte: 'Ordinaire',
            Type: 'OPERATION_MYSTERE',
            Ticker: 'EPA:SU',
            Nom: 'Schneider Electric',
            Quantité: 1,
          },
        ],
      };

      const res = runShadowCheck({
        sheets: blockedSheets,
        priceSnapshot,
        settings: {
          dataSourceMode: 'legacy_travail',
          quotePriority: 'gf_first',
          peaCashPockets,
        },
        cronSnapshotPayload: {
          netWorthEur: 27450,
          netOfTaxWorthEur: 27450,
          canonicalRows: [
            { name: 'PEA_Cassio', value: 1340, isBlocked: true, type: 'Actions' },
          ],
        },
        nowDate,
      });

      assert.equal(res.status, 'BLOCKED');
      assert.equal(res.checks[0].status, 'ERROR'); // stock négatif + fusion orpheline + écart quantité
      assert.equal(res.checks[4].status, 'ERROR'); // EPA:CEU2-EUR non résolu / 0 €
      assert.equal(res.checks[5].status, 'ERROR'); // OPERATION_MYSTERE + fuite PEA_Cassio
      assert.equal(
        res.suggestedSheetRows.some(
          (s) => s.actionType === 'COTATIONS_GF_BLOCK_B' && s.lineTsv.includes('CEU2.PA')
        ),
        true
      );
      assert.equal(
        res.suggestedSheetRows.some((s) => s.actionType === 'FUSION_PAIR'),
        true
      );
    });

    it('bascule les Contrôles 1 et 2 en ARCHIVED (N/A) et jamais ERROR en cycle Post-J+30 sans onglets Travail_*', () => {
      const { nowDate, priceSnapshot, sheets, peaCashPockets } = buildBaseReadyFixture();
      const postJ30Sheets: ShadowCheckSheetsInput = {
        ...sheets,
        travailPeaRows: [],
        travailCtoPmeRows: [],
        // Patrimoine nettoyé des doublons
        patrimoineRows: [
          { Nom: 'Livret A', Valeur: 10000, Type: 'Epargne', Bloqué: 'FALSE' },
          { Nom: 'Emprunt Immo', Valeur: -2000, Type: 'Passif / Dette', Bloqué: 'FALSE' },
        ],
      };

      const res = runShadowCheck({
        sheets: postJ30Sheets,
        priceSnapshot,
        settings: {
          dataSourceMode: 'journal_first',
          quotePriority: 'gf_first',
          peaCashPockets,
        },
        nowDate,
      });

      assert.equal(res.status, 'READY');
      assert.equal(res.checks[0].status, 'ARCHIVED');
      assert.equal(res.checks[1].status, 'ARCHIVED');
      assert.equal(res.counts.archived, 2);
      assert.equal(res.counts.ok, 4);
      assert.equal(res.counts.error, 0);
    });

    it('déclasse en WARNING les écarts CMP à quantité exacte, sans SOLDE_INITIAL, et formate Actions PEA sur 10 colonnes si quantité manquante', () => {
      const { nowDate, priceSnapshot, sheets, peaCashPockets } = buildBaseReadyFixture();
      // Cas 1 : quantité exacte (10 === 10) sur EPA:AI mais PRU Travail différent (> 1 %)
      const exactQtyPruDiffSheets: ShadowCheckSheetsInput = {
        ...sheets,
        travailPeaRows: (sheets.travailPeaRows ?? []).map((r) =>
          r['Ticker'] === 'EPA:AI'
            ? { ...r, PRU: 140, 'Cout Achat': 1400 }
            : r
        ),
      };

      const resExact = runShadowCheck({
        sheets: exactQtyPruDiffSheets,
        priceSnapshot,
        settings: {
          dataSourceMode: 'legacy_travail',
          quotePriority: 'gf_first',
          peaCashPockets,
        },
        nowDate,
      });

      assert.equal(resExact.checks[1].status, 'WARNING');
      assert.equal(resExact.status, 'WARNINGS');
      assert.equal(
        resExact.suggestedSheetRows.some(
          (s) => s.checkId === 2 && s.actionType === 'SOLDE_INITIAL'
        ),
        false
      );
      assert.equal(
        resExact.checks[1].issues.some(
          (i) =>
            i.code === 'PRU_CMP_METHOD_DIFF' &&
            i.severity === 'warning' &&
            i.message.includes('aucune action requise dans Google Sheets')
        ),
        true
      );

      // Cas 2 : quantité manquante sur Actions PEA (Travail 12 vs Journal 10 -> manque 2)
      const missingQtySheets: ShadowCheckSheetsInput = {
        ...sheets,
        travailPeaRows: (sheets.travailPeaRows ?? []).map((r) =>
          r['Ticker'] === 'EPA:AI'
            ? { ...r, 'Nombre Actions': 12, PRU: 145, 'Cout Achat': 1740 }
            : r
        ),
      };

      const resMissing = runShadowCheck({
        sheets: missingQtySheets,
        priceSnapshot,
        settings: {
          dataSourceMode: 'legacy_travail',
          quotePriority: 'gf_first',
          peaCashPockets,
        },
        nowDate,
      });

      assert.equal(resMissing.checks[1].status, 'ERROR');
      const soldeFix = resMissing.suggestedSheetRows.find(
        (s) => s.checkId === 2 && s.actionType === 'SOLDE_INITIAL' && s.targetSheet === 'Actions PEA'
      );
      assert.ok(soldeFix);
      const cols = soldeFix.lineTsv.split('\t');
      assert.equal(cols.length, 10); // Date | Type | Ticker | Nom | Nbre | Prix | Fee | Nbre actions | Dividende | Cout Achat
      assert.equal(cols[1], 'SOLDE_INITIAL');
      assert.equal(cols[2], 'EPA:AI');
      assert.equal(cols[3], 'Air Liquide');
      assert.equal(cols[4], '2,0000');
      assert.equal(cols[6], '0');
      assert.equal(cols[7], '2,0000');
      assert.equal(cols[8], '');
    });

    it('expose la ventilation ligne par ligne du Contrôle 3 (details + markdownReport) et met en évidence tout écart > 0,02 €', () => {
      const { nowDate, priceSnapshot, sheets, peaCashPockets } = buildBaseReadyFixture();
      // Remplace "Crypto" par un libellé hors-liste + ajoute une ligne Actions non neutralisée
      const mismatchSheets: ShadowCheckSheetsInput = {
        ...sheets,
        patrimoineRows: [
          ...(sheets.patrimoineRows ?? []).map((r) =>
            r['Nom'] === 'Crypto' ? { ...r, Nom: 'Kraken Wallet', Type: 'Divers' } : r
          ),
          { Nom: 'Actions Diverses', Type: 'Actions', Valeur: 500, Bloqué: 'FALSE' },
        ],
      };

      const res = runShadowCheck({
        sheets: mismatchSheets,
        priceSnapshot,
        settings: {
          dataSourceMode: 'legacy_travail',
          quotePriority: 'gf_first',
          peaCashPockets,
        },
        nowDate,
      });

      const c3Details = res.checks[2].details;
      const postes = c3Details.map((d) => d['Poste / Enveloppe']);
      for (const expectedPoste of [
        'PEA',
        'PEA France',
        'PEA-PME',
        'CTO',
        'Revolut',
        'Crypto',
        'Crowdfunding',
        'Poches Cash Foyer',
        'Actifs & Passifs Hors-Bourse',
        'TOTAL PATRIMOINE FOYER',
      ]) {
        assert.equal(postes.includes(expectedPoste), true, `Poste manquant: ${expectedPoste}`);
      }

      const cryptoRow = c3Details.find((d) => d['Poste / Enveloppe'] === 'Crypto');
      assert.ok(cryptoRow);
      assert.equal(cryptoRow['legacy_travail (EUR)'], 0);
      assert.equal(cryptoRow['journal_first (EUR)'], 8000);
      assert.equal(cryptoRow['absDiffEur'], 8000);
      assert.equal(cryptoRow['status'], 'ERROR');

      const suspectRow = c3Details.find(
        (d) => d['Poste / Enveloppe'] === 'Patrimoine (non neutralisé) · Actions Diverses'
      );
      assert.ok(suspectRow);
      assert.equal(suspectRow['status'], 'WARNING');

      assert.equal(
        res.checks[2].issues.some(
          (i) => i.code === 'CONTINUITY_POST_MISMATCH' && i.envelope === 'Crypto'
        ),
        true
      );
      assert.equal(
        res.markdownReport.includes('| Poste / Enveloppe | legacy_travail | journal_first | Écart € | Statut |'),
        true
      );
      assert.equal(res.markdownReport.includes('| Crypto | 0,00 € | 8\u202f000,00 € | +8\u202f000,00 € | ERROR |') || res.markdownReport.includes('| Crypto | 0,00 € |'), true);
    });

    it('déclasse en WARNING les écarts de cellules figées Patrimoine quand les onglets sources concordent et aligne Crowdfunding sur Investissement initial', () => {
      const { nowDate, priceSnapshot, sheets, peaCashPockets } = buildBaseReadyFixture();
      const stalePatrimoineSheets: ShadowCheckSheetsInput = {
        ...sheets,
        // Projet Crowdfunding actif avec Valeur encore investie vide -> doit reprendre Investissement initial (5000 €)
        crowdfundingRows: [
          {
            'Nom opération crowdfunding immobilier': 'Projet Sans Colonne Restant',
            'Investissement initial': '5000',
            'Valeur encore investie': '',
            Statut: 'En cours',
          },
        ],
        // Cellules Patrimoine figées à des montants manuels/anciens alors que Travail_* / Revolut / Crypto concordent
        patrimoineRows: (sheets.patrimoineRows ?? []).map((r) => {
          if (r['Nom'] === 'PEA PME') return { ...r, Valeur: 1500 }; // figé 1500 vs Travail/journal 1000
          if (r['Nom'] === 'Crypto') return { ...r, Valeur: 7200 }; // figé 7200 vs Crypto live 8000
          if (r['Nom'] === 'Invested actions revolut') return { ...r, Valeur: 950 }; // figé 950 vs Revolut live 800
          return r;
        }),
      };

      const res = runShadowCheck({
        sheets: stalePatrimoineSheets,
        priceSnapshot,
        settings: {
          dataSourceMode: 'legacy_travail',
          quotePriority: 'gf_first',
          peaCashPockets,
        },
        nowDate,
      });

      // Crowdfunding repris sur Investissement initial -> 5000 vs 5000 (0 € d'écart)
      const cfRow = res.checks[2].details.find((d) => d['Poste / Enveloppe'] === 'Crowdfunding');
      assert.ok(cfRow);
      assert.equal(cfRow['journal_first (EUR)'], 5000);
      assert.equal(cfRow['absDiffEur'], 0);
      assert.equal(cfRow['status'], 'OK');

      // Écarts de cellules figées Patrimoine -> WARNING non bloquant (jamais ERROR)
      assert.equal(res.checks[2].status, 'WARNING');
      assert.equal(res.status, 'WARNINGS');
      assert.equal(res.counts.error, 0);
      assert.equal(
        res.checks[2].issues.some(
          (i) => i.code === 'HOUSEHOLD_PATRIMOINE_STALE_GAP' && i.severity === 'warning'
        ),
        true
      );
      assert.equal(
        res.checks[2].issues.some(
          (i) => i.code === 'PATRIMOINE_STALE_CELL_DIFF' && i.envelope === 'Crypto'
        ),
        true
      );
    });
  });

  describe('Service backupService (atomique, BOM UTF-8, zéro secret, purge 30 j + 05)', () => {
    it('crée sheets-raw.json, les 12 CSV BOM UTF-8 et settings-public.json strictement sans secret', async () => {
      const { nowDate, sheets, peaCashPockets } = buildBaseReadyFixture();
      const allSheets: Record<string, SheetRow[]> = {};
      for (const name of BACKUP_SHEET_NAMES) {
        allSheets[name] = [];
      }
      allSheets['Patrimoine'] = [...(sheets.patrimoineRows ?? [])];
      allSheets['Actions PEA'] = [...(sheets.actionsPeaRows ?? [])];
      allSheets['Cotations_GF'] = [...(sheets.cotationsGfRows ?? [])];

      const taintedSettings = {
        ...DEFAULT_APP_SETTINGS,
        peaCashPockets,
        dataSourceMode: 'journal_first' as const,
        quotePriority: 'yahoo_first' as const,
        // Champs secrets injectés pour vérifier le filtrage liste blanche
        geminiApiKey: 'AIzaSecretShouldNeverLeak',
        apiKey: 'SECRET_KEY_123',
        private_key: '-----BEGIN PRIVATE KEY-----SECRET',
        APP_PASSWORD: 'super-secret-password',
        AGENT_API_KEY: 'agent-secret-xyz',
        oauthToken: 'ya29.secret-oauth-token',
      };

      const publicOnly = buildPublicSettingsBackup(taintedSettings);
      const serializedPublic = JSON.stringify(publicOnly);
      for (const secretFragment of [
        'AIzaSecretShouldNeverLeak',
        'SECRET_KEY_123',
        'BEGIN PRIVATE KEY',
        'super-secret-password',
        'agent-secret-xyz',
        'ya29.secret-oauth-token',
        'geminiApiKey',
      ]) {
        assert.equal(serializedPublic.includes(secretFragment), false);
      }

      const res = await runBackupNow({
        backupsDir,
        sheets: allSheets,
        settings: taintedSettings,
        nowDate,
      });

      assert.equal(res.executed, true);
      assert.equal(res.folderName, '2026-12-09');
      assert.equal(res.sheetCount, 12);
      assert.equal(res.csvCount, 12);
      assert.ok(res.totalBytes > 0);

      const rawJsonText = await fs.readFile(path.join(res.folderPath, 'sheets-raw.json'), 'utf8');
      const rawParsed = JSON.parse(rawJsonText);
      assert.equal(rawParsed.folderDateParis, '2026-12-09');
      assert.equal(rawParsed.sheetNames.length, 12);

      const csvDirEntries = await fs.readdir(path.join(res.folderPath, 'csv'));
      assert.equal(csvDirEntries.length, 12);
      const actionsPeaCsv = await fs.readFile(
        path.join(res.folderPath, 'csv', 'Actions PEA.csv'),
        'utf8'
      );
      assert.equal(actionsPeaCsv.startsWith('\uFEFF'), true);
      assert.ok(actionsPeaCsv.includes('EPA:AI'));

      const settingsDiskText = await fs.readFile(
        path.join(res.folderPath, 'settings-public.json'),
        'utf8'
      );
      assert.equal(settingsDiskText.includes('AIzaSecretShouldNeverLeak'), false);
      assert.equal(settingsDiskText.includes('PRIVATE KEY'), false);
      const settingsParsed = JSON.parse(settingsDiskText);
      assert.equal(settingsParsed.dataSourceMode, 'journal_first');
      assert.equal(settingsParsed.quotePriority, 'yahoo_first');
      assert.equal(settingsParsed.peaCashPockets.PEA, 100);
    });

    it('respecte l’idempotence quotidienne Europe/Paris et conserve 30 jours + toutes les archives du 05 du mois', async () => {
      // Pré-peuple 38 dossiers historiques dont 2 archives du 05 anciennes
      const oldFolders: string[] = ['2025-11-05', '2026-01-05'];
      for (let d = 1; d <= 36; d += 1) {
        const dt = new Date(Date.UTC(2026, 9, d)); // Oct/Nov 2026
        const yyyy = dt.getUTCFullYear();
        const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(dt.getUTCDate()).padStart(2, '0');
        const name = `${yyyy}-${mm}-${dd}`;
        if (!oldFolders.includes(name)) oldFolders.push(name);
      }

      for (const f of oldFolders) {
        await fs.mkdir(path.join(backupsDir, f), { recursive: true });
        await fs.writeFile(path.join(backupsDir, f, 'sheets-raw.json'), '{}', 'utf8');
      }

      const emptySheets: Record<string, SheetRow[]> = {};
      for (const n of BACKUP_SHEET_NAMES) emptySheets[n] = [];

      const nowDate = new Date('2026-12-09T09:00:00Z');
      const firstRun = await ensureDailyBackup({
        backupsDir,
        sheets: emptySheets,
        settings: DEFAULT_APP_SETTINGS,
        nowDate,
      });
      assert.equal(firstRun.executed, true);
      assert.equal(firstRun.skippedExisting, false);
      assert.ok(firstRun.purgedFolders.length > 0);

      // 2e exécution le même jour calendaire Europe/Paris -> ignorée
      const secondRun = await ensureDailyBackup({
        backupsDir,
        sheets: emptySheets,
        settings: DEFAULT_APP_SETTINGS,
        nowDate: new Date('2026-12-09T21:30:00Z'),
      });
      assert.equal(secondRun.executed, false);
      assert.equal(secondRun.skippedExisting, true);

      const status = await getBackupsStatus({ backupsDir });
      assert.equal(status.retentionDays, 30);
      assert.equal(status.lastBackupDate, '2026-12-09');

      const remainingNames = new Set(status.backups.map((b) => b.folderName));
      // Les deux ancres du 05 sont conservées définitivement
      assert.equal(remainingNames.has('2025-11-05'), true);
      assert.equal(remainingNames.has('2026-01-05'), true);
      // Les non-05 au-delà des 30 plus récents ont été purgés
      const nonAnchorCount = status.backups.filter((b) => !b.isMonthlyAnchor).length;
      assert.ok(nonAnchorCount <= 30);
    });
  });

  describe('Routes HTTP REST /api/migration/shadow-check & /api/backups/*', () => {
    it('rejette en HTTP 401 sans session quand APP_PASSWORD est configuré', async () => {
      process.env.APP_PASSWORD = 'test-secret-pass';
      const srv = await startRouterTestServer();
      try {
        const res1 = await fetch(`${srv.baseUrl}/migration/shadow-check`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        assert.equal(res1.status, 401);

        const res2 = await fetch(`${srv.baseUrl}/backups/status`);
        assert.equal(res2.status, 401);

        const res3 = await fetch(`${srv.baseUrl}/backups/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        assert.equal(res3.status, 401);
      } finally {
        await srv.close();
      }
    });

    it('exécute POST /api/migration/shadow-check, POST /api/backups/run et GET /api/backups/status et rejette les payloads invalides en 400', async () => {
      const { nowDate, priceSnapshot, sheets, peaCashPockets } = buildBaseReadyFixture();
      const rawMap: Record<string, SheetRow[]> = {
        Patrimoine: [...(sheets.patrimoineRows ?? [])],
        Historique: [],
        Historique_Tableau: [],
        'Actions PEA': [...(sheets.actionsPeaRows ?? [])],
        Actions_CTO_PEA_PME: [...(sheets.actionsCtoPmeRows ?? [])],
        Revolut_action_data: [...(sheets.revolutRows ?? [])],
        PEA_France: [...(sheets.peaFranceRows ?? [])],
        PEA_Cassio: [...(sheets.peaCassioRows ?? [])],
        PEA_Orphee: [...(sheets.peaOrpheeRows ?? [])],
        Crypto: [...(sheets.cryptoRows ?? [])],
        Crowdfunding: [...(sheets.crowdfundingRows ?? [])],
        Cotations_GF: [...(sheets.cotationsGfRows ?? [])],
        Travail_PEA: [...(sheets.travailPeaRows ?? [])],
        Travail_CTO_PEAPME: [...(sheets.travailCtoPmeRows ?? [])],
      };

      const settingsStub = {
        ...DEFAULT_APP_SETTINGS,
        peaCashPockets,
        dataSourceMode: 'legacy_travail' as const,
        quotePriority: 'gf_first' as const,
      };

      const marketSummaryStub: MarketSummary = {
        cac40: {
          symbol: '^FCHI',
          name: 'CAC 40',
          price: 7500,
          change: 15,
          changePercent: 0.2,
          dayHigh: 7510,
          dayLow: 7480,
          previousClose: 7485,
          currency: 'EUR',
          marketState: 'REGULAR',
          timestamp: nowDate.getTime(),
          sparkline: [7485, 7500],
        },
        crypto: {
          BTC: {
            id: 'bitcoin',
            symbol: 'BTC',
            name: 'Bitcoin',
            priceEur: 80000,
            priceUsd: 88000,
            change24h: 1.2,
            change24hUsd: 1.3,
            lastUpdated: nowDate.toISOString(),
            source: 'yahoo',
            asOfIso: nowDate.toISOString(),
            isStale: false,
          },
        },
        eurUsd: { rate: 1.1, changePercent: 0 },
        upcomingDividends: [],
        updatedAt: nowDate.toISOString(),
      };

      setMigrationShadowCheckDepsForTests({
        fetchSheets: async () => rawMap,
        fetchMarketSummary: async () => marketSummaryStub,
        fetchStockQuotes: async () => priceSnapshot.quotes as Record<string, StockQuote>,
        getSettings: async () => settingsStub,
        nowProvider: () => nowDate,
      });

      setBackupDepsForTests({
        backupsDir,
        fetchSheets: async () => rawMap,
        getSettings: async () => settingsStub,
        nowProvider: () => nowDate,
      });

      const srv = await startRouterTestServer();
      try {
        // Validation Zod 400
        const badShadow = await fetch(`${srv.baseUrl}/migration/shadow-check`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshSheets: 'invalid-bool' }),
        });
        assert.equal(badShadow.status, 400);

        const badBackup = await fetch(`${srv.baseUrl}/backups/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshSheets: 'invalid-bool' }),
        });
        assert.equal(badBackup.status, 400);

        // POST /api/migration/shadow-check -> 200 READY
        const shadowRes = await fetch(`${srv.baseUrl}/migration/shadow-check`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshSheets: false }),
        });
        assert.equal(shadowRes.status, 200);
        const shadowBody = (await shadowRes.json()) as {
          success: boolean;
          status: string;
          checks: Array<{ id: number; status: string }>;
          peaFranceReconciliation: { detectedCashEur: number };
          markdownReport: string;
        };
        assert.equal(shadowBody.success, true);
        assert.equal(shadowBody.status, 'READY');
        assert.equal(shadowBody.checks.length, 6);
        assert.equal(shadowBody.peaFranceReconciliation.detectedCashEur, 250);
        assert.ok(shadowBody.markdownReport.includes('Rapport Audit Migration'));

        // POST /api/backups/run -> 200
        const backupRunRes = await fetch(`${srv.baseUrl}/backups/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshSheets: false }),
        });
        assert.equal(backupRunRes.status, 200);
        const backupRunBody = (await backupRunRes.json()) as {
          success: boolean;
          backup: { folderName: string; csvCount: number; sheetCount: number };
          status: { lastBackupDate: string | null; retentionDays: number };
        };
        assert.equal(backupRunBody.success, true);
        assert.equal(backupRunBody.backup.folderName, '2026-12-09');
        assert.equal(backupRunBody.backup.csvCount, 12);
        assert.equal(backupRunBody.backup.sheetCount, 12);

        // GET /api/backups/status -> 200
        const statusRes = await fetch(`${srv.baseUrl}/backups/status`);
        assert.equal(statusRes.status, 200);
        const statusBody = (await statusRes.json()) as {
          success: boolean;
          lastBackupDate: string | null;
          retentionDays: number;
          backups: Array<{ folderName: string; totalBytes: number }>;
        };
        assert.equal(statusBody.success, true);
        assert.equal(statusBody.lastBackupDate, '2026-12-09');
        assert.equal(statusBody.retentionDays, 30);
        assert.ok(statusBody.backups.length >= 1);
        assert.ok(statusBody.backups[0].totalBytes > 0);
      } finally {
        await srv.close();
      }
    });
  });
});
