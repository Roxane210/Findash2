import React from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './ui/card';
import {
  ShieldCheck,
  Calendar,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Info,
  Clock,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { usePrivacy } from '../context/PrivacyContext';

interface FiscalPEACardProps {
  accountType?: 'PEA' | 'PEA_PME';
  totalInvested?: number;
  currentValuation?: number;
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

export default function FiscalPEACard({
  accountType = 'PEA',
  totalInvested,
  currentValuation,
  customMaxLimit,
}: FiscalPEACardProps) {
  const { isPrivate } = usePrivacy();

  const isPeaClassic = accountType === 'PEA';
  const maxDeposit = customMaxLimit ?? (isPeaClassic ? 150000 : 75000);

  // User explicit data:
  // PEA: Au max des versements (150 000 €), ouvert il y a plus de 20 ans
  // PEA PME: Plafond de 75 000 €, ouvert en février 2023.
  const actualDeposits = isPeaClassic ? 150000 : (totalInvested ?? 6683);
  const remainingDeposit = Math.max(0, maxDeposit - actualDeposits);
  const depositPct = Math.min(100, Math.max(0, (actualDeposits / maxDeposit) * 100));

  // Age calculation
  // For PEA PME: Opened Feb 2023 -> 5 years cap is Feb 2028
  const openingDateStr = isPeaClassic ? 'Il y a plus de 20 ans (> 2004)' : 'Février 2023';
  const is5YearsReached = isPeaClassic; // PEA classic has > 20 years, so YES, 100% exonerated
  const maturityDateStr = isPeaClassic ? 'Atteint (Franchise acquise)' : 'Février 2028 (dans ~1 an et demi)';

  return (
    <Card className="bg-zinc-900/70 border-white/10 overflow-hidden">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <CardTitle className="text-base font-semibold flex items-center gap-2 text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Suivi du Plafond Légal & Fiscalité {isPeaClassic ? 'PEA' : 'PEA-PME'}</span>
          </CardTitle>
          <div className="flex items-center gap-2">
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1.5 ${
                is5YearsReached
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
              }`}
            >
              {is5YearsReached ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Exonération IR acquise (&gt; 5 ans)</span>
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Cap des 5 ans en cours (02/2028)</span>
                </>
              )}
            </span>
          </div>
        </div>
        <CardDescription className="text-xs text-zinc-400">
          Régime fiscal des plus-values et suivi des versements cumulés autorisés par la loi française.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Progress bar of legal deposit ceiling */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-300 font-medium">
              Versements effectués :{' '}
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

          {/* Graphical Progress Bar */}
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
            <div className="text-sm font-bold text-white mt-1">
              {openingDateStr}
            </div>
            <div className="text-[11px] text-emerald-400 flex items-center gap-1">
              <span>Cap 5 ans : {maturityDateStr}</span>
            </div>
          </div>

          {/* Status 2: Fiscalité en vigueur */}
          <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-white/5 space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-medium flex items-center justify-between">
              <span>Fiscalité des Plus-values</span>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="text-sm font-bold text-emerald-400 mt-1 flex items-center gap-1">
              {is5YearsReached ? 'Exonération totale IR (0 %)' : 'En attente des 5 ans (12.8 %)'}
            </div>
            <div className="text-[11px] text-zinc-400">
              Prélèvements sociaux de 17,2 % uniquement lors des retraits
            </div>
          </div>

          {/* Status 3: Retraits & Clôture */}
          <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-white/5 space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-medium flex items-center justify-between">
              <span>Gestion des retraits</span>
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
            </div>
            <div className="text-sm font-bold text-white mt-1">
              {is5YearsReached ? 'Retraits libres sans clôture' : 'Retrait entraîne clôture'}
            </div>
            <div className="text-[11px] text-zinc-400">
              {is5YearsReached
                ? 'Les retraits partiels ne ferment pas le compte'
                : 'Tout retrait avant 5 ans entraîne la clôture du plan'}
            </div>
          </div>
        </div>

        {/* Informative Legal Note */}
        <div className="p-3 rounded-xl bg-zinc-900/90 border border-white/5 text-[11px] text-zinc-400 leading-relaxed flex items-start gap-2.5">
          <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <strong className="text-zinc-200">
              {isPeaClassic ? 'Plafond PEA 150 000 € atteint' : 'Règle de cumul PEA + PEA-PME'} :
            </strong>{' '}
            {isPeaClassic ? (
              <span>
                Le total de vos versements est au maximum légal autorisé (150 000 €). Vos dividendes et plus-values
                continuent de fructifier et de se réinvestir à l'intérieur de l'enveloppe sans aucune limitation de montant !
              </span>
            ) : (
              <span>
                Le plafond du PEA-PME est de 75 000 €, avec un plafond global cumulé PEA + PEA-PME de 225 000 € par titulaire.
              </span>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
