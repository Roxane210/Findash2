import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  PATRIMOINE_EXCLUDED_LABELS,
  buildTwoLevelReconciliationReport,
  commitMigration,
  importSheetsToLedger,
  isExcludedPatrimoineLabel,
  previewMigration,
} from '../migrationService';
import {
  createPermanentLedgerArchive,
  listLedgerBackups,
  purgeOldBackups,
  restoreLedgerFromBackup,
  runBackupNow,
  setBackupDepsForTests,
} from '../backupService';
import {
  LedgerConflictError,
  createAccount,
  createCrowdfundingProject,
  readLedger,
  resetLedgerCacheForTests,
  updateCrowdfundingProject,
  upsertOffMarketBalance,
} from '../ledgerStore';
import { getAppSettings, updateAppSettings } from '../settingsStore';
import { apiRouter, setMigrationV450DepsForTests } from '../apiRouter';
import { buildAgentSnapshotFromLocalLedger } from '../agentPortfolioService';
import { asEurAmount } from '../../src/services/peaCashDomain';
import type { SheetRow } from '../../src/services/financialParsers';
import {
  computeUnifiedPatrimoineSummary,
  type ValuationMarketData,
} from '../portfolioEngine';
import { resolveMarketDataForLedger } from '../marketService';

function buildFixtureSheets(): Record<string, SheetRow[]> {
  return {
    'Actions PEA': [
      {
        Date: '2026-04-10',
        Type: 'Buy',
        Ticker: 'CW8',
        Nom: 'Amundi MSCI World',
        Qté: 10,
        Prix: 450,
        Frais: 5,
        'Coût total': 4505,
        'Ticker Yahoo': 'CW8.PA',
      },
    ],
    Actions_CTO_PEA_PME: [
      {
        Date: '2026-05-12',
        Type: 'Buy',
        Compte: 'PEA_PME',
        Ticker: 'VCT',
        Nom: 'Vicat',
        Qté: 20,
        Prix: 35,
        Frais: 0,
        'Coût total': 700,
      },
      {
        Date: '2026-05-15',
        Type: 'Buy',
        Compte: 'Ordinaire',
        Ticker: 'ASML',
        Nom: 'ASML',
        Qté: 2,
        Prix: 650,
        Frais: 0,
        'Coût total': 1300,
      },
    ],
    PEA_France: [
      {
        Date: '2026-06-01',
        Type: 'Buy',
        Ticker: 'PE500',
        Nom: 'Amundi S&P 500 PEA',
        Qté: 50,
        Prix: 40,
        Frais: 0,
        'Coût total': 2000,
      },
    ],
    // Ordre antéchronologique : plus récent en ligne 2 (index 0)
    PEA_Cassio: [
      {
        Date: '15 juin 2026',
        Symbole: 'CW8 Amundi World',
        Type: 'Vente',
        Cours: 500,
        Qté: 2,
        Total: 1000,
      },
      {
        Date: '10 mars 2026',
        Symbole: 'CW8 Amundi World',
        Type: 'Achat',
        Cours: 450,
        Qté: 6,
        Total: 2700,
      },
    ],
    PEA_Orphee: [
      {
        Date: '20 mai 2026',
        Symbole: 'CW8 Amundi World',
        Type: 'Achat',
        Cours: 470,
        Qté: 4,
        Total: 1880,
      },
    ],
    Revolut_action_data: [
      {
        Date: '22/07/2026',
        Ticker: 'AAPL',
        Type: 'BUY - MARKET',
        Qté: 5,
        Prix: 'USD 200.00',
        Total: 'USD 1000.00',
        Devise: 'USD',
        'Taux FX': '1.08',
        'Timestamp ISO': '2026-07-22T15:30:00Z',
      },
    ],
    Crypto: [
      {
        Symbole: 'BTC',
        Qté: 0.2,
        "Coût d'achat EUR": 10000,
      },
    ],
    Crowdfunding: [
      {
        'Nom projet': 'Résidence Alpha',
        'Plateforme/Compte': 'Raizers',
        'Capital initial': 3000,
        'Date début': '2025-02-01',
        'Taux décimal': 0.1,
        'Date fin': '2027-02-01',
        'Intérêts réalisés': 300,
        'Intérêts prévus': 600,
        'Encours restant': 3000,
      },
      {
        'Nom projet': 'Villa Beta',
        'Plateforme/Compte': 'ClubFunding',
        'Capital initial': 2000,
        'Date début': '2024-01-01',
        'Taux décimal': 0.09,
        'Date fin': '2026-01-01',
        'Intérêts réalisés': 360,
        'Intérêts prévus': 360,
        'Encours restant': 0,
      },
    ],
    Patrimoine: [
      // Les 14 libellés exacts à exclure (Annexe 2.4.A)
      ...PATRIMOINE_EXCLUDED_LABELS.map((label) => ({
        Nom: label.toUpperCase(),
        'Valeur EUR': 9999,
        Bloqué: 'TRUE',
        Type: 'Doublon',
      })),
      // Vrais comptes hors-bourse à conserver
      { Nom: 'Livret A', 'Valeur EUR': 22950, Bloqué: 'FALSE', Type: 'Livret' },
      { Nom: 'Assurance Vie Linxea', 'Valeur EUR': 45800, Bloqué: 'TRUE', Type: 'Assurance Vie' },
    ],
    Historique: [
      { Date: '30/11/2026 23:55:00', Patrimoine: 185000.5 },
    ],
    Historique_Tableau: [
      {
        Date: '30/11/2026 23:55:00',
        Nom: 'PEA Principal',
        'Valeur EUR': 116250.5,
        Bloqué: 'TRUE',
        Type: 'PEA',
      },
      {
        Date: '30/11/2026 23:55:00',
        Nom: 'Assurance Vie Linxea',
        'Valeur EUR': 45800,
        Bloqué: 'TRUE',
        Type: 'Assurance Vie',
      },
    ],
    Cotations_GF: [],
  };
}

