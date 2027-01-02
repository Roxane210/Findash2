import React, { memo, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Award,
  Layers,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { usePrivacy } from '../context/PrivacyContext';
import {
  buildBilanVivantRows,
  type BilanMatchVerdict,
  type BilanPocketKey,
  type BilanReturnMethod,
  type BilanVivantRow,
  type BuildBilanVivantInput,
} from '../services/bilanVivantEngine';

export interface BilanVivantTableProps {
  bilanInput: BuildBilanVivantInput;
  benchmarksLoading?: boolean;
  onSelectCategory?: (categoryKey: 'epargne' | 'immobilier') => void;
}

type SortKey = 'totalValueEur' | 'weightPct' | 'annualizedReturnPct' | 'alphaPct';
type SortDirection = 'asc' | 'desc';

function formatSignedPct(value: number): string {
  const absFormatted = Math.abs(value).toLocaleString('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (value > 0) return `+${absFormatted} %`;
  if (value < 0) return `-${absFormatted} %`;
  return '0,0 %';
}

function getReturnMethodLabel(method: BilanReturnMethod): string {
  switch (method) {
    case 'tri_xirr':
      return 'TRI XIRR';
    case 'contractual_yield':
      return 'Taux contractuel';
    case 'estimated_cagr':
      return 'CAGR est.';
    case 'unavailable':
      return 'En attente';
  }
}

function getVerdictBadgeStyle(verdict: BilanMatchVerdict): string {
  switch (verdict) {
    case 'surperformance':
      return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
    case 'en_ligne':
      return 'bg-blue-500/15 text-blue-400 border-blue-500/30';
    case 'sous_performance':
      return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
    case 'indisponible':
      return 'bg-zinc-800/70 text-zinc-400 border-white/10';
  }
}

function getPocketColorBar(key: BilanPocketKey): string {
  switch (key) {
    case 'PEA':
    case 'PEA_FRANCE':
    case 'PEA_PME':
    case 'CTO':
    case 'REVOLUT':
      return '#10b981';
    case 'EPARGNE':
      return '#14b8a6';
    case 'IMMOBILIER':
      return '#3b82f6';
    case 'CROWDFUNDING':
      return '#f59e0b';
    case 'CRYPTO':
      return '#8b5cf6';
    case 'PEA_CASSIO':
    case 'PEA_ORPHEE':
      return '#6366f1';
  }
}

function compareNullableNumbers(
  a: number | null,
  b: number | null,
  direction: SortDirection
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return direction === 'desc' ? b - a : a - b;
}

/**
 * Étage 3 — Tableau synthétique « Bilan Vivant & Match Marché » pour chaque poche patrimoniale du foyer.
 * Inclut les espèces PEA bloquées sans double comptage et respecte intégralement le Mode Discret.
 */
const BilanVivantTableBase: React.FC<BilanVivantTableProps> = ({
  bilanInput,
  benchmarksLoading = false,
  onSelectCategory,
}) => {
  const { formatMoney } = usePrivacy();
  const titleId = useId();
  const captionId = useId();
  const [sortKey, setSortKey] = useState<SortKey>('totalValueEur');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const rawRows = useMemo(
    () => buildBilanVivantRows({ ...bilanInput, includeChildren: false }),
    [bilanInput]
  );

  const sortedRows = useMemo<ReadonlyArray<BilanVivantRow>>(() => {
    return rawRows.toSorted((a, b) => {
      switch (sortKey) {
        case 'totalValueEur':
          return sortDirection === 'desc'
            ? b.totalValueEur - a.totalValueEur
            : a.totalValueEur - b.totalValueEur;
        case 'weightPct':
          return sortDirection === 'desc'
            ? b.weightPct - a.weightPct
            : a.weightPct - b.weightPct;
        case 'annualizedReturnPct':
          return compareNullableNumbers(
            a.annualizedReturnPct,
            b.annualizedReturnPct,
            sortDirection
          );
        case 'alphaPct':
          return compareNullableNumbers(a.alphaPct, b.alphaPct, sortDirection);
      }
    });
  }, [rawRows, sortDirection, sortKey]);

  const summaryTotals = useMemo(() => {
    const totalValueEur = rawRows.reduce((sum, row) => sum + row.totalValueEur, 0);
    const totalPeaCashEur = rawRows.reduce((sum, row) => sum + row.peaCashEur, 0);
    const totalWeightPct = rawRows.reduce((sum, row) => sum + row.weightPct, 0);
    const liveBenchmarkCount = rawRows.filter((row) => row.benchmarkSource === 'live').length;
    return {
      totalValueEur,
      totalPeaCashEur,
      totalWeightPct,
      liveBenchmarkCount,
    };
  }, [rawRows]);

  const handleToggleSort = (nextKey: SortKey) => {
    if (sortKey === nextKey) {
      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
      return;
    }
    setSortKey(nextKey);
    setSortDirection('desc');
  };

  const getAriaSort = (col: SortKey): 'ascending' | 'descending' | 'none' => {
    if (sortKey !== col) return 'none';
    return sortDirection === 'asc' ? 'ascending' : 'descending';
  };

  const renderSortIcon = (col: SortKey) => {
    if (sortKey !== col) {
      return <ArrowUpDown className="w-3 h-3 opacity-50 shrink-0" aria-hidden="true" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
    );
  };

  return (
    <Card className="bg-zinc-900/60 border-white/10">
      <CardHeader className="pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle id={titleId} className="text-base sm:text-lg font-semibold flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>Bilan Vivant &amp; Match Marché</span>
            </CardTitle>
            <CardDescription className="pretty-text">
              Performance annualisée de chaque poche foyer (espèces PEA incluses, hors comptes enfants) face à son indice de référence.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {summaryTotals.totalPeaCashEur > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono tabular-nums font-medium bg-blue-500/10 text-blue-400 border border-blue-500/20">
                <Wallet className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Dont cash PEA : {formatMoney(summaryTotals.totalPeaCashEur)}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-800/80 text-zinc-300 border border-white/10">
              <Layers className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                {benchmarksLoading
                  ? 'Indices en chargement…'
                  : summaryTotals.liveBenchmarkCount > 0
                  ? 'Indices en direct + réf.'
                  : 'Taux de référence'}
              </span>
            </span>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {sortedRows.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-zinc-950/50 p-6 text-center text-xs text-zinc-400">
            Aucune poche patrimoniale valorisée pour le moment.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={titleId}
            className="overflow-x-auto rounded-xl border border-white/10 custom-scrollbar"
          >
            <table className="w-full border-collapse text-left text-xs text-zinc-300">
              <caption id={captionId} className="sr-only">
                Bilan Vivant du patrimoine foyer par poche, incluant espèces PEA, poids, rendement annualisé TRI et écart face au marché.
              </caption>
              <thead className="bg-zinc-950/70 text-[11px] uppercase tracking-wider text-zinc-400 border-b border-white/10">
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-10 bg-zinc-950/95 px-3 sm:px-4 py-3 font-semibold text-left max-w-[155px] sm:max-w-none"
                  >
                    Poche / Enveloppe
                  </th>
                  <th scope="col" aria-sort={getAriaSort('totalValueEur')} className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('totalValueEur')}
                      className="inline-flex items-center justify-end gap-1 font-semibold uppercase tracking-wider hover:text-zinc-100 cursor-pointer ml-auto"
                    >
                      <span>Valeur (dont cash PEA)</span>
                      {renderSortIcon('totalValueEur')}
                    </button>
                  </th>
                  <th scope="col" aria-sort={getAriaSort('weightPct')} className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('weightPct')}
                      className="inline-flex items-center justify-end gap-1 font-semibold uppercase tracking-wider hover:text-zinc-100 cursor-pointer ml-auto"
                    >
                      <span>Poids</span>
                      {renderSortIcon('weightPct')}
                    </button>
                  </th>
                  <th scope="col" aria-sort={getAriaSort('annualizedReturnPct')} className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('annualizedReturnPct')}
                      className="inline-flex items-center justify-end gap-1 font-semibold uppercase tracking-wider hover:text-zinc-100 cursor-pointer ml-auto"
                    >
                      <span>Rendement TRI</span>
                      {renderSortIcon('annualizedReturnPct')}
                    </button>
                  </th>
                  <th scope="col" aria-sort={getAriaSort('alphaPct')} className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('alphaPct')}
                      className="inline-flex items-center justify-end gap-1 font-semibold uppercase tracking-wider hover:text-zinc-100 cursor-pointer ml-auto"
                    >
                      <span>Match Marché</span>
                      {renderSortIcon('alphaPct')}
                    </button>
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-white/5">
                {sortedRows.map((row) => {
                  const barColor = getPocketColorBar(row.key);
                  const categoryTrigger =
                    row.key === 'EPARGNE'
                      ? 'epargne'
                      : row.key === 'IMMOBILIER'
                      ? 'immobilier'
                      : null;

                  return (
                    <tr
                      key={row.key}
                      className="hover:bg-zinc-800/40 transition-colors group"
                    >
                      <th
                        scope="row"
                        className="sticky left-0 z-10 bg-zinc-900 group-hover:bg-zinc-800 px-3 sm:px-4 py-3.5 text-left font-normal whitespace-normal sm:whitespace-nowrap max-w-[155px] sm:max-w-none transition-colors"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: barColor }}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {row.route !== '/' ? (
                                <Link
                                  to={row.route}
                                  className="text-sm font-semibold text-zinc-100 hover:text-emerald-400 transition-colors inline-flex items-center gap-1"
                                >
                                  <span>{row.label}</span>
                                  <ArrowUpRight className="w-3 h-3 opacity-60 shrink-0" aria-hidden="true" />
                                </Link>
                              ) : categoryTrigger && onSelectCategory ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectCategory(categoryTrigger)}
                                  className="text-sm font-semibold text-zinc-100 hover:text-emerald-400 transition-colors inline-flex items-center gap-1 cursor-pointer text-left"
                                >
                                  <span>{row.label}</span>
                                  <ArrowUpRight className="w-3 h-3 opacity-60 shrink-0" aria-hidden="true" />
                                </button>
                              ) : (
                                <span className="text-sm font-semibold text-zinc-100">
                                  {row.label}
                                </span>
                              )}

                              {row.isPeaEligible && (
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                  title="Enveloppe éligible PEA / PEA-PME (exposition Europe conforme)"
                                >
                                  <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" />
                                  <span>PEA</span>
                                </span>
                              )}
                            </div>

                            {row.peaCashEur > 0 && (
                              <div className="text-[11px] font-mono tabular-nums text-blue-400 mt-0.5">
                                dont {formatMoney(row.peaCashEur)} espèces bloquées
                                {row.peaFranceBlockedSurplusEur > 0 && (
                                  <span className="text-zinc-400">
                                    {' '}
                                    (+{formatMoney(row.peaFranceBlockedSurplusEur)} saisi)
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </th>

                      <td className="px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-sm font-bold text-zinc-100">
                          {formatMoney(row.totalValueEur)}
                        </div>
                        {row.peaCashEur > 0 && (
                          <div className="text-[11px] text-zinc-400 mt-0.5">
                            Titres {formatMoney(row.investedAssetsEur, { compact: true })} · Cash{' '}
                            {formatMoney(row.peaCashEur, { compact: true })}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className="text-xs font-semibold text-zinc-200">
                            {row.weightPct.toLocaleString('fr-FR', {
                              minimumFractionDigits: 1,
                              maximumFractionDigits: 1,
                            })}{' '}
                            %
                          </span>
                          <div
                            className="w-16 h-1.5 rounded-full bg-zinc-800 overflow-hidden"
                            aria-hidden="true"
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, Math.max(0, row.weightPct))}%`,
                                backgroundColor: barColor,
                              }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {row.annualizedReturnPct !== null ? (
                          <div>
                            <span
                              className={`text-sm font-bold ${
                                row.annualizedReturnPct >= 0
                                  ? 'text-emerald-400'
                                  : 'text-rose-400'
                              }`}
                            >
                              {formatSignedPct(row.annualizedReturnPct)}
                            </span>
                            <div className="text-[10px] text-zinc-400 font-sans">
                              {getReturnMethodLabel(row.returnMethod)} / an
                            </div>
                          </div>
                        ) : (
                          <div>
                            <span className="text-xs text-zinc-400">—</span>
                            <div className="text-[10px] text-zinc-400 font-sans">
                              {getReturnMethodLabel(row.returnMethod)}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums font-semibold border ${getVerdictBadgeStyle(
                              row.verdict
                            )}`}
                          >
                            {row.verdictLabel}
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                            {row.benchmarkLabel}
                            {row.benchmarkAnnualizedPct !== null && (
                              <>
                                {' '}
                                ({row.benchmarkAnnualizedPct.toLocaleString('fr-FR', {
                                  minimumFractionDigits: 1,
                                  maximumFractionDigits: 1,
                                })}{' '}
                                %/an · {row.benchmarkSource === 'live' ? 'live' : 'réf.'})
                              </>
                            )}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              <tfoot className="bg-zinc-950/60 border-t border-white/10 text-xs">
                <tr>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-zinc-950/90 px-3 sm:px-4 py-3 text-left font-semibold text-zinc-200 max-w-[155px] sm:max-w-none"
                  >
                    Total Poches Foyer ({sortedRows.length})
                  </th>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-zinc-100 whitespace-nowrap">
                    {formatMoney(summaryTotals.totalValueEur)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-zinc-300 whitespace-nowrap">
                    {Math.min(100, summaryTotals.totalWeightPct).toLocaleString('fr-FR', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}{' '}
                    %
                  </td>
                  <td className="px-4 py-3 text-right text-[11px] text-zinc-400" colSpan={2}>
                    {summaryTotals.totalPeaCashEur > 0
                      ? `Inclus : ${formatMoney(summaryTotals.totalPeaCashEur)} en espèces PEA / PEA-PME`
                      : 'Hors comptes PEA Enfants (bloc isolé ci-dessous)'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export const BilanVivantTable = memo(BilanVivantTableBase);
BilanVivantTable.displayName = 'BilanVivantTable';

export default BilanVivantTable;
