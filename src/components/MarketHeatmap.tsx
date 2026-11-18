import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './ui/card';
import { TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight, Layers, Maximize2, Sparkles } from 'lucide-react';
import { usePrivacy } from '../context/PrivacyContext';

export interface HeatmapItem {
  id: string;
  name: string;
  ticker: string;
  currentValue: number;
  weightPct: number;
  changeDayPct: number;
  changeDayEur: number;
  capitalGainPct?: number;
  totalReturnPct?: number;
}

interface MarketHeatmapProps {
  items: HeatmapItem[];
  title?: string;
  description?: string;
  onSelectItem?: (item: HeatmapItem) => void;
}

function formatEUR(val: number): string {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(val);
}

function formatPct(val: number): string {
  const formatted = Math.abs(val).toFixed(2) + '%';
  return val > 0 ? `+${formatted}` : val < 0 ? `-${formatted}` : formatted;
}

// Function returning dynamic background color according to daily % change
function getTileColor(pct: number): { bg: string; border: string; text: string } {
  if (pct >= 4) {
    return { bg: 'bg-emerald-600', border: 'border-emerald-400', text: 'text-white' };
  }
  if (pct >= 2) {
    return { bg: 'bg-emerald-700', border: 'border-emerald-500', text: 'text-emerald-50' };
  }
  if (pct >= 0.5) {
    return { bg: 'bg-emerald-800/90', border: 'border-emerald-600', text: 'text-emerald-100' };
  }
  if (pct > 0) {
    return { bg: 'bg-emerald-950/80', border: 'border-emerald-700/60', text: 'text-emerald-200' };
  }
  if (pct === 0) {
    return { bg: 'bg-zinc-800/80', border: 'border-zinc-700', text: 'text-zinc-300' };
  }
  if (pct > -0.5) {
    return { bg: 'bg-red-950/70', border: 'border-red-800/60', text: 'text-red-200' };
  }
  if (pct > -2) {
    return { bg: 'bg-rose-900/90', border: 'border-rose-700', text: 'text-rose-100' };
  }
  if (pct > -4) {
    return { bg: 'bg-rose-700', border: 'border-rose-500', text: 'text-white' };
  }
  return { bg: 'bg-red-600', border: 'border-red-400', text: 'text-white' };
}

