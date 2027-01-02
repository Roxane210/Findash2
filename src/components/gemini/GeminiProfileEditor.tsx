import React, { useId } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import {
  DEFAULT_GEMINI_THINKING_LEVEL,
  GEMINI_THINKING_LEVEL_OPTIONS,
  type GeminiModelOption,
  type GeminiProfilePublic,
  type GeminiThinkingLevel,
} from '../../services/geminiConfigClient';
import { ApiKeyField, CUSTOM_MODEL_OPTION } from './geminiConfigShared';

export interface GeminiActiveProfileSectionProps {
  activeProfile: GeminiProfilePublic;
  editSectionId: string;
  mergedActiveModels: ReadonlyArray<GeminiModelOption>;
  modelsSourceNote: string;
  isLoadingModels: boolean;
  isSubmitting: boolean;
  isEditingActive: boolean;
  editModelSelect: string;
  editCustomModel: string;
  editName: string;
  editApiKey: string;
  showEditKey: boolean;
  editNameTouched: boolean;
  onRefreshModels: () => void;
  onChangeActiveModelImmediate: (nextValue: string) => void;
  onChangeActiveThinkingImmediate: (nextLevel: GeminiThinkingLevel) => void;
  onSaveEditSubmit: (e: React.FormEvent) => void;
  onEditNameChange: (val: string) => void;
  onEditNameBlur: () => void;
  onEditCustomModelChange: (val: string) => void;
  onEditApiKeyChange: (val: string) => void;
  onToggleShowEditKey: () => void;
  onCancelEdit: () => void;
}

