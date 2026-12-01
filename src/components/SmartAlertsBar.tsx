import React, { memo, useId, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Info,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { usePrivacy } from '../context/PrivacyContext';
import {
  MAX_SMART_ALERTS,
  buildSmartAlerts,
  type SmartAlertItem,
  type SmartAlertSeverity,
  type SmartAlertsInput,
} from '../services/bilanVivantEngine';

export interface SmartAlertsBarProps {
  alertsInput: SmartAlertsInput;
  isLoading?: boolean;
}

interface SeverityVisualStyle {
  cardClass: string;
  badgeClass: string;
  iconBgClass: string;
  ctaClass: string;
}

function getSeverityVisualStyle(severity: SmartAlertSeverity): SeverityVisualStyle {
  switch (severity) {
    case 'action':
      return {
        cardClass: 'border-emerald-500/30 bg-zinc-900/60',
        badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        iconBgClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
        ctaClass: 'text-emerald-400 hover:text-emerald-300',
      };
    case 'opportunity':
      return {
        cardClass: 'border-blue-500/30 bg-zinc-900/60',
        badgeClass: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
        iconBgClass: 'bg-blue-500/15 text-blue-400 border-blue-500/25',
        ctaClass: 'text-blue-400 hover:text-blue-300',
      };
    case 'optimal':
      return {
        cardClass: 'border-emerald-500/25 bg-zinc-900/60',
        badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
        iconBgClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
        ctaClass: 'text-emerald-400 hover:text-emerald-300',
      };
    case 'attention':
      return {
        cardClass: 'border-amber-500/35 bg-zinc-900/60',
        badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        iconBgClass: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
        ctaClass: 'text-amber-400 hover:text-amber-300',
      };
    case 'alerte':
      return {
        cardClass: 'border-rose-500/40 bg-zinc-900/60',
        badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/35',
        iconBgClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
        ctaClass: 'text-rose-400 hover:text-rose-300',
      };
    case 'info':
      return {
        cardClass: 'border-white/10 bg-zinc-900/60',
        badgeClass: 'bg-zinc-800/80 text-zinc-300 border-white/10',
        iconBgClass: 'bg-zinc-800/80 text-zinc-300 border-white/10',
        ctaClass: 'text-emerald-400 hover:text-emerald-300',
      };
  }
}

function getCategoryIcon(
  alert: SmartAlertItem
): React.ComponentType<{ className?: string }> {
  if (alert.category === 'monthly_capacity') return Wallet;
  if (alert.category === 'fx_eur_usd') return ArrowLeftRight;
  if (alert.severity === 'alerte') return AlertCircle;
  if (alert.severity === 'attention') return AlertTriangle;
  if (alert.severity === 'optimal') return CheckCircle2;
  return Info;
}

const EURO_AMOUNT_PATTERN = /[+-]?\d[\d\s\u00A0\u202F.,]*\s*€/g;

function maskPrivateEuroText(text: string): string {
  return text.replace(EURO_AMOUNT_PATTERN, '•••• €');
}

/**
 * Étage 2 — Barre d'alertes intelligentes (max 3 cartes priorisées) alimentée par `buildSmartAlerts`.
 */
const SmartAlertsBarBase: React.FC<SmartAlertsBarProps> = ({
  alertsInput,
  isLoading = false,
}) => {
  const { isPrivate } = usePrivacy();
  const headingId = useId();

  const alerts = useMemo(
    () => buildSmartAlerts(alertsInput).slice(0, MAX_SMART_ALERTS),
    [alertsInput]
  );

  if (isLoading && alerts.length === 0) {
    return (
      <section aria-labelledby={headingId} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            id={headingId}
            className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-2"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>Signaux du Copilote</span>
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl bg-zinc-900/50 border border-white/10 animate-pulse motion-reduce:animate-none"
            />
          ))}
        </div>
      </section>
    );
  }

  if (alerts.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id={headingId}
          className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-2"
        >
          <Sparkles className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          <span>Signaux clés du mois</span>
        </h2>
        <span className="text-[11px] font-mono tabular-nums text-zinc-400">
          {alerts.length}/{MAX_SMART_ALERTS} priorités
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {alerts.map((alert) => {
          const style = getSeverityVisualStyle(alert.severity);
          const Icon = getCategoryIcon(alert);
          const shouldMaskEuro = isPrivate && alert.category === 'monthly_capacity';
          const displayTitle = shouldMaskEuro ? maskPrivateEuroText(alert.title) : alert.title;
          const displayMessage = shouldMaskEuro ? maskPrivateEuroText(alert.message) : alert.message;
          const displayBadge =
            alert.metricBadge && shouldMaskEuro
              ? maskPrivateEuroText(alert.metricBadge)
              : alert.metricBadge;

          return (
            <article
              key={alert.id}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 backdrop-blur-sm shadow-sm transition-colors ${style.cardClass}`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`p-1.5 rounded-lg border shrink-0 ${style.iconBgClass}`}
                      aria-hidden="true"
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <h3 className="text-sm font-semibold text-zinc-100 leading-snug">
                      {displayTitle}
                    </h3>
                  </div>

                  {displayBadge && (
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums font-semibold border shrink-0 whitespace-nowrap ${style.badgeClass}`}
                    >
                      {displayBadge}
                    </span>
                  )}
                </div>

                <p className="text-xs text-zinc-400 leading-relaxed pretty-text">
                  {displayMessage}
                </p>
              </div>

              {alert.ctaLabel && alert.ctaPath && (
                <div className="pt-1">
                  <Link
                    to={alert.ctaPath}
                    aria-label={`${alert.ctaLabel} — ${displayTitle}`}
                    className={`inline-flex items-center gap-1.5 min-h-[36px] text-xs font-semibold transition-colors ${style.ctaClass}`}
                  >
                    <span>{alert.ctaLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};

export const SmartAlertsBar = memo(SmartAlertsBarBase);
SmartAlertsBar.displayName = 'SmartAlertsBar';

export default SmartAlertsBar;