export default function MarketHeatmap({
  items,
  title = "Heatmap Quotidienne du Portefeuille",
  description = "Mosaïque pondérée par la valorisation de chaque ligne boursière (style Finviz / S&P 500 Map)",
  onSelectItem,
}: MarketHeatmapProps) {
  const { isPrivate } = usePrivacy();
  const [metricMode, setMetricMode] = useState<'dayChange' | 'totalReturn'>('dayChange');

  // Filter out zero-value or inactive items and sort by weight descending
  const validItems = items
    .filter((item) => item.currentValue > 0)
    .sort((a, b) => b.currentValue - a.currentValue);

  const totalValue = validItems.reduce((acc, it) => acc + it.currentValue, 0);

  // Market sentiment stats
  const upCount = validItems.filter((i) => i.changeDayPct > 0).length;
  const downCount = validItems.filter((i) => i.changeDayPct < 0).length;
  const neutralCount = validItems.filter((i) => i.changeDayPct === 0).length;

  return (
    <Card className="bg-zinc-900/70 border-white/10 overflow-hidden">
      <CardHeader className="pb-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2 text-white">
              <Layers className="w-4 h-4 text-emerald-400" />
              <span>{title}</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono">
                {validItems.length} lignes
              </span>
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400 mt-1">
              {description}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Sentiment pill */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-950 border border-white/10 text-[11px] font-mono">
              <span className="text-emerald-400 font-bold">{upCount} ↗</span>
              <span className="text-zinc-600">|</span>
              <span className="text-zinc-400">{neutralCount} =</span>
              <span className="text-zinc-600">|</span>
              <span className="text-red-400 font-bold">{downCount} ↘</span>
            </div>

            {/* Metric Mode Toggle */}
            <div className="flex items-center bg-zinc-950 p-1 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setMetricMode('dayChange')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  metricMode === 'dayChange'
                    ? 'bg-emerald-500 text-zinc-950 font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Variation Jour
              </button>
              <button
                type="button"
                onClick={() => setMetricMode('totalReturn')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  metricMode === 'totalReturn'
                    ? 'bg-emerald-500 text-zinc-950 font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Gain Global
              </button>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {/* Heatmap Legend Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-white/5 text-[10px] text-zinc-400">
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-red-600 inline-block" />
            <span>&lt; -4%</span>
            <span className="w-2.5 h-2.5 rounded-sm bg-rose-700 inline-block ml-1" />
            <span>-2%</span>
            <span className="w-2.5 h-2.5 rounded-sm bg-zinc-800 inline-block ml-1" />
            <span>0%</span>
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-800 inline-block ml-1" />
            <span>+1%</span>
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 inline-block ml-1" />
            <span>&gt; +4%</span>
          </div>
          <div className="text-zinc-500">
            Taille de la tuile = poids dans le portefeuille (€)
          </div>
        </div>

        {/* Heatmap Layout with Flex-Wrap and Proportional Flex-Grow */}
        <div className="flex flex-wrap gap-2 min-h-[380px] p-2 bg-zinc-950/70 rounded-2xl border border-white/5">
          {validItems.map((pos) => {
            const weight = totalValue > 0 ? (pos.currentValue / totalValue) * 100 : 0;
            const targetPct = metricMode === 'dayChange' ? pos.changeDayPct : (pos.totalReturnPct ?? pos.changeDayPct);
            const { bg, border, text } = getTileColor(targetPct);

            // Calculate responsive tile sizing based on weight
            // min width ensures text stays readable
            let flexBasis = 'calc(10% - 8px)';
            let minHeight = '72px';
            if (weight >= 15) {
              flexBasis = 'calc(32% - 8px)';
              minHeight = '120px';
            } else if (weight >= 8) {
              flexBasis = 'calc(24% - 8px)';
              minHeight = '100px';
            } else if (weight >= 4) {
              flexBasis = 'calc(16% - 8px)';
              minHeight = '84px';
            }

            return (
              <motion.button
                type="button"
                key={pos.id || pos.ticker || pos.name}
                layout
                whileHover={{ scale: 1.02, zIndex: 10 }}
                transition={{ duration: 0.15 }}
                onClick={() => onSelectItem && onSelectItem(pos)}
                style={{
                  flexGrow: Math.max(1, Math.round(weight * 3)),
                  flexBasis: flexBasis,
                  minHeight: minHeight,
                }}
                className={`text-left group relative p-2.5 rounded-xl border ${border} ${bg} ${text} flex flex-col justify-between cursor-pointer transition-all shadow-sm hover:shadow-lg overflow-hidden select-none`}
                title={`${pos.name} (${pos.ticker}) : ${pos.weightPct.toFixed(1)}% du portefeuille | ${isPrivate ? '•••• €' : formatEUR(pos.currentValue)} | Jour : ${formatPct(pos.changeDayPct)}`}
              >
                {/* Header: Ticker & Weight */}
                <div className="flex items-start justify-between gap-1 w-full">
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-xs sm:text-sm tracking-tight truncate block">
                      {pos.ticker || pos.name.substring(0, 5)}
                    </span>
                    <span className="text-[10px] opacity-80 truncate block leading-tight">
                      {pos.name}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono opacity-75 font-semibold shrink-0">
                    {weight.toFixed(1)}%
                  </span>
                </div>

                {/* Bottom: Performance & Value */}
                <div className="mt-2 pt-1 border-t border-white/10 flex items-end justify-between gap-1 w-full">
                  <div className="font-mono text-xs sm:text-sm font-black flex items-center gap-0.5">
                    {targetPct >= 0 ? (
                      <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{formatPct(targetPct)}</span>
                  </div>

                  <div className="text-[10px] font-mono opacity-85 text-right font-medium">
                    {isPrivate ? '•••• €' : formatEUR(pos.currentValue)}
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
