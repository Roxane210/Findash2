import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, ArrowRight, LineChart, Bitcoin, Building2, Compass, Users } from 'lucide-react';
import { usePortfolioTotals, GlobalSearchItem } from '../context/PortfolioTotalsContext';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { searchIndex } = usePortfolioTotals();
  const { isPrivate } = usePrivacy();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return searchIndex.slice(0, 14);
    }
    return searchIndex
      .filter((item) => {
        const hay = `${item.title} ${item.subtitle} ${item.ticker || ''} ${item.category}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 20);
  }, [query, searchIndex]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filteredItems.length > 0 ? (prev + 1) % filteredItems.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredItems.length > 0 ? (prev - 1 + filteredItems.length) % filteredItems.length : 0
        );
      } else if (e.key === 'Enter' && filteredItems[activeIndex]) {
        e.preventDefault();
        handleSelect(filteredItems[activeIndex]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, filteredItems, activeIndex]);

  if (!isOpen) return null;

  const handleSelect = (item: GlobalSearchItem) => {
    onClose();
    navigate(item.path);
  };

  const renderCategoryIcon = (cat: GlobalSearchItem['category']) => {
    switch (cat) {
      case 'Action & ETF':
        return <LineChart className="w-4 h-4 text-emerald-400 shrink-0" />;
      case 'Suivi Enfant':
        return <Users className="w-4 h-4 text-sky-400 shrink-0" />;
      case 'Crypto':
        return <Bitcoin className="w-4 h-4 text-amber-400 shrink-0" />;
      case 'Crowdfunding':
        return <Building2 className="w-4 h-4 text-indigo-400 shrink-0" />;
      default:
        return <Compass className="w-4 h-4 text-zinc-400 shrink-0" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Recherche rapide"
    >
      <div
        className="w-full max-w-xl bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-zinc-800">
          <Search className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher une valeur (Sanofi, Air Liquide, Nvidia, BTC), un projet ou une vue..."
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              title="Effacer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-mono text-zinc-400 hover:text-zinc-200 px-2 py-1 rounded border border-zinc-800 cursor-pointer"
          >
            Échap
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto divide-y divide-zinc-800/50">
          {filteredItems.length === 0 ? (
            <div className="py-12 px-6 text-center text-sm text-zinc-500">
              Aucun actif ni écran ne correspond à « {query} ».
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelect(item)}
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
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-zinc-950/70 border-t border-zinc-800/80 flex items-center justify-between text-[11px] text-zinc-500">
          <span>Navigation : ↑ ↓ · Ouvrir : Entrée</span>
          <span>Foyer + Suivi Enfants indexés</span>
        </div>
      </div>
    </div>
  );
};
