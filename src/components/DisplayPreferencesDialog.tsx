import React from 'react';
import { Monitor, Sun, Moon, Maximize2, Minimize2, X, SlidersHorizontal } from 'lucide-react';
import { NativeDialog } from './ui/NativeDialog';
import { useUiPreferences, type ThemePreference, type UiDensity } from '../context/UiPreferencesContext';

interface DisplayPreferencesDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DisplayPreferencesDialog: React.FC<DisplayPreferencesDialogProps> = ({
  isOpen,
  onClose,
}) => {
  const { themePreference, systemTheme, setThemePreference, density, setDensity } =
    useUiPreferences();

  const themeOptions: Array<{
    id: ThemePreference;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'system',
      label: `Système (actuellement ${systemTheme === 'light' ? 'clair' : 'sombre'})`,
      description: 'Suit automatiquement le réglage de votre appareil',
      icon: Monitor,
    },
    {
      id: 'dark',
      label: 'Thème sombre',
      description: 'Contraste reposant pour consultation prolongée',
      icon: Moon,
    },
    {
      id: 'light',
      label: 'Thème clair',
      description: 'Fond lumineux adapté aux environnements très éclairés',
      icon: Sun,
    },
  ];

  const densityOptions: Array<{
    id: UiDensity;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'comfort',
      label: 'Confort',
      description: 'Espacement généreux entre les cartes et lignes',
      icon: Maximize2,
    },
    {
      id: 'compact',
      label: 'Compact',
      description: 'Tableaux et cartes resserrés pour voir plus de données',
      icon: Minimize2,
    },
  ];

  return (
    <NativeDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="display-prefs-title"
      className="w-full max-w-md"
    >
      <div className="w-full rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl overflow-hidden text-zinc-100">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h2 id="display-prefs-title" className="text-sm font-semibold text-zinc-100">
                Préférences d&apos;affichage
              </h2>
              <p className="text-xs text-zinc-400">
                Apparence et densité mémorisées localement
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les préférences d'affichage"
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-6">
          {/* Thème visuel */}
          <fieldset className="space-y-2.5">
            <legend className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Thème de l&apos;interface
            </legend>
            <div className="space-y-2">
              {themeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = themePreference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setThemePreference(opt.id)}
                    aria-pressed={active}
                    className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-500/10 border-emerald-500/40 text-zinc-100'
                        : 'bg-zinc-950/50 border-zinc-800 text-zinc-300 hover:bg-zinc-800/50'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        active ? 'text-emerald-400' : 'text-zinc-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{opt.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Densité */}
          <fieldset className="space-y-2.5">
            <legend className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Densité des tableaux &amp; cartes
            </legend>
            <div className="grid grid-cols-2 gap-2.5">
              {densityOptions.map((opt) => {
                const Icon = opt.icon;
                const active = density === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDensity(opt.id)}
                    aria-pressed={active}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-500/10 border-emerald-500/40 text-zinc-100'
                        : 'bg-zinc-950/50 border-zinc-800 text-zinc-300 hover:bg-zinc-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-emerald-400' : 'text-zinc-400'
                        }`}
                      />
                      <span className="text-xs font-semibold">{opt.label}</span>
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-1 leading-snug">{opt.description}</p>
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>
      </div>
    </NativeDialog>
  );
};
