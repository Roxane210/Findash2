import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  DEFAULT_FISCAL_NOTICE_BODY,
  TransmissionVaultError,
  confirmVaultImport,
  createDefaultTransmissionVault,
  detectSensitiveKeywords,
  exportRawEncryptedVault,
  getNonSensitiveFiscalConstraintIndicators,
  getTransmissionVaultStatus,
  isFiscalNoticeStale,
  maskAccountNumber,
  previewVaultImport,
  readTransmissionVault,
  resolveTransmissionVaultPrevPath,
  saveTransmissionVault,
  type TransmissionVault,
} from '../transmissionVaultService';

const KEY_A = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const KEY_B = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

const ORIGINAL_DATA_ENCRYPTION_KEY = process.env.DATA_ENCRYPTION_KEY;

function buildSampleVault(): TransmissionVault {
  return {
    schemaVersion: 1,
    updatedAt: '2026-12-23T12:00:00.000Z',
    familyHeader: {
      spouseName: 'Conjoint A',
      matrimonialRegime: 'Communauté réduite aux acquêts',
      introNote: 'Message de transmission neutre.',
      notaryContact: 'Étude Notariale Exemple — 01 00 00 00 00',
    },
    fiscalNotice: {
      bodyText: DEFAULT_FISCAL_NOTICE_BODY,
      newsNote: 'Vérifié auprès du notaire en décembre 2026.',
      lastVerifiedAt: '2026-12-01',
      officialLinks: ['https://www.service-public.fr/particuliers/vosdroits/F15274'],
    },
    accounts: {
      pea_principal: {
        institution: 'Banque Exemple 1',
        accountNumber: 'FR76 3000 4000 0312 3456 7894 821',
        holder: 'Titulaire 1',
        fiscalOpeningDate: '2018-01-15',
        contactInfo: 'Conseiller Agence 1',
        portalUrl: 'https://client.banque-exemple.fr',
        notes: 'Notes pratiques sans identifiants.',
      },
      av_1: {
        institution: 'Assureur Exemple 1',
        accountNumber: 'AV-987654',
        holder: 'Titulaire 1',
        fiscalOpeningDate: '2023-06-10',
        beneficiaryClause: 'Mon conjoint, à défaut mes enfants nés ou à naître.',
        portalUrl: 'http://espace-client.assureur.example',
      },
    },
    externalEntries: [
      {
        id: 'ext-bank-1',
        category: 'bank',
        label: 'Compte Courant Foyer',
        institution: 'Banque Exemple 2',
        accountNumber: '123456',
        holder: 'Titulaire 1 & Conjoint A',
        contactInfo: '01 02 03 04 05',
      },
    ],
  };
}

