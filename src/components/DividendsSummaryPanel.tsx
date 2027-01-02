import React, { useEffect, useState } from 'react';
import { ArrowRight, CalendarCheck2, Download, ShieldCheck, Target } from 'lucide-react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { RETIREMENT_TARGET_STORAGE_KEY } from './RetirementDividendForecastCard';

export interface DividendsSummaryPanelProps {
  readonly trailing12Total: number;
  readonly trailing12MonthlyAvg: number;
  readonly trailing12ActiveMonths: number;
  readonly trailing12TotalPayments: number;
  readonly currentYear: number;
  readonly currentYearAmount: number;
  readonly previousYear: number;
  readonly previousYearAmount: number;
  readonly averageYoCPct?: number | null;
  readonly onOpenRetirementTab: () => void;
  readonly onExportCsv: () => void;
  readonly totalLines: number;
  readonly className?: string;
}

function readStoredMonthlyTarget(): number {
  try {
    const raw = localStorage.getItem(RETIREMENT_TARGET_STORAGE_KEY);
    if (!raw) return 1000;
    const parsed = JSON.parse(raw) as { monthlyRetirementTarget?: unknown };
    return typeof parsed.monthlyRetirementTarget === 'number' &&
      Number.isFinite(parsed.monthlyRetirementTarget) &&
      parsed.monthlyRetirementTarget >= 300
      ? parsed.monthlyRetirementTarget
      : 1000;
  } catch {
    return 1000;
  }
}

export default function DividendsSummaryPanel({
  trailing12Total,
  trailing12MonthlyAvg,
  trailing12ActiveMonths,
  trailing12TotalPayments,
  currentYear,
  currentYearAmount,
  previousYear,
  previousYearAmount,
  averageYoCPct = null,
  onOpenRetirementTab,
  onExportCsv,
  totalLines,
  className = '',
}: DividendsSummaryPanelProps) {
  const { isPrivate } = usePrivacy();
  const [monthlyTarget, setMonthlyTarget] = useState<number>(() => readStoredMonthlyTarget());

  useEffect(() => {
    const handleTargetUpdate = (event: Event) => {
      const custom = event as CustomEvent<number>;
      if (typeof custom.detail === 'number' && Number.isFinite(custom.detail)) {
        setMonthlyTarget(custom.detail);
      } else {
        setMonthlyTarget(readStoredMonthlyTarget());
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === RETIREMENT_TARGET_STORAGE_KEY) {
        setMonthlyTarget(readStoredMonthlyTarget());
      }
    };
    window.addEventListener('findash:retirement-target-updated', handleTargetUpdate);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('findash:retirement-target-updated', handleTargetUpdate);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const formatMoney = (val: number) => (isPrivate ? '•••• €' : formatEURGlobal(val));
  const coveragePct =
    monthlyTarget > 0 ? Math.min(250, Math.max(0, (trailing12MonthlyAvg / monthlyTarget) * 100)) : 0;
  const clampedBarWidth = Math.min(100, coveragePct);

  return (
    <Card className={`bg-zinc-900/60 border-white/10 ${className}`.trim()}>
      <CardHeader className="pb-3 border-b border-white/10">
        <div className="space-y-1">
          <CardTitle as="h2" className="text-base font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Synthèse Rente</span>
          </CardTitle>
          <CardDescription>
            Couverture passive et régularité sur 12 mois glissants
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-5">
        {/* Highlight metric */}
        <div className="space-y-1">
          <div className="text-xs font-medium text-zinc-400">Encaissé sur 12 mois</div>
          <div className="text-2xl font-bold text-emerald-400 font-mono tabular-nums">
            {formatMoney(trailing12Total)}
          </div>
          <div className="text-xs text-zinc-400 font-mono tabular-nums">
            Moyenne : <span className="font-semibold text-zinc-200">{formatMoney(trailing12MonthlyAvg)}</span> / mois
          </div>
        </div>

        {/* Annual comparison rows */}
        <dl className="space-y-2.5 pt-3 border-t border-white/10 text-xs">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-zinc-400">Année en cours ({currentYear})</dt>
            <dd className="font-mono font-semibold text-amber-400 tabular-nums">
              {formatMoney(currentYearAmount)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-zinc-400">Année complète ({previousYear})</dt>
            <dd className="font-mono font-semibold text-zinc-200 tabular-nums">
              {formatMoney(previousYearAmount)}
            </dd>
          </div>
          {averageYoCPct !== null && Number.isFinite(averageYoCPct) && (
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-400">YoC moyen 12m</dt>
              <dd className="font-mono font-semibold text-emerald-400 tabular-nums">
                {averageYoCPct.toFixed(1)} %
              </dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <dt className="text-zinc-400 flex items-center gap-1.5">
              <CalendarCheck2 className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
              <span>Régularité</span>
            </dt>
            <dd className="font-mono text-zinc-200 tabular-nums">
              {trailing12ActiveMonths}/12 mois · {trailing12TotalPayments} versements
            </dd>
          </div>
        </dl>

        {/* Monthly retirement objective progress */}
        <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-zinc-200 flex items-center gap-1.5">
              <Target className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Objectif retraite</span>
            </span>
            <span className="font-mono font-bold text-emerald-400 tabular-nums">
              {coveragePct.toFixed(0)} %
            </span>
          </div>

          <div
            role="progressbar"
            aria-label="Couverture de l'objectif de rente mensuelle"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(clampedBarWidth)}
            className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                coveragePct >= 100
                  ? 'bg-emerald-400'
                  : coveragePct >= 65
                    ? 'bg-amber-400'
                    : 'bg-sky-400'
              }`}
              style={{ width: `${clampedBarWidth}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-zinc-400 font-mono tabular-nums">
            <span>{formatMoney(trailing12MonthlyAvg)} / mois</span>
            <span>Cible : {formatMoney(monthlyTarget)} / mois</span>
          </div>

          <button
            type="button"
            onClick={onOpenRetirementTab}
            className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 transition-colors cursor-pointer"
          >
            <span>Ajuster l&apos;objectif retraite</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </CardContent>

      <CardFooter className="pt-3 border-t border-white/10">
        <button
          type="button"
          onClick={onExportCsv}
          disabled={totalLines === 0}
          className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-zinc-200 bg-zinc-950/70 hover:bg-zinc-800 border border-white/10 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Télécharger CSV ({totalLines})</span>
        </button>
      </CardFooter>
    </Card>
  );
}
