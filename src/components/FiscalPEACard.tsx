import React, { useEffect, useId, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './ui/card';
import {
  ShieldCheck,
  Calendar,
  CheckCircle2,
  Info,
  Clock,
  Sparkles,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';
import { usePrivacy } from '../context/PrivacyContext';
import {
  computeEnvelopeFiscalProfile,
  DEFAULT_ENVELOPE_FISCAL_SPECS,
  EnvelopeFiscalOverridesMap,
  hydrateEnvelopeFiscalOverridesFromCache,
  loadEnvelopeFiscalOverrides,
  saveEnvelopeFiscalOverrides,
} from '../services/financeAnalytics';
import { fetchServerSettings, saveServerSettings } from '../services/settingsClient';

interface FiscalPEACardProps {
  accountType?: 'PEA' | 'PEA_FRANCE' | 'PEA_PME';
  totalInvested?: number;
  currentValuation?: number;
  latentGain?: number;
  customMaxLimit?: number;
}

function formatEUR(val: number): string {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(val);
}

function formatMonthLabelFr(ym: string): string {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})/);
  if (!m) return ym;
  const date = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, 1);
  return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(date);
}

export default function FiscalPEACard({
  accountType = 'PEA',
  totalInvested,
  currentValuation,
  latentGain,
  customMaxLimit,
}: FiscalPEACardProps) {
  const { isPrivate } = usePrivacy();
  const monthInputId = useId();
  const depositsInputId = useId();
  const [overrides, setOverrides] = useState<EnvelopeFiscalOverridesMap>(() => loadEnvelopeFiscalOverrides());
  const [isEditing, setIsEditing] = useState(false);
  const isEditingRef = useRef(isEditing);
  isEditingRef.current = isEditing;

  const spec = DEFAULT_ENVELOPE_FISCAL_SPECS[accountType];
  const currentOv = overrides[accountType] || {};

  const [draftMonth, setDraftMonth] = useState<string>(currentOv.openingMonth || spec.defaultOpeningMonth);
  const [draftDeposits, setDraftDeposits] = useState<string>(
    currentOv.manualDepositsEur !== undefined && currentOv.manualDepositsEur !== null
      ? String(currentOv.manualDepositsEur)
      : ''
  );

  // Hydrate fiscal overrides from server once on mount (silent localStorage fallback if offline/Demo)
  useEffect(() => {
    let cancelled = false;
    fetchServerSettings({ emitEvents: false })
      .then((settings) => {
        if (cancelled) return;
        const currentJson = JSON.stringify(loadEnvelopeFiscalOverrides());
        const incomingJson = JSON.stringify(settings.fiscalOverrides || {});
        if (currentJson !== incomingJson) {
          hydrateEnvelopeFiscalOverridesFromCache(settings.fiscalOverrides);
        }
      })
      .catch(() => {
        // Fallback silencieux sur le cache localStorage en mode Démo ou hors-ligne
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Listen to local cache updates without triggering network requests (prevents event loop)
  useEffect(() => {
    const sync = () => {
      const latest = loadEnvelopeFiscalOverrides();
      setOverrides(latest);
      if (!isEditingRef.current) {
        const ov = latest[accountType] || {};
        setDraftMonth(ov.openingMonth || spec.defaultOpeningMonth);
        setDraftDeposits(
          ov.manualDepositsEur !== undefined && ov.manualDepositsEur !== null
            ? String(ov.manualDepositsEur)
            : ''
        );
      }
    };
    window.addEventListener('findash:fiscal-config-updated', sync);
    return () => window.removeEventListener('findash:fiscal-config-updated', sync);
  }, [accountType, spec.defaultOpeningMonth]);

  const maxDeposit = customMaxLimit ?? spec.legalCeilingEur ?? 150000;
  const autoDeposits =
    accountType === 'PEA'
      ? 150000
      : totalInvested !== undefined && totalInvested > 0
      ? totalInvested
      : accountType === 'PEA_PME'
      ? 6683
      : 0;

  const actualDeposits =
    currentOv.manualDepositsEur !== undefined && currentOv.manualDepositsEur !== null
      ? currentOv.manualDepositsEur
      : autoDeposits;

  const remainingDeposit = Math.max(0, maxDeposit - actualDeposits);
  const depositPct = Math.min(100, Math.max(0, (actualDeposits / maxDeposit) * 100));

  const effectiveValuation = currentValuation ?? actualDeposits;
  const effectiveLatentGain =
    latentGain !== undefined ? latentGain : Math.max(0, effectiveValuation - actualDeposits);

  const fiscalProfile = computeEnvelopeFiscalProfile(
    accountType,
    effectiveValuation,
    effectiveLatentGain,
    overrides
  );

  const isMature = fiscalProfile.isMature5Years;
  const titleLabel =
    accountType === 'PEA'
      ? 'PEA Principal'
      : accountType === 'PEA_FRANCE'
      ? 'PEA France (Conjoint)'
      : 'PEA-PME';

  const handleSaveOverrides = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedDep = draftDeposits.trim() === '' ? null : Math.max(0, Number(draftDeposits));
    const next: EnvelopeFiscalOverridesMap = {
      ...overrides,
      [accountType]: {
        openingMonth: /^\d{4}-\d{2}$/.test(draftMonth) ? draftMonth : spec.defaultOpeningMonth,
        manualDepositsEur: parsedDep !== null && Number.isFinite(parsedDep) ? parsedDep : null,
      },
    };
    setOverrides(next);
    saveEnvelopeFiscalOverrides(next);
    void saveServerSettings({ fiscalOverrides: next }).catch(() => {
      // Fallback silencieux sur localStorage si serveur indisponible
    });
    setIsEditing(false);
  };

  const handleResetOverrides = () => {
    const next: EnvelopeFiscalOverridesMap = { ...overrides };
    delete next[accountType];
    setOverrides(next);
    saveEnvelopeFiscalOverrides(next);
    void saveServerSettings({
      fiscalOverrides: {
        ...next,
        [accountType]: {
          openingMonth: spec.defaultOpeningMonth,
          manualDepositsEur: null,
        },
      },
    }).catch(() => {
      // Fallback silencieux sur localStorage si serveur indisponible
    });
    setDraftMonth(spec.defaultOpeningMonth);
    setDraftDeposits('');
    setIsEditing(false);
  };

  const openingDisplay =
    accountType === 'PEA' && (!currentOv.openingMonth || currentOv.openingMonth === spec.defaultOpeningMonth)
      ? 'Il y a plus de 20 ans (> 2004)'
      : formatMonthLabelFr(fiscalProfile.openingMonth);

  return (
    <Card className="bg-zinc-900/70 border-white/10 overflow-hidden">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <CardTitle className="text-base font-semibold flex items-center gap-2 text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Suivi du Plafond Légal & Fiscalité {titleLabel}</span>
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1.5 ${
                isMature
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
              }`}
            >
              {isMature ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Exonération IR acquise (&gt; 5 ans · PS 17,2 %)</span>
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>PFU 30 % avant 5 ans · Échéance {fiscalProfile.maturityLabelFr}</span>
                </>
              )}
            </span>

            <button
              type="button"
              onClick={() => setIsEditing((v) => !v)}
              className="text-xs px-2.5 py-0.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-white/10 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3 text-emerald-400" />
              <span>Ajuster dates / versements</span>
            </button>
          </div>
        </div>
        <CardDescription className="text-xs text-zinc-400">
          Régime fiscal des plus-values et suivi des versements cumulés autorisés par la loi française.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Inline override form */}
        {isEditing && (
          <form
            onSubmit={handleSaveOverrides}
            className="p-3.5 rounded-xl bg-zinc-950/90 border border-emerald-500/30 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            <div className="space-y-1">
              <label htmlFor={monthInputId} className="block text-[11px] font-medium text-zinc-300">
                Mois d&apos;ouverture fiscale
              </label>
              <input
                id={monthInputId}
                type="month"
                value={draftMonth}
                onChange={(e) => setDraftMonth(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/15 text-xs text-white focus:outline-none focus:border-emerald-400"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={depositsInputId} className="block text-[11px] font-medium text-zinc-300">
                Versements cumulés manuels (€)
              </label>
              <input
                id={depositsInputId}
                type="number"
                min="0"
                step="1"
                placeholder={`Auto (${Math.round(autoDeposits)} €)`}
                value={draftDeposits}
                onChange={(e) => setDraftDeposits(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold transition-colors cursor-pointer"
              >
                Enregistrer
              </button>
              <button
                type="button"
                onClick={handleResetOverrides}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs flex items-center gap-1 transition-colors cursor-pointer"
                title="Revenir aux valeurs calculées"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Défaut</span>
              </button>
            </div>
          </form>
        )}

        {/* Progress bar of legal deposit ceiling */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-300 font-medium">
              Versements effectués{' '}
              {currentOv.manualDepositsEur !== undefined && currentOv.manualDepositsEur !== null && (
                <span className="text-[10px] text-amber-300">(ajusté)</span>
              )}{' '}
              :{' '}
              <span className="font-bold text-white font-mono">
                {isPrivate ? '•••• €' : formatEUR(actualDeposits)}
              </span>
            </span>
            <span className="text-zinc-400 font-medium">
              Plafond légal :{' '}
              <span className="font-bold text-emerald-400 font-mono">
                {isPrivate ? '•••• €' : formatEUR(maxDeposit)}
              </span>
            </span>
          </div>

          <div className="w-full h-3.5 bg-zinc-950 rounded-full overflow-hidden border border-white/10 p-0.5 relative">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                depositPct >= 99
                  ? 'bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400 shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-400'
              }`}
              style={{ width: `${depositPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-0.5">
            <span className="text-emerald-400 font-semibold font-mono">
              {depositPct.toFixed(1)}% du plafond atteint
            </span>
            <span>
              Capacité restante de versement :{' '}
              <span className="font-mono font-bold text-zinc-200">
                {isPrivate ? '•••• €' : formatEUR(remainingDeposit)}
              </span>
            </span>
          </div>
        </div>

        {/* 3 Status Bento Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          {/* Status 1: Ancienneté & Cap des 5 ans */}
          <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-white/5 space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-medium flex items-center justify-between">
              <span>Ancienneté du plan</span>
              <Calendar className="w-3.5 h-3.5 text-zinc-400" />
            </div>
            <div className="text-sm font-bold text-white mt-1 capitalize">{openingDisplay}</div>
            <div className={`text-[11px] flex items-center gap-1 ${isMature ? 'text-emerald-400' : 'text-amber-400'}`}>
              <span>
                {isMature
                  ? 'Cap 5 ans atteint (Franchise IR acquise)'
                  : `Cap 5 ans : ${fiscalProfile.maturityLabelFr} (${fiscalProfile.monthsUntilMaturity} mois)`}
              </span>
            </div>
          </div>

          {/* Status 2: Fiscalité en vigueur / Projection à 5 ans */}
          <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-white/5 space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-medium flex items-center justify-between">
              <span>{isMature ? 'Fiscalité des Plus-values' : 'Net Actuel vs Échéance 5 ans'}</span>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            {isMature ? (
              <>
                <div className="text-sm font-bold text-emerald-400 mt-1">
                  Exonération totale IR (0 %)
                </div>
                <div className="text-[11px] text-zinc-400">
                  Prélèvements sociaux de 17,2 % uniquement lors des retraits
                </div>
              </>
            ) : (
              <>
                <div className="text-sm font-bold text-amber-400 mt-1 font-mono">
                  Actuel (PFU 30 %) : {isPrivate ? '•••• €' : formatEUR(fiscalProfile.netValueNow)}
                </div>
                <div className="text-[11px] text-emerald-400 font-mono">
                  À 5 ans ({fiscalProfile.maturityLabelFr}, 17,2 %) :{' '}
                  {isPrivate ? '•••• €' : formatEUR(fiscalProfile.netValueAtMaturity)}
                  {fiscalProfile.taxSavingsAtMaturity > 0 && (
                    <span className="text-emerald-300 font-semibold">
                      {' '}
                      (+{isPrivate ? '••• €' : formatEUR(fiscalProfile.taxSavingsAtMaturity)})
                    </span>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Status 3: Retraits & Clôture */}
          <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-white/5 space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-medium flex items-center justify-between">
              <span>Gestion des retraits</span>
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
            </div>
            <div className="text-sm font-bold text-white mt-1">
              {isMature ? 'Retraits libres sans clôture' : 'Retrait entraîne clôture'}
            </div>
            <div className="text-[11px] text-zinc-400">
              {isMature
                ? 'Les retraits partiels ne ferment pas le compte'
                : `Tout retrait avant ${fiscalProfile.maturityLabelFr} entraîne la clôture et le PFU 30 %`}
            </div>
          </div>
        </div>

        {/* Informative Legal Note */}
        <div className="p-3 rounded-xl bg-zinc-900/90 border border-white/5 text-[11px] text-zinc-400 leading-relaxed flex items-start gap-2.5">
          <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <strong className="text-zinc-200">
              {accountType === 'PEA_PME'
                ? 'Règle de cumul PEA + PEA-PME (225 000 €)'
                : accountType === 'PEA_FRANCE'
                ? 'Plafond PEA Conjoint (150 000 €) & Économie d\'impôt à 5 ans'
                : 'Plafond PEA 150 000 € atteint'}{' '}
              :
            </strong>{' '}
            {accountType === 'PEA_PME' ? (
              <span>
                Le plafond propre du PEA-PME est de 75 000 €, sous réserve du plafond global cumulé PEA + PEA-PME de 225 000 € par titulaire. Après {fiscalProfile.maturityLabelFr}, le taux passe de 30 % (PFU) à 17,2 % (PS).
              </span>
            ) : accountType === 'PEA_FRANCE' ? (
              <span>
                Ce PEA bénéficie d'un plafond indépendant de 150 000 € (foyer fiscal : jusqu'à 300 000 € sur deux PEA). En mode Net Fiscal avant le {fiscalProfile.maturityLabelFr}, les plus-values sont estimées au PFU 30 % ; l'attente de l'échéance libère {isPrivate ? '•••• €' : formatEUR(fiscalProfile.taxSavingsAtMaturity)} d'économie d'IR (12,8 %).
              </span>
            ) : (
              <span>
                Le total de vos versements est au maximum légal autorisé (150 000 €). Vos dividendes et plus-values continuent de fructifier à l'intérieur de l'enveloppe avec 0 % d'IR acquis.
              </span>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
