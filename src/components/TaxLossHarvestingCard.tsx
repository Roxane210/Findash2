import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Scissors, ShieldCheck, Info, TrendingDown } from 'lucide-react';
import { TaxLossHarvestSummary } from '../services/financeAnalytics';
import { usePrivacy } from '../context/PrivacyContext';

interface TaxLossHarvestingCardProps {
  summary: TaxLossHarvestSummary;
  accountLabel?: string;
}

export default function TaxLossHarvestingCard({
  summary,
  accountLabel = 'CTO / Revolut / Crypto (PFU 30 %)',
}: TaxLossHarvestingCardProps) {
  const { formatMoney } = usePrivacy();

  if (!summary || summary.candidates.length === 0) {
    return null;
  }

  return (
    <Card className="bg-zinc-900/70 border-amber-500/20 overflow-hidden">
      <CardHeader className="pb-3 border-b border-white/5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="space-y-1">
            <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
              <Scissors className="w-4 h-4 text-amber-400" />
              <span>Optimisation Fiscale — Tax-Loss Harvesting ({accountLabel})</span>
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Pertes latentes mobilisables sur vos enveloppes imposables pour compenser vos plus-values réalisées et réduire l'impôt PFU (30 %).
            </CardDescription>
          </div>
          <span className="self-start sm:self-auto px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/25">
            {summary.candidates.length} ligne{summary.candidates.length > 1 ? 's' : ''} éligible{summary.candidates.length > 1 ? 's' : ''}
          </span>
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {/* KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/5">
            <div className="text-[11px] text-zinc-400 uppercase tracking-wider">Pertes latentes purgeables</div>
            <div className="text-lg font-bold text-rose-400 font-mono mt-1">
              -{formatMoney(summary.totalPurgeableLossEur)}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">Imputable 10 ans (art. 150-0 D CGI)</div>
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-emerald-500/20">
            <div className="text-[11px] text-zinc-400 uppercase tracking-wider flex items-center justify-between">
              <span>Bouclier fiscal PFU (30 %)</span>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="text-lg font-bold text-emerald-400 font-mono mt-1">
              {formatMoney(summary.potentialPfuTaxShieldEur)}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">Économie théorique d'impôt</div>
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/5">
            <div className="text-[11px] text-zinc-400 uppercase tracking-wider">PV réalisées suivies (YTD)</div>
            <div className="text-lg font-bold text-white font-mono mt-1">
              {formatMoney(summary.realizedYtdEur)}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">Base imposable avant imputation</div>
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/5">
            <div className="text-[11px] text-zinc-400 uppercase tracking-wider">Assiette nette après purge</div>
            <div className="text-lg font-bold text-sky-400 font-mono mt-1">
              {formatMoney(summary.netTaxableAfterHarvestEur)}
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              {summary.realizedYtdEur > 0 && summary.netTaxableAfterHarvestEur === 0
                ? 'Plus-values 100 % neutralisées'
                : 'Excédent reportable si négatif'}
            </div>
          </div>
        </div>

        {/* Candidates Table */}
        <div className="rounded-xl bg-zinc-950/60 border border-white/5 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/10 text-zinc-400 text-[11px]">
                  <th className="text-left py-2.5 px-4 font-medium">Titre</th>
                  <th className="text-left py-2.5 px-3 font-medium">Enveloppe</th>
                  <th className="text-right py-2.5 px-3 font-medium">Investi</th>
                  <th className="text-right py-2.5 px-3 font-medium">Valeur</th>
                  <th className="text-right py-2.5 px-3 font-medium">Moins-value</th>
                  <th className="text-right py-2.5 px-4 font-medium">Crédit PFU (30 %)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {summary.candidates.map((cand, idx) => (
                  <tr key={`${cand.envelope}-${cand.ticker}-${idx}`} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-white">{cand.name}</div>
                      <div className="text-[10px] font-mono text-zinc-500">{cand.ticker}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded bg-zinc-800 border border-white/10 text-zinc-300 text-[11px]">
                        {cand.envelope}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-zinc-400">
                      {formatMoney(cand.investedEur)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-zinc-200">
                      {formatMoney(cand.valueEur)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-rose-400 font-semibold">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <TrendingDown className="w-3 h-3" />
                        {formatMoney(cand.latentLossEur)} ({cand.latentLossPct.toFixed(1)}%)
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-emerald-400 font-bold">
                      +{formatMoney(cand.potentialTaxShieldEur)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Info Footer */}
        <div className="p-3 rounded-xl bg-zinc-950/80 border border-white/5 text-[11px] text-zinc-400 flex items-start gap-2.5 leading-relaxed">
          <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            En fiscalité française (CTO / Revolut / Crypto), seules les pertes effectivement cédées avant le 31 décembre s'imputent sur vos plus-values imposables de l'année (et reportables 10 ans). Le PEA n'entre pas dans ce mécanisme tant qu'il reste ouvert.
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