describe('transmissionVaultService — Chiffrement AES-256-GCM, états & hygiène', () => {
  const tempDirs: string[] = [];

  async function makeTempVaultPath(name = 'transmission-vault.enc.json'): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-vault-test-'));
    tempDirs.push(dir);
    return path.join(dir, name);
  }

  beforeEach(() => {
    delete process.env.DATA_ENCRYPTION_KEY;
  });

  after(async () => {
    if (ORIGINAL_DATA_ENCRYPTION_KEY === undefined) {
      delete process.env.DATA_ENCRYPTION_KEY;
    } else {
      process.env.DATA_ENCRYPTION_KEY = ORIGINAL_DATA_ENCRYPTION_KEY;
    }
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('retourne key_missing et key_invalid (503) sans jamais créer de fichier en clair', async () => {
    const vaultPath = await makeTempVaultPath();

    const missingStatus = await getTransmissionVaultStatus({ filePathOverride: vaultPath });
    assert.equal(missingStatus.status, 'key_missing');
    assert.equal(missingStatus.httpStatus, 503);

    await assert.rejects(
      () => readTransmissionVault({ filePathOverride: vaultPath }),
      (err: unknown) => err instanceof TransmissionVaultError && err.statusCode === 503 && err.code === 'KEY_MISSING'
    );

    await assert.rejects(
      () => saveTransmissionVault(buildSampleVault(), { filePathOverride: vaultPath }),
      (err: unknown) => err instanceof TransmissionVaultError && err.statusCode === 503 && err.code === 'KEY_MISSING'
    );

    // Clés invalides (trop courte, non-hex, 63 car., 65 car.)
    for (const badKey of ['short', 'zzzz'.repeat(16), KEY_A.slice(0, 63), `${KEY_A}0`]) {
      const badStatus = await getTransmissionVaultStatus({
        filePathOverride: vaultPath,
        encryptionKeyOverride: badKey,
      });
      assert.equal(badStatus.status, 'key_invalid');
      assert.equal(badStatus.httpStatus, 503);
    }

    await assert.rejects(() => fs.stat(vaultPath), { code: 'ENOENT' });
  });

  it('chiffre en AES-256-GCM avec IV 12 octets unique par écriture, authTag 16 octets, zéro texte clair et 0o600', async () => {
    const vaultPath = await makeTempVaultPath();
    const sample = buildSampleVault();

    const emptyStatus = await getTransmissionVaultStatus({
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_A,
    });
    assert.equal(emptyStatus.status, 'empty');
    assert.equal(emptyStatus.httpStatus, 200);

    await saveTransmissionVault(sample, {
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_A,
      now: new Date('2026-12-23T12:00:00Z'),
    });

    const rawOnDisk = await fs.readFile(vaultPath, 'utf8');
    assert.equal(rawOnDisk.includes('Conjoint A'), false);
    assert.equal(rawOnDisk.includes('FR76'), false);
    assert.equal(rawOnDisk.includes('Banque Exemple 1'), false);

    const env1 = JSON.parse(rawOnDisk) as {
      formatVersion: number;
      alg: string;
      iv: string;
      authTag: string;
      ciphertext: string;
    };
    assert.equal(env1.formatVersion, 1);
    assert.equal(env1.alg, 'aes-256-gcm');
    assert.equal(Buffer.from(env1.iv, 'base64').length, 12);
    assert.equal(Buffer.from(env1.authTag, 'base64').length, 16);
    assert.ok(Buffer.from(env1.ciphertext, 'base64').length > 0);

    if (process.platform !== 'win32') {
      const st = await fs.stat(vaultPath);
      assert.equal(st.mode & 0o777, 0o600);
    }

    // Relecture
    const readRes = await readTransmissionVault({
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_A,
    });
    assert.equal(readRes.status, 'ready');
    assert.equal(readRes.vault.familyHeader.spouseName, 'Conjoint A');
    assert.equal(readRes.vault.accounts.pea_principal.accountNumber, 'FR76 3000 4000 0312 3456 7894 821');

    // Deuxième écriture -> IV différent
    await saveTransmissionVault(sample, {
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_A,
      now: new Date('2026-12-23T12:05:00Z'),
    });
    const env2 = JSON.parse(await fs.readFile(vaultPath, 'utf8')) as { iv: string };
    assert.notEqual(env2.iv, env1.iv);
  });

  it('passe en locked_unreadable (423) avec anti-écrasement, export brut et restauration .prev.enc.json génération unique', async () => {
    const vaultPath = await makeTempVaultPath();
    const backupWithKeyBPath = await makeTempVaultPath('backup-key-b.enc.json');
    const prevPath = resolveTransmissionVaultPrevPath(vaultPath);

    // 1. Créer coffre initial chiffré avec KEY_A
    await saveTransmissionVault(buildSampleVault(), {
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_A,
    });
    const originalEncryptedBytes = await fs.readFile(vaultPath);

    // 2. Changer la clé active vers KEY_B -> locked_unreadable (423)
    const lockedStatus = await getTransmissionVaultStatus({
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_B,
    });
    assert.equal(lockedStatus.status, 'locked_unreadable');
    assert.equal(lockedStatus.httpStatus, 423);

    await assert.rejects(
      () => readTransmissionVault({ filePathOverride: vaultPath, encryptionKeyOverride: KEY_B }),
      (err: unknown) => err instanceof TransmissionVaultError && err.statusCode === 423 && err.code === 'LOCKED_UNREADABLE'
    );

    // Anti-écrasement strict sur sauvegarde normale
    await assert.rejects(
      () =>
        saveTransmissionVault(createDefaultTransmissionVault(), {
          filePathOverride: vaultPath,
          encryptionKeyOverride: KEY_B,
        }),
      (err: unknown) => err instanceof TransmissionVaultError && err.statusCode === 423
    );
    assert.deepEqual(await fs.readFile(vaultPath), originalEncryptedBytes);

    // Téléchargement brut autorisé même en 423
    const rawExport = await exportRawEncryptedVault({ filePathOverride: vaultPath });
    assert.deepEqual(rawExport, originalEncryptedBytes);

    // 3. Créer une sauvegarde valide chiffrée avec KEY_B
    const restoredVaultData = buildSampleVault();
    restoredVaultData.familyHeader.spouseName = 'Conjoint Restauré';
    await saveTransmissionVault(restoredVaultData, {
      filePathOverride: backupWithKeyBPath,
      encryptionKeyOverride: KEY_B,
    });
    const backupBytes = await fs.readFile(backupWithKeyBPath);

    // Aperçu + confirmation de restauration autorisés depuis 423
    const preview = await previewVaultImport(backupBytes, { encryptionKeyOverride: KEY_B });
    assert.equal(preview.ledgerAccountCount, 2);
    assert.equal(preview.externalEntryCount, 1);

    const confirm1 = await confirmVaultImport(backupBytes, {
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_B,
    });
    assert.equal(confirm1.previousBackupCreated, true);
    assert.deepEqual(await fs.readFile(prevPath), originalEncryptedBytes);

    const readyAfterRestore = await getTransmissionVaultStatus({
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_B,
    });
    assert.equal(readyAfterRestore.status, 'ready');

    // 4. Un second import remplace l'unique .prev.enc.json (génération unique)
    const beforeSecondImportBytes = await fs.readFile(vaultPath);
    await confirmVaultImport(backupBytes, {
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_B,
    });
    assert.deepEqual(await fs.readFile(prevPath), beforeSecondImportBytes);
    const dirEntries = await fs.readdir(path.dirname(vaultPath));
    assert.equal(dirEntries.filter((f) => f.includes('.prev.')).length, 1);
  });

  it('rejette un import > 2 Mo (413) ou chiffré avec une mauvaise clé (400) sans altérer le coffre', async () => {
    const vaultPath = await makeTempVaultPath();
    await saveTransmissionVault(buildSampleVault(), {
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_A,
    });
    const initialBytes = await fs.readFile(vaultPath);

    const oversized = Buffer.alloc(2 * 1024 * 1024 + 10, 65);
    await assert.rejects(
      () => previewVaultImport(oversized, { encryptionKeyOverride: KEY_A }),
      (err: unknown) => err instanceof TransmissionVaultError && err.statusCode === 413
    );

    const wrongKeyPath = await makeTempVaultPath('wrong-key.enc.json');
    await saveTransmissionVault(buildSampleVault(), {
      filePathOverride: wrongKeyPath,
      encryptionKeyOverride: KEY_B,
    });
    const wrongKeyBytes = await fs.readFile(wrongKeyPath);

    await assert.rejects(
      () => confirmVaultImport(wrongKeyBytes, { filePathOverride: vaultPath, encryptionKeyOverride: KEY_A }),
      (err: unknown) => err instanceof TransmissionVaultError && err.statusCode === 400
    );

    assert.deepEqual(await fs.readFile(vaultPath), initialBytes);
  });

  it('masque les numéros de compte (espaces/tirets/points ignorés, <= 6 car -> ••••, sinon •••• 4821)', () => {
    assert.equal(maskAccountNumber(''), '');
    assert.equal(maskAccountNumber('123456'), '••••');
    assert.equal(maskAccountNumber('12-34.56'), '••••');
    assert.equal(maskAccountNumber('12 34 56 7'), '•••• 4567');
    assert.equal(maskAccountNumber('FR76 3000 4000 0312 3456 7894 821'), '•••• 4821');
  });

  it('valide les URLs (http/https sur portail, https uniquement sur liens officiels) et refuse tout solde sur externalEntries', async () => {
    const vaultPath = await makeTempVaultPath();

    const badPortal = buildSampleVault();
    badPortal.accounts.pea_principal.portalUrl = 'javascript:alert(1)';
    await assert.rejects(
      () => saveTransmissionVault(badPortal, { filePathOverride: vaultPath, encryptionKeyOverride: KEY_A }),
      (err: unknown) => err instanceof TransmissionVaultError && err.statusCode === 400
    );

    const badOfficial = buildSampleVault();
    badOfficial.fiscalNotice.officialLinks = ['http://www.service-public.fr'];
    await assert.rejects(
      () => saveTransmissionVault(badOfficial, { filePathOverride: vaultPath, encryptionKeyOverride: KEY_A }),
      (err: unknown) => err instanceof TransmissionVaultError && err.statusCode === 400
    );

    const withBalance = buildSampleVault() as unknown as Record<string, unknown>;
    withBalance.externalEntries = [
      {
        id: 'ext-1',
        category: 'bank',
        label: 'Banque',
        institution: 'Banque X',
        balanceEur: 12000,
      },
    ];
    await assert.rejects(
      () => saveTransmissionVault(withBalance, { filePathOverride: vaultPath, encryptionKeyOverride: KEY_A }),
      (err: unknown) => err instanceof TransmissionVaultError && err.statusCode === 400
    );
  });

  it('détecte les mots-clés sensibles sans faux positifs évidents, évalue les 183 jours fiscaux et retourne les booléens non sensibles', async () => {
    assert.deepEqual(detectSensitiveKeywords('Agence de Sapin Vert, conseiller joignable le matin'), []);
    assert.ok(detectSensitiveKeywords('Ne pas oublier le code PIN ou mot de passe').includes('pin'));
    assert.ok(detectSensitiveKeywords('Ne pas oublier le code PIN ou mot de passe').includes('mot de passe'));
    assert.ok(detectSensitiveKeywords('Backup seed / 2FA').includes('2fa'));

    const refNow = new Date('2026-12-23T12:00:00Z');
    assert.equal(isFiscalNoticeStale(undefined, refNow), true);
    assert.equal(isFiscalNoticeStale('2026-06-01', refNow), true); // > 183 jours
    assert.equal(isFiscalNoticeStale('2026-07-01', refNow), false); // <= 183 jours

    const vaultPath = await makeTempVaultPath();
    await saveTransmissionVault(buildSampleVault(), {
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_A,
      now: refNow,
    });

    const indicators = await getNonSensitiveFiscalConstraintIndicators({
      filePathOverride: vaultPath,
      encryptionKeyOverride: KEY_A,
      accountKindsById: { pea_principal: 'PEA', av_1: 'LIFE_INSURANCE' },
      now: refNow,
    });
    assert.equal(indicators.pea_principal?.hasFiscalConstraint, false); // ouvert 2018 > 5 ans
    assert.equal(indicators.av_1?.hasFiscalConstraint, true); // ouvert 2023 < 8 ans
    // Aucune date brute exposée dans l'objet retourné
    assert.equal('fiscalOpeningDate' in (indicators.av_1 ?? {}), false);

    // Retourne {} si locked_unreadable
    const lockedIndicators = await getNonSensitiveFiscalConstraintIndicators({
      filePathOverride: vaultPath,
      encryptionKeyOverride: crypto.randomBytes(32).toString('hex'),
      now: refNow,
    });
    assert.deepEqual(lockedIndicators, {});
  });

  it('supporte aussi les clés base64url >= 32 octets de FinDash v4.8.2 (dérivation SHA-256 dédiée) et rejette < 32 octets', async () => {
    const vaultPath = await makeTempVaultPath('vault-base64url.enc.json');
    const b64UrlKey33Bytes = crypto.randomBytes(33).toString('base64url'); // 44 caractères
    const b64Url45Chars = `${b64UrlKey33Bytes}A`; // 45 caractères (33 octets décodés)
    const b64UrlOther = crypto.randomBytes(33).toString('base64url');
    const b64UrlShort = crypto.randomBytes(31).toString('base64url'); // 42 car. (< 32 octets) -> invalide

    assert.equal(b64UrlKey33Bytes.length, 44);
    assert.equal(b64Url45Chars.length, 45);
    assert.equal(Buffer.from(b64Url45Chars, 'base64url').length, 33);
    assert.equal(
      (await getTransmissionVaultStatus({ filePathOverride: vaultPath, encryptionKeyOverride: b64Url45Chars })).status,
      'empty'
    );
    assert.equal(
      (await getTransmissionVaultStatus({ filePathOverride: vaultPath, encryptionKeyOverride: b64UrlShort })).status,
      'key_invalid'
    );

    const emptySt = await getTransmissionVaultStatus({
      filePathOverride: vaultPath,
      encryptionKeyOverride: b64UrlKey33Bytes,
    });
    assert.equal(emptySt.status, 'empty');
    assert.equal(emptySt.httpStatus, 200);

    await saveTransmissionVault(buildSampleVault(), {
      filePathOverride: vaultPath,
      encryptionKeyOverride: b64UrlKey33Bytes,
      now: new Date('2026-12-23T19:00:00Z'),
    });

    const rawDisk = await fs.readFile(vaultPath, 'utf8');
    assert.equal(rawDisk.includes('Conjoint A'), false);
    const readBack = await readTransmissionVault({
      filePathOverride: vaultPath,
      encryptionKeyOverride: b64UrlKey33Bytes,
    });
    assert.equal(readBack.status, 'ready');
    assert.equal(readBack.vault.familyHeader.spouseName, 'Conjoint A');

    const wrongB64Status = await getTransmissionVaultStatus({
      filePathOverride: vaultPath,
      encryptionKeyOverride: b64UrlOther,
    });
    assert.equal(wrongB64Status.status, 'locked_unreadable');
    assert.equal(wrongB64Status.httpStatus, 423);
  });
});
