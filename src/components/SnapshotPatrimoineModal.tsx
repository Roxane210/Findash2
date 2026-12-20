import React, { useMemo, useState } from 'react';
import { X, Save, CheckCircle2, AlertTriangle, RefreshCw, Database } from 'lucide-react';
import { appendPatrimoineSnapshot, SnapshotPatrimoineItem } from '../services/googleSheets';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { NativeDialog } from './ui/NativeDialog';

function formatParisTimestamp(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

function isChildAccountName(name: string): boolean {
  const low = String(name || '').trim().toLowerCase();
  return low.includes('cassio') || low.includes('orphee') || low.includes('orphée');
}

interface SnapshotPatrimoineModalProps {
  isOpen: boolean;
  onClose: () => void;
  netWorth: number;
  items: SnapshotPatrimoineItem[];
  onSaved?: () => void;
}

export const SnapshotPatrimoineModal: React.FC<SnapshotPatrimoineModalProps> = ({
  isOpen,
  onClose,
  netWorth,
  items,
  onSaved,
}) => {
  const { isPrivate } = usePrivacy();
  const { overviewTotal, patrimoineSnapshotItems, dataSourceMode } = usePortfolioTotals();
  const [includeTableSnapshot, setIncludeTableSnapshot] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedResult, setSavedResult] = useState<{
    timestamp: string;
    netWorth: number;
    tableRowsAdded: number;
  } | null>(null);

  const canonicalItems = useMemo(() => {
    const source = patrimoineSnapshotItems.length > 0 ? patrimoineSnapshotItems : items;
    return source.filter((it) => it.name.trim() !== '' && !isChildAccountName(it.name));
  }, [items, patrimoineSnapshotItems]);

  const effectiveNetWorth = netWorth > 0 ? netWorth : overviewTotal;
  const previewDate = formatParisTimestamp();

  const handleConfirm = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await appendPatrimoineSnapshot({
        netWorth: effectiveNetWorth,
        includeTableSnapshot,
        items: canonicalItems,
      });
      setSavedResult(result);
      window.dispatchEvent(new CustomEvent('findash:ledger-updated'));
      if (onSaved) onSaved();
    } catch (err: any) {
      setError(err?.message || "Impossible d'écrire dans le fichier Google Sheets.");
    } finally {
      setSaving(false);
    }
  };

  const handleResetAndClose = () => {
    setSavedResult(null);
    setError(null);
    onClose();
  };

  return (
    <NativeDialog
      isOpen={isOpen}
      onClose={handleResetAndClose}
      variant="modal"
      lightDismiss={!saving}
      ariaLabel="Figer un arrêté patrimonial"
      className="w-full max-w-lg"
    >
      <div className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2.5">
            <Database className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-zinc-100">
              Figer un arrêté patrimonial
            </h2>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {savedResult ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-sm">
                  <p className="font-semibold text-emerald-300">
                    Arrêté patrimonial enregistré avec succès
                  </p>
                  <p className="text-zinc-300">
                    Horodatage inscrit :{' '}
                    <span className="font-mono tabular-nums text-white">{savedResult.timestamp}</span>
                  </p>
                  <p className="text-zinc-400 text-xs">
                    1 ligne ajoutée dans <span className="font-mono text-zinc-200">Historique</span>
                    {savedResult.tableRowsAdded > 0 && (
                      <>
                        {' '}
                        · {savedResult.tableRowsAdded} lignes archivées dans{' '}
                        <span className="font-mono text-zinc-200">Historique_Tableau</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-sm transition-colors cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Cette action enregistre une photographie horodatée de votre patrimoine brut
                personnel/foyer dans votre <strong className="text-zinc-200">Ledger local</strong>{' '}
                (et la réplique vers <span className="font-mono">FinDash_Master</span>). Les
                comptes enfants (<span className="font-mono">PEA_Cassio</span> et{' '}
                <span className="font-mono">PEA_Orphee</span>) sont strictement exclus.
              </p>

              <div className="rounded-xl bg-zinc-950 border border-zinc-800/80 divide-y divide-zinc-800/70 text-sm">
                <div className="px-4 py-3 flex items-center justify-between">
                  <span className="text-zinc-400">Date d'enregistrement (Europe/Paris)</span>
                  <span className="font-mono tabular-nums text-zinc-200">{previewDate}</span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between">
                  <span className="text-zinc-400">Patrimoine Net Global (Brut)</span>
                  <span
                    className={`font-mono tabular-nums font-semibold text-base ${
                      isPrivate ? 'text-amber-400' : 'text-emerald-400'
                    }`}
                  >
                    {formatEURGlobal(effectiveNetWorth)}
                  </span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between">
                  <span className="text-zinc-400">Postes canoniques ({dataSourceMode})</span>
                  <span className="font-mono tabular-nums text-zinc-200">{canonicalItems.length} lignes</span>
                </div>
              </div>

              {canonicalItems.length > 0 && (
                <label className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800/80 cursor-pointer hover:border-zinc-700 transition-colors">
                  <input
                    type="checkbox"
                    checked={includeTableSnapshot}
                    onChange={(e) => setIncludeTableSnapshot(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
                  />
                  <div className="text-xs space-y-0.5">
                    <span className="font-medium text-zinc-200 block">
                      Archiver simultanément le détail ligne à ligne dans « Historique_Tableau »
                    </span>
                    <span className="text-zinc-400 block">
                      Enregistre les {canonicalItems.length} lignes foyer canoniques avec un horodatage identique sur « Historique » et « Historique_Tableau » (0,00 € comptes enfants).
                    </span>
                  </div>
                </label>
              )}

              {error && (
                <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  disabled={saving}
                  className="px-4 py-2 rounded-lg border border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800 text-sm font-medium transition-colors cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={saving || effectiveNetWorth <= 0}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-colors cursor-pointer"
                >
                  {saving ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Écriture en cours…</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Confirmer l'enregistrement</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </NativeDialog>
  );
};