export const GeminiActiveProfileSection: React.FC<GeminiActiveProfileSectionProps> = ({
  activeProfile,
  editSectionId,
  mergedActiveModels,
  modelsSourceNote,
  isLoadingModels,
  isSubmitting,
  isEditingActive,
  editModelSelect,
  editCustomModel,
  editName,
  editApiKey,
  showEditKey,
  editNameTouched,
  onRefreshModels,
  onChangeActiveModelImmediate,
  onChangeActiveThinkingImmediate,
  onSaveEditSubmit,
  onEditNameChange,
  onEditNameBlur,
  onEditCustomModelChange,
  onEditApiKeyChange,
  onToggleShowEditKey,
  onCancelEdit,
}) => {
  const activeSectionHeadingId = useId();
  const editNameId = useId();
  const editKeyId = useId();
  const editModelSelectId = useId();
  const editThinkingSelectId = useId();
  const editThinkingHelpId = useId();
  const editCustomModelId = useId();

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3
            id={activeSectionHeadingId}
            className="text-xs font-semibold uppercase tracking-wider text-zinc-300"
          >
            Modèle Gemini associé à « {activeProfile.name} »
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Mémorisé pour cette clé et appliqué immédiatement aux audits, au chat et aux projections.
          </p>
        </div>
        <button
          type="button"
          disabled={isLoadingModels}
          onClick={onRefreshModels}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 transition-colors cursor-pointer disabled:opacity-60"
        >
          {isLoadingModels ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
          )}
          <span>Charger les modèles Google</span>
        </button>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={editModelSelectId} className="block text-xs font-medium text-zinc-300">
          Modèle actif pour cette clé
        </label>
        <select
          id={editModelSelectId}
          name="activeModel"
          disabled={isSubmitting}
          value={
            mergedActiveModels.some((m) => m.id === activeProfile.model) && !isEditingActive
              ? activeProfile.model
              : editModelSelect
          }
          onChange={(e) => onChangeActiveModelImmediate(e.target.value)}
          className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-100 font-mono focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2 focus:border-emerald-500 disabled:opacity-60"
        >
          {mergedActiveModels.map((modelOpt) => (
            <option key={modelOpt.id} value={modelOpt.id}>
              {modelOpt.label}
            </option>
          ))}
          <option value={CUSTOM_MODEL_OPTION}>Autre modèle (saisie manuelle)…</option>
        </select>
        {modelsSourceNote && <p className="text-[11px] text-zinc-400">{modelsSourceNote}</p>}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={editThinkingSelectId} className="block text-xs font-medium text-zinc-300">
          Niveau de réflexion (Thinking)
        </label>
        <select
          id={editThinkingSelectId}
          name="activeThinkingLevel"
          aria-describedby={editThinkingHelpId}
          disabled={isSubmitting}
          value={activeProfile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL}
          onChange={(e) => onChangeActiveThinkingImmediate(e.target.value as GeminiThinkingLevel)}
          className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-100 focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2 focus:border-emerald-500 disabled:opacity-60"
        >
          {GEMINI_THINKING_LEVEL_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <p id={editThinkingHelpId} className="text-[11px] text-zinc-400">
          Appliqué aux modèles compatibles (Gemini 4 Helium/Hydrogen et Gemini 3). Ignoré
          automatiquement sur Gemini 2.5 et générations plus anciennes.
        </p>
      </div>

      {/* Panneau d'édition avancée (renommer, modèle manuel, remplacer la clé) */}
      {isEditingActive && (
        <form
          id={editSectionId}
          aria-labelledby={activeSectionHeadingId}
          onSubmit={onSaveEditSubmit}
          className="pt-3 border-t border-zinc-800 space-y-3"
        >
          {!activeProfile.isDefault && (
            <div className="space-y-1">
              <label htmlFor={editNameId} className="block text-xs font-medium text-zinc-300">
                Nom du profil
              </label>
              <input
                id={editNameId}
                name="editProfileName"
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={editName}
                onChange={(e) => onEditNameChange(e.target.value)}
                onBlur={onEditNameBlur}
                aria-invalid={editNameTouched && editName.trim().length < 2}
                className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}

          {editModelSelect === CUSTOM_MODEL_OPTION && (
            <div className="space-y-1">
              <label htmlFor={editCustomModelId} className="block text-xs font-medium text-zinc-300">
                Identifiant exact du modèle Gemini
              </label>
              <input
                id={editCustomModelId}
                name="editCustomModel"
                type="text"
                required
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="ex. gemini-helium"
                value={editCustomModel}
                onChange={(e) => onEditCustomModelChange(e.target.value)}
                className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}

          {!activeProfile.isDefault && (
            <div className="space-y-1">
              <label htmlFor={editKeyId} className="block text-xs font-medium text-zinc-300">
                Remplacer la clé API (laisser vide pour conserver l&apos;actuelle)
              </label>
              <ApiKeyField
                id={editKeyId}
                name="editApiKey"
                value={editApiKey}
                onChange={onEditApiKeyChange}
                placeholder={`Clé actuelle : ${activeProfile.maskedKey}`}
                showKey={showEditKey}
                onToggleShowKey={onToggleShowEditKey}
                toggleLabel={showEditKey ? 'Masquer la clé saisie' : 'Afficher la clé saisie'}
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancelEdit}
              className="px-3 py-1.5 rounded-lg text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-60"
            >
              Enregistrer ce profil
            </button>
          </div>
        </form>
      )}
    </section>
  );
};

export interface GeminiAddProfileFormProps {
  addFormId: string;
  addName: string;
  addApiKey: string;
  showAddKey: boolean;
  addModelSelect: string;
  addThinkingLevel: GeminiThinkingLevel;
  addCustomModel: string;
  addActivate: boolean;
  addModelsSourceNote: string;
  mergedAddModels: ReadonlyArray<GeminiModelOption>;
  isLoadingAddModels: boolean;
  isSubmitting: boolean;
  addNameInvalid: boolean;
  addKeyInvalid: boolean;
  addCustomModelInvalid: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onNameChange: (val: string) => void;
  onNameBlur: () => void;
  onApiKeyChange: (val: string) => void;
  onApiKeyBlur: () => void;
  onToggleShowAddKey: () => void;
  onModelSelectChange: (val: string) => void;
  onThinkingLevelChange: (val: GeminiThinkingLevel) => void;
  onCustomModelChange: (val: string) => void;
  onCustomModelBlur: () => void;
  onActivateChange: (val: boolean) => void;
  onRefreshAddModels: () => void;
  onCancel: () => void;
}

export const GeminiAddProfileForm: React.FC<GeminiAddProfileFormProps> = ({
  addFormId,
  addName,
  addApiKey,
  showAddKey,
  addModelSelect,
  addThinkingLevel,
  addCustomModel,
  addActivate,
  addModelsSourceNote,
  mergedAddModels,
  isLoadingAddModels,
  isSubmitting,
  addNameInvalid,
  addKeyInvalid,
  addCustomModelInvalid,
  onSubmit,
  onNameChange,
  onNameBlur,
  onApiKeyChange,
  onApiKeyBlur,
  onToggleShowAddKey,
  onModelSelectChange,
  onThinkingLevelChange,
  onCustomModelChange,
  onCustomModelBlur,
  onActivateChange,
  onRefreshAddModels,
  onCancel,
}) => {
  const addHeadingId = useId();
  const addNameId = useId();
  const addNameErrorId = useId();
  const addKeyId = useId();
  const addKeyErrorId = useId();
  const addModelSelectId = useId();
  const addThinkingSelectId = useId();
  const addThinkingHelpId = useId();
  const addCustomModelId = useId();
  const addModelErrorId = useId();
  const addActivateId = useId();

  return (
    <form
      id={addFormId}
      aria-labelledby={addHeadingId}
      onSubmit={onSubmit}
      noValidate
      className="rounded-xl border border-emerald-500/30 bg-zinc-950/60 p-4 space-y-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id={addHeadingId} className="text-sm font-semibold text-zinc-100">
          Nouvelle clé API Gemini
        </h3>
        <span className="text-[11px] text-zinc-400">Masquée après enregistrement</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor={addNameId} className="block text-xs font-medium text-zinc-300">
            Nom de la clé <span aria-hidden="true">*</span>
          </label>
          <input
            id={addNameId}
            name="profileName"
            type="text"
            required
            minLength={2}
            maxLength={60}
            placeholder="ex. Free Tier ou Compte Facturation"
            value={addName}
            onChange={(e) => onNameChange(e.target.value)}
            onBlur={onNameBlur}
            aria-invalid={addNameInvalid}
            aria-describedby={addNameInvalid ? addNameErrorId : undefined}
            className={`w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border text-sm text-zinc-100 focus:outline-none ${
              addNameInvalid
                ? 'border-rose-500 focus:border-rose-400'
                : 'border-zinc-700 focus:border-emerald-500'
            }`}
          />
          {addNameInvalid && (
            <p id={addNameErrorId} className="text-[11px] text-rose-400">
              Saisissez un nom d&apos;au moins 2 caractères.
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor={addKeyId} className="block text-xs font-medium text-zinc-300">
            Clé API Gemini <span aria-hidden="true">*</span>
          </label>
          <ApiKeyField
            id={addKeyId}
            name="apiKey"
            required
            minLength={8}
            placeholder="AIza..."
            value={addApiKey}
            onChange={onApiKeyChange}
            onBlur={onApiKeyBlur}
            invalid={addKeyInvalid}
            errorId={addKeyErrorId}
            showKey={showAddKey}
            onToggleShowKey={onToggleShowAddKey}
            toggleLabel={showAddKey ? 'Masquer la clé API' : 'Afficher la clé API'}
          />
          {addKeyInvalid && (
            <p id={addKeyErrorId} className="text-[11px] text-rose-400">
              Clé API trop courte (8 caractères minimum).
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={addModelSelectId} className="block text-xs font-medium text-zinc-300">
            Modèle Gemini associé à cette clé <span aria-hidden="true">*</span>
          </label>
          <button
            type="button"
            disabled={isLoadingAddModels || addApiKey.trim().length < 8}
            onClick={onRefreshAddModels}
            className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300 disabled:opacity-45 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isLoadingAddModels ? 'animate-spin' : ''}`} />
            <span>Vérifier les modèles pour cette clé</span>
          </button>
        </div>
        <select
          id={addModelSelectId}
          name="addModel"
          value={addModelSelect}
          onChange={(e) => onModelSelectChange(e.target.value)}
          className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm font-mono text-zinc-100 focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2 focus:border-emerald-500"
        >
          {mergedAddModels.map((modelOpt) => (
            <option key={modelOpt.id} value={modelOpt.id}>
              {modelOpt.label}
            </option>
          ))}
          <option value={CUSTOM_MODEL_OPTION}>Autre modèle (saisie manuelle)…</option>
        </select>
        {addModelsSourceNote && <p className="text-[11px] text-zinc-400">{addModelsSourceNote}</p>}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={addThinkingSelectId} className="block text-xs font-medium text-zinc-300">
          Niveau de réflexion (Thinking)
        </label>
        <select
          id={addThinkingSelectId}
          name="addThinkingLevel"
          aria-describedby={addThinkingHelpId}
          value={addThinkingLevel}
          onChange={(e) => onThinkingLevelChange(e.target.value as GeminiThinkingLevel)}
          className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-100 focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2 focus:border-emerald-500"
        >
          {GEMINI_THINKING_LEVEL_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <p id={addThinkingHelpId} className="text-[11px] text-zinc-400">
          Recommandé sur « Moyen — medium » pour Gemini 4 Helium (ignoré sur Gemini 2.5 et
          antérieurs).
        </p>
      </div>

      {addModelSelect === CUSTOM_MODEL_OPTION && (
        <div className="space-y-1">
          <label htmlFor={addCustomModelId} className="block text-xs font-medium text-zinc-300">
            Nom exact du modèle Gemini <span aria-hidden="true">*</span>
          </label>
          <input
            id={addCustomModelId}
            name="addCustomModel"
            type="text"
            required
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="ex. gemini-helium"
            value={addCustomModel}
            onChange={(e) => onCustomModelChange(e.target.value)}
            onBlur={onCustomModelBlur}
            aria-invalid={addCustomModelInvalid}
            aria-describedby={addCustomModelInvalid ? addModelErrorId : undefined}
            className={`w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border text-sm font-mono text-zinc-100 focus:outline-none ${
              addCustomModelInvalid
                ? 'border-rose-500 focus:border-rose-400'
                : 'border-zinc-700 focus:border-emerald-500'
            }`}
          />
          {addCustomModelInvalid && (
            <p id={addModelErrorId} className="text-[11px] text-rose-400">
              Saisissez l&apos;identifiant du modèle Gemini.
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2">
          <input
            id={addActivateId}
            type="checkbox"
            checked={addActivate}
            onChange={(e) => onActivateChange(e.target.checked)}
            className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
          />
          <label htmlFor={addActivateId} className="text-xs text-zinc-300 cursor-pointer">
            Activer immédiatement après l&apos;ajout
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-60"
          >
            Enregistrer la clé
          </button>
        </div>
      </div>
    </form>
  );
};
