import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { apiRouter } from '../apiRouter';
import { resetRevokedSessionsForTests } from '../authService';
import { replaceLedger, resetLedgerCacheForTests } from '../ledgerStore';
import {
  computeUnifiedPatrimoineSummary,
  type LedgerData,
  type ValuationMarketData,
} from '../portfolioEngine';
import { buildSheetTabExportPayload } from '../sheetsBackupAdapter';
import { assembleTransmissionPdfModel } from '../transmissionPdfService';
import { createTransmissionRouter } from '../transmissionRouter';
import {
  DEFAULT_FISCAL_NOTICE_BODY,
  saveTransmissionVault,
  type TransmissionVault,
} from '../transmissionVaultService';

const TEST_HEX_KEY = 'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899';

function buildFixtureLedger(): LedgerData {
  return {
    version: 1,
    updatedAt: '2026-12-23T10:00:00.000Z',
    accounts: [
      {
        id: 'pea_principal',
        name: 'PEA Compte 1',
        type: 'STOCK_PORTFOLIO',
        scope: 'household',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2018-01-10T00:00:00.000Z',
        sheetTabName: 'Actions PEA',
      },
      {
        id: 'crowdfunding_main',
        name: 'Plateforme Crowdfunding 1',
        type: 'CROWDFUNDING',
        scope: 'household',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2022-05-01T00:00:00.000Z',
        sheetTabName: 'Crowdfunding',
      },
      {
        id: 'av_1',
        name: 'Assurance Vie 1',
        type: 'LIFE_INSURANCE',
        scope: 'household',
        locked: false,
        currency: 'EUR',
        status: 'active',
        createdAt: '2023-03-01T00:00:00.000Z',
        sheetTabName: 'Patrimoine',
      },
      {
        id: 'pea_enfant_a',
        name: 'PEA Enfant A',
        type: 'STOCK_PORTFOLIO',
        scope: 'family_children',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2024-01-15T00:00:00.000Z',
        sheetTabName: 'PEA_Enfant_A',
      },
    ],
    transactions: [
      {
        id: 'tx-pea-buy',
        accountId: 'pea_principal',
        universe: 'BOURSE',
        date: '2026-01-10',
        createdAt: '2026-01-10T10:00:00.000Z',
        opType: 'ACHAT',
        ticker: 'CW8',
        name: 'Amundi MSCI World',
        tickerYahoo: 'CW8.PA',
        qty: 100,
        price: 500,
        fee: 0,
        totalAmount: 50000,
        currency: 'EUR',
      },
      {
        id: 'tx-crowd-cash',
        accountId: 'crowdfunding_main',
        universe: 'CASH',
        date: '2026-06-01',
        createdAt: '2026-06-01T10:00:00.000Z',
        opType: 'APPORT',
        totalAmount: 3500,
        currency: 'EUR',
      },
      {
        id: 'tx-child-buy',
        accountId: 'pea_enfant_a',
        universe: 'BOURSE',
        date: '2026-02-01',
        createdAt: '2026-02-01T10:00:00.000Z',
        opType: 'ACHAT',
        ticker: 'CW8',
        name: 'Amundi MSCI World',
        tickerYahoo: 'CW8.PA',
        qty: 10,
        price: 500,
        fee: 0,
        totalAmount: 5000,
        currency: 'EUR',
      },
    ],
    offMarketBalances: [
      {
        accountId: 'av_1',
        balanceEur: 20000,
        updatedAt: '2026-12-01',
      },
    ],
    crowdfundingProjects: [
      {
        id: 'proj-1',
        accountId: 'crowdfunding_main',
        name: 'Résidence Exemple 1',
        platform: 'Plateforme 1',
        initialAmount: 18500,
        startDate: '2025-01-01',
        annualRate: 9.5,
        endDate: '2026-10-01', // en retard vs 2026-12-23
        realizedInterest: 800,
        expectedInterest: 2400,
        remainingCapital: 18500,
        status: 'ACTIVE',
      },
    ],
    monthlySnapshots: [],
  };
}

const FIXTURE_MARKET_DATA: ValuationMarketData = {
  fxRates: { EUR: 1, USD: 1.1 },
  quotes: {
    'CW8.PA': { price: 540, currency: 'EUR', change: 2 },
  },
  crypto: {},
};

