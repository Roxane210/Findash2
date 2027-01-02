import React from 'react';
import { Check, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  DEFAULT_GEMINI_THINKING_LEVEL,
  type GeminiProfilePublic,
} from '../../services/geminiConfigClient';

export interface GeminiProfileListProps {
  profiles: ReadonlyArray<GeminiProfilePublic>;
  activeProfileId: string;
  isSubmitting: boolean;
  isLoadingConfig: boolean;
  isAddFormOpen: boolean;
  addFormId: string;
  isEditingActive: boolean;
  editSectionId: string;
  pendingDeleteId: string | null;
  onToggleAddForm: () => void;
  onSelectProfile: (profile: GeminiProfilePublic) => void;
  onToggleEditProfile: (profile: GeminiProfilePublic) => void;
  onRequestDelete: (profileId: string) => void;
  onConfirmDelete: (profile: GeminiProfilePublic) => void;
  onCancelDelete: () => void;
}

export const GeminiProfileList: React.FC<GeminiProfileListProps> = ({
  profiles,
  activeProfileId,
  isSubmitting,
  isLoadingConfig,
  isAddFormOpen,
  addFormId,
  isEditingActive,
  editSectionId,
  pendingDeleteId,
  onToggleAddForm,
  onSelectProfile,
  onToggleEditProfile,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}) => (
  <fieldset className="space-y-2.5">
    <div className="flex items-center justify-between gap-2">
      <legend className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
        Clés API enregistrées ({profiles.length})
      </legend>
      <button
        type="button"
        onClick={onToggleAddForm}
        aria-expanded={isAddFormOpen}
        aria-controls={addFormId}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>{isAddFormOpen ? 'Fermer le formulaire' : 'Ajouter une clé'}</span>
      </button>
    </div>

    <div className="space-y-2">
      {profiles.map((profile) => {
        const isActive = profile.id === activeProfileId;
        const isConfirmingDelete = pendingDeleteId === profile.id;

        return (
          <div
            key={profile.id}
            className={`rounded-xl border p-3.5 transition-colors ${
              isActive
                ? 'bg-emerald-500/10 border-emerald-500/40'
                : 'bg-zinc-950/60 border-zinc-800 hover:border-zinc-700'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={isSubmitting || isLoadingConfig}
                onClick={() => onSelectProfile(profile)}
                aria-pressed={isActive}
                className="flex-1 min-w-[200px] text-left flex items-start gap-3 cursor-pointer disabled:opacity-60"
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    isActive
                      ? 'border-emerald-400 bg-emerald-500 text-zinc-950'
                      : 'border-zinc-600 bg-zinc-900'
                  }`}
                >
                  {isActive && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </span>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-zinc-100">{profile.name}</span>
                    {isActive && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        Actif
                      </span>
                    )}
                    {profile.isDefault && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-800 text-zinc-300 border border-zinc-700">
                        Serveur (.env)
                      </span>
                    )}
                    {!profile.hasKey && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        Sans clé
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap text-[11px] text-zinc-400">
                    <span className="font-mono">{profile.maskedKey}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-zinc-300">
                      <Sparkles className="w-3 h-3 text-emerald-400" />
                      <span className="font-mono">{profile.model}</span>
                    </span>
                    {(profile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL) !== 'default' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-200 border border-zinc-700/80 font-mono text-[10px]">
                          réflexion {profile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </button>

              {/* Actions profil */}
              <div className="flex items-center gap-1.5 shrink-0">
                {isActive && (
                  <button
                    type="button"
                    onClick={() => onToggleEditProfile(profile)}
                    aria-expanded={isEditingActive}
                    aria-controls={editSectionId}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-zinc-300 hover:text-zinc-100 bg-zinc-800/80 hover:bg-zinc-800 border border-zinc-700/70 transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Modifier</span>
                  </button>
                )}
                {!profile.isDefault && !isConfirmingDelete && (
                  <button
                    type="button"
                    onClick={() => onRequestDelete(profile.id)}
                    aria-label={`Supprimer la clé ${profile.name}`}
                    className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    title={`Supprimer ${profile.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Confirmation suppression inline sans déplacer les contrôles */}
            {isConfirmingDelete && (
              <div className="mt-3 pt-3 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-rose-300">
                  Supprimer définitivement « {profile.name} » ?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onConfirmDelete(profile)}
                    className="px-2.5 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 font-medium cursor-pointer"
                  >
                    Confirmer
                  </button>
                  <button
                    type="button"
                    onClick={onCancelDelete}
                    className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  </fieldset>
);
