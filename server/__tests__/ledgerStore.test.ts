import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  LedgerConflictError,
  LedgerValidationError,
  addTransaction,
  appendMonthlySnapshot,
  closeAccount,
  createAccount,
  createCrowdfundingProject,
  deleteTransaction,
  migrateLegacyCashPocketsToLedger,
  readLedger,
  reopenAccount,
  resetLedgerCacheForTests,
  updateAccount,
  updateCrowdfundingProject,
  updateTransaction,
  upsertOffMarketBalance,
} from '../ledgerStore';
import { asEurAmount } from '../../src/services/peaCashDomain';

describe('Jalon 2 — Persistance atomique & verrou concurrent server/ledgerStore.ts', () => {
  let tempDir: string;
  let ledgerPath: string;

  beforeEach(async () => {
    resetLedgerCacheForTests();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-ledger-test-'));
    ledgerPath = path.join(tempDir, 'findash-ledger.json');
  });

  afterEach(async () => {
    resetLedgerCacheForTests();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('sérialise 20 écritures concurrentes sans perte et ne laisse aucun fichier temporaire résiduel', async () => {
    const acc = await createAccount(
      {
        id: 'pea_test',
        name: 'PEA Concurrent',
        type: 'STOCK_PORTFOLIO',
        scope: 'household',
        locked: true,
        currency: 'EUR',
      },
      ledgerPath
    );

    const writes = Array.from({ length: 20 }, (_, i) =>
      addTransaction(
        {
          id: `tx-conc-${i + 1}`,
          accountId: acc.id,
          universe: 'BOURSE',
          date: '2026-06-15',
          opType: 'ACHAT',
          ticker: 'CW8',
          qty: 1,
          price: 500,
          totalAmount: 500,
        },
        ledgerPath
      )
    );

    await Promise.all(writes);
    const ledger = await readLedger(ledgerPath);
    assert.equal(ledger.transactions.length, 20);

    const dirFiles = await fs.readdir(tempDir);
    assert.deepEqual(dirFiles, ['findash-ledger.json']);
  });

  it('gère le cycle de vie complet des comptes (#4) : sheetTabName verrouillé, clôture bloquée (409) si solde != 0, clôture à 0 et réouverture', async () => {
    const acc1 = await createAccount(
      {
        name: 'PEA-2 Test',
        type: 'STOCK_PORTFOLIO',
        scope: 'household',
        locked: false,
        currency: 'EUR',
      },
      ledgerPath
    );
    const acc2 = await createAccount(
      {
        name: 'PEA 2 Test',
        type: 'STOCK_PORTFOLIO',
        scope: 'household',
        locked: false,
        currency: 'EUR',
      },
      ledgerPath
    );

    assert.equal(acc1.sheetTabName, 'PEA-2 Test');
    assert.equal(acc2.sheetTabName, 'PEA 2 Test_2');

    // Édition limitée : renommage + locked sans altérer sheetTabName
    const renamed = await updateAccount(
      acc1.id,
      { name: 'PEA-2 Renommé', locked: true },
      ledgerPath
    );
    assert.equal(renamed.name, 'PEA-2 Renommé');
    assert.equal(renamed.locked, true);
    assert.equal(renamed.sheetTabName, 'PEA-2 Test');

    // Dépôt cash -> clôture doit échouer en 409 Conflict
    await addTransaction(
      {
        accountId: acc1.id,
        universe: 'CASH',
        date: '2026-07-01',
        opType: 'APPORT',
        totalAmount: 250,
      },
      ledgerPath
    );
    await assert.rejects(
      () => closeAccount(acc1.id, ledgerPath),
      (err: unknown) => err instanceof LedgerConflictError && err.statusCode === 409
    );

    // Retrait total -> clôture autorisée avec historique préservé
    await addTransaction(
      {
        accountId: acc1.id,
        universe: 'CASH',
        date: '2026-07-02',
        opType: 'RETRAIT',
        totalAmount: 250,
      },
      ledgerPath
    );
    const closed = await closeAccount(acc1.id, ledgerPath);
    assert.equal(closed.status, 'closed');
    assert.ok(closed.closedAt);

    // Saisie bloquée sur compte clos
    await assert.rejects(
      () =>
        addTransaction(
          {
            accountId: acc1.id,
            universe: 'CASH',
            date: '2026-07-03',
            opType: 'APPORT',
            totalAmount: 100,
          },
          ledgerPath
        ),
      (err: unknown) => err instanceof LedgerValidationError
    );

    // Réouverture rétablit le compte
    const reopened = await reopenAccount(acc1.id, ledgerPath);
    assert.equal(reopened.status, 'active');
    assert.equal(reopened.closedAt, undefined);

    const ledger = await readLedger(ledgerPath);
    assert.equal(ledger.transactions.filter((t) => t.accountId === acc1.id).length, 2);
  });

  it('contrôle la chronologie lors des éditions/suppressions et ne réécrit jamais les monthlySnapshots figés', async () => {
    const acc = await createAccount(
      {
        id: 'pea_main',
        name: 'PEA Principal',
        type: 'STOCK_PORTFOLIO',
        scope: 'household',
        locked: true,
        currency: 'EUR',
      },
      ledgerPath
    );

    await appendMonthlySnapshot(
      {
        id: 'snap-2026-11',
        date: '2026-11-30',
        netWorthEur: 180000,
        lines: [{ name: 'PEA Principal', valueEur: 180000, isBlocked: true, type: 'PEA' }],
        source: 'imported',
      },
      ledgerPath
    );

    const buyRes = await addTransaction(
      {
        id: 'buy-mc',
        accountId: acc.id,
        universe: 'BOURSE',
        date: '2026-04-10',
        opType: 'ACHAT',
        ticker: 'MC',
        qty: 10,
        price: 600,
        totalAmount: 6000,
      },
      ledgerPath
    );
    assert.equal(buyRes.warningBeforeFrozenSnapshot, true);

    await addTransaction(
      {
        id: 'sell-mc',
        accountId: acc.id,
        universe: 'BOURSE',
        date: '2026-12-05',
        opType: 'VENTE',
        ticker: 'MC',
        qty: 6,
        price: 650,
        totalAmount: 3900,
      },
      ledgerPath
    );

    // Édition et suppression de buy-mc refusées car sell-mc deviendrait négatif
    await assert.rejects(
      () => updateTransaction('buy-mc', { qty: 4, totalAmount: 2400 }, ledgerPath),
      (err: unknown) => err instanceof LedgerValidationError
    );
    await assert.rejects(
      () => deleteTransaction('buy-mc', ledgerPath),
      (err: unknown) => err instanceof LedgerValidationError
    );

    // Modification valide (10 -> 12) antérieure au snapshot figé -> avertissement mais snapshot intact
    const validUpdate = await updateTransaction(
      'buy-mc',
      { qty: 12, totalAmount: 7200 },
      ledgerPath
    );
    assert.equal(validUpdate.warningBeforeFrozenSnapshot, true);

    const ledger = await readLedger(ledgerPath);
    assert.equal(ledger.monthlySnapshots[0].netWorthEur, 180000);
  });

  it('gère Crowdfunding REPAID auto, Hors-Bourse et migration idempotente des 7 poches peaCashPockets', async () => {
    const cfAcc = await createAccount(
      {
        id: 'cf_main',
        name: 'Crowdfunding',
        type: 'CROWDFUNDING',
        scope: 'household',
        locked: false,
      },
      ledgerPath
    );
    const livret = await createAccount(
      {
        id: 'livret_a',
        name: 'Livret A',
        type: 'SAVINGS',
        scope: 'household',
        locked: false,
      },
      ledgerPath
    );

    const proj = await createCrowdfundingProject(
      {
        accountId: cfAcc.id,
        name: 'Résidence Test',
        platform: 'Raizers',
        initialAmount: 2000,
        startDate: '2025-01-01',
        annualRate: 10,
        endDate: '2027-01-01',
      },
      ledgerPath
    );
    assert.equal(proj.status, 'ACTIVE');

    const repaid = await updateCrowdfundingProject(
      proj.id,
      { interestReceived: 200, capitalRepaid: 2000 },
      ledgerPath
    );
    assert.equal(repaid.status, 'REPAID');
    assert.equal(repaid.remainingCapital, 0);
    assert.equal(repaid.realizedInterest, 200);

    // Réouverture manuelle + prorogation d'échéance + saisie manuelle des intérêts payés
    const reopened = await updateCrowdfundingProject(
      proj.id,
      {
        status: 'ACTIVE',
        endDate: '2027-09-30',
        realizedInterest: 315.5,
        expectedInterest: 450,
        annualRate: 11,
      },
      ledgerPath
    );
    assert.equal(reopened.status, 'ACTIVE');
    assert.equal(reopened.remainingCapital, 2000);
    assert.equal(reopened.endDate, '2027-09-30');
    assert.equal(reopened.realizedInterest, 315.5);
    assert.equal(reopened.expectedInterest, 450);
    assert.equal(reopened.annualRate, 11);

    // Clôture manuelle explicite (décidée par l'utilisateur)
    const closedManually = await updateCrowdfundingProject(
      proj.id,
      { status: 'REPAID', realizedInterest: 450 },
      ledgerPath
    );
    assert.equal(closedManually.status, 'REPAID');
    assert.equal(closedManually.remainingCapital, 0);
    assert.equal(closedManually.realizedInterest, 450);

    const bal = await upsertOffMarketBalance(livret.id, 22950, '2026-12-18', ledgerPath);
    assert.equal(bal.balanceEur, 22950);

    // Migration idempotente des 7 poches
    const pockets = {
      PEA: asEurAmount(4210),
      PEA_FRANCE: asEurAmount(1850),
      PEA_PME: asEurAmount(1062.1),
      CTO: asEurAmount(1462.25),
      REVOLUT: asEurAmount(1350),
      PEA_CASSIO: asEurAmount(420),
      PEA_ORPHEE: asEurAmount(380),
    };
    const mig1 = await migrateLegacyCashPocketsToLedger(pockets, '2026-01-01', ledgerPath);
    assert.equal(mig1.createdAccounts, 7);
    assert.equal(mig1.createdMovements, 7);

    const mig2 = await migrateLegacyCashPocketsToLedger(pockets, '2026-01-01', ledgerPath);
    assert.equal(mig2.createdAccounts, 0);
    assert.equal(mig2.createdMovements, 0);
  });
});
