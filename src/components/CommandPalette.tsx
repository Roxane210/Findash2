import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  X,
  ArrowRight,
  LineChart,
  Bitcoin,
  Building2,
  Compass,
  Users,
  Scale,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Maximize2,
  Minimize2,
  RefreshCw,
  Save,
  Calculator,
} from 'lucide-react';
import { usePortfolioTotals, GlobalSearchItem } from '../context/PortfolioTotalsContext';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { useUiPreferences } from '../context/UiPreferencesContext';
import { NativeDialog } from './ui/NativeDialog';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
}

type QuickActionIcon =
  | 'tax'
  | 'privacy'
  | 'theme'
  | 'density'
  | 'sync'
  | 'snapshot'
  | 'simulator';

interface QuickActionEntry {
  kind: 'action';
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  badge: string;
  icon: QuickActionIcon;
  run: () => void;
}

interface SearchIndexEntry {
  kind: 'item';
  id: string;
  item: GlobalSearchItem;
}

type PaletteEntry = QuickActionEntry | SearchIndexEntry;

function getOptionId(index: number): string {
  return `command-palette-option-${index}`;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { searchIndex, forceSyncAll, isSyncing } = usePortfolioTotals();
  const { isPrivate, togglePrivacy, taxMode, toggleTaxMode } = usePrivacy();
  const { resolvedTheme, setThemePreference, density, setDensity } = useUiPreferences();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const quickActions = useMemo<QuickActionEntry[]>(
    () => [
      {
        kind: 'action',
        id: 'action-toggle-tax-mode',
        title: "Basculer l'affichage Brut / Net fiscal",
        subtitle:
          taxMode === 'net'
            ? 'Mode actif : Net de fiscalité latente → passer en Patrimoine Brut'
            : 'Mode actif : Patrimoine Brut → passer en Net de fiscalité latente',
        keywords: 'action rapide fiscalite brut net impot pfu ps',
        badge: taxMode === 'net' ? 'Net fiscal' : 'Brut',
        icon: 'tax',
        run: () => toggleTaxMode(),
      },
      {
        kind: 'action',
        id: 'action-toggle-privacy',
        title: 'Activer / Désactiver le Mode Discret (EUR & USD)',
        subtitle: isPrivate
          ? 'Révéler les montants en EUR et USD sur tout le tableau de bord'
          : 'Masquer immédiatement tous les montants sensibles (EUR & USD)',
        keywords: 'action rapide discret confidentialite masquer cacher eur usd privacy',
        badge: isPrivate ? 'Masqué' : 'Visible',
        icon: 'privacy',
        run: () => togglePrivacy(),
      },
      {
        kind: 'action',
        id: 'action-toggle-theme',
        title: 'Basculer le thème Clair / Sombre',
        subtitle:
          resolvedTheme === 'dark'
            ? 'Thème actif : Sombre → passer au thème Clair'
            : 'Thème actif : Clair → passer au thème Sombre',
        keywords: 'action rapide theme apparence clair sombre dark light',
        badge: resolvedTheme === 'dark' ? 'Sombre' : 'Clair',
        icon: 'theme',
        run: () => setThemePreference(resolvedTheme === 'dark' ? 'light' : 'dark'),
      },
      {
        kind: 'action',
        id: 'action-toggle-density',
        title: 'Basculer la densité Confort / Compact',
        subtitle:
          density === 'compact'
            ? 'Densité active : Compact → passer en mode Confort'
            : 'Densité active : Confort → passer en mode Compact',
        keywords: 'action rapide densite confort compact espacement tableaux cartes',
        badge: density === 'compact' ? 'Compact' : 'Confort',
        icon: 'density',
        run: () => setDensity(density === 'compact' ? 'comfort' : 'compact'),
      },
      {
        kind: 'action',
        id: 'action-force-sync',
        title: 'Synchroniser toutes les feuilles maintenant',
        subtitle: isSyncing
          ? 'Synchronisation Google Sheets en cours…'
          : 'Purger le cache serveur et rafraîchir toutes les enveloppes',
        keywords: 'action rapide sync synchroniser rafraichir google sheets cache',
        badge: isSyncing ? 'Sync…' : 'Live',
        icon: 'sync',
        run: () => {
          if (!isSyncing) {
            void forceSyncAll();
          }
        },
      },
      {
        kind: 'action',
        id: 'action-snapshot-patrimoine',
        title: 'Figer le patrimoine (Enregistrer un relevé daté)',
        subtitle: "Capturer l'état actuel du patrimoine dans l'onglet Historique",
        keywords: 'action rapide figer patrimoine snapshot releve historique sauvegarder',
        badge: 'Relevé',
        icon: 'snapshot',
        run: () => navigate('/?snapshot=1'),
      },
      {
        kind: 'action',
        id: 'action-simulate-contribution',
        title: 'Simuler mon prochain versement (Allocation & PEA)',
        subtitle: 'Répartir votre prochain apport entre ETF, actions et enveloppes PEA',
        keywords: 'action rapide simuler simulation versement apport allocation etf pea outil',
        badge: 'Outil',
        icon: 'simulator',
        run: () => navigate('/actions-globales#simulateur-versement'),
      },
    ],
    [
      taxMode,
      toggleTaxMode,
      isPrivate,
      togglePrivacy,
      resolvedTheme,
      setThemePreference,
      density,
      setDensity,
      isSyncing,
      forceSyncAll,
      navigate,
    ]
  );

  const filteredEntries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      const actionEntries: PaletteEntry[] = quickActions;
      const itemEntries: PaletteEntry[] = searchIndex
        .slice(0, 10)
        .map((item) => ({ kind: 'item', id: item.id, item }));
      return [...actionEntries, ...itemEntries];
    }

    const matchingActions: PaletteEntry[] = quickActions.filter((action) => {
      const hay = `${action.title} ${action.subtitle} ${action.keywords} ${action.badge}`.toLowerCase();
      return hay.includes(q);
    });

    const matchingItems: PaletteEntry[] = searchIndex
      .filter((item) => {
        const hay = `${item.title} ${item.subtitle} ${item.ticker || ''} ${item.category}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 20)
      .map((item) => ({ kind: 'item', id: item.id, item }));

    return [...matchingActions, ...matchingItems];
  }, [query, quickActions, searchIndex]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const safeActiveIndex =
    filteredEntries.length > 0 ? Math.min(activeIndex, filteredEntries.length - 1) : -1;
  const activeOptionId = safeActiveIndex >= 0 ? getOptionId(safeActiveIndex) : undefined;

  useEffect(() => {
    if (!isOpen || !activeOptionId) return;
    const activeEl = document.getElementById(activeOptionId);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, activeOptionId]);

  useEffect(() => {
    if (!isOpen) {
      setLiveAnnouncement('');
      return;
    }
    const timer = window.setTimeout(() => {
      const count = filteredEntries.length;
      if (count === 0) {
        setLiveAnnouncement(`Aucun résultat trouvé pour ${query.trim() || 'cette recherche'}.`);
      } else if (count === 1) {
        setLiveAnnouncement('1 résultat trouvé.');
      } else {
        setLiveAnnouncement(`${count} résultats trouvés.`);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [isOpen, filteredEntries.length, query]);

  const handleSelectEntry = useCallback(
    (entry: PaletteEntry) => {
      onClose();
      if (entry.kind === 'action') {
        entry.run();
        return;
      }
      navigate(entry.item.path);
    },
    [navigate, onClose]
  );

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredEntries.length > 0 ? (prev + 1) % filteredEntries.length : 0
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredEntries.length > 0
          ? (prev - 1 + filteredEntries.length) % filteredEntries.length
          : 0
      );
      return;
    }
    if (e.key === 'Home' && e.target === inputRef.current && filteredEntries.length > 0) {
      e.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (e.key === 'End' && e.target === inputRef.current && filteredEntries.length > 0) {
      e.preventDefault();
      setActiveIndex(filteredEntries.length - 1);
      return;
    }
    if (e.key === 'Enter') {
      const targetEl = e.target as HTMLElement | null;
      if (targetEl instanceof HTMLButtonElement && targetEl.getAttribute('role') !== 'option') {
        return;
      }
      if (safeActiveIndex >= 0 && filteredEntries[safeActiveIndex]) {
        e.preventDefault();
        handleSelectEntry(filteredEntries[safeActiveIndex]);
      }
    }
  };

  const renderCategoryIcon = (cat: GlobalSearchItem['category']) => {
    switch (cat) {
      case 'Action & ETF':
        return <LineChart className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />;
      case 'Suivi Enfant':
        return <Users className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />;
      case 'Crypto':
        return <Bitcoin className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />;
      case 'Crowdfunding':
        return <Building2 className="w-4 h-4 text-indigo-400 shrink-0" aria-hidden="true" />;
      default:
        return <Compass className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />;
    }
  };

  const renderQuickActionIcon = (icon: QuickActionIcon) => {
    switch (icon) {
      case 'tax':
        return <Scale className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />;
      case 'privacy':
        return isPrivate ? (
          <EyeOff className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
        ) : (
          <Eye className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
        );
      case 'theme':
        return resolvedTheme === 'dark' ? (
          <Sun className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
        ) : (
          <Moon className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
        );
      case 'density':
        return density === 'compact' ? (
          <Maximize2 className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
        ) : (
          <Minimize2 className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
        );
      case 'sync':
        return (
          <RefreshCw
            className={`w-4 h-4 text-emerald-400 shrink-0 ${isSyncing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        );
      case 'snapshot':
        return <Save className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />;
      case 'simulator':
        return <Calculator className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />;
    }
  };

  return (
    <NativeDialog
      isOpen={isOpen}
      onClose={onClose}
      variant="top"
      ariaLabel="Recherche rapide et actions rapides"
      className="w-full max-w-xl"
    >
      <div
        onKeyDown={handleContainerKeyDown}
        className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-zinc-800">
          <Search className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            role="combobox"
            aria-label="Rechercher un actif, un écran ou une action rapide"
            aria-autocomplete="list"
            aria-expanded={isOpen}
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeOptionId}
            placeholder="Rechercher une valeur (Sanofi, Nvidia, BTC), une vue ou une action rapide..."
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              aria-label="Effacer la recherche"
              title="Effacer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Échap — fermer la recherche"
            className="text-[11px] font-mono text-zinc-400 hover:text-zinc-200 px-2 py-1 rounded border border-zinc-800 cursor-pointer"
          >
            Échap
          </button>
        </div>

        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </div>

        <div
          id="command-palette-listbox"
          role="listbox"
          aria-label="Résultats de recherche et actions rapides"
          className="max-h-[380px] overflow-y-auto divide-y divide-zinc-800/50"
        >
          {filteredEntries.length === 0 ? (
            <div className="py-12 px-6 text-center text-sm text-zinc-500">
              Aucun actif, écran ni action rapide ne correspond à « {query} ».
            </div>
          ) : (
            filteredEntries.map((entry, idx) => {
              const isSelected = idx === safeActiveIndex;
              const optionId = getOptionId(idx);

              if (entry.kind === 'action') {
                return (
                  <button
                    key={entry.id}
                    id={optionId}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    tabIndex={-1}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelectEntry(entry)}
                    className={`w-full px-4 py-3 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-zinc-800/80' : 'hover:bg-zinc-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {renderQuickActionIcon(entry.icon)}
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-zinc-100 truncate">
                          {entry.title}
                        </div>
                        <div className="text-xs text-zinc-400 truncate mt-0.5">
                          {entry.subtitle}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 whitespace-nowrap">
                        {entry.badge}
                      </span>
                      <ArrowRight
                        className={`w-4 h-4 transition-transform ${
                          isSelected ? 'text-emerald-400 translate-x-0.5' : 'text-zinc-600'
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                );
              }

              const { item } = entry;
              return (
                <button
                  key={entry.id}
                  id={optionId}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={-1}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelectEntry(entry)}
                  className={`w-full px-4 py-3 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-zinc-800/80' : 'hover:bg-zinc-800/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {renderCategoryIcon(item.category)}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-zinc-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-xs text-zinc-400 truncate mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {item.valueEur !== undefined && item.valueEur > 0 && (
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isPrivate ? 'text-amber-400' : 'text-zinc-300'
                        }`}
                      >
                        {formatEURGlobal(item.valueEur, { decimals: 0 })}
                      </span>
                    )}
                    <ArrowRight
                      className={`w-4 h-4 transition-transform ${
                        isSelected ? 'text-emerald-400 translate-x-0.5' : 'text-zinc-600'
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-zinc-950/70 border-t border-zinc-800/80 flex items-center justify-between text-[11px] text-zinc-500">
          <span>Navigation : ↑ ↓ · Exécuter / Ouvrir : Entrée</span>
          <span className="tabular-nums">
            {filteredEntries.length} résultat{filteredEntries.length > 1 ? 's' : ''} · Actions rapides &amp; Actifs
          </span>
        </div>
      </div>
    </NativeDialog>
  );
};
