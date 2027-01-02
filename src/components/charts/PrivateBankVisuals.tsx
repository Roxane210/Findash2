import React, { useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  Info,
  Layers,
  ShieldAlert,
  Table2,
  TrendingUp,
  X,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { formatCurrencyGlobal, formatEURGlobal, usePrivacy } from '../../context/PrivacyContext';
import { useUiPreferences } from '../../context/UiPreferencesContext';
import type {
  HeatmapMonthCell,
  MonthlyHeatmapData,
  SankeyBreakdownItem,
  SankeyData,
  SankeyLink,
  SankeyNode,
  WaterfallData,
  WaterfallPeriod,
  WaterfallStep,
} from '../../services/analyticsMetrics';

const MONTH_SHORT_LABELS = [
  'Jan',
  'Fév',
  'Mar',
  'Avr',
  'Mai',
  'Juin',
  'Juil',
  'Août',
  'Sep',
  'Oct',
  'Nov',
  'Déc',
] as const;

const MONTH_FULL_LABELS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
] as const;

const WATERFALL_PERIOD_LABELS: Record<WaterfallPeriod, string> = {
  MTD: 'Mois en cours',
  PREV_MONTH: 'Mois précédent',
  YTD: 'Année en cours (YTD)',
  ROLLING_12M: '12 derniers mois',
};

function formatSignedPct(val: number | null, decimals = 2): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val).toFixed(decimals).replace('.', ',');
  if (val > 0) return `+${abs} %`;
  if (val < 0) return `\u2212${abs} %`;
  return `0,${'0'.repeat(decimals)} %`;
}

