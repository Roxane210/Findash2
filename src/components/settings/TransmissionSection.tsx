import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileDown,
  FileKey2,
  HeartHandshake,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { NativeDialog } from '../ui/NativeDialog';
import { SkeletonBlock } from '../ui/Skeleton';
import { apiFetch } from '../../services/appAuth';
import { usePrivacy } from '../../context/PrivacyContext';

type VaultStatusCode =
  | 'key_missing'
  | 'key_invalid'
  | 'locked_unreadable'
  | 'empty'
  | 'ready';

type ExternalCategory = 'bank' | 'savings' | 'loan' | 'advisor' | 'other';

interface TransmissionFamilyHeader {
  spouseName?: string;
  matrimonialRegime?: string;
  introNote?: string;
  notaryContact?: string;
}

interface TransmissionFiscalNotice {
  bodyText: string;
  newsNote?: string;
  lastVerifiedAt?: string;
  officialLinks: string[];
}

interface TransmissionAccountEntry {
  institution: string;
  accountNumber: string;
  holder: string;
  fiscalOpeningDate?: string;
  beneficiaryClause?: string;
  contactInfo?: string;
  portalUrl?: string;
  notes?: string;
}

interface TransmissionExternalEntry {
  id: string;
  category: ExternalCategory;
  label: string;
  institution: string;
  accountNumber?: string;
  holder?: string;
  contactInfo?: string;
  portalUrl?: string;
  notes?: string;
}

interface TransmissionVaultData {
  schemaVersion: 1;
  updatedAt: string;
  familyHeader: TransmissionFamilyHeader;
  fiscalNotice: TransmissionFiscalNotice;
  accounts: Record<string, TransmissionAccountEntry>;
  externalEntries: TransmissionExternalEntry[];
}

interface VaultStatusResponse {
  status: VaultStatusCode;
  httpStatus: number;
  hasVaultFile: boolean;
  updatedAt?: string;
  lastVerifiedAt?: string;
  fiscalReviewNeeded: boolean;
  ledgerAccountCount: number;
  externalEntryCount: number;
  error?: string;
}

interface LedgerAccountSummaryItem {
  id: string;
  name: string;
  type: 'STOCK_PORTFOLIO' | 'SAVINGS' | 'LIFE_INSURANCE' | 'CRYPTO' | 'CROWDFUNDING' | 'OTHER';
  scope: 'household' | 'family_children';
  status: 'active' | 'closed';
  currency: string;
}

interface ImportPreviewData {
  ledgerAccountCount: number;
  externalEntryCount: number;
  updatedAt: string;
}

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const FISCAL_STALE_DAYS = 183;

const EXTERNAL_CATEGORY_OPTIONS: ReadonlyArray<{ id: ExternalCategory; label: string }> = [
  { id: 'bank', label: 'Banque courante' },
  { id: 'savings', label: 'Épargne réglementée' },
  { id: 'loan', label: 'Crédit' },
  { id: 'advisor', label: 'Contact clé / Notaire' },
  { id: 'other', label: 'Autre' },
];

const SENSITIVE_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'mdp', regex: /(?:^|[^\p{L}\p{N}_])mdp(?=$|[^\p{L}\p{N}_])/iu },
  {
    label: 'mot de passe',
    regex: /(?:^|[^\p{L}\p{N}_])mots?\s+de\s+passe(?=$|[^\p{L}\p{N}_])/iu,
  },
  { label: 'password', regex: /(?:^|[^\p{L}\p{N}_])password(?=$|[^\p{L}\p{N}_])/iu },
  { label: 'passwd', regex: /(?:^|[^\p{L}\p{N}_])passwd(?=$|[^\p{L}\p{N}_])/iu },
  { label: 'pin', regex: /(?:^|[^\p{L}\p{N}_])pin(?=$|[^\p{L}\p{N}_])/iu },
  { label: '2fa', regex: /(?:^|[^\p{L}\p{N}_])2fa(?=$|[^\p{L}\p{N}_])/iu },
  { label: 'otp', regex: /(?:^|[^\p{L}\p{N}_])otp(?=$|[^\p{L}\p{N}_])/iu },
  { label: 'seed', regex: /(?:^|[^\p{L}\p{N}_])seed(?=$|[^\p{L}\p{N}_])/iu },
  {
    label: 'phrase de récupération',
    regex: /(?:^|[^\p{L}\p{N}_])phrase\s+de\s+r[eé]cup[eé]ration(?=$|[^\p{L}\p{N}_])/iu,
  },
  {
    label: 'clé privée',
    regex: /(?:^|[^\p{L}\p{N}_])cl[eé]\s+priv[eé]e(?=$|[^\p{L}\p{N}_])/iu,
  },
  {
    label: 'private key',
    regex: /(?:^|[^\p{L}\p{N}_])private\s+key(?=$|[^\p{L}\p{N}_])/iu,
  },
];

function collectSensitiveWarnings(vault: TransmissionVaultData | null): string[] {
  if (!vault) return [];
  const texts: string[] = [
    vault.familyHeader.spouseName ?? '',
    vault.familyHeader.matrimonialRegime ?? '',
    vault.familyHeader.introNote ?? '',
    vault.familyHeader.notaryContact ?? '',
    vault.fiscalNotice.newsNote ?? '',
  ];
  for (const acc of Object.values(vault.accounts)) {
    texts.push(
      acc.institution ?? '',
      acc.accountNumber ?? '',
      acc.holder ?? '',
      acc.beneficiaryClause ?? '',
      acc.contactInfo ?? '',
      acc.portalUrl ?? '',
      acc.notes ?? ''
    );
  }
  for (const ext of vault.externalEntries) {
    texts.push(
      ext.label ?? '',
      ext.institution ?? '',
      ext.accountNumber ?? '',
      ext.holder ?? '',
      ext.contactInfo ?? '',
      ext.portalUrl ?? '',
      ext.notes ?? ''
    );
  }
  const combined = texts.join('\n');
  const hits: string[] = [];
  for (const p of SENSITIVE_PATTERNS) {
    if (p.regex.test(combined)) {
      hits.push(p.label);
    }
  }
  return hits;
}