function buildFixtureVault(): TransmissionVault {
  return {
    schemaVersion: 1,
    updatedAt: '2026-12-23T12:00:00.000Z',
    familyHeader: {
      spouseName: 'SENTINEL_SPOUSE_NAME',
      matrimonialRegime: 'Séparation de biens',
      introNote: 'Message test confidentiel.',
      notaryContact: 'SENTINEL_NOTARY_PHONE',
    },
    fiscalNotice: {
      bodyText: DEFAULT_FISCAL_NOTICE_BODY,
      newsNote: 'Actualité notariale test',
      lastVerifiedAt: '2026-12-10',
      officialLinks: ['https://www.service-public.fr/particuliers/vosdroits/F15274'],
    },
    accounts: {
      pea_principal: {
        institution: 'Banque Test 1',
        accountNumber: 'FR76 3000 4000 0312 3456 7894 821',
        holder: 'Titulaire 1',
        fiscalOpeningDate: '2018-01-10',
        contactInfo: 'Conseiller Test',
        portalUrl: 'https://banque-test.example',
        notes: 'Notes PEA',
      },
      av_1: {
        institution: 'Assureur Test 1',
        accountNumber: 'SENTINEL_IBAN_9999',
        holder: 'Titulaire 1',
        fiscalOpeningDate: '2023-03-01',
        beneficiaryClause: 'SENTINEL_BENEFICIARY_CLAUSE',
      },
      closed_legacy: {
        institution: 'Ancien Établissement',
        accountNumber: '99887766',
        holder: 'Titulaire 1',
        notes: 'Compte clôturé conservé pour historique',
      },
    },
    externalEntries: [
      {
        id: 'ext-1',
        category: 'bank',
        label: 'Compte Courant Test',
        institution: 'Banque Courante',
        accountNumber: '123456',
        holder: 'Titulaire 1 & Conjoint',
      },
    ],
  };
}

async function listPdfFilesRecursively(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      out.push(...(await listPdfFilesRecursively(full)));
    } else if (e.isFile() && e.name.toLowerCase().endsWith('.pdf')) {
      out.push(full);
    }
  }
  return out;
}