function formatIsoDateFr(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function formatAmountDisplay(
  value: number,
  currency: string,
  isPrivate: boolean,
  options?: { showSign?: boolean; compact?: boolean; decimals?: number }
): string {
  if (isPrivate) {
    const ccy = currency.toUpperCase();
    return ccy === 'USD' ? '•••• $' : ccy === 'EUR' ? '•••• €' : `•••• ${ccy}`;
  }
  const formatted = formatCurrencyGlobal(value, currency, {
    ...options,
    bypassPrivacy: true,
  });
  return value < 0 ? formatted.replace(/^-/, '\u2212') : formatted;
}

/* ============================================================================
 * 1. SANKEY PATRIMONIAL (Classes d'actifs -> Enveloppes -> Disponibilité)
 * ========================================================================== */

type SankeySelection =
  | { kind: 'node'; id: string }
  | { kind: 'link'; sourceId: string; targetId: string }
  | null;

interface LayoutSankeyNode extends SankeyNode {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  accent: string;
}

interface LayoutSankeyLink {
  link: SankeyLink;
  sourceLabel: string;
  targetLabel: string;
  pathD: string;
  strokeColor: string;
  strokeWidth: number;
}

function getSankeyNodeColor(node: SankeyNode, isLight: boolean): { fill: string; accent: string } {
  if (node.column === 'liquidity') {
    if (node.id === 'liq_available') {
      return {
        fill: isLight ? '#ecfdf5' : '#064e3b',
        accent: isLight ? '#059669' : '#34d399',
      };
    }
    return {
      fill: isLight ? '#eff6ff' : '#1e3a8a',
      accent: isLight ? '#1d4ed8' : '#60a5fa',
    };
  }
  if (node.column === 'assetClass') {
    const lower = node.label.toLowerCase();
    if (lower.includes('action')) {
      return { fill: isLight ? '#f0fdf4' : '#052e16', accent: isLight ? '#059669' : '#10b981' };
    }
    if (lower.includes('liquidit')) {
      return { fill: isLight ? '#f0fdfa' : '#042f2e', accent: isLight ? '#0d9488' : '#14b8a6' };
    }
    if (lower.includes('assurance')) {
      return { fill: isLight ? '#eff6ff' : '#172554', accent: isLight ? '#2563eb' : '#60a5fa' };
    }
    if (lower.includes('crowd')) {
      return { fill: isLight ? '#fffbeb' : '#451a03', accent: isLight ? '#d97706' : '#f59e0b' };
    }
    if (lower.includes('crypto')) {
      return { fill: isLight ? '#f5f3ff' : '#2e1065', accent: isLight ? '#7c3aed' : '#a78bfa' };
    }
    return { fill: isLight ? '#f1f5f9' : '#27272a', accent: isLight ? '#475569' : '#a1a1aa' };
  }
  return {
    fill: isLight ? '#f8fafc' : '#18181b',
    accent: node.hasFiscalConstraint
      ? isLight
        ? '#b45309'
        : '#fbbf24'
      : isLight
        ? '#0f766e'
        : '#2dd4bf',
  };
}

function extractShortFiscalPill(note?: string): string {
  if (!note) return 'Fiscalité';
  if (/<\s*5|5\s*ans/i.test(note)) return '< 5 ans';
  if (/<\s*8|8\s*ans/i.test(note)) return '< 8 ans';
  return 'Fiscalité';
}

export const PatrimoineSankeyCard: React.FC<{
  data: SankeyData;
  currency: 'EUR' | 'USD';
  onCurrencyChange: (currency: 'EUR' | 'USD') => void;
  isMock?: boolean;
}> = ({ data, currency, onCurrencyChange, isMock = false }) => {
  const { isPrivate } = usePrivacy();
  const { resolvedTheme } = useUiPreferences();
  const isLight = resolvedTheme === 'light';
  const sankeyClipPrefix = `sankey-clip-${useId().replaceAll(':', '')}`;

  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [selection, setSelection] = useState<SankeySelection>(null);

  const layout = useMemo(() => {
    const colOrder: Array<'assetClass' | 'envelope' | 'liquidity'> = [
      'assetClass',
      'envelope',
      'liquidity',
    ];
    const colX: Record<'assetClass' | 'envelope' | 'liquidity', number> = {
      assetClass: 12,
      envelope: 320,
      liquidity: 716,
    };
    const colW: Record<'assetClass' | 'envelope' | 'liquidity', number> = {
      assetClass: 176,
      envelope: 244,
      liquidity: 172,
    };

    const topPadding = 38;
    const bottomPadding = 16;
    const nodeGap = 12;
    const minNodeH = 48;
    const targetTrackHeight = 320;

    const nodesByCol = new Map<'assetClass' | 'envelope' | 'liquidity', SankeyNode[]>();
    for (const c of colOrder) {
      nodesByCol.set(
        c,
        data.nodes.filter((n) => n.column === c)
      );
    }

    const totalPositive = Math.max(
      1,
      (nodesByCol.get('liquidity') ?? []).reduce((s, n) => s + n.value, 0)
    );

    const layoutNodes: LayoutSankeyNode[] = [];
    const nodeById = new Map<string, LayoutSankeyNode>();
    let maxColBottom = topPadding + targetTrackHeight;

    for (const col of colOrder) {
      const list = nodesByCol.get(col) ?? [];
      if (list.length === 0) continue;

      const rawHeights = list.map((n) => Math.max(minNodeH, (n.value / totalPositive) * targetTrackHeight));
      const totalH = rawHeights.reduce((a, b) => a + b, 0) + Math.max(0, list.length - 1) * nodeGap;
      let cursorY = topPadding;

      list.forEach((node, idx) => {
        const h = rawHeights[idx];
        const colors = getSankeyNodeColor(node, isLight);
        const placed: LayoutSankeyNode = {
          ...node,
          x: colX[col],
          y: cursorY,
          w: colW[col],
          h,
          fill: colors.fill,
          accent: colors.accent,
        };
        layoutNodes.push(placed);
        nodeById.set(node.id, placed);
        cursorY += h + nodeGap;
      });

      maxColBottom = Math.max(maxColBottom, topPadding + totalH);
    }

    // Compute stacked ribbon offsets per source right edge and target left edge
    const outCursor = new Map<string, number>();
    const inCursor = new Map<string, number>();
    for (const n of layoutNodes) {
      outCursor.set(n.id, n.y + 4);
      inCursor.set(n.id, n.y + 4);
    }

    const outTotalByNode = new Map<string, number>();
    const inTotalByNode = new Map<string, number>();
    for (const l of data.links) {
      outTotalByNode.set(l.sourceId, (outTotalByNode.get(l.sourceId) ?? 0) + l.value);
      inTotalByNode.set(l.targetId, (inTotalByNode.get(l.targetId) ?? 0) + l.value);
    }

    const layoutLinks: LayoutSankeyLink[] = [];
    for (const link of data.links) {
      const src = nodeById.get(link.sourceId);
      const tgt = nodeById.get(link.targetId);
      if (!src || !tgt) continue;

      const srcAvailH = Math.max(8, src.h - 8);
      const tgtAvailH = Math.max(8, tgt.h - 8);
      const srcOutTotal = Math.max(1, outTotalByNode.get(src.id) ?? src.value);
      const tgtInTotal = Math.max(1, inTotalByNode.get(tgt.id) ?? tgt.value);

      const hSrc = Math.max(2, (link.value / srcOutTotal) * srcAvailH);
      const hTgt = Math.max(2, (link.value / tgtInTotal) * tgtAvailH);

      const sy0 = outCursor.get(src.id) ?? src.y + 4;
      const ty0 = inCursor.get(tgt.id) ?? tgt.y + 4;
      outCursor.set(src.id, sy0 + hSrc);
      inCursor.set(tgt.id, ty0 + hTgt);

      const sx = src.x + src.w;
      const tx = tgt.x;
      const sy = sy0 + hSrc / 2;
      const ty = ty0 + hTgt / 2;
      const cx1 = sx + (tx - sx) * 0.45;
      const cx2 = sx + (tx - sx) * 0.55;

      const pathD = `M ${sx} ${sy} C ${cx1} ${sy}, ${cx2} ${ty}, ${tx} ${ty}`;
      const strokeWidth = Math.max(3, Math.min(28, (hSrc + hTgt) / 2));

      const strokeColor =
        tgt.id === 'liq_blocked'
          ? isLight
            ? '#2563eb'
            : '#60a5fa'
          : src.column === 'assetClass'
            ? src.accent
            : isLight
              ? '#059669'
              : '#34d399';

      layoutLinks.push({
        link,
        sourceLabel: src.label,
        targetLabel: tgt.label,
        pathD,
        strokeColor,
        strokeWidth,
      });
    }

    return {
      svgWidth: 900,
      svgHeight: Math.ceil(maxColBottom + bottomPadding),
      nodes: layoutNodes,
      links: layoutLinks,
    };
  }, [data, isLight]);

  const handleNodeActivate = (node: SankeyNode) => {
    setSelection((prev) =>
      prev?.kind === 'node' && prev.id === node.id ? null : { kind: 'node', id: node.id }
    );
  };

  const handleLinkActivate = (item: LayoutSankeyLink) => {
    setSelection((prev) =>
      prev?.kind === 'link' &&
      prev.sourceId === item.link.sourceId &&
      prev.targetId === item.link.targetId
        ? null
        : {
            kind: 'link',
            sourceId: item.link.sourceId,
            targetId: item.link.targetId,
          }
    );
  };

  const resolvedSelection = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'node') {
      const node = data.nodes.find((n) => n.id === selection.id);
      return node ? { kind: 'node' as const, node } : null;
    }
    const link = data.links.find(
      (l) => l.sourceId === selection.sourceId && l.targetId === selection.targetId
    );
    if (!link) return null;
    const src = data.nodes.find((n) => n.id === link.sourceId);
    const tgt = data.nodes.find((n) => n.id === link.targetId);
    return {
      kind: 'link' as const,
      link,
      sourceLabel: src?.label ?? link.sourceId,
      targetLabel: tgt?.label ?? link.targetId,
    };
  }, [selection, data]);

  const selectedItems: SankeyBreakdownItem[] = useMemo(() => {
    if (!resolvedSelection) return [];
    if (resolvedSelection.kind === 'link') return resolvedSelection.link.breakdownItems;
    if (
      resolvedSelection.node.breakdownItems &&
      resolvedSelection.node.breakdownItems.length > 0
    ) {
      return resolvedSelection.node.breakdownItems;
    }
    return [
      {
        label: resolvedSelection.node.label,
        value: resolvedSelection.node.value,
        sharePct: resolvedSelection.node.sharePct,
        hasFiscalConstraint: resolvedSelection.node.hasFiscalConstraint,
        fiscalConstraintNote: resolvedSelection.node.fiscalConstraintNote,
      },
    ];
  }, [resolvedSelection]);

  return (
    <Card className="bg-zinc-900/60 border-white/10">
      <CardHeader className="pb-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base sm:text-lg font-semibold flex items-center gap-2 text-zinc-100">
                <Layers className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Architecture du Patrimoine (Sankey)</span>
              </CardTitle>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-zinc-800 text-zinc-300 border border-white/10">
                {currency}
              </span>
              {isMock && (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/30">
                  Données simulées
                </span>
              )}
            </div>
            <CardDescription className="text-xs text-zinc-400">
              Flux par position : Classes d&apos;actifs → Enveloppes → Disponibilité réelle (hors PEA Enfants). Cliquez sur un bloc ou un flux pour inspecter le détail.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Devise d'affichage du diagramme Sankey"
              className="inline-flex items-center p-0.5 rounded-lg bg-zinc-950 border border-zinc-800"
            >
              {(['EUR', 'USD'] as const).map((ccy) => {
                const active = currency === ccy;
                return (
                  <button
                    key={ccy}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onCurrencyChange(ccy)}
                    className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                    }`}
                  >
                    {ccy}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode((v) => (v === 'chart' ? 'table' : 'chart'))}
              className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 transition-colors cursor-pointer"
            >
              <Table2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>{viewMode === 'table' ? 'Voir le graphique' : 'Voir en tableau'}</span>
            </button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {data.nodes.length === 0 ? (
          <div className="p-6 rounded-xl bg-zinc-950/60 border border-white/10 text-center text-xs text-zinc-400">
            Aucune position positive exploitable pour construire le diagramme Sankey.
          </div>
        ) : viewMode === 'table' ? (
          <div
            tabIndex={0}
            role="region"
            aria-label="Tableau des flux du diagramme Sankey"
            className="overflow-x-auto custom-scrollbar rounded-xl border border-white/10"
          >
            <table className="w-full text-left text-xs text-zinc-300">
              <caption className="sr-only">
                Flux patrimoniaux entre classes d&apos;actifs, enveloppes et disponibilité en {currency}
              </caption>
              <thead className="bg-zinc-950/90 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-white/10">
                <tr>
                  <th scope="col" className="px-4 py-3">Origine</th>
                  <th scope="col" className="px-4 py-3">Destination</th>
                  <th scope="col" className="px-4 py-3 text-right">Part (%)</th>
                  <th scope="col" className="px-4 py-3 text-right">Montant ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.links.map((link) => {
                  const src = data.nodes.find((n) => n.id === link.sourceId);
                  const tgt = data.nodes.find((n) => n.id === link.targetId);
                  return (
                    <tr
                      key={`${link.sourceId}-${link.targetId}`}
                      className="hover:bg-zinc-800/30 transition-colors"
                    >
                      <td className="px-4 py-2.5 font-medium text-zinc-100">
                        {src?.label ?? link.sourceId}
                      </td>
                      <td className="px-4 py-2.5 text-zinc-300">
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <span>{tgt?.label ?? link.targetId}</span>
                          {tgt?.hasFiscalConstraint && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap">
                              {tgt.fiscalConstraintNote ||
                                extractShortFiscalPill(tgt.fiscalConstraintNote)}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-300">
                        {link.sharePct.toFixed(2).replace('.', ',')} %
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-zinc-100">
                        {formatAmountDisplay(link.value, currency, isPrivate, { decimals: 0 })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px] text-zinc-400 sm:hidden">
              <span>Faites glisser horizontalement ou basculez en tableau</span>
              <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </div>

            <div className="overflow-x-auto custom-scrollbar rounded-xl border border-white/10 bg-zinc-950/50 p-3">
              <svg
                viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
                role="group"
                aria-label="Diagramme de flux patrimonial entre classes d'actifs, enveloppes et disponibilité"
                className="w-full min-w-[680px] sm:min-w-0 h-auto select-none"
              >
                <defs>
                  {layout.nodes.map((node) => {
                    const safeId = node.id.replace(/[^a-zA-Z0-9_-]/g, '_');
                    return (
                      <React.Fragment key={`clip-${node.id}`}>
                        <clipPath id={`${sankeyClipPrefix}-lbl-${safeId}`}>
                          <rect
                            x={node.x + 10}
                            y={node.y + 2}
                            width={Math.max(24, node.hasFiscalConstraint ? node.w - 76 : node.w - 18)}
                            height={Math.max(12, node.h - 4)}
                          />
                        </clipPath>
                        <clipPath id={`${sankeyClipPrefix}-sub-${safeId}`}>
                          <rect
                            x={node.x + 10}
                            y={node.y + 2}
                            width={Math.max(24, node.w - 18)}
                            height={Math.max(12, node.h - 4)}
                          />
                        </clipPath>
                      </React.Fragment>
                    );
                  })}
                </defs>

                {/* Column headers */}
                <text
                  x={12}
                  y={20}
                  fontSize={11}
                  fontWeight={700}
                  fill={isLight ? '#475569' : '#a1a1aa'}
                >
                  CLASSES D&apos;ACTIFS
                </text>
                <text
                  x={320}
                  y={20}
                  fontSize={11}
                  fontWeight={700}
                  fill={isLight ? '#475569' : '#a1a1aa'}
                >
                  ENVELOPPES
                </text>
                <text
                  x={716}
                  y={20}
                  fontSize={11}
                  fontWeight={700}
                  fill={isLight ? '#475569' : '#a1a1aa'}
                >
                  DISPONIBILITÉ
                </text>

                {/* Flows */}
                {layout.links.map((item) => {
                  const isSelected =
                    resolvedSelection?.kind === 'link' &&
                    resolvedSelection.link.sourceId === item.link.sourceId &&
                    resolvedSelection.link.targetId === item.link.targetId;
                  const isRelatedNodeSelected =
                    resolvedSelection?.kind === 'node' &&
                    (resolvedSelection.node.id === item.link.sourceId ||
                      resolvedSelection.node.id === item.link.targetId);
                  const opacity = resolvedSelection
                    ? isSelected || isRelatedNodeSelected
                      ? 0.72
                      : 0.14
                    : 0.34;

                  return (
                    <path
                      key={`${item.link.sourceId}-${item.link.targetId}`}
                      d={item.pathD}
                      fill="none"
                      stroke={item.strokeColor}
                      strokeWidth={item.strokeWidth}
                      strokeOpacity={opacity}
                      role="button"
                      tabIndex={0}
                      aria-label={`Flux ${item.sourceLabel} vers ${item.targetLabel} : ${item.link.sharePct.toFixed(1)} %`}
                      onClick={() => handleLinkActivate(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleLinkActivate(item);
                        }
                      }}
                      className="cursor-pointer transition-opacity duration-150 focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2"
                    >
                      <title>
                        {`${item.sourceLabel} → ${item.targetLabel} (${item.link.sharePct.toFixed(1)} %${
                          isPrivate
                            ? ''
                            : ` · ${formatAmountDisplay(item.link.value, currency, false, { decimals: 0 })}`
                        })`}
                      </title>
                    </path>
                  );
                })}

                {/* Nodes */}
                {layout.nodes.map((node) => {
                  const isSelected =
                    resolvedSelection?.kind === 'node' && resolvedSelection.node.id === node.id;
                  const safeId = node.id.replace(/[^a-zA-Z0-9_-]/g, '_');
                  const maxChars = node.hasFiscalConstraint
                    ? Math.max(12, Math.floor((node.w - 82) / 6.3))
                    : Math.max(14, Math.floor((node.w - 24) / 6.2));
                  const labelText =
                    node.label.length > maxChars
                      ? `${node.label.slice(0, Math.max(4, maxChars - 1))}…`
                      : node.label;
                  const subText = `${node.sharePct.toFixed(1).replace('.', ',')} % · ${formatAmountDisplay(
                    node.value,
                    currency,
                    isPrivate,
                    { decimals: 0 }
                  )}`;
                  const fiscalPill = extractShortFiscalPill(node.fiscalConstraintNote);

                  return (
                    <g
                      key={node.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      aria-label={`${node.label} : ${node.sharePct.toFixed(1)} %${
                        node.hasFiscalConstraint
                          ? ` (${node.fiscalConstraintNote || fiscalPill})`
                          : ''
                      }`}
                      onClick={() => handleNodeActivate(node)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleNodeActivate(node);
                        }
                      }}
                      className="cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2"
                    >
                      <rect
                        x={node.x}
                        y={node.y}
                        width={node.w}
                        height={node.h}
                        rx={8}
                        fill={node.fill}
                        stroke={
                          isSelected
                            ? isLight
                              ? '#059669'
                              : '#34d399'
                            : isLight
                              ? '#cbd5e1'
                              : '#3f3f46'
                        }
                        strokeWidth={isSelected ? 2 : 1}
                      />
                      <rect
                        x={node.x}
                        y={node.y}
                        width={5}
                        height={node.h}
                        rx={3}
                        fill={node.accent}
                      />
                      <text
                        x={node.x + 12}
                        y={node.y + Math.min(19, node.h / 2 - 3)}
                        fontSize={11.5}
                        fontWeight={600}
                        fill={isLight ? '#0f172a' : '#f4f4f5'}
                        clipPath={`url(#${sankeyClipPrefix}-lbl-${safeId})`}
                      >
                        {labelText}
                      </text>
                      <text
                        x={node.x + 12}
                        y={node.y + Math.min(36, node.h / 2 + 14)}
                        fontSize={10.5}
                        fontFamily="JetBrains Mono Variable, monospace"
                        fill={isLight ? '#475569' : '#a1a1aa'}
                        clipPath={`url(#${sankeyClipPrefix}-sub-${safeId})`}
                      >
                        {subText}
                      </text>
                      {node.hasFiscalConstraint && (
                        <g transform={`translate(${node.x + node.w - 60}, ${node.y + 6})`}>
                          <title>{node.fiscalConstraintNote || 'Contrainte fiscale'}</title>
                          <rect
                            x={0}
                            y={0}
                            width={52}
                            height={17}
                            rx={8.5}
                            fill={isLight ? '#fef3c7' : '#78350f'}
                            stroke={isLight ? '#d97706' : '#fbbf24'}
                            strokeWidth={1}
                          />
                          <text
                            x={26}
                            y={11.75}
                            textAnchor="middle"
                            fontSize={9.5}
                            fontWeight={700}
                            fill={isLight ? '#92400e' : '#fde68a'}
                          >
                            {fiscalPill}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        )}

        {/* Panneau de détail sur place (dépliable sous le graphique sur mobile & desktop) */}
        {resolvedSelection && (
          <div
            role="region"
            aria-label="Détail de la sélection Sankey"
            className="p-4 rounded-xl bg-zinc-950/70 border border-emerald-500/30 space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                  {resolvedSelection.kind === 'link'
                    ? 'Détail du flux sélectionné'
                    : 'Détail du nœud sélectionné'}
                </div>
                <h3 className="text-sm font-semibold text-zinc-100 mt-0.5">
                  {resolvedSelection.kind === 'link'
                    ? `${resolvedSelection.sourceLabel} → ${resolvedSelection.targetLabel}`
                    : resolvedSelection.node.label}
                </h3>
                <div className="text-xs font-mono tabular-nums text-zinc-300 mt-0.5">
                  Part du total :{' '}
                  <span className="font-semibold text-zinc-100">
                    {(resolvedSelection.kind === 'link'
                      ? resolvedSelection.link.sharePct
                      : resolvedSelection.node.sharePct
                    )
                      .toFixed(2)
                      .replace('.', ',')}{' '}
                    %
                  </span>{' '}
                  · Montant :{' '}
                  <span className="font-semibold text-zinc-100">
                    {formatAmountDisplay(
                      resolvedSelection.kind === 'link'
                        ? resolvedSelection.link.value
                        : resolvedSelection.node.value,
                      currency,
                      isPrivate,
                      { decimals: 2 }
                    )}
                  </span>
                </div>
                {resolvedSelection.kind === 'node' && resolvedSelection.node.hasFiscalConstraint && (
                  <p className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {resolvedSelection.node.fiscalConstraintNote || 'Contrainte fiscale active'}
                    </span>
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelection(null)}
                aria-label="Fermer le détail Sankey"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-white/5 rounded-lg border border-white/10 bg-zinc-900/40">
              {selectedItems.map((item, idx) => (
                <div
                  key={`${item.label}-${idx}`}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-medium text-zinc-200">{item.label}</span>
                    {item.hasFiscalConstraint && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        {item.fiscalConstraintNote || 'Contrainte fiscale'}
                      </span>
                    )}
                  </div>
                  <div className="font-mono tabular-nums text-zinc-300 flex items-center gap-3 shrink-0">
                    <span className="text-zinc-400">
                      {item.sharePct.toFixed(2).replace('.', ',')} %
                    </span>
                    <span className="font-semibold text-zinc-100">
                      {formatAmountDisplay(item.value, currency, isPrivate, { decimals: 2 })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Encart séparé pour les soldes négatifs exclus des proportions */}
        {data.negativeBalances.length > 0 && (
          <div
            role="note"
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
          >
            <div className="flex items-start gap-2 text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="font-semibold">
                  Soldes négatifs isolés (exclus des proportions du Sankey) :
                </span>{' '}
                {data.negativeBalances.map((nb, i) => (
                  <span key={`${nb.label}-${i}`} className="font-mono tabular-nums">
                    {i > 0 ? ' · ' : ''}
                    {nb.label} ({formatAmountDisplay(nb.amount, currency, isPrivate, { decimals: 2 })})
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

/* ============================================================================
 * 2. PONT DE VALEUR (WATERFALL) — Base EUR
 * ========================================================================== */

type WaterfallSelection =
  | { kind: 'anchor'; title: string; value: number }
  | { kind: 'step'; step: WaterfallStep }
  | null;

export const WealthWaterfallCard: React.FC<{
  data: WaterfallData;
  period: WaterfallPeriod;
  onPeriodChange: (period: WaterfallPeriod) => void;
  isMock?: boolean;
}> = ({ data, period, onPeriodChange, isMock = false }) => {
  const { isPrivate } = usePrivacy();
  const { resolvedTheme } = useUiPreferences();
  const isLight = resolvedTheme === 'light';

  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [selection, setSelection] = useState<WaterfallSelection>(null);

  const chartModel = useMemo(() => {
    interface BarEntry {
      id: string;
      label: string;
      shortLabel: string;
      isAnchor: boolean;
      low: number;
      high: number;
      value: number;
      sharePct: number | null;
      step?: WaterfallStep;
    }

    const entries: BarEntry[] = [
      {
        id: 'start',
        label: 'Patrimoine départ',
        shortLabel: 'Départ',
        isAnchor: true,
        low: 0,
        high: data.startValue,
        value: data.startValue,
        sharePct: null,
      },
    ];

    let running = data.startValue;
    for (const step of data.steps) {
      const next = running + step.delta;
      entries.push({
        id: step.key,
        label: step.label,
        shortLabel:
          step.key === 'contributions'
            ? 'Apports'
            : step.key === 'market'
              ? 'Marché'
              : step.key === 'income'
                ? 'Revenus'
                : 'Change USD',
        isAnchor: false,
        low: Math.min(running, next),
        high: Math.max(running, next),
        value: step.delta,
        sharePct: step.sharePct,
        step,
      });
      running = next;
    }

    entries.push({
      id: 'end',
      label: 'Patrimoine actuel',
      shortLabel: 'Actuel',
      isAnchor: true,
      low: 0,
      high: data.endValue,
      value: data.endValue,
      sharePct:
        data.startValue !== 0
          ? Math.round(((data.endValue - data.startValue) / data.startValue) * 10000) / 100
          : null,
    });

    const stepVals = entries
      .filter((e) => !e.isAnchor)
      .flatMap((e) => [e.low, e.high]);
    const minFloating = Math.min(data.startValue, data.endValue, ...stepVals);
    const maxFloating = Math.max(data.startValue, data.endValue, ...stepVals, 1);
    const spread = Math.max(1000, maxFloating - minFloating);

    // Padded baseline so intermediate drivers remain clearly legible even for short periods
    const yMin =
      minFloating > spread * 1.4
        ? Math.max(0, Math.floor((minFloating - spread * 0.45) / 5000) * 5000)
        : Math.min(0, Math.floor(minFloating * 1.1));
    const yMax = Math.ceil((maxFloating + spread * 0.18) / 5000) * 5000;

    const tickCount = 5;
    const ticks = Array.from({ length: tickCount }, (_, i) =>
      Math.round(yMin + ((yMax - yMin) * i) / (tickCount - 1))
    );

    return { entries, yMin, yMax, ticks };
  }, [data]);

  const svgWidth = 760;
  const svgHeight = 340;
  const padLeft = 74;
  const padRight = 24;
  const padTop = 44;
  const padBottom = 56;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const yToPx = (val: number) => {
    const ratio = (val - chartModel.yMin) / Math.max(1, chartModel.yMax - chartModel.yMin);
    return padTop + plotH - ratio * plotH;
  };

  const formatTick = (val: number): string => {
    if (isPrivate) return '••••';
    if (Math.abs(val) >= 1000) {
      return `${Math.round(val / 1000)} k€`;
    }
    return `${val} €`;
  };

  return (
    <Card className="bg-zinc-900/60 border-white/10">
      <CardHeader className="pb-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base sm:text-lg font-semibold flex items-center gap-2 text-zinc-100">
                <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Pont de Valeur (Waterfall)</span>
              </CardTitle>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-zinc-800 text-zinc-300 border border-white/10">
                Base EUR
              </span>
              {isMock && (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/30">
                  Données simulées
                </span>
              )}
            </div>
            <CardDescription className="text-xs text-zinc-400">
              Décomposition de la variation du Patrimoine Foyer (hors PEA Enfants). Cliquez sur une barre pour afficher les contributeurs.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Sélecteur de période du pont de valeur"
              className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-zinc-950 border border-zinc-800"
            >
              {(['MTD', 'PREV_MONTH', 'YTD', 'ROLLING_12M'] as const).map((p) => {
                const active = period === p;
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSelection(null);
                      onPeriodChange(p);
                    }}
                    className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'text-zinc-300 hover:bg-zinc-800/70'
                    }`}
                  >
                    {WATERFALL_PERIOD_LABELS[p]}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode((v) => (v === 'chart' ? 'table' : 'chart'))}
              className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 transition-colors cursor-pointer"
            >
              <Table2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>{viewMode === 'table' ? 'Voir le graphique' : 'Voir en tableau'}</span>
            </button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {data.isPartialHistory && (
          <div
            role="status"
            className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs text-amber-300"
          >
            <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Calculé depuis le {formatIsoDateFr(data.effectiveStartDate)} — historique partiel
            </span>
          </div>
        )}

        {viewMode === 'table' ? (
          <div
            tabIndex={0}
            role="region"
            aria-label="Tableau du pont de valeur"
            className="overflow-x-auto custom-scrollbar rounded-xl border border-white/10"
          >
            <table className="w-full text-left text-xs text-zinc-300">
              <caption className="sr-only">
                Pont de valeur en EUR pour la période {WATERFALL_PERIOD_LABELS[period]}
              </caption>
              <thead className="bg-zinc-950/90 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-white/10">
                <tr>
                  <th scope="col" className="px-4 py-3">Étape</th>
                  <th scope="col" className="px-4 py-3 text-right">Variation / Valeur (EUR)</th>
                  <th scope="col" className="px-4 py-3 text-right">Impact (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                <tr>
                  <td className="px-4 py-2.5 font-semibold text-zinc-100">Patrimoine départ</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-zinc-100">
                    {formatEURGlobal(data.startValue, { decimals: 2 })}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-400">—</td>
                </tr>
                {data.steps.map((step) => {
                  const pos = step.delta >= 0;
                  return (
                    <tr key={step.key} className="hover:bg-zinc-800/30 transition-colors">
                      <td className="px-4 py-2.5 font-medium text-zinc-200">{step.label}</td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${
                          pos ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatAmountDisplay(step.delta, 'EUR', isPrivate, {
                          showSign: true,
                          decimals: 2,
                        })}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                          pos ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatSignedPct(step.sharePct)}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-zinc-950/60">
                  <td className="px-4 py-3 font-bold text-zinc-100">Patrimoine actuel</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-zinc-100">
                    {formatEURGlobal(data.endValue, { decimals: 2 })}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-emerald-400">
                    {formatSignedPct(
                      data.startValue !== 0
                        ? ((data.endValue - data.startValue) / data.startValue) * 100
                        : null
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px] text-zinc-400 sm:hidden">
              <span>Faites glisser horizontalement ou basculez en tableau</span>
              <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </div>
            <div className="overflow-x-auto custom-scrollbar rounded-xl border border-white/10 bg-zinc-950/50 p-3">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                role="group"
                aria-label={`Pont de valeur en EUR pour la période ${WATERFALL_PERIOD_LABELS[period]}`}
                className="w-full min-w-[560px] sm:min-w-0 h-auto select-none"
              >
              {/* Horizontal grid lines + Y ticks (masked in Mode Discret) */}
              {chartModel.ticks.map((tick, idx) => {
                const y = yToPx(tick);
                return (
                  <g key={`tick-${idx}`}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={svgWidth - padRight}
                      y2={y}
                      stroke={isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)'}
                      strokeDasharray={idx === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padLeft - 10}
                      y={y + 4}
                      textAnchor="end"
                      fontSize={10.5}
                      fontFamily="JetBrains Mono Variable, monospace"
                      fill={isLight ? '#475569' : '#a1a1aa'}
                    >
                      {formatTick(tick)}
                    </text>
                  </g>
                );
              })}

              {/* Bars & connector lines */}
              {chartModel.entries.map((entry, idx) => {
                const slotW = plotW / chartModel.entries.length;
                const barW = Math.min(72, slotW * 0.58);
                const x = padLeft + idx * slotW + (slotW - barW) / 2;

                const rawTopPx = yToPx(entry.high);
                const rawBottomPx = entry.isAnchor ? padTop + plotH : yToPx(entry.low);
                const barH = Math.max(6, rawBottomPx - rawTopPx);
                const barY = entry.isAnchor ? rawTopPx : Math.min(rawTopPx, rawBottomPx - barH);

                const isPositive = entry.value >= 0;
                const fillColor = entry.isAnchor
                  ? isLight
                    ? '#334155'
                    : '#52525b'
                  : isPositive
                    ? isLight
                      ? '#059669'
                      : '#10b981'
                    : isLight
                      ? '#e11d48'
                      : '#fb7185';

                const isSelected =
                  (selection?.kind === 'anchor' && selection.title === entry.label) ||
                  (selection?.kind === 'step' && selection.step.key === entry.step?.key);

                // Connector line to next bar
                let connectorY: number | null = null;
                if (idx < chartModel.entries.length - 1) {
                  const endLevel = entry.isAnchor
                    ? entry.high
                    : isPositive
                      ? entry.high
                      : entry.low;
                  connectorY = yToPx(endLevel);
                }

                const amountLabel = entry.isAnchor
                  ? formatAmountDisplay(entry.value, 'EUR', isPrivate, { compact: true })
                  : formatAmountDisplay(entry.value, 'EUR', isPrivate, {
                      showSign: true,
                      compact: true,
                    });

                const pctLabel =
                  entry.sharePct !== null ? formatSignedPct(entry.sharePct, 1) : null;

                const handleWaterfallEntryActivate = () => {
                  if (entry.step) {
                    setSelection((prev) =>
                      prev?.kind === 'step' && prev.step.key === entry.step!.key
                        ? null
                        : { kind: 'step', step: entry.step! }
                    );
                  } else {
                    setSelection((prev) =>
                      prev?.kind === 'anchor' && prev.title === entry.label
                        ? null
                        : { kind: 'anchor', title: entry.label, value: entry.value }
                    );
                  }
                };

                return (
                  <g key={entry.id}>
                    {connectorY !== null && (
                      <line
                        x1={x + barW}
                        y1={connectorY}
                        x2={padLeft + (idx + 1) * slotW + (slotW - barW) / 2}
                        y2={connectorY}
                        stroke={isLight ? '#94a3b8' : '#52525b'}
                        strokeDasharray="3 3"
                        strokeWidth={1}
                      />
                    )}

                    <g
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      aria-label={`${entry.label} : ${
                        pctLabel ?? 'base'
                      }`}
                      onClick={handleWaterfallEntryActivate}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleWaterfallEntryActivate();
                        }
                      }}
                      className="cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2"
                    >
                      <rect
                        x={x}
                        y={barY}
                        width={barW}
                        height={barH}
                        rx={6}
                        fill={fillColor}
                        stroke={isSelected ? (isLight ? '#0f172a' : '#fafafa') : 'none'}
                        strokeWidth={isSelected ? 2 : 0}
                      />

                      <text
                        x={x + barW / 2}
                        y={barY - (pctLabel ? 19 : 7)}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={700}
                        fontFamily="JetBrains Mono Variable, monospace"
                        fill={
                          entry.isAnchor
                            ? isLight
                              ? '#0f172a'
                              : '#f4f4f5'
                            : isPositive
                              ? isLight
                                ? '#047857'
                                : '#34d399'
                              : isLight
                                ? '#be123c'
                                : '#fb7185'
                        }
                      >
                        {amountLabel}
                      </text>

                      {pctLabel && (
                        <text
                          x={x + barW / 2}
                          y={barY - 6}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontFamily="JetBrains Mono Variable, monospace"
                          fill={isLight ? '#475569' : '#a1a1aa'}
                        >
                          {pctLabel}
                        </text>
                      )}

                      <text
                        x={x + barW / 2}
                        y={svgHeight - 28}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={600}
                        fill={isLight ? '#1e293b' : '#e4e4e7'}
                      >
                        {entry.shortLabel}
                      </text>
                    </g>
                  </g>
                );
              })}
              </svg>
            </div>
          </div>
        )}

        {/* Panneau de détail sur place */}
        {selection && (
          <div
            role="region"
            aria-label="Détail de l'étape Waterfall"
            className="p-4 rounded-xl bg-zinc-950/70 border border-emerald-500/30 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                  Détail de la composante
                </div>
                <h3 className="text-sm font-semibold text-zinc-100 mt-0.5">
                  {selection.kind === 'anchor' ? selection.title : selection.step.label}
                </h3>
                <div className="text-xs font-mono tabular-nums text-zinc-300 mt-0.5">
                  {selection.kind === 'anchor' ? (
                    <span>
                      Valeur :{' '}
                      <strong className="text-zinc-100">
                        {formatEURGlobal(selection.value, { decimals: 2 })}
                      </strong>
                    </span>
                  ) : (
                    <span>
                      Impact :{' '}
                      <strong
                        className={
                          selection.step.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }
                      >
                        {formatAmountDisplay(selection.step.delta, 'EUR', isPrivate, {
                          showSign: true,
                          decimals: 2,
                        })}
                      </strong>{' '}
                      ({formatSignedPct(selection.step.sharePct)})
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelection(null)}
                aria-label="Fermer le détail Waterfall"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selection.kind === 'step' && selection.step.details.length > 0 && (
              <div className="divide-y divide-white/5 rounded-lg border border-white/10 bg-zinc-900/40">
                {selection.step.details.map((d, idx) => (
                  <div
                    key={`${d.label}-${idx}`}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-zinc-200">{d.label}</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        d.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatAmountDisplay(d.amount, 'EUR', isPrivate, {
                        showSign: true,
                        decimals: 2,
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <p className="text-[11px] text-zinc-400 leading-relaxed pretty-text">
          <strong className="text-zinc-300">Périmètre change USD :</strong> calculé sur les positions dont la devise de cotation directe est le dollar (USD). Les ETF cotés en EUR exposés au marché américain et les autres devises sont intégrés dans <em>Gains/Pertes marché</em>.
        </p>
      </CardContent>
    </Card>
  );
};

/* ============================================================================
 * 3. HEATMAP MENSUELLE DES RENDEMENTS — Base EUR
 * ========================================================================== */

interface SelectedHeatmapMonth {
  year: number;
  cell: HeatmapMonthCell;
}

export const MonthlyReturnsHeatmapCard: React.FC<{
  data: MonthlyHeatmapData;
  isMock?: boolean;
}> = ({ data, isMock = false }) => {
  const { isPrivate } = usePrivacy();
  const { resolvedTheme } = useUiPreferences();
  const isLight = resolvedTheme === 'light';

  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [selectedCell, setSelectedCell] = useState<SelectedHeatmapMonth | null>(null);

  const getCellStyle = (returnPct: number | null, isSelected: boolean): React.CSSProperties => {
    if (returnPct === null) {
      return {
        backgroundColor: isLight ? '#f1f5f9' : 'rgba(39, 39, 42, 0.45)',
        color: isLight ? '#475569' : '#a1a1aa',
        borderColor: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.06)',
      };
    }

    const intensity = Math.min(1, Math.abs(returnPct) / 3.5);
    if (returnPct > 0) {
      return {
        backgroundColor: isLight
          ? `rgba(16, 185, 129, ${(0.12 + intensity * 0.18).toFixed(2)})`
          : `rgba(16, 185, 129, ${(0.12 + intensity * 0.2).toFixed(2)})`,
        color: isLight ? '#065f46' : '#6ee7b7',
        borderColor: isSelected
          ? isLight
            ? '#059669'
            : '#34d399'
          : isLight
            ? 'rgba(5, 150, 105, 0.35)'
            : 'rgba(16, 185, 129, 0.3)',
      };
    }
    if (returnPct < 0) {
      return {
        backgroundColor: isLight
          ? `rgba(225, 29, 72, ${(0.1 + intensity * 0.16).toFixed(2)})`
          : `rgba(244, 63, 94, ${(0.12 + intensity * 0.2).toFixed(2)})`,
        color: isLight ? '#9f1239' : '#fda4af',
        borderColor: isSelected
          ? isLight
            ? '#be123c'
            : '#fb7185'
          : isLight
            ? 'rgba(190, 18, 60, 0.3)'
            : 'rgba(244, 63, 94, 0.3)',
      };
    }

    return {
      backgroundColor: isLight ? '#f8fafc' : 'rgba(39, 39, 42, 0.5)',
      color: isLight ? '#334155' : '#d4d4d8',
      borderColor: isLight ? 'rgba(15, 23, 42, 0.1)' : 'rgba(255, 255, 255, 0.1)',
    };
  };

  const stickyBgStyle: React.CSSProperties = {
    backgroundColor: isLight ? '#ffffff' : '#18181b',
  };

  return (
    <Card className="bg-zinc-900/60 border-white/10">
      <CardHeader className="pb-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base sm:text-lg font-semibold flex items-center gap-2 text-zinc-100">
                <Calendar className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Heatmap Mensuelle des Rendements</span>
              </CardTitle>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-zinc-800 text-zinc-300 border border-white/10">
                Base EUR
              </span>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-zinc-800/60 text-zinc-300 border border-white/10">
                {data.method === 'twr' ? 'TWR' : 'Modified Dietz'}
              </span>
              {isMock && (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/30">
                  Données simulées
                </span>
              )}
            </div>
            <CardDescription className="text-xs text-zinc-400">
              Rendements mensuels nets d&apos;apports et de retraits (Total annuel en composition géométrique, hors PEA Enfants). Cliquez sur un mois pour le résumé détaillé.
            </CardDescription>
          </div>

          <button
            type="button"
            aria-pressed={viewMode === 'table'}
            onClick={() => setViewMode((v) => (v === 'chart' ? 'table' : 'chart'))}
            className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 transition-colors cursor-pointer shrink-0 self-start"
          >
            <Table2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{viewMode === 'table' ? 'Voir la grille' : 'Voir en tableau'}</span>
          </button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {data.years.length === 0 ? (
          <div className="p-6 rounded-xl bg-zinc-950/60 border border-white/10 text-center text-xs text-zinc-400">
            Historique insuffisant pour afficher la heatmap mensuelle des rendements.
          </div>
        ) : viewMode === 'table' ? (
          <div
            tabIndex={0}
            role="region"
            aria-label="Tableau des rendements mensuels"
            className="overflow-x-auto custom-scrollbar rounded-xl border border-white/10 max-h-[380px] overflow-y-auto"
          >
            <table className="w-full text-left text-xs text-zinc-300">
              <caption className="sr-only">
                Rendements mensuels nets d&apos;apports en EUR
              </caption>
              <thead className="bg-zinc-950/90 sticky top-0 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-white/10 z-10">
                <tr>
                  <th scope="col" className="px-4 py-3">Année</th>
                  <th scope="col" className="px-4 py-3">Mois</th>
                  <th scope="col" className="px-4 py-3 text-right">Rendement net (%)</th>
                  <th scope="col" className="px-4 py-3 text-right">Gain / Perte (EUR)</th>
                  <th scope="col" className="px-4 py-3 text-right">Apports nets (EUR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.years.flatMap((yr) =>
                  yr.months.map((cell) => {
                    const pos = (cell.returnPct ?? 0) >= 0;
                    return (
                      <tr
                        key={`${yr.year}-${cell.month}`}
                        className="hover:bg-zinc-800/30 transition-colors"
                      >
                        <td className="px-4 py-2 font-mono font-semibold text-zinc-100">
                          {yr.year}
                        </td>
                        <td className="px-4 py-2 text-zinc-300">
                          {MONTH_FULL_LABELS[cell.month - 1]}
                        </td>
                        <td
                          className={`px-4 py-2 text-right font-mono tabular-nums font-semibold ${
                            cell.returnPct === null
                              ? 'text-zinc-400'
                              : pos
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                          }`}
                        >
                          {formatSignedPct(cell.returnPct)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-zinc-200">
                          {cell.deltaAmountEur === null
                            ? '—'
                            : formatAmountDisplay(cell.deltaAmountEur, 'EUR', isPrivate, {
                                showSign: true,
                                decimals: 2,
                              })}
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-zinc-300">
                          {cell.netContributionsEur === null
                            ? '—'
                            : formatAmountDisplay(cell.netContributionsEur, 'EUR', isPrivate, {
                                showSign: true,
                                decimals: 2,
                              })}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px] text-zinc-400 sm:hidden">
              <span>Faites glisser horizontalement ou basculez en tableau</span>
              <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </div>
            <div
              tabIndex={0}
              role="region"
              aria-label="Grille heatmap mensuelle des rendements"
              className="overflow-x-auto custom-scrollbar rounded-xl border border-white/10"
            >
              <table className="w-full border-collapse text-xs">
                <caption className="sr-only">
                  Grille des rendements mensuels nets par année
                </caption>
              <thead>
                <tr className="border-b border-white/10 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  <th
                    scope="col"
                    style={stickyBgStyle}
                    className="sticky left-0 z-10 px-3 py-2.5 text-left border-r border-white/10 min-w-[72px]"
                  >
                    Année
                  </th>
                  {MONTH_SHORT_LABELS.map((m) => (
                    <th key={m} scope="col" className="px-2 py-2.5 text-center min-w-[68px]">
                      {m}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2.5 text-right min-w-[92px] border-l border-white/10">
                    Total annuel
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.years.map((yr) => (
                  <tr key={yr.year}>
                    <th
                      scope="row"
                      style={stickyBgStyle}
                      className="sticky left-0 z-10 px-3 py-2.5 text-left font-mono font-bold text-zinc-100 border-r border-white/10"
                    >
                      {yr.year}
                    </th>

                    {yr.months.map((cell) => {
                      const isSelected =
                        selectedCell?.year === yr.year && selectedCell.cell.month === cell.month;
                      const style = getCellStyle(cell.returnPct, isSelected);
                      const monthName = MONTH_FULL_LABELS[cell.month - 1];

                      return (
                        <td key={cell.month} className="p-1 text-center">
                          {cell.returnPct === null ? (
                            <div
                              style={style}
                              className="px-1.5 py-2 rounded-lg border font-mono tabular-nums text-[11px]"
                              aria-label={`${monthName} ${yr.year} : donnée manquante`}
                            >
                              —
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              aria-label={`${monthName} ${yr.year} : ${formatSignedPct(
                                cell.returnPct
                              )}`}
                              onClick={() =>
                                setSelectedCell((prev) =>
                                  prev?.year === yr.year && prev.cell.month === cell.month
                                    ? null
                                    : { year: yr.year, cell }
                                )
                              }
                              style={style}
                              className={`w-full px-1.5 py-2 rounded-lg border font-mono tabular-nums text-[11px] font-semibold transition-transform cursor-pointer hover:scale-[1.03] ${
                                isSelected ? 'ring-2 ring-emerald-400' : ''
                              }`}
                            >
                              {formatSignedPct(cell.returnPct)}
                            </button>
                          )}
                        </td>
                      );
                    })}

                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold border-l border-white/10 whitespace-nowrap">
                      <span
                        className={
                          yr.ytdReturnPct === null
                            ? 'text-zinc-400'
                            : yr.ytdReturnPct >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                        }
                      >
                        {formatSignedPct(yr.ytdReturnPct)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {/* Résumé détaillé du mois cliqué */}
        {selectedCell && (
          <div
            role="region"
            aria-label="Résumé détaillé du mois sélectionné"
            className="p-4 rounded-xl bg-zinc-950/70 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                Résumé mensuel — {MONTH_FULL_LABELS[selectedCell.cell.month - 1]} {selectedCell.year}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                <span>
                  Rendement net :{' '}
                  <strong
                    className={`font-mono tabular-nums ${
                      (selectedCell.cell.returnPct ?? 0) >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {formatSignedPct(selectedCell.cell.returnPct)}
                  </strong>
                </span>
                <span>
                  Gain / Perte :{' '}
                  <strong className="font-mono tabular-nums text-zinc-100">
                    {selectedCell.cell.deltaAmountEur === null
                      ? '—'
                      : formatAmountDisplay(selectedCell.cell.deltaAmountEur, 'EUR', isPrivate, {
                          showSign: true,
                          decimals: 2,
                        })}
                  </strong>
                </span>
                <span>
                  Apports nets :{' '}
                  <strong className="font-mono tabular-nums text-zinc-200">
                    {selectedCell.cell.netContributionsEur === null
                      ? '—'
                      : formatAmountDisplay(
                          selectedCell.cell.netContributionsEur,
                          'EUR',
                          isPrivate,
                          {
                            showSign: true,
                            decimals: 2,
                          }
                        )}
                  </strong>
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSelectedCell(null)}
              aria-label="Fermer le résumé mensuel"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer self-end sm:self-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