function isFiscalDateStale(lastVerifiedAt?: string): boolean {
  if (!lastVerifiedAt || !/^\d{4}-\d{2}-\d{2}$/.test(lastVerifiedAt)) return true;
  const ms = Date.parse(`${lastVerifiedAt}T00:00:00Z`);
  if (Number.isNaN(ms)) return true;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return (todayUtc - ms) / 86_400_000 > FISCAL_STALE_DAYS;
}

function formatIsoDateFr(isoDate?: string): string {
  if (!isoDate) return 'Non renseignée';
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

function maskDisplayText(raw: string | undefined, maskActive: boolean): string {
  if (!raw) return '';
  return maskActive ? '••••' : raw;
}

const EMPTY_ACCOUNT_ENTRY: TransmissionAccountEntry = {
  institution: '',
  accountNumber: '',
  holder: '',
  fiscalOpeningDate: '',
  beneficiaryClause: '',
  contactInfo: '',
  portalUrl: '',
  notes: '',
};

export const TransmissionSection: React.FC = () => {
  const { isPrivate } = usePrivacy();
  const baseId = useId();
  const importInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [statusInfo, setStatusInfo] = useState<VaultStatusResponse | null>(null);
  const [vault, setVault] = useState<TransmissionVaultData | null>(null);
  const [ledgerAccounts, setLedgerAccounts] = useState<LedgerAccountSummaryItem[]>([]);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [revealInPrivacyMode, setRevealInPrivacyMode] = useState(false);
  const [newOfficialLink, setNewOfficialLink] = useState('');

  // Import chiffré en 2 temps (mémoire uniquement)
  const [pendingImportBuffer, setPendingImportBuffer] = useState<ArrayBuffer | null>(null);
  const [pendingImportFilename, setPendingImportFilename] = useState<string>('');
  const [importPreview, setImportPreview] = useState<ImportPreviewData | null>(null);
  const [importing, setImporting] = useState(false);

  // Modale PDF (<dialog> natif)
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [pdfMaskNumbers, setPdfMaskNumbers] = useState(true);
  const [pdfConfirmUnmasked, setPdfConfirmUnmasked] = useState(false);
  const [pdfSections, setPdfSections] = useState({
    familyHeader: true,
    householdAndAccounts: true,
    crowdfunding: true,
    childrenPea: true,
    externalAndClosed: true,
    fiscalNotice: true,
  });
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const [stRes, ledgerRes] = await Promise.all([
        apiFetch('/api/transmission/status', { cache: 'no-store' }),
        apiFetch('/api/ledger/summary', { cache: 'no-store' }).catch(() => null),
      ]);

      if (ledgerRes && ledgerRes.ok) {
        const ledgerJson = (await ledgerRes.json()) as {
          success?: boolean;
          ledger?: { accounts?: LedgerAccountSummaryItem[] };
        };
        if (ledgerJson.success && Array.isArray(ledgerJson.ledger?.accounts)) {
          setLedgerAccounts(ledgerJson.ledger.accounts);
        }
      }

      const stJson = (await stRes.json()) as VaultStatusResponse;
      setStatusInfo(stJson);

      if (stJson.status === 'empty' || stJson.status === 'ready') {
        const vRes = await apiFetch('/api/transmission/vault', { cache: 'no-store' });
        if (vRes.ok) {
          const vJson = (await vRes.json()) as {
            success?: boolean;
            vault?: TransmissionVaultData;
          };
          if (vJson.success && vJson.vault) {
            setVault(vJson.vault);
          }
        }
      } else {
        setVault(null);
      }
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Impossible de contacter le service de transmission.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const maskFieldsActive = isPrivate && !revealInPrivacyMode;
  const sensitiveHits = useMemo(() => collectSensitiveWarnings(vault), [vault]);
  const fiscalStale = useMemo(
    () => isFiscalDateStale(vault?.fiscalNotice.lastVerifiedAt),
    [vault?.fiscalNotice.lastVerifiedAt]
  );

  const { householdActiveAccounts, childrenActiveAccounts, closedOrUnlinkedIds } = useMemo(() => {
    const activeIds = new Set<string>();
    const household: LedgerAccountSummaryItem[] = [];
    const children: LedgerAccountSummaryItem[] = [];

    for (const acc of ledgerAccounts) {
      if (acc.status !== 'active') continue;
      activeIds.add(acc.id);
      if (acc.scope === 'family_children') children.push(acc);
      else household.push(acc);
    }

    const unlinked: string[] = [];
    if (vault) {
      for (const accId of Object.keys(vault.accounts)) {
        if (!activeIds.has(accId)) {
          unlinked.push(accId);
        }
      }
    }

    return {
      householdActiveAccounts: household,
      childrenActiveAccounts: children,
      closedOrUnlinkedIds: unlinked,
    };
  }, [ledgerAccounts, vault]);

  const updateFamilyHeader = (patch: Partial<TransmissionFamilyHeader>) => {
    setVault((prev) =>
      prev ? { ...prev, familyHeader: { ...prev.familyHeader, ...patch } } : prev
    );
  };

  const updateFiscalNotice = (patch: Partial<TransmissionFiscalNotice>) => {
    setVault((prev) =>
      prev ? { ...prev, fiscalNotice: { ...prev.fiscalNotice, ...patch } } : prev
    );
  };

  const updateLedgerAccountField = (
    accountId: string,
    patch: Partial<TransmissionAccountEntry>
  ) => {
    setVault((prev) => {
      if (!prev) return prev;
      const current = prev.accounts[accountId] ?? { ...EMPTY_ACCOUNT_ENTRY };
      return {
        ...prev,
        accounts: {
          ...prev.accounts,
          [accountId]: { ...current, ...patch },
        },
      };
    });
  };

  const deleteUnlinkedAccountEntry = (accountId: string) => {
    setVault((prev) => {
      if (!prev) return prev;
      const nextAccounts = { ...prev.accounts };
      delete nextAccounts[accountId];
      return { ...prev, accounts: nextAccounts };
    });
  };

  const addExternalEntry = () => {
    const newId = `ext_${Date.now().toString(36)}`;
    setVault((prev) =>
      prev
        ? {
            ...prev,
            externalEntries: [
              ...prev.externalEntries,
              {
                id: newId,
                category: 'bank',
                label: 'Nouvelle fiche',
                institution: '',
                accountNumber: '',
                holder: '',
                contactInfo: '',
                portalUrl: '',
                notes: '',
              },
            ],
          }
        : prev
    );
  };

  const updateExternalEntry = (id: string, patch: Partial<TransmissionExternalEntry>) => {
    setVault((prev) =>
      prev
        ? {
            ...prev,
            externalEntries: prev.externalEntries.map((e) =>
              e.id === id ? { ...e, ...patch } : e
            ),
          }
        : prev
    );
  };

  const removeExternalEntry = (id: string) => {
    setVault((prev) =>
      prev
        ? {
            ...prev,
            externalEntries: prev.externalEntries.filter((e) => e.id !== id),
          }
        : prev
    );
  };

  const handleSaveVault = async () => {
    if (!vault) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/transmission/vault', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-FinDash-Request': '1',
        },
        body: JSON.stringify(vault),
      });
      const json = (await res.json()) as {
        success?: boolean;
        vault?: TransmissionVaultData;
        error?: string;
      };
      if (!res.ok || !json.success || !json.vault) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setVault(json.vault);
      setStatusInfo((prev) =>
        prev
          ? {
              ...prev,
              status: 'ready',
              httpStatus: 200,
              hasVaultFile: true,
              updatedAt: json.vault!.updatedAt,
            }
          : prev
      );
      setFeedback({
        ok: true,
        message: 'Coffre chiffré AES-256-GCM enregistré localement (permissions 0o600).',
      });
      window.dispatchEvent(new CustomEvent('findash:transmission-updated'));
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du coffre.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExportRawVault = async () => {
    setFeedback(null);
    try {
      const res = await apiFetch('/api/transmission/export-vault', { cache: 'no-store' });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `transmission-vault-${today}.enc.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({
        ok: true,
        message: 'Sauvegarde chiffrée (.enc.json) téléchargée.',
      });
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : "Erreur lors de l'export brut du coffre.",
      });
    }
  };

  const handleSelectImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setImportPreview(null);
    setPendingImportBuffer(null);

    if (file.size > MAX_IMPORT_BYTES) {
      setFeedback({
        ok: false,
        message: 'Le fichier sélectionné dépasse la limite maximale de 2 Mo.',
      });
      return;
    }

    setImporting(true);
    try {
      const buf = await file.arrayBuffer();
      const res = await apiFetch('/api/transmission/import-vault?mode=preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-FinDash-Request': '1',
        },
        body: buf,
      });
      const json = (await res.json()) as {
        success?: boolean;
        preview?: ImportPreviewData;
        error?: string;
      };
      if (!res.ok || !json.success || !json.preview) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setPendingImportBuffer(buf);
      setPendingImportFilename(file.name);
      setImportPreview(json.preview);
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : "Impossible d'analyser cette sauvegarde.",
      });
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImportBuffer) return;
    setImporting(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/transmission/import-vault?mode=confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-FinDash-Request': '1',
        },
        body: pendingImportBuffer,
      });
      const json = (await res.json()) as {
        success?: boolean;
        previousBackupCreated?: boolean;
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setPendingImportBuffer(null);
      setImportPreview(null);
      setPendingImportFilename('');
      await loadAll();
      window.dispatchEvent(new CustomEvent('findash:transmission-updated'));
      setFeedback({
        ok: true,
        message: json.previousBackupCreated
          ? 'Coffre restauré avec succès (l’ancien fichier a été archivé en .prev.enc.json).'
          : 'Coffre restauré avec succès.',
      });
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur lors de la restauration du coffre.',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!pdfMaskNumbers && !pdfConfirmUnmasked) {
      setPdfError("Veuillez confirmer l'export en version complète avant de continuer.");
      return;
    }
    setGeneratingPdf(true);
    setPdfError(null);
    try {
      const res = await apiFetch('/api/transmission/pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-FinDash-Request': '1',
        },
        body: JSON.stringify({
          maskAccountNumbers: pdfMaskNumbers,
          confirmUnmasked: !pdfMaskNumbers ? pdfConfirmUnmasked : false,
          sections: pdfSections,
        }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `FinDash_Livret_Transmission_${today}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setIsPdfModalOpen(false);
      setFeedback({
        ok: true,
        message: 'Livret PDF « Conjoint & Transmission » généré en mémoire et téléchargé.',
      });
    } catch (err: unknown) {
      setPdfError(
        err instanceof Error ? err.message : 'Erreur lors de la génération du Livret PDF.'
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  if (loading && !statusInfo) {
    return (
      <div className="space-y-4">
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <SkeletonBlock className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  const renderAccountCard = (acc: LedgerAccountSummaryItem) => {
    const entry = vault?.accounts[acc.id] ?? EMPTY_ACCOUNT_ENTRY;
    const isLifeInsurance = acc.type === 'LIFE_INSURANCE';
    const accBase = `${baseId}-acc-${acc.id}`;

    return (
      <div
        key={acc.id}
        className="p-4 rounded-xl bg-zinc-950/70 border border-white/10 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-sm text-zinc-100">{acc.name}</div>
          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-zinc-800 text-zinc-300 border border-white/10">
            {acc.type}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="space-y-1">
            <label htmlFor={`${accBase}-inst`} className="block font-medium text-zinc-300">
              Établissement / Banque / Assureur
            </label>
            <input
              id={`${accBase}-inst`}
              type="text"
              value={entry.institution}
              onChange={(e) =>
                updateLedgerAccountField(acc.id, { institution: e.target.value })
              }
              placeholder="Ex. Boursorama, Linxea..."
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 placeholder-zinc-500"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${accBase}-num`} className="block font-medium text-zinc-300">
              N° de compte / contrat / référence
            </label>
            <input
              id={`${accBase}-num`}
              type="text"
              readOnly={maskFieldsActive}
              value={maskFieldsActive ? maskDisplayText(entry.accountNumber, true) : entry.accountNumber}
              onChange={(e) =>
                updateLedgerAccountField(acc.id, { accountNumber: e.target.value })
              }
              placeholder="Ex. FR76 ... ou N° contrat"
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 font-mono placeholder-zinc-500"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${accBase}-holder`} className="block font-medium text-zinc-300">
              Titulaire(s)
            </label>
            <input
              id={`${accBase}-holder`}
              type="text"
              readOnly={maskFieldsActive}
              value={maskFieldsActive ? maskDisplayText(entry.holder, true) : entry.holder}
              onChange={(e) => updateLedgerAccountField(acc.id, { holder: e.target.value })}
              placeholder="Titulaire du compte"
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 placeholder-zinc-500"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${accBase}-fiscal`} className="block font-medium text-zinc-300">
              Date d&apos;ouverture fiscale (optionnelle)
            </label>
            <input
              id={`${accBase}-fiscal`}
              type="date"
              value={entry.fiscalOpeningDate ?? ''}
              onChange={(e) =>
                updateLedgerAccountField(acc.id, { fiscalOpeningDate: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 font-mono"
            />
          </div>

          <div className={`space-y-1 ${isLifeInsurance ? 'md:col-span-2' : ''}`}>
            <label htmlFor={`${accBase}-benef`} className="block font-medium text-zinc-300">
              {isLifeInsurance
                ? 'Clause bénéficiaire (recommandée pour Assurance Vie)'
                : 'Clause bénéficiaire (optionnelle)'}
            </label>
            <input
              id={`${accBase}-benef`}
              type="text"
              readOnly={maskFieldsActive}
              value={
                maskFieldsActive
                  ? maskDisplayText(entry.beneficiaryClause, true)
                  : entry.beneficiaryClause ?? ''
              }
              onChange={(e) =>
                updateLedgerAccountField(acc.id, { beneficiaryClause: e.target.value })
              }
              placeholder="Ex. Mon conjoint, à défaut mes enfants..."
              className={`w-full px-3 py-2 rounded-lg bg-zinc-900 border text-zinc-100 placeholder-zinc-500 ${
                isLifeInsurance ? 'border-emerald-500/40' : 'border-white/10'
              }`}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${accBase}-contact`} className="block font-medium text-zinc-300">
              Contact / Conseiller
            </label>
            <input
              id={`${accBase}-contact`}
              type="text"
              readOnly={maskFieldsActive}
              value={
                maskFieldsActive ? maskDisplayText(entry.contactInfo, true) : entry.contactInfo ?? ''
              }
              onChange={(e) =>
                updateLedgerAccountField(acc.id, { contactInfo: e.target.value })
              }
              placeholder="Nom, téléphone ou email agence"
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 placeholder-zinc-500"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${accBase}-url`} className="block font-medium text-zinc-300">
              URL espace client (http:// ou https://)
            </label>
            <input
              id={`${accBase}-url`}
              type="url"
              value={entry.portalUrl ?? ''}
              onChange={(e) => updateLedgerAccountField(acc.id, { portalUrl: e.target.value })}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 font-mono placeholder-zinc-500"
            />
          </div>

          <div className="space-y-1 md:col-span-2">
            <label htmlFor={`${accBase}-notes`} className="block font-medium text-zinc-300">
              Notes de transmission
            </label>
            <textarea
              id={`${accBase}-notes`}
              rows={2}
              readOnly={maskFieldsActive}
              value={maskFieldsActive ? maskDisplayText(entry.notes, true) : entry.notes ?? ''}
              onChange={(e) => updateLedgerAccountField(acc.id, { notes: e.target.value })}
              placeholder="Où trouver les relevés papier, procédure de contact..."
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 placeholder-zinc-500"
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Avertissement permanent anti-mot de passe & sauvegarde clé hors NAS */}
      <div
        role="note"
        className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3 text-xs text-zinc-200"
      >
        <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <div className="font-semibold text-amber-400">
            Règle stricte de sécurité &amp; sauvegarde de clé
          </div>
          <p className="leading-relaxed text-zinc-300">
            Ne saisissez <strong>jamais</strong> de mot de passe, code PIN, code 2FA ou clé privée ici.
            Conservez également une copie de votre clé <code className="font-mono">DATA_ENCRYPTION_KEY</code>{' '}
            <strong>hors du NAS</strong> (gestionnaire de mots de passe ou coffre papier) : sans elle,
            toute sauvegarde chiffrée devient illisible. Ce coffre reste strictement local et n&apos;est
            jamais synchronisé vers Google Sheets ni exposé au connecteur MCP.
          </p>
        </div>
      </div>

      {/* Mode Discret notice + bouton révélation temporaire */}
      {isPrivate && (
        <div className="p-3.5 rounded-xl bg-zinc-900/60 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="flex items-center gap-2 text-amber-400 font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Mode Discret actif : les champs sensibles (numéros, contacts, bénéficiaires, notes) sont masqués à l&apos;écran.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setRevealInPrivacyMode((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 font-semibold cursor-pointer"
          >
            {revealInPrivacyMode ? (
              <>
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Re-masquer les champs</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Révéler temporairement pour éditer</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Feedback global */}
      {feedback && (
        <div
          role={feedback.ok ? 'status' : 'alert'}
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            feedback.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Fermer la notification"
            className="p-1 rounded hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Détection non bloquante de mots-clés sensibles */}
      {sensitiveHits.length > 0 && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-400 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <strong>Motif sensible détecté ({sensitiveHits.join(', ')}) :</strong> vérifiez que
            vous n&apos;avez saisi aucun identifiant de connexion, code PIN, 2FA ou phrase de récupération.
          </div>
        </div>
      )}

      {/* États key_missing / key_invalid */}
      {(statusInfo?.status === 'key_missing' || statusInfo?.status === 'key_invalid') && (
        <Card className="bg-zinc-900/60 border-white/10">
          <CardHeader>
            <CardTitle className="text-base font-semibold flex items-center gap-2 text-zinc-100">
              <FileKey2 className="w-4 h-4 text-amber-400" aria-hidden="true" />
              <span>
                {statusInfo.status === 'key_missing'
                  ? 'Clé de chiffrement DATA_ENCRYPTION_KEY absente (HTTP 503)'
                  : 'Clé de chiffrement DATA_ENCRYPTION_KEY invalide (HTTP 503)'}
              </span>
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Aucune donnée de transmission n&apos;est stockée tant que la clé maître AES-256-GCM n&apos;est pas configurée correctement côté serveur.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-zinc-300">
            <p>
              Définissez <code className="font-mono text-zinc-100">DATA_ENCRYPTION_KEY</code> dans votre
              fichier <code className="font-mono text-zinc-100">.env</code> ou votre pile Docker avec{' '}
              <strong>64 caractères hexadécimaux</strong> (32 octets, générable via{' '}
              <code className="font-mono text-emerald-400">openssl rand -hex 32</code>) ou une clé{' '}
              <code className="font-mono text-zinc-100">base64/base64url</code> d&apos;au moins{' '}
              <strong>32 octets décodés</strong> (format v4.8.2 compatible), puis redémarrez le conteneur.
            </p>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-100 border border-zinc-800 font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Actualiser l&apos;état</span>
            </button>
          </CardContent>
        </Card>
      )}

      {/* État locked_unreadable (423) */}
      {statusInfo?.status === 'locked_unreadable' && (
        <Card className="bg-zinc-900/60 border-rose-500/30">
          <CardHeader>
            <CardTitle className="text-base font-semibold flex items-center gap-2 text-rose-400">
              <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Coffre chiffré verrouillé / indéchiffrable (HTTP 423)</span>
            </CardTitle>
            <CardDescription className="text-xs text-zinc-300">
              Un fichier <code className="font-mono">data/transmission-vault.enc.json</code> existe
              sur le disque mais ne peut pas être déchiffré avec la clé{' '}
              <code className="font-mono">DATA_ENCRYPTION_KEY</code> active. Par sécurité, toute
              sauvegarde normale est bloquée pour empêcher l&apos;écrasement de vos données.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleExportRawVault()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-100 border border-zinc-800 font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Télécharger le fichier chiffré brut (.enc.json)</span>
              </button>

              <button
                type="button"
                disabled={importing}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Restaurer depuis une sauvegarde chiffrée</span>
              </button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Input fichier caché (partagé entre état 423 et état ready) */}
      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleSelectImportFile(e)}
      />

      {/* Panneau de confirmation d'import en 2 temps */}
      {importPreview && (
        <div
          role="region"
          aria-label="Aperçu de restauration du coffre"
          className="p-4 rounded-xl bg-zinc-900/60 border border-emerald-500/40 space-y-3 text-xs"
        >
          <div className="font-semibold text-emerald-400">
            Aperçu de la sauvegarde chiffrée ({pendingImportFilename})
          </div>
          <div className="flex flex-wrap gap-4 text-zinc-200 font-mono">
            <span>Fiches comptes : {importPreview.ledgerAccountCount}</span>
            <span>Entrées hors-FinDash : {importPreview.externalEntryCount}</span>
            <span>Date : {importPreview.updatedAt}</span>
          </div>
          <p className="text-zinc-400">
            La confirmation archivera automatiquement le coffre actuel dans{' '}
            <code className="font-mono">data/transmission-vault.prev.enc.json</code> avant remplacement.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleConfirmImport()}
              className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold cursor-pointer"
            >
              {importing ? 'Restauration...' : 'Confirmer et restaurer le coffre'}
            </button>
            <button
              type="button"
              onClick={() => {
                setImportPreview(null);
                setPendingImportBuffer(null);
              }}
              className="px-3.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 cursor-pointer"
            >
              Annuler
            </button>
          </div>
        </div>
      )}

      {/* Éditeur complet (états empty / ready) */}
      {vault && (statusInfo?.status === 'empty' || statusInfo?.status === 'ready') && (
        <div className="space-y-6">
          {/* Barre d'actions supérieure */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-zinc-900/60 border border-white/10">
            <div>
              <h2 className="text-base font-semibold text-zinc-100 flex items-center gap-2">
                <HeartHandshake className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>Transmission &amp; Fiches d&apos;identité des comptes</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Coffre local chiffré AES-256-GCM · Dernière mise à jour :{' '}
                <span className="font-mono">
                  {statusInfo.status === 'empty' ? 'Non encore enregistré' : vault.updatedAt}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveVault()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{saving ? 'Chiffrement...' : 'Enregistrer le coffre'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPdfError(null);
                  setIsPdfModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-zinc-100 border border-white/10 text-xs font-semibold cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Générer le Livret PDF</span>
              </button>
            </div>
          </div>

          {/* 1. En-tête familial */}
          <Card className="bg-zinc-900/60 border-white/10">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-zinc-100">
                1. En-tête familial &amp; Notaire
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label htmlFor={`${baseId}-spouse`} className="block font-medium text-zinc-300">
                  Prénom / Nom du conjoint (destinataire)
                </label>
                <input
                  id={`${baseId}-spouse`}
                  type="text"
                  readOnly={maskFieldsActive}
                  value={
                    maskFieldsActive
                      ? maskDisplayText(vault.familyHeader.spouseName, true)
                      : vault.familyHeader.spouseName ?? ''
                  }
                  onChange={(e) => updateFamilyHeader({ spouseName: e.target.value })}
                  placeholder="Prénom ou nom du destinataire"
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950/70 border border-white/10 text-zinc-100"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={`${baseId}-regime`} className="block font-medium text-zinc-300">
                  Régime matrimonial (optionnel)
                </label>
                <input
                  id={`${baseId}-regime`}
                  type="text"
                  value={vault.familyHeader.matrimonialRegime ?? ''}
                  onChange={(e) => updateFamilyHeader({ matrimonialRegime: e.target.value })}
                  placeholder="Ex. Communauté réduite aux acquêts..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950/70 border border-white/10 text-zinc-100"
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <label htmlFor={`${baseId}-notary`} className="block font-medium text-zinc-300">
                  Nom et téléphone du notaire principal
                </label>
                <input
                  id={`${baseId}-notary`}
                  type="text"
                  readOnly={maskFieldsActive}
                  value={
                    maskFieldsActive
                      ? maskDisplayText(vault.familyHeader.notaryContact, true)
                      : vault.familyHeader.notaryContact ?? ''
                  }
                  onChange={(e) => updateFamilyHeader({ notaryContact: e.target.value })}
                  placeholder="Maître ..., étude, téléphone"
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950/70 border border-white/10 text-zinc-100"
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <label htmlFor={`${baseId}-intro`} className="block font-medium text-zinc-300">
                  Message d&apos;introduction personnel
                </label>
                <textarea
                  id={`${baseId}-intro`}
                  rows={2}
                  readOnly={maskFieldsActive}
                  value={
                    maskFieldsActive
                      ? maskDisplayText(vault.familyHeader.introNote, true)
                      : vault.familyHeader.introNote ?? ''
                  }
                  onChange={(e) => updateFamilyHeader({ introNote: e.target.value })}
                  placeholder="Où se trouvent les dossiers physiques, réflexes utiles..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950/70 border border-white/10 text-zinc-100"
                />
              </div>
            </CardContent>
          </Card>

          {/* 2. Repères fiscaux éditables + alerte 6 mois */}
          <Card className="bg-zinc-900/60 border-white/10">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold text-zinc-100">
                  2. Repères fiscaux éditables (CGI 796-0 bis, 990 I, 757 B)
                </CardTitle>
                {fiscalStale && (
                  <span
                    role="status"
                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30"
                  >
                    Repères fiscaux vérifiés le {formatIsoDateFr(vault.fiscalNotice.lastVerifiedAt)} — à contrôler sur service-public.fr
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <label htmlFor={`${baseId}-verified`} className="block font-medium text-zinc-300">
                    Date de dernière vérification
                  </label>
                  <input
                    id={`${baseId}-verified`}
                    type="date"
                    value={vault.fiscalNotice.lastVerifiedAt ?? ''}
                    onChange={(e) => updateFiscalNotice({ lastVerifiedAt: e.target.value })}
                    className="px-3 py-2 rounded-lg bg-zinc-950/70 border border-white/10 text-zinc-100 font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateFiscalNotice({ lastVerifiedAt: new Date().toISOString().slice(0, 10) })
                  }
                  className="px-3 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 font-semibold cursor-pointer"
                >
                  Marquer vérifié aujourd&apos;hui
                </button>
              </div>

              <div className="space-y-1">
                <label htmlFor={`${baseId}-fiscal-body`} className="block font-medium text-zinc-300">
                  Texte des repères fiscaux (modifiable)
                </label>
                <textarea
                  id={`${baseId}-fiscal-body`}
                  rows={8}
                  value={vault.fiscalNotice.bodyText}
                  onChange={(e) => updateFiscalNotice({ bodyText: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950/70 border border-white/10 text-zinc-100 leading-relaxed"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={`${baseId}-news-note`} className="block font-medium text-zinc-300">
                  Note d&apos;actualité / conseil du notaire
                </label>
                <input
                  id={`${baseId}-news-note`}
                  type="text"
                  value={vault.fiscalNotice.newsNote ?? ''}
                  onChange={(e) => updateFiscalNotice({ newsNote: e.target.value })}
                  placeholder="Précisions particulières de votre notaire ou assureur..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950/70 border border-white/10 text-zinc-100"
                />
              </div>

              <div className="space-y-2">
                <div className="font-medium text-zinc-300">Liens officiels (https:// uniquement)</div>
                <div className="flex flex-wrap gap-2">
                  {vault.fiscalNotice.officialLinks.map((url, idx) => (
                    <span
                      key={`${url}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-950/70 border border-white/10 text-zinc-200 font-mono text-[11px]"
                    >
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        <span>{url}</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        aria-label={`Supprimer le lien ${url}`}
                        onClick={() =>
                          updateFiscalNotice({
                            officialLinks: vault.fiscalNotice.officialLinks.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                        className="text-zinc-400 hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    aria-label="Ajouter un lien officiel HTTPS"
                    type="url"
                    value={newOfficialLink}
                    onChange={(e) => setNewOfficialLink(e.target.value)}
                    placeholder="https://www.service-public.fr/..."
                    className="flex-1 px-3 py-1.5 rounded-lg bg-zinc-950/70 border border-white/10 text-zinc-100 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = newOfficialLink.trim();
                      if (!trimmed.startsWith('https://')) {
                        setFeedback({
                          ok: false,
                          message: 'Les liens officiels doivent commencer par https://.',
                        });
                        return;
                      }
                      updateFiscalNotice({
                        officialLinks: [...vault.fiscalNotice.officialLinks, trimmed],
                      });
                      setNewOfficialLink('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 font-semibold cursor-pointer"
                  >
                    Ajouter
                  </button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 3. Bloc A — Enveloppes suivies dans FinDash */}
          <Card className="bg-zinc-900/60 border-white/10">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-zinc-100">
                3. Enveloppes suivies dans FinDash ({householdActiveAccounts.length} Foyer ·{' '}
                {childrenActiveAccounts.length} Enfants)
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Coordonnées pratiques associées à vos comptes du ledger local.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {householdActiveAccounts.length === 0 ? (
                <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/10 text-xs text-zinc-400">
                  Aucun compte actif détecté dans le ledger local.
                </div>
              ) : (
                <div className="space-y-3">{householdActiveAccounts.map(renderAccountCard)}</div>
              )}

              {childrenActiveAccounts.length > 0 && (
                <div className="space-y-3 pt-3 border-t border-white/10">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-400">
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>PEA Enfants (section séparée hors Total Foyer)</span>
                  </div>
                  <div className="space-y-3">{childrenActiveAccounts.map(renderAccountCard)}</div>
                </div>
              )}

              {closedOrUnlinkedIds.length > 0 && (
                <div className="space-y-3 pt-3 border-t border-white/10">
                  <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Comptes clôturés / fiches non rattachées conservées ({closedOrUnlinkedIds.length})
                  </div>
                  {closedOrUnlinkedIds.map((accId) => {
                    const entry = vault.accounts[accId];
                    return (
                      <div
                        key={accId}
                        className="p-4 rounded-xl bg-zinc-950/70 border border-white/10 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-zinc-200">{accId}</span>
                          <button
                            type="button"
                            onClick={() => deleteUnlinkedAccountEntry(accId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-400 border border-rose-500/30 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                            <span>Supprimer la fiche</span>
                          </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          <input
                            aria-label={`Établissement ${accId}`}
                            type="text"
                            value={entry.institution}
                            onChange={(e) =>
                              updateLedgerAccountField(accId, { institution: e.target.value })
                            }
                            placeholder="Établissement"
                            className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100"
                          />
                          <input
                            aria-label={`Notes ${accId}`}
                            type="text"
                            readOnly={maskFieldsActive}
                            value={maskFieldsActive ? maskDisplayText(entry.notes, true) : entry.notes ?? ''}
                            onChange={(e) =>
                              updateLedgerAccountField(accId, { notes: e.target.value })
                            }
                            placeholder="Notes"
                            className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 4. Bloc B — Entrées hors-FinDash sans solde */}
          <Card className="bg-zinc-900/60 border-white/10">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-semibold text-zinc-100">
                    4. Entrées « hors-FinDash » informatives (sans solde)
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">
                    Banques courantes, livrets réglementés, crédits ou contacts clés (aucun montant stocké).
                  </CardDescription>
                </div>
                <button
                  type="button"
                  onClick={addExternalEntry}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-100 border border-zinc-800 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Ajouter une fiche</span>
                </button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {vault.externalEntries.length === 0 ? (
                <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/10 text-xs text-zinc-400">
                  Aucune fiche hors-FinDash enregistrée.
                </div>
              ) : (
                vault.externalEntries.map((ext) => {
                  const extBase = `${baseId}-ext-${ext.id}`;
                  return (
                    <div
                      key={ext.id}
                      className="p-4 rounded-xl bg-zinc-950/70 border border-white/10 space-y-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-100">{ext.label || 'Fiche'}</span>
                        <button
                          type="button"
                          onClick={() => removeExternalEntry(ext.id)}
                          aria-label={`Supprimer ${ext.label}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-400 border border-rose-500/30 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          <span>Supprimer</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label htmlFor={`${extBase}-cat`} className="block font-medium text-zinc-300">
                            Catégorie
                          </label>
                          <select
                            id={`${extBase}-cat`}
                            value={ext.category}
                            onChange={(e) =>
                              updateExternalEntry(ext.id, {
                                category: e.target.value as ExternalCategory,
                              })
                            }
                            className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100"
                          >
                            {EXTERNAL_CATEGORY_OPTIONS.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label htmlFor={`${extBase}-lbl`} className="block font-medium text-zinc-300">
                            Libellé
                          </label>
                          <input
                            id={`${extBase}-lbl`}
                            type="text"
                            value={ext.label}
                            onChange={(e) =>
                              updateExternalEntry(ext.id, { label: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor={`${extBase}-inst`} className="block font-medium text-zinc-300">
                            Établissement
                          </label>
                          <input
                            id={`${extBase}-inst`}
                            type="text"
                            value={ext.institution}
                            onChange={(e) =>
                              updateExternalEntry(ext.id, { institution: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor={`${extBase}-num`} className="block font-medium text-zinc-300">
                            N° de compte / référence
                          </label>
                          <input
                            id={`${extBase}-num`}
                            type="text"
                            readOnly={maskFieldsActive}
                            value={
                              maskFieldsActive
                                ? maskDisplayText(ext.accountNumber, true)
                                : ext.accountNumber ?? ''
                            }
                            onChange={(e) =>
                              updateExternalEntry(ext.id, { accountNumber: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 font-mono"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor={`${extBase}-contact`} className="block font-medium text-zinc-300">
                            Contact / Téléphone
                          </label>
                          <input
                            id={`${extBase}-contact`}
                            type="text"
                            readOnly={maskFieldsActive}
                            value={
                              maskFieldsActive
                                ? maskDisplayText(ext.contactInfo, true)
                                : ext.contactInfo ?? ''
                            }
                            onChange={(e) =>
                              updateExternalEntry(ext.id, { contactInfo: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor={`${extBase}-url`} className="block font-medium text-zinc-300">
                            URL espace client
                          </label>
                          <input
                            id={`${extBase}-url`}
                            type="url"
                            value={ext.portalUrl ?? ''}
                            onChange={(e) =>
                              updateExternalEntry(ext.id, { portalUrl: e.target.value })
                            }
                            placeholder="https://..."
                            className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-100 font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* 5. Sauvegarde manuelle chiffrée (Export / Import) */}
          <Card className="bg-zinc-900/60 border-white/10">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-zinc-100">
                5. Sauvegarde &amp; Restauration manuelle du coffre chiffré
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Le fichier exporté est déjà chiffré en AES-256-GCM (2 Mo max à l&apos;import).
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2.5 text-xs">
              <button
                type="button"
                disabled={statusInfo?.status !== 'ready'}
                onClick={() => void handleExportRawVault()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-100 border border-zinc-800 font-semibold cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Exporter le coffre chiffré (.enc.json)</span>
              </button>

              <button
                type="button"
                disabled={importing}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-100 border border-zinc-800 font-semibold cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
                <span>Importer / Restaurer une sauvegarde</span>
              </button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Modale native <dialog> d'export Livret PDF */}
      <NativeDialog
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        ariaLabelledBy="transmission-pdf-modal-title"
        className="w-full max-w-lg"
      >
        <div className="w-full rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl overflow-hidden text-zinc-100">
          <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <FileDown className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2 id="transmission-pdf-modal-title" className="text-sm font-semibold text-zinc-100">
                  Exporter le Livret « Conjoint &amp; Transmission »
                </h2>
                <p className="text-xs text-zinc-400">
                  Généré 100 % en mémoire — aucun PDF conservé sur le NAS
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsPdfModalOpen(false)}
              aria-label="Fermer la fenêtre d'export PDF"
              className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4 text-xs">
            {isPrivate && (
              <div
                role="status"
                className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 font-medium"
              >
                Mode Discret actif à l&apos;écran : attention, le Livret PDF exporté contiendra les{' '}
                <strong>montants réels</strong> afin de rester exploitable par votre conjoint.
              </div>
            )}

            {fiscalStale && (
              <div
                role="status"
                className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400"
              >
                Repères fiscaux vérifiés le {formatIsoDateFr(vault?.fiscalNotice.lastVerifiedAt)} — à
                contrôler sur service-public.fr (ancienneté &gt; 6 mois).
              </div>
            )}

            <fieldset className="space-y-2">
              <legend className="font-semibold text-zinc-300 uppercase tracking-wider text-[11px]">
                Sections à inclure dans le livret
              </legend>
              {(
                [
                  ['familyHeader', 'En-tête familial & premiers réflexes'],
                  ['householdAndAccounts', 'Synthèse Patrimoine Foyer & comptes FinDash'],
                  ['crowdfunding', 'Projets Crowdfunding en cours'],
                  ['childrenPea', 'Section dédiée PEA Enfants (hors total Foyer)'],
                  ['externalAndClosed', 'Comptes clôturés & fiches hors-FinDash (sans solde)'],
                  ['fiscalNotice', 'Repères fiscaux éditables & sources officielles'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2.5 text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pdfSections[key]}
                    onChange={(e) =>
                      setPdfSections((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                    className="rounded border-zinc-700"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>

            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/10 space-y-2.5">
              <label className="flex items-start gap-2.5 text-zinc-100 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={pdfMaskNumbers}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPdfMaskNumbers(checked);
                    if (checked) setPdfConfirmUnmasked(false);
                  }}
                  className="mt-0.5 rounded border-zinc-700"
                />
                <span>
                  Masquer partiellement les numéros de compte/contrat (recommandé :{' '}
                  <code className="font-mono">•••• 4821</code>)
                </span>
              </label>

              {!pdfMaskNumbers && (
                <label className="flex items-start gap-2.5 text-amber-400 cursor-pointer pl-6">
                  <input
                    type="checkbox"
                    checked={pdfConfirmUnmasked}
                    onChange={(e) => setPdfConfirmUnmasked(e.target.checked)}
                    className="mt-0.5 rounded border-amber-500"
                  />
                  <span>
                    Je confirme : <strong>Version complète destinée au coffre-fort papier</strong>.
                  </span>
                </label>
              )}
            </div>

            {pdfError && (
              <div role="alert" className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400">
                {pdfError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setIsPdfModalOpen(false)}
                className="px-3.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={generatingPdf || (!pdfMaskNumbers && !pdfConfirmUnmasked)}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold cursor-pointer disabled:opacity-50"
              >
                <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{generatingPdf ? 'Génération...' : 'Télécharger le Livret PDF'}</span>
              </button>
            </div>
          </div>
        </div>
      </NativeDialog>
    </div>
  );
};

export default TransmissionSection;