describe('Jalon 2B — API /api/transmission/*, Livret PDF en mémoire & Non-fuite Sheets', () => {
  const origEnv = {
    APP_PASSWORD: process.env.APP_PASSWORD,
    APP_SESSION_SECRET: process.env.APP_SESSION_SECRET,
    DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY,
    LEDGER_FILE_PATH: process.env.LEDGER_FILE_PATH,
    SETTINGS_FILE_PATH: process.env.SETTINGS_FILE_PATH,
    TRANSMISSION_VAULT_FILE_PATH: process.env.TRANSMISSION_VAULT_FILE_PATH,
  };

  let tempDir = '';
  let vaultPath = '';
  let ledgerPath = '';
  let settingsPath = '';
  let serverInstance: { baseUrl: string; close: () => Promise<void> } | null = null;

  beforeEach(async () => {
    resetLedgerCacheForTests();
    resetRevokedSessionsForTests();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-j2b-test-'));
    vaultPath = path.join(tempDir, 'transmission-vault.enc.json');
    ledgerPath = path.join(tempDir, 'findash-ledger.json');
    settingsPath = path.join(tempDir, 'findash-settings.json');

    await replaceLedger(buildFixtureLedger(), ledgerPath);
  });

  afterEach(async () => {
    if (serverInstance) {
      await serverInstance.close();
      serverInstance = null;
    }
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  async function startAppWithIsolatedTransmission() {
    const app = express();
    app.use(express.json({ limit: '1mb' }));
    // Monter un routeur dédié en test pour injecter tempDir/marketData sans toucher la prod,
    // tout en passant par apiRouter pour vérifier requireAppAuth + verifySameOriginCsrf.
    app.use(
      '/api/transmission-isolated',
      (await import('../authService')).requireAppAuth,
      createTransmissionRouter({
        vaultFilePath: vaultPath,
        ledgerFilePath: ledgerPath,
        encryptionKeyOverride: TEST_HEX_KEY,
        marketData: FIXTURE_MARKET_DATA,
        nowProvider: () => new Date('2026-12-23T12:00:00.000Z'),
      })
    );
    app.use('/api', apiRouter);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Port HTTP invalide');
    serverInstance = {
      baseUrl: `http://127.0.0.1:${addr.port}/api`,
      close: () =>
        new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
    };
    return serverInstance;
  }

  it('applique auth 401, rejet IP publique 403, CSRF X-FinDash-Request/Origin et Cache-Control: no-store sur /api/transmission/*', async () => {
    process.env.APP_PASSWORD = 'SecretTestPassword123!';
    process.env.APP_SESSION_SECRET = '0123456789abcdef0123456789abcdef';
    process.env.DATA_ENCRYPTION_KEY = TEST_HEX_KEY;
    process.env.LEDGER_FILE_PATH = ledgerPath;
    process.env.SETTINGS_FILE_PATH = settingsPath;
    process.env.TRANSMISSION_VAULT_FILE_PATH = vaultPath;

    const srv = await startAppWithIsolatedTransmission();

    // 1. Sans session -> 401 sur le vrai montage /api/transmission/status
    const unauthRes = await fetch(`${srv.baseUrl}/transmission/status`);
    assert.equal(unauthRes.status, 401);

    // 2. Login pour obtenir le cookie HttpOnly
    const loginRes = await fetch(`${srv.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'SecretTestPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
    const cookieHeader = (loginRes.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookieHeader.includes('findash_session='));

    // 3. Rejet IP publique -> 403 + en-têtes no-store présents
    const pubIpRes = await fetch(`${srv.baseUrl}/transmission/status`, {
      headers: {
        Cookie: cookieHeader,
        'X-Forwarded-For': '203.0.113.5',
      },
    });
    assert.equal(pubIpRes.status, 403);
    assert.equal(
      pubIpRes.headers.get('cache-control'),
      'no-store, no-cache, must-revalidate, private'
    );
    assert.equal(pubIpRes.headers.get('pragma'), 'no-cache');
    assert.equal(pubIpRes.headers.get('x-content-type-options'), 'nosniff');

    // 4. Rejet CSRF sans X-FinDash-Request: 1 -> 403
    const missingCsrfRes = await fetch(`${srv.baseUrl}/transmission/vault`, {
      method: 'PUT',
      headers: {
        Cookie: cookieHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildFixtureVault()),
    });
    assert.equal(missingCsrfRes.status, 403);

    // 5. Rejet CSRF Origin cross-site -> 403
    const badOriginRes = await fetch(`${srv.baseUrl}/transmission/vault`, {
      method: 'PUT',
      headers: {
        Cookie: cookieHeader,
        'Content-Type': 'application/json',
        'X-FinDash-Request': '1',
        Origin: 'https://evil.example',
      },
      body: JSON.stringify(buildFixtureVault()),
    });
    assert.equal(badOriginRes.status, 403);
  });

  it('couvre status, vault, fiscal-indicators, export/import-vault (2 Mo max) et génération PDF 100 % en mémoire sans fichier disque', async () => {
    delete process.env.APP_PASSWORD;
    process.env.SETTINGS_FILE_PATH = settingsPath;

    const srv = await startAppWithIsolatedTransmission();
    const base = `${srv.baseUrl}/transmission-isolated`;

    // 1. Status initial -> empty (200)
    const st1 = await fetch(`${base}/status`);
    assert.equal(st1.status, 200);
    const st1Json = (await st1.json()) as { status: string; hasVaultFile: boolean };
    assert.equal(st1Json.status, 'empty');
    assert.equal(st1Json.hasVaultFile, false);

    // 2. Sauvegarde du coffre -> ready (200)
    const vaultInput = buildFixtureVault();
    const putRes = await fetch(`${base}/vault`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-FinDash-Request': '1',
      },
      body: JSON.stringify(vaultInput),
    });
    assert.equal(putRes.status, 200);

    // 3. Indicateurs fiscaux non sensibles (zéro date brute exposée)
    const indRes = await fetch(`${base}/fiscal-indicators`);
    assert.equal(indRes.status, 200);
    const indJson = (await indRes.json()) as {
      success: boolean;
      indicators: Record<string, { hasFiscalConstraint: boolean; note?: string }>;
    };
    assert.equal(indJson.indicators.pea_principal?.hasFiscalConstraint, false);
    assert.equal(indJson.indicators.av_1?.hasFiscalConstraint, true);
    assert.equal(JSON.stringify(indJson).includes('2023-03-01'), false);

    // 4. Export brut chiffré
    const expRes = await fetch(`${base}/export-vault`);
    assert.equal(expRes.status, 200);
    assert.match(expRes.headers.get('content-disposition') || '', /transmission-vault-2026-12-23\.enc\.json/);
    const exportedBytes = Buffer.from(await expRes.arrayBuffer());

    // 5. Import en 2 temps (application/octet-stream en mémoire) + rejet > 2 Mo (413)
    const previewRes = await fetch(`${base}/import-vault?mode=preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-FinDash-Request': '1',
      },
      body: exportedBytes,
    });
    assert.equal(previewRes.status, 200);
    const previewJson = (await previewRes.json()) as {
      preview: { ledgerAccountCount: number; externalEntryCount: number };
    };
    assert.equal(previewJson.preview.ledgerAccountCount, 3);
    assert.equal(previewJson.preview.externalEntryCount, 1);

    const confirmRes = await fetch(`${base}/import-vault?mode=confirm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-FinDash-Request': '1',
      },
      body: exportedBytes,
    });
    assert.equal(confirmRes.status, 200);

    const tooBigRes = await fetch(`${base}/import-vault?mode=preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-FinDash-Request': '1',
      },
      body: Buffer.alloc(2 * 1024 * 1024 + 32, 65),
    });
    assert.equal(tooBigRes.status, 413);

    // 6. PDF : refus 400 si maskAccountNumbers=false sans confirmUnmasked=true
    const unconfirmedPdfRes = await fetch(`${base}/pdf`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-FinDash-Request': '1',
      },
      body: JSON.stringify({ maskAccountNumbers: false }),
    });
    assert.equal(unconfirmedPdfRes.status, 400);

    // 7. Génération PDF 100 % en mémoire
    const pdfRes = await fetch(`${base}/pdf`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-FinDash-Request': '1',
      },
      body: JSON.stringify({ maskAccountNumbers: true }),
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    assert.match(
      pdfRes.headers.get('content-disposition') || '',
      /FinDash_Livret_Transmission_2026-12-23\.pdf/
    );
    assert.equal(
      pdfRes.headers.get('cache-control'),
      'no-store, no-cache, must-revalidate, private'
    );

    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.ok(pdfBytes.subarray(0, 5).toString('ascii') === '%PDF-');
    assert.ok(pdfBytes.length > 1500);

    // Aucun fichier PDF créé sur disque dans le répertoire temporaire
    const diskPdfs = await listPdfFilesRecursively(tempDir);
    assert.deepEqual(diskPdfs, []);
  });

  it('respecte la parité Disponible/Bloqué du Lot 1 et isole PEA Enfants hors total Foyer dans le modèle PDF', () => {
    const ledger = buildFixtureLedger();
    const summary = computeUnifiedPatrimoineSummary(ledger, FIXTURE_MARKET_DATA);
    const vault = buildFixtureVault();

    const model = assembleTransmissionPdfModel({
      vault,
      ledger,
      summary,
      marketData: FIXTURE_MARKET_DATA,
      options: {
        maskAccountNumbers: true,
        now: new Date('2026-12-23T12:00:00.000Z'),
      },
    });

    // PEA (100 * 540 = 54 000) + AV (20 000) + Crowdfunding cash libre (3 500) = 77 500 Disponible
    // Crowdfunding projet actif = 18 500 Bloqué
    // PEA Enfant A (10 * 540 = 5 400) STRICTEMENT exclu du total Foyer
    assert.equal(model.householdAvailableEur, 77500);
    assert.equal(model.householdBlockedEur, 18500);
    assert.equal(model.householdTotalEur, 96000);
    assert.equal(model.childrenPeaTotalEur, 5400);
    assert.equal(model.childrenPeaAccounts.length, 1);
    assert.equal(model.childrenPeaAccounts[0].accountId, 'pea_enfant_a');

    // Masquage des numéros actif
    const peaLine = model.householdAccounts.find((a) => a.accountId === 'pea_principal');
    assert.equal(peaLine?.accountNumberDisplay, '•••• 4821');
    assert.equal(model.externalEntries[0].accountNumberDisplay, '••••');

    // Compte clôturé / non rattaché conservé
    assert.equal(model.closedOrUnlinkedAccounts.length, 1);
    assert.equal(model.closedOrUnlinkedAccounts[0].accountId, 'closed_legacy');

    // Crowdfunding en retard détecté
    assert.equal(model.crowdfundingProjects.length, 1);
    assert.equal(model.crowdfundingProjects[0].isOverdue, true);
    assert.ok(model.crowdfundingProjects[0].daysOverdue > 0);
  });

  it("garantit qu'aucune donnée du coffre Transmission n'est incluse lors d'une synchronisation Google Sheets (FinDash_Master)", async () => {
    const ledger = buildFixtureLedger();
    const vault = buildFixtureVault();
    await saveTransmissionVault(vault, {
      filePathOverride: vaultPath,
      encryptionKeyOverride: TEST_HEX_KEY,
    });

    const tabs = [
      'Patrimoine',
      'Comptes',
      'Mouvements_Cash',
      'Actions PEA',
      'Actions_CTO_PEA_PME',
      'PEA_France',
      'PEA_Cassio',
      'PEA_Orphee',
      'Revolut_action_data',
      'Crypto',
      'Crowdfunding',
      'Historique',
      'Historique_Tableau',
    ];

    const sentinels = [
      'SENTINEL_SPOUSE_NAME',
      'SENTINEL_IBAN_9999',
      'SENTINEL_NOTARY_PHONE',
      'SENTINEL_BENEFICIARY_CLAUSE',
    ];

    for (const tab of tabs) {
      const payload = buildSheetTabExportPayload(tab, ledger, FIXTURE_MARKET_DATA);
      const serialized = JSON.stringify(payload);
      for (const sentinel of sentinels) {
        assert.equal(
          serialized.includes(sentinel),
          false,
          `Fuite détectée pour ${sentinel} dans l'onglet ${tab}`
        );
      }
    }
  });
});
