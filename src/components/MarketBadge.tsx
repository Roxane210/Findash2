import React from 'react';

export interface MarketStatus {
  isOpen: boolean;
  name: string;
  shortName: string;
  openTimeStr: string;
  closeTimeStr: string;
  timezone: string;
  timeUntilNextEvent: string;
}

/**
 * Calculates current market operational status for Euronext Paris and US Wall Street (NYSE/Nasdaq)
 */
export function getMarketStatuses(): { paris: MarketStatus; us: MarketStatus } {
  const now = new Date();

  // 1. Euronext Paris (Europe/Paris)
  // Trading hours: Mon-Fri 09:00 - 17:30 CET/CEST
  const parisParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Paris',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(now);

  const parisDay = parisParts.find((p) => p.type === 'weekday')?.value;
  const parisHour = Number(parisParts.find((p) => p.type === 'hour')?.value || 0);
  const parisMinute = Number(parisParts.find((p) => p.type === 'minute')?.value || 0);
  const parisTotalMinutes = parisHour * 60 + parisMinute;

  const isParisWeekend = parisDay === 'Sat' || parisDay === 'Sun';
  const isParisOpen = !isParisWeekend && parisTotalMinutes >= 9 * 60 && parisTotalMinutes < 17 * 60 + 30;

  // 2. Wall Street (America/New_York)
  // Trading hours: Mon-Fri 09:30 - 16:00 EST/EDT
  const usParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(now);

  const usDay = usParts.find((p) => p.type === 'weekday')?.value;
  const usHour = Number(usParts.find((p) => p.type === 'hour')?.value || 0);
  const usMinute = Number(usParts.find((p) => p.type === 'minute')?.value || 0);
  const usTotalMinutes = usHour * 60 + usMinute;

  const isUsWeekend = usDay === 'Sat' || usDay === 'Sun';
  const isUsOpen = !isUsWeekend && usTotalMinutes >= 9 * 60 + 30 && usTotalMinutes < 16 * 60;

  return {
    paris: {
      isOpen: isParisOpen,
      name: 'Euronext Paris',
      shortName: 'Paris',
      openTimeStr: '09:00',
      closeTimeStr: '17:30',
      timezone: 'CET',
      timeUntilNextEvent: isParisOpen ? 'Ferme à 17h30' : 'Ouvre à 09h00',
    },
    us: {
      isOpen: isUsOpen,
      name: 'Wall Street (NYSE / Nasdaq)',
      shortName: 'Wall Street',
      openTimeStr: '09:30 (15:30 FR)',
      closeTimeStr: '16:00 (22:00 FR)',
      timezone: 'EST',
      timeUntilNextEvent: isUsOpen ? 'Ferme à 22h00 FR' : 'Ouvre à 15h30 FR',
    },
  };
}

interface MarketBadgeProps {
  market: 'paris' | 'us' | 'all';
  compact?: boolean;
  className?: string;
}

export const MarketBadge: React.FC<MarketBadgeProps> = ({
  market,
  compact = false,
  className = '',
}) => {
  const statuses = getMarketStatuses();

  if (market === 'all') {
    return (
      <div className={`flex items-center gap-2 ${className}`}>
        {/* Paris Badge */}
        <div
          title={`Euronext Paris: ${statuses.paris.isOpen ? 'Ouvert' : 'Fermé'} (${statuses.paris.timeUntilNextEvent})`}
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
            statuses.paris.isOpen
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
              : 'bg-zinc-900 text-zinc-400 border-zinc-800'
          }`}
        >
          <span className="relative flex h-2 w-2">
            {statuses.paris.isOpen && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                statuses.paris.isOpen ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            ></span>
          </span>
          <span className="font-semibold text-zinc-200">Paris</span>
          <span className="text-[10px] opacity-80">
            {statuses.paris.isOpen ? 'Ouvert' : 'Fermé'}
          </span>
        </div>

        {/* Wall Street Badge */}
        <div
          title={`Wall Street (NYSE/Nasdaq): ${statuses.us.isOpen ? 'Ouvert' : 'Fermé'} (${statuses.us.timeUntilNextEvent})`}
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
            statuses.us.isOpen
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
              : 'bg-zinc-900 text-zinc-400 border-zinc-800'
          }`}
        >
          <span className="relative flex h-2 w-2">
            {statuses.us.isOpen && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                statuses.us.isOpen ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            ></span>
          </span>
          <span className="font-semibold text-zinc-200">Wall Street</span>
          <span className="text-[10px] opacity-80">
            {statuses.us.isOpen ? 'Ouvert' : 'Fermé'}
          </span>
        </div>
      </div>
    );
  }

  const target = market === 'paris' ? statuses.paris : statuses.us;

  return (
    <div
      title={`${target.name}: ${target.isOpen ? 'Marché Ouvert' : 'Marché Fermé'} (${target.timeUntilNextEvent})`}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
        target.isOpen
          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
          : 'bg-zinc-900/90 text-zinc-400 border-zinc-800'
      } ${className}`}
    >
      <span className="relative flex h-1.5 w-1.5">
        {target.isOpen && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
        )}
        <span
          className={`relative inline-flex rounded-full h-1.5 w-1.5 ${
            target.isOpen ? 'bg-emerald-500' : 'bg-rose-500'
          }`}
        ></span>
      </span>
      <span>{compact ? (target.isOpen ? '🟢 Ouvert' : '🔴 Fermé') : `${target.shortName} ${target.isOpen ? 'Ouvert' : 'Fermé'}`}</span>
    </div>
  );
};

export default MarketBadge;