function buildFixtureMarketData(): ValuationMarketData {
  return {
    fxRates: { EUR: 1, USD: 1.08 },
    quotes: {
      'CW8.PA': { price: 540, currency: 'EUR', change: 4 },
      VCT: { price: 40, currency: 'EUR', change: 0.5 },
      ASML: { price: 700, currency: 'EUR', change: 5 },
      PE500: { price: 46, currency: 'EUR', change: 0.2 },
      AAPL: { price: 240, currency: 'USD', change: 2 },
    },
    crypto: {
      BTC: { priceEur: 90000, change24hPct: 1.5 },
    },
  };
}

async function startTestHttpServer() {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Port HTTP invalide.');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}/api`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('Jalon 3 — Import initial FinDash_Master, Réconciliation 2 niveaux & Sauvegardes', () => {
  const origSettings = process.env.SETTINGS_FILE_PATH;
  const origLedger = process.env.LEDGER_FILE_PATH;
  const origSync = process.env.SYNC_STATE_FILE_PATH;
  const origBackups = process.env.BACKUPS_DIR;
  const origPwd = process.env.APP_PASSWORD;

  let tempDir = '';
  let backupsDir = '';
  let ledgerPath = '';
  let syncPath = '';
  let settingsPath = '';

  beforeEach(async () => {
    resetLedgerCacheForTests();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-j3-test-'));
    backupsDir = path.join(tempDir, 'backups');
    ledgerPath = path.join(tempDir, 'findash-ledger.json');
    syncPath = path.join(tempDir, 'findash-sync-state.json');
    settingsPath = path.join(tempDir, 'findash-settings.json');
    process.env.SETTINGS_FILE_PATH = settingsPath;
    process.env.LEDGER_FILE_PATH = ledgerPath;
    process.env.SYNC_STATE_FILE_PATH = syncPath;
    process.env.BACKUPS_DIR = backupsDir;
    delete process.env.APP_PASSWORD;
    setMigrationV450DepsForTests(null);
  });

  afterEach(async () => {
    setBackupDepsForTests(null);
    setMigrationV450DepsForTests(null);
    resetLedgerCacheForTests();
    if (origSettings === undefined) delete process.env.SETTINGS_FILE_PATH;
    else process.env.SETTINGS_FILE_PATH = origSettings;
    if (origLedger === undefined) delete process.env.LEDGER_FILE_PATH;
    else process.env.LEDGER_FILE_PATH = origLedger;
    if (origSync === undefined) delete process.env.SYNC_STATE_FILE_PATH;
    else process.env.SYNC_STATE_FILE_PATH = origSync;
    if (origBackups === undefined) delete process.env.BACKUPS_DIR;
    else process.env.BACKUPS_DIR = origBackups;
    if (origPwd === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = origPwd;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('importe FinDash_Master en excluant exactement les 14 doublons Patrimoine, en respectant PEA_Cassio antéchronologique, Revolut USD/FX, Historique et 7 peaCashPockets', () => {
    assert.equal(PATRIMOINE_EXCLUDED_LABELS.length, 14);
    assert.equal(isExcludedPatrimoineLabel('  Invested   Actions Revolut '), true);
    assert.equal(isExcludedPatrimoineLabel('Livret A'), false);

    const pockets = {
      PEA: asEurAmount(4210),
      PEA_FRANCE: asEurAmount(1850),
      PEA_PME: asEurAmount(1062.1),
      CTO: asEurAmount(1462.25),
      REVOLUT: asEurAmount(1350),
      PEA_CASSIO: asEurAmount(420),
      PEA_ORPHEE: asEurAmount(380),
    };

    const { ledger, stats } = importSheetsToLedger({
      sheets: buildFixtureSheets(),
      peaCashPockets: pockets,
      nowDate: new Date('2026-12-18T12:00:00.000Z'),
    });

    assert.equal(stats.excludedPatrimoineCount, 14);
    assert.equal(stats.offMarketCount, 2);
    assert.equal(stats.crowdfundingCount, 2);
    assert.equal(stats.monthlySnapshotsCount, 1);

    // PEA_Cassio : Achat 6 puis Vente 2 -> reste 4 (si l'ordre antéchronologique n'était pas inversé, Vente passerait avant Achat)
    const cassioTxs = ledger.transactions.filter(
      (t) => t.accountId === 'pea_cassio' && t.universe === 'BOURSE'
    );
    assert.equal(cassioTxs[0].opType, 'ACHAT');
    assert.equal(cassioTxs[0].date, '2026-03-10');
    assert.equal(cassioTxs[1].opType, 'VENTE');
    assert.equal(cassioTxs[1].date, '2026-06-15');

    // Revolut USD + FX conservés
    const revTx = ledger.transactions.find((t) => t.accountId === 'revolut' && t.universe === 'BOURSE');
    assert.equal(revTx?.currency, 'USD');
    assert.equal(revTx?.fxRate, 1.08);
    assert.equal(revTx?.totalAmount, 1000);

    // Historique -> monthlySnapshots
    assert.equal(ledger.monthlySnapshots[0].date, '2026-11-30');
    assert.equal(ledger.monthlySnapshots[0].netWorthEur, 185000.5);
    assert.equal(ledger.monthlySnapshots[0].lines.length, 2);

    // Crowdfunding REPAID
    const cfRepaid = ledger.crowdfundingProjects.find((p) => p.name === 'Villa Beta');
    assert.equal(cfRepaid?.status, 'REPAID');
  });

  it('sauvegarde findash-ledger.json et findash-sync-state.json sur 30 jours et protège indéfiniment pre-migration-* et pre-restore-*', async () => {
    await createAccount(
      { id: 'pea_p', name: 'PEA', type: 'STOCK_PORTFOLIO', scope: 'household', locked: true },
      ledgerPath
    );
    await fs.writeFile(syncPath, JSON.stringify({ status: 'SYNCED', pendingTabs: [] }), 'utf8');

    const preMig = await createPermanentLedgerArchive('pre-migration', {
      backupsDir,
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      nowDate: new Date('2026-01-01T10:00:00.000Z'),
    });

    // Création de 35 dossiers quotidiens pour déclencher la purge 30j
    for (let day = 1; day <= 35; day += 1) {
      const d = new Date(Date.UTC(2026, 10, day));
      const folderName = d.toISOString().slice(0, 10);
      await fs.mkdir(path.join(backupsDir, folderName), { recursive: true });
    }

    const dailyRes = await runBackupNow({
      backupsDir,
      sheets: buildFixtureSheets(),
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      nowDate: new Date('2026-12-18T10:00:00.000Z'),
    });

    assert.ok(dailyRes.purgedFolders.length >= 5);

    const hasLedgerInDaily = await fs
      .stat(path.join(dailyRes.folderPath, 'findash-ledger.json'))
      .then(() => true)
      .catch(() => false);
    const hasSyncInDaily = await fs
      .stat(path.join(dailyRes.folderPath, 'findash-sync-state.json'))
      .then(() => true)
      .catch(() => false);
    assert.equal(hasLedgerInDaily, true);
    assert.equal(hasSyncInDaily, true);

    // Archive permanente toujours intacte après purgeOldBackups
    await purgeOldBackups(backupsDir, 30);
    const archives = await listLedgerBackups({ backupsDir });
    assert.ok(archives.some((a) => a.filename === preMig.filename && a.isPermanent));

    // Restauration crée pre-restore-* puis restaure le ledger
    const restoreRes = await restoreLedgerFromBackup(preMig.filename, {
      backupsDir,
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      nowDate: new Date('2026-12-18T11:00:00.000Z'),
    });
    assert.equal(restoreRes.preRestoreArchive.kind, 'pre-restore');
    const afterArchives = await listLedgerBackups({ backupsDir });
    assert.ok(afterArchives.some((a) => a.filename === restoreRes.preRestoreArchive.filename));
  });

  it('produit la réconciliation à 2 niveaux, bloque un écart > 0,01 sans confirmation, conserve peaCashPockets et expose les routes REST', async () => {
    const initialPockets = {
      PEA: asEurAmount(4210),
      PEA_FRANCE: asEurAmount(1850),
      PEA_PME: asEurAmount(1062.1),
      CTO: asEurAmount(1462.25),
      REVOLUT: asEurAmount(1350),
      PEA_CASSIO: asEurAmount(420),
      PEA_ORPHEE: asEurAmount(380),
    };
    await updateAppSettings({ peaCashPockets: initialPockets });

    const sheets = buildFixtureSheets();
    const marketData = buildFixtureMarketData();

    // Test direct preview + commit avec écart > 0,01
    await assert.rejects(
      () =>
        commitMigration({
          backupsDir,
          ledgerFilePath: ledgerPath,
          syncStateFilePath: syncPath,
          fetchSheets: async () => sheets,
          marketData,
          referenceOverridesByAccount: {
            revolut: { ledgerMetricValue: 2349.58 }, // écart +0.42 vs 2350.00 (1000 + 1350)
          },
          acknowledgeDiscrepancies: false,
        }),
      (err: unknown) => err instanceof LedgerConflictError && err.statusCode === 409
    );

    // Test via routes HTTP REST
    setMigrationV450DepsForTests({
      backupsDir,
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      fetchSheets: async () => sheets,
      marketData,
      nowDate: new Date('2026-12-18T14:00:00.000Z'),
    });

    const srv = await startTestHttpServer();
    try {
      // 1. Preview
      const prevRes = await fetch(`${srv.baseUrl}/migration/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshSheets: false }),
      });
      assert.equal(prevRes.status, 200);
      const prevJson = (await prevRes.json()) as {
        success: boolean;
        preMigrationArchive: { filename: string; isPermanent: boolean };
        report: ReturnType<typeof buildTwoLevelReconciliationReport>;
      };
      assert.equal(prevJson.success, true);
      assert.equal(prevJson.preMigrationArchive.isPermanent, true);
      assert.equal(prevJson.report.level1.hasDiscrepanciesAboveTolerance, false);
      assert.equal(prevJson.report.level2.totalDiffEur, 0);

      // 2. Commit
      const commitRes = await fetch(`${srv.baseUrl}/migration/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acknowledgeDiscrepancies: true }),
      });
      assert.equal(commitRes.status, 200);
      const commitJson = (await commitRes.json()) as { dataSourceMode: string };
      assert.equal(commitJson.dataSourceMode, 'local_master');

      // Vérifie que peaCashPockets reste conservé en archive dans findash-settings.json
      const settingsAfter = await getAppSettings();
      assert.equal(settingsAfter.ledgerSourceMode, 'local_master');
      assert.equal(settingsAfter.peaCashPockets.PEA, 4210);
      assert.equal(settingsAfter.peaCashPockets.REVOLUT, 1350);

      // Vérifie que le Ledger local a bien persisté les comptes
      const savedLedger = await readLedger(ledgerPath);
      assert.ok(savedLedger.accounts.some((a) => a.id === 'pea_principal'));

      // 3. Liste backups
      const bkRes = await fetch(`${srv.baseUrl}/backups`);
      assert.equal(bkRes.status, 200);
      const bkJson = (await bkRes.json()) as { backups: Array<{ id: string }> };
      assert.ok(bkJson.backups.length >= 1);

      // 4. Restore sans confirm: true -> 400
      const badRestore = await fetch(`${srv.baseUrl}/backups/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'local', backupId: bkJson.backups[0].id }),
      });
      assert.equal(badRestore.status, 400);

      // 5. Restore valide -> crée pre-restore-* et restaure
      const okRestore = await fetch(`${srv.baseUrl}/backups/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'local',
          backupId: bkJson.backups[0].id,
          confirm: true,
        }),
      });
      assert.equal(okRestore.status, 200);
      const okRestoreJson = (await okRestore.json()) as {
        success: boolean;
        preRestoreArchive: { kind: string };
      };
      assert.equal(okRestoreJson.success, true);
      assert.equal(okRestoreJson.preRestoreArchive.kind, 'pre-restore');
    } finally {
      await srv.close();
    }
  });

  it('importe les vrais en-têtes historiques FinDash_Master (Nbre, Transacted Units, Date de la transaction, Nom/Nombre Crypto, Revolut split additif) et valorise tous les portefeuilles via resolveMarketDataForLedger', async () => {
    const legacyMasterSheets: Record<string, SheetRow[]> = {
      'Actions PEA': [
        {
          Date: '01/01/2025',
          Type: 'ACHAT',
          Ticker: 'EPA:AI',
          'Nom ': 'Air Liquide',
          Nbre: '10',
          Prix: '150',
          'Cout Achat': '1500',
          Ticker_Yahoo: 'AI.PA',
        },
        {
          Date: '15/06/2025',
          Type: 'ACHAT',
          Ticker: 'EPA:FDJ',
          Nom: 'FDJ',
          Nbre: '5',
          Prix: '35',
          'Cout Achat': '175',
        },
        {
          Date: '18/12/2026',
          Type: 'Dividende',
          Ticker: 'EPA:AI',
          Nom: 'Air Liquide',
          Prix: '368,95',
        },
      ],
      Actions_CTO_PEA_PME: [
        {
          // Numéro de série Google Sheets renvoyé en chaîne (43872 -> 2020-02-11)
          Date: '43872',
          Compte: 'Ordinaire',
          Type: 'Buy',
          Ticker: 'AMS:ASML',
          'Nom ': 'ASML Holding',
          'Transacted Units': '2',
          'Cost per Unit': '650',
          'Total cost of Transaction': '1300',
        },
        {
          // Numéro de série Google Sheets renvoyé en chaîne (46070 -> 2026-02-17)
          Date: '46070',
          Compte: 'PEA_PME',
          Type: 'Buy',
          Ticker: 'EPA:ES',
          'Nom ': 'Esso',
          'Transacted Units': '20',
          'Cost per Unit': '40',
          'Total cost of Transaction': '800',
        },
      ],
      PEA_France: [
        {
          DAte: '05/03/2025',
          Type: 'Buy',
          Ticker: 'EPA:VIE',
          Nom: 'Veolia',
          'Transacted Units': '10',
          'Cost per Unit': '28',
          Fees: '2',
          'Total Cost': '282',
        },
      ],
      PEA_Cassio: [
        {
          'Date de la transaction': '14 mai 2025',
          Symbole: 'EPA:CW8 MSCI World',
          Action: 'Achat',
          Quantité: '6',
          Cours: '500',
          Total: '3000',
        },
      ],
      PEA_Orphee: [
        {
          'Date de la transaction': '20 mai 2025',
          Symbole: 'EPA:CW8 MSCI World',
          Action: 'Achat',
          Quantité: '4',
          Cours: '500',
          Total: '2000',
        },
      ],
      Revolut_action_data: [
        {
          Date: '2025-01-10T14:30:00Z',
          Ticker: 'NVDA',
          'Type transaction': 'BUY - MARKET',
          Quantity: '1',
          'Price per share': 'USD 900',
          'Total Amount': 'USD 900',
          Currency: 'USD',
          'FX Rate': '1.08',
        },
        {
          Date: '2025-06-10T14:30:00Z',
          Ticker: 'NVDA',
          'Type transaction': 'STOCK SPLIT',
          Quantity: '9',
          Currency: 'USD',
        },
      ],
      Crypto: [
        { Nom: 'Bitcoin', Nombre: '0,5', Cout_Achat: '25000' },
        { Nom: 'ETH', Nombre: '2', Cout_Achat: '4000' },
        { Nom: 'SOL', Nombre: '10', Cout_Achat: '1000' },
      ],
      Crowdfunding: [
        {
          'Nom opération crowdfunding immobilier': 'Caprice Blanc',
          Compte: 'Crowd',
          'Investissement initial': '2 000,00 €',
          'Date de début': '25/06/2022',
          'Pourcentage annuel': '8,5%',
          'DAte de fin': '31/03/2027',
          'Intérets réalisés': '91,94',
          'Intérêt prévus': '€129,95',
          'Valeur encore investie': '2 000,00 €',
        },
      ],
      Patrimoine: [],
      Historique: [],
      Historique_Tableau: [],
      Cotations_GF: [],
    };

    const { ledger } = importSheetsToLedger({
      sheets: legacyMasterSheets,
      peaCashPockets: {
        PEA: asEurAmount(1694),
        PEA_FRANCE: asEurAmount(25),
        PEA_PME: asEurAmount(720),
        CTO: asEurAmount(1135),
        REVOLUT: asEurAmount(91.07),
        PEA_CASSIO: asEurAmount(100),
        PEA_ORPHEE: asEurAmount(50),
      },
      nowDate: new Date('2026-12-19T10:00:00.000Z'),
    });

    const requestedSymbols: string[] = [];
    const marketData = await resolveMarketDataForLedger(ledger, {
      quotesCacheFilePath: path.join(tempDir, 'nonexistent-cache.json'),
      fetchStockQuotesFn: async (symbols) => {
        requestedSymbols.push(...symbols);
        const nowIso = '2026-12-19T10:00:00.000Z';
        const mk = (
          ticker: string,
          price: number,
          priceEur: number,
          currency: string,
          change: number
        ) => ({
          ticker,
          name: ticker,
          price,
          priceEur,
          change,
          changePercent: 1,
          currency,
          dayHigh: price,
          dayLow: price,
          previousClose: price - change,
          timestamp: Date.now(),
          source: 'yahoo' as const,
          asOfIso: nowIso,
          isStale: false,
        });
        return {
          'AI.PA': mk('AI.PA', 170, 170, 'EUR', 2),
          'EPA:FDJU': mk('EPA:FDJU', 38, 38, 'EUR', 0.4),
          'ASML.AS': mk('ASML.AS', 700, 700, 'EUR', 10),
          'ES.PA': mk('ES.PA', 45, 45, 'EUR', 0.5),
          'VIE.PA': mk('VIE.PA', 30, 30, 'EUR', 0.3),
          'CW8.PA': mk('CW8.PA', 550, 550, 'EUR', 5),
          NVDA: mk('NVDA', 135, 125, 'USD', 2.7),
        };
      },
      fetchMarketSummaryFn: async () => ({
        cac40: {
          symbol: '^FCHI',
          name: 'CAC 40',
          price: 7500,
          change: 10,
          changePercent: 0.13,
          dayHigh: 7520,
          dayLow: 7480,
          previousClose: 7490,
          currency: 'EUR',
          marketState: 'REGULAR',
          timestamp: Date.now(),
          sparkline: [7500],
        },
        eurUsd: { rate: 1.08, change: 0, changePercent: 0 },
        crypto: {
          BTC: {
            id: 'bitcoin',
            symbol: 'BTC',
            name: 'Bitcoin',
            priceEur: 80000,
            priceUsd: 86400,
            change24h: 2,
            change24hUsd: 2,
            lastUpdated: '2026-12-19T10:00:00.000Z',
            isStale: false,
          },
          ETH: {
            id: 'ethereum',
            symbol: 'ETH',
            name: 'Ethereum',
            priceEur: 3000,
            priceUsd: 3240,
            change24h: 1,
            change24hUsd: 1,
            lastUpdated: '2026-12-19T10:00:00.000Z',
            isStale: false,
          },
          SOL: {
            id: 'solana',
            symbol: 'SOL',
            name: 'Solana',
            priceEur: 150,
            priceUsd: 162,
            change24h: -1,
            change24hUsd: -1,
            lastUpdated: '2026-12-19T10:00:00.000Z',
            isStale: false,
          },
        },
        upcomingDividends: [],
        updatedAt: '2026-12-19T10:00:00.000Z',
      }),
    });

    assert.ok(requestedSymbols.length >= 6, 'Doit solliciter les cotations live de tous les titres actifs');

    const summary = computeUnifiedPatrimoineSummary(ledger, marketData);

    // PEA Principal : 10*170 + 5*38 = 1890 € titres + 1694 € cash = 3584 €
    assert.equal(summary.accountsById['pea_principal'].stocksValueEur, 1890);
    assert.equal(summary.accountsById['pea_principal'].totalValueEur, 3584);
    assert.equal(summary.accountsById['pea_principal'].hasStaleQuote, false);
    const aiDivTx = ledger.transactions.find(
      (t) => t.accountId === 'pea_principal' && t.opType === 'DIVIDENDE'
    );
    assert.equal(aiDivTx?.totalAmount, 368.95);

    // PEA France : 10*30 = 300 € titres + 25 € cash = 325 €
    assert.equal(summary.accountsById['pea_france'].stocksValueEur, 300);
    assert.equal(summary.accountsById['pea_france'].totalValueEur, 325);

    // CTO : 2*700 = 1400 € titres + 1135 € cash = 2535 €
    assert.equal(summary.accountsById['cto'].stocksValueEur, 1400);
    assert.equal(summary.accountsById['cto'].totalValueEur, 2535);

    // PEA-PME : 20*45 = 900 € titres + 720 € cash = 1620 €
    assert.equal(summary.accountsById['pea_pme'].stocksValueEur, 900);
    assert.equal(summary.accountsById['pea_pme'].totalValueEur, 1620);

    // Revolut : 1 + 9 (split additif) = 10 NVDA * 125 € = 1250 € titres + 84.32 € cash = 1334.32 €
    const revPos = summary.accountsById['revolut'].positions.find((p) => p.ticker === 'NVDA');
    assert.equal(revPos?.qty, 10);
    assert.equal(summary.accountsById['revolut'].stocksValueEur, 1250);
    assert.equal(summary.accountsById['revolut'].totalValueEur, 1334.32);

    // Crypto : 0.5*80000 + 2*3000 + 10*150 = 40000 + 6000 + 1500 = 47500 €
    assert.equal(summary.accountsById['crypto_main'].totalValueEur, 47500);
    assert.equal(summary.accountsById['crypto_main'].cryptoPositions.length, 3);
    assert.equal(summary.accountsById['crypto_main'].hasStaleQuote, false);

    // PEA Enfants : Cassio 6*550 + 100 = 3400 €, Orphée 4*550 + 50 = 2250 €
    assert.equal(summary.accountsById['pea_cassio'].totalValueEur, 3400);
    assert.equal(summary.accountsById['pea_orphee'].totalValueEur, 2250);

    // Dates série texte Actions_CTO_PEA_PME converties en ISO
    const ctoTx = ledger.transactions.find((t) => t.accountId === 'cto' && t.universe === 'BOURSE');
    const pmeTx = ledger.transactions.find(
      (t) => t.accountId === 'pea_pme' && t.universe === 'BOURSE'
    );
    assert.equal(ctoTx?.date, '2020-02-11');
    assert.equal(pmeTx?.date, '2026-02-17');

    // Crowdfunding : en-têtes réels (DAte de fin, Pourcentage annuel, Intérêt prévus)
    assert.equal(ledger.crowdfundingProjects.length, 1);
    assert.equal(ledger.crowdfundingProjects[0].endDate, '2027-03-31');
    assert.equal(ledger.crowdfundingProjects[0].annualRate, 8.5);
    assert.equal(ledger.crowdfundingProjects[0].realizedInterest, 91.94);
    assert.equal(ledger.crowdfundingProjects[0].expectedInterest, 129.95);
    assert.equal(ledger.crowdfundingProjects[0].status, 'ACTIVE');
  });

  it('sauvegarde localement findash-ledger.json même si Google Sheets est inaccessible, et restaure un ledger corrompu', async () => {
    await createAccount(
      { name: 'Livret Secours', type: 'SAVINGS', scope: 'household', locked: false },
      ledgerPath
    );

    // 1. Google Sheets inaccessible -> runBackupNow doit malgré tout réussir et copier findash-ledger.json
    setBackupDepsForTests({
      backupsDir,
      fetchSheets: async () => {
        throw new Error('Sheets network offline');
      },
      getSettings: async () => getAppSettings(),
    });

    const offlineBackup = await runBackupNow({
      backupsDir,
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      nowDate: new Date('2026-12-20T09:00:00.000Z'),
    });
    assert.equal(offlineBackup.executed, true);
    const savedLedgerInDaily = JSON.parse(
      await fs.readFile(path.join(offlineBackup.folderPath, 'findash-ledger.json'), 'utf8')
    ) as { accounts: Array<{ name: string }> };
    assert.equal(savedLedgerInDaily.accounts.some((a) => a.name === 'Livret Secours'), true);

    // 2. Corruption du fichier findash-ledger.json courant -> la lecture échoue proprement mais la restauration réussit
    await fs.writeFile(ledgerPath, '{corrupted json', 'utf8');
    resetLedgerCacheForTests();
    await assert.rejects(() => readLedger(ledgerPath), /Fichier Ledger local corrompu/);

    const restoreRes = await restoreLedgerFromBackup(offlineBackup.folderName, {
      backupsDir,
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      nowDate: new Date('2026-12-20T09:15:00.000Z'),
    });
    assert.equal(restoreRes.restoredFrom, offlineBackup.folderName);
    assert.equal(restoreRes.preRestoreArchive.kind, 'pre-restore');
    assert.equal(restoreRes.ledger.accounts.some((a) => a.name === 'Livret Secours'), true);

    // L'archive pre-restore conserve bien l'état brut corrompu pour investigation
    const preRestoreParsed = JSON.parse(
      await fs.readFile(restoreRes.preRestoreArchive.filePath, 'utf8')
    ) as { ledger: unknown; rawCorruptedLedger?: string };
    assert.equal(preRestoreParsed.ledger, null);
    assert.equal(preRestoreParsed.rawCorruptedLedger, '{corrupted json');
  });

  it('construit buildAgentSnapshotFromLocalLedger en cohérence avec les clôtures Crowdfunding manuelles et comptes USD', async () => {
    const unfcu = await createAccount(
      { name: 'UNFCU', type: 'SAVINGS', scope: 'household', locked: true, currency: 'USD' },
      ledgerPath
    );
    await upsertOffMarketBalance(unfcu.id, 10_000, '2026-12-20', {
      currency: 'USD',
      balanceOrigin: 10_800,
      filePathOverride: ledgerPath,
    });

    const cfAcc = await createAccount(
      { name: 'Crowdfunding', type: 'CROWDFUNDING', scope: 'household', locked: true, currency: 'EUR' },
      ledgerPath
    );
    const cfOverdue = await createCrowdfundingProject(
      {
        accountId: cfAcc.id,
        name: 'Projet Retard Actif',
        platform: 'Raizers',
        initialAmount: 2000,
        startDate: '2025-01-01',
        annualRate: 10,
        endDate: '2026-06-01',
      },
      ledgerPath
    );
    const cfClosed = await createCrowdfundingProject(
      {
        accountId: cfAcc.id,
        name: 'Projet Clôturé Manuellement',
        platform: 'Anaxago',
        initialAmount: 1500,
        startDate: '2025-01-01',
        annualRate: 9,
        endDate: '2026-05-01',
      },
      ledgerPath
    );
    // Clôture manuelle : ne doit plus apparaître en retard dans l'échéancier agent
    await updateCrowdfundingProject(cfClosed.id, { status: 'REPAID' }, ledgerPath);

    const ledger = await readLedger(ledgerPath);
    const snap = buildAgentSnapshotFromLocalLedger({
      ledger,
      marketData: {
        quotes: {},
        fxRates: { EUR: 1, USD: 1.08 },
        crypto: {},
      },
      nowDate: new Date('2026-12-20T12:00:00.000Z'),
    });

    assert.equal(snap.dataSource, 'local_master');
    // UNFCU USD converti (10800 / 1.08 = 10000 €) + Projet Retard Actif (2000 €) = 12000 €
    assert.equal(snap.householdSummary.grossNetWorthEur, 12_000);
    assert.equal(snap.echeancier.overdueCrowdfundingCount, 1);
    assert.equal(snap.echeancier.overdueCrowdfundingAlerts[0].project, cfOverdue.name);
  });
});
