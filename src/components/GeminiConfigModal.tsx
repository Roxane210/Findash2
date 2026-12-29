import React, { memo, useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { NativeDialog } from './ui/NativeDialog';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  FALLBACK_GEMINI_MODELS,
  GEMINI_THINKING_LEVEL_OPTIONS,
  getThinkingLevelShortLabel,
  type FetchGeminiModelsResult,
  type GeminiConfigPublic,
  type GeminiModelOption,
  type GeminiProfilePublic,
  type GeminiThinkingLevel,
} from '../services/geminiConfigClient';

export type GeminiProfileView = GeminiProfilePublic;
export type GeminiConfigView = GeminiConfigPublic;
export type { GeminiModelOption };
export { FALLBACK_GEMINI_MODELS };

export interface GeminiConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: GeminiConfigView;
  isLoadingConfig?: boolean;
  loadError?: string | null;
  onRetryLoad?: () => Promise<void> | void;
  isSubmitting?: boolean;
  onSelectProfile: (profileId: string) => Promise<void> | void;
  onUpdateProfile: (
    profileId: string,
    patch: {
      name?: string;
      model?: string;
      thinkingLevel?: GeminiThinkingLevel;
      apiKey?: string;
    }
  ) => Promise<void> | void;
  onCreateProfile: (input: {
    name: string;
    apiKey: string;
    model: string;
    thinkingLevel: GeminiThinkingLevel;
    activate: boolean;
  }) => Promise<void> | void;
  onDeleteProfile: (profileId: string) => Promise<void> | void;
  onLoadModels: (params: {
    profileId?: string;
    apiKey?: string;
  }) => Promise<FetchGeminiModelsResult>;
}

const CUSTOM_MODEL_OPTION = '__custom__';

interface ApiKeyFieldProps {
  id: string;
  name: string;
  value: string;
  onChange: (nextValue: string) => void;
  onBlur?: () => void;
  placeholder: string;
  showKey: boolean;
  onToggleShowKey: () => void;
  toggleLabel: string;
  required?: boolean;
  minLength?: number;
  invalid?: boolean;
  errorId?: string;
}

const ApiKeyField: React.FC<ApiKeyFieldProps> = ({
  id,
  name,
  value,
  onChange,
  onBlur,
  placeholder,
  showKey,
  onToggleShowKey,
  toggleLabel,
  required = false,
  minLength,
  invalid,
  errorId,
}) => (
  <div className="relative flex items-center">
    <input
      id={id}
      name={name}
      type={showKey ? 'text' : 'password'}
      required={required}
      minLength={minLength}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="none"
      spellCheck={false}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      aria-invalid={invalid}
      aria-describedby={invalid && errorId ? errorId : undefined}
      className={`w-full min-h-[44px] md:min-h-[38px] pl-3 pr-10 py-2 rounded-lg bg-zinc-900 border text-sm font-mono text-zinc-100 focus:outline-none ${
        invalid
          ? 'border-rose-500 focus:border-rose-400'
          : 'border-zinc-700 focus:border-emerald-500'
      }`}
    />
    <button
      type="button"
      onClick={onToggleShowKey}
      aria-pressed={showKey}
      aria-label={toggleLabel}
      className="absolute right-2 p-1.5 rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
    >
      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  </div>
);

const GeminiConfigModalComponent: React.FC<GeminiConfigModalProps> = ({
  isOpen,
  onClose,
  config,
  isLoadingConfig = false,
  loadError = null,
  onRetryLoad,
  isSubmitting = false,
  onSelectProfile,
  onUpdateProfile,
  onCreateProfile,
  onDeleteProfile,
  onLoadModels,
}) => {
  const titleId = useId();
  const editSectionId = useId();
  const editNameId = useId();
  const editKeyId = useId();
  const editModelSelectId = useId();
  const editThinkingSelectId = useId();
  const editThinkingHelpId = useId();
  const editCustomModelId = useId();
  const addFormId = useId();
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

  const activeProfile =
    config.profiles.find((p) => p.id === config.activeProfileId) ?? config.profiles[0];

  const [availableModels, setAvailableModels] = useState<GeminiModelOption[]>([
    ...FALLBACK_GEMINI_MODELS,
  ]);
  const [addAvailableModels, setAddAvailableModels] = useState<GeminiModelOption[]>([
    ...FALLBACK_GEMINI_MODELS,
  ]);
  const [modelsSourceNote, setModelsSourceNote] = useState<string>('');
  const [addModelsSourceNote, setAddModelsSourceNote] = useState<string>('');
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(false);
  const [isLoadingAddModels, setIsLoadingAddModels] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // État d'édition rapide du profil actif (modèle, renommage, ou remplacement de clé)
  const [isEditingActive, setIsEditingActive] = useState<boolean>(false);
  const [editName, setEditName] = useState<string>('');
  const [editApiKey, setEditApiKey] = useState<string>('');
  const [showEditKey, setShowEditKey] = useState<boolean>(false);
  const [editModelSelect, setEditModelSelect] = useState<string>('');
  const [editCustomModel, setEditCustomModel] = useState<string>('');
  const [editNameTouched, setEditNameTouched] = useState<boolean>(false);

  // État d'ajout d'une nouvelle clé nommée
  const [isAddFormOpen, setIsAddFormOpen] = useState<boolean>(false);
  const [addName, setAddName] = useState<string>('');
  const [addApiKey, setAddApiKey] = useState<string>('');
  const [showAddKey, setShowAddKey] = useState<boolean>(false);
  const [addModelSelect, setAddModelSelect] = useState<string>(DEFAULT_GEMINI_MODEL);
  const [addThinkingLevel, setAddThinkingLevel] = useState<GeminiThinkingLevel>(
    DEFAULT_GEMINI_THINKING_LEVEL
  );
  const [addCustomModel, setAddCustomModel] = useState<string>('');
  const [addActivate, setAddActivate] = useState<boolean>(true);
  const [addTouched, setAddTouched] = useState<{ name: boolean; apiKey: boolean; model: boolean }>({
    name: false,
    apiKey: false,
    model: false,
  });

  // Confirmation inline de suppression (évite un window.confirm() intrusif)
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const syncEditFormFromProfile = useCallback(
    (profile: GeminiProfileView, modelsList: ReadonlyArray<GeminiModelOption>) => {
      setEditName(profile.name);
      setEditApiKey('');
      setShowEditKey(false);
      setEditNameTouched(false);
      const inList = modelsList.some((m) => m.id === profile.model);
      if (inList) {
        setEditModelSelect(profile.model);
        setEditCustomModel('');
      } else {
        setEditModelSelect(CUSTOM_MODEL_OPTION);
        setEditCustomModel(profile.model);
      }
    },
    []
  );

  useEffect(() => {
    if (isOpen) {
      setStatusMessage(null);
    }
  }, [isOpen]);

  const mergedActiveModels = useMemo(
    () => mergeModelOptions(availableModels, activeProfile?.model),
    [availableModels, activeProfile?.model]
  );

  const mergedAddModels = useMemo(
    () => mergeModelOptions(addAvailableModels),
    [addAvailableModels]
  );

  useEffect(() => {
    if (!isOpen || !activeProfile) return;
    setIsEditingActive(false);
    setPendingDeleteId(null);
    syncEditFormFromProfile(activeProfile, mergedActiveModels);
  }, [isOpen, activeProfile?.id, activeProfile?.model, mergedActiveModels, syncEditFormFromProfile]);

  const handleRefreshModels = async (
    opts: { profileId?: string; apiKey?: string },
    target: 'active' | 'add' = 'active'
  ) => {
    if (target === 'add') {
      setIsLoadingAddModels(true);
      setAddModelsSourceNote('');
    } else {
      setIsLoadingModels(true);
      setModelsSourceNote('');
    }
    try {
      const result = await onLoadModels(opts);
      const sourceNote =
        result.source === 'live'
          ? `${result.models.length} modèle${result.models.length > 1 ? 's' : ''} compatible${
              result.models.length > 1 ? 's' : ''
            } chargé${result.models.length > 1 ? 's' : ''} depuis Google.`
          : result.warning || 'Liste de modèles de secours affichée (mode hors-ligne ou aperçu).';

      if (target === 'add') {
        const mergedForAdd = mergeModelOptions(result.models);
        setAddAvailableModels(mergedForAdd);
        setAddModelsSourceNote(sourceNote);
      } else {
        const merged = mergeModelOptions(result.models, activeProfile?.model);
        setAvailableModels(merged);
        setModelsSourceNote(sourceNote);
        if (activeProfile) {
          const stillInList = merged.some((m) => m.id === activeProfile.model);
          if (stillInList && editModelSelect === CUSTOM_MODEL_OPTION && !editCustomModel) {
            setEditModelSelect(activeProfile.model);
          }
        }
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Impossible de charger la liste des modèles Google.';
      setStatusMessage({ type: 'error', text: msg });
    } finally {
      if (target === 'add') {
        setIsLoadingAddModels(false);
      } else {
        setIsLoadingModels(false);
      }
    }
  };

  const handleChangeActiveModelImmediate = async (nextSelectValue: string) => {
    if (!activeProfile) return;
    const previousValue = editModelSelect;
    setEditModelSelect(nextSelectValue);
    if (nextSelectValue === CUSTOM_MODEL_OPTION) {
      setEditCustomModel(activeProfile.model);
      setIsEditingActive(true);
      return;
    }
    if (nextSelectValue === activeProfile.model) return;
    try {
      await onUpdateProfile(activeProfile.id, { model: nextSelectValue });
      setStatusMessage({
        type: 'success',
        text: `Modèle « ${nextSelectValue} » associé à « ${activeProfile.name} ».`,
      });
    } catch (err: unknown) {
      setEditModelSelect(previousValue);
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la mise à jour du modèle.',
      });
    }
  };

  const handleChangeActiveThinkingImmediate = async (nextLevel: GeminiThinkingLevel) => {
    if (!activeProfile) return;
    const currentLevel = activeProfile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL;
    if (nextLevel === currentLevel) return;
    try {
      await onUpdateProfile(activeProfile.id, { thinkingLevel: nextLevel });
      const label = getThinkingLevelShortLabel(nextLevel);
      setStatusMessage({
        type: 'success',
        text: `Niveau de réflexion « ${label} » enregistré pour « ${activeProfile.name} ».`,
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Erreur lors de la mise à jour du niveau de réflexion.',
      });
    }
  };

  const handleSaveEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile) return;
    setEditNameTouched(true);

    const resolvedModel =
      editModelSelect === CUSTOM_MODEL_OPTION ? editCustomModel.trim() : editModelSelect.trim();
    const cleanName = editName.trim();

    if (!activeProfile.isDefault && cleanName.length < 2) {
      setStatusMessage({
        type: 'error',
        text: 'Donnez un nom d’au moins 2 caractères à ce profil.',
      });
      return;
    }
    if (!resolvedModel) {
      setStatusMessage({
        type: 'error',
        text: 'Choisissez ou saisissez un identifiant de modèle Gemini.',
      });
      return;
    }

    try {
      const patch: { name?: string; model?: string; apiKey?: string } = {
        model: resolvedModel,
      };
      if (!activeProfile.isDefault) {
        patch.name = cleanName;
        if (editApiKey.trim()) {
          patch.apiKey = editApiKey.trim();
        }
      }
      await onUpdateProfile(activeProfile.id, patch);
      setIsEditingActive(false);
      setEditApiKey('');
      setStatusMessage({
        type: 'success',
        text: `Profil « ${activeProfile.isDefault ? activeProfile.name : cleanName} » mis à jour.`,
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible d’enregistrer les modifications.',
      });
    }
  };

  const handleAddProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddTouched({ name: true, apiKey: true, model: true });

    const cleanName = addName.trim();
    const cleanKey = addApiKey.trim();
    const resolvedModel =
      addModelSelect === CUSTOM_MODEL_OPTION ? addCustomModel.trim() : addModelSelect.trim();

    if (cleanName.length < 2 || cleanKey.length < 8 || !resolvedModel) {
      setStatusMessage({
        type: 'error',
        text: 'Vérifiez le nom (2+ caractères), la clé API et le modèle Gemini.',
      });
      return;
    }

    try {
      await onCreateProfile({
        name: cleanName,
        apiKey: cleanKey,
        model: resolvedModel,
        thinkingLevel: addThinkingLevel,
        activate: addActivate,
      });
      setAddName('');
      setAddApiKey('');
      setAddModelSelect(DEFAULT_GEMINI_MODEL);
      setAddCustomModel('');
      setAddThinkingLevel(DEFAULT_GEMINI_THINKING_LEVEL);
      setAddModelsSourceNote('');
      setAddTouched({ name: false, apiKey: false, model: false });
      setIsAddFormOpen(false);
      setStatusMessage({
        type: 'success',
        text: `Clé « ${cleanName} » ajoutée avec le modèle ${resolvedModel} (réflexion ${getThinkingLevelShortLabel(addThinkingLevel)}).`,
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de l’ajout de la clé API.',
      });
    }
  };

  const handleConfirmDelete = async (profile: GeminiProfileView) => {
    try {
      await onDeleteProfile(profile.id);
      setPendingDeleteId(null);
      setStatusMessage({
        type: 'success',
        text: `Profil « ${profile.name} » supprimé.${
          profile.id === config.activeProfileId
            ? ' Retour automatique sur le profil Par défaut.'
            : ''
        }`,
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    }
  };

  const addNameInvalid = addTouched.name && addName.trim().length < 2;
  const addKeyInvalid = addTouched.apiKey && addApiKey.trim().length < 8;
  const addCustomModelInvalid =
    addTouched.model && addModelSelect === CUSTOM_MODEL_OPTION && !addCustomModel.trim();

  return (
    <NativeDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      className="w-full max-w-2xl"
    >
      <div className="w-full rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl overflow-hidden text-zinc-100 flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id={titleId} className="text-sm font-semibold text-zinc-100">
                  Configuration Gemini (Clés API &amp; Modèles)
                </h2>
                {isLoadingConfig && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                    <Loader2 className="w-3 h-3 animate-spin text-emerald-400" />
                    <span>Synchronisation…</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Changez de clé API et associez à chacune son propre modèle. Aucune bascule automatique vers une clé facturée.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la configuration Gemini"
            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {config.atRestEncryptionEnabled === false && (
            <div
              role="status"
              className="px-3.5 py-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
              <span>
                Chiffrement au repos inactif : définissez{' '}
                <code className="font-mono text-amber-100">DATA_ENCRYPTION_KEY</code> dans Portainer /{' '}
                <code className="font-mono text-amber-100">.env</code> pour chiffrer vos clés API Gemini en AES-256-GCM sur le disque.
              </span>
            </div>
          )}

          {/* Status / Live region */}
          <div aria-live="polite" className="min-h-0 space-y-2">
            {loadError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                  <span>{loadError}</span>
                </div>
                {onRetryLoad && (
                  <button
                    type="button"
                    onClick={() => {
                      void onRetryLoad();
                    }}
                    disabled={isLoadingConfig}
                    className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 border border-amber-500/40 font-medium cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    Réessayer
                  </button>
                )}
              </div>
            )}
            {statusMessage && (
              <div
                role="status"
                className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                  statusMessage.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {statusMessage.type === 'success' ? (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{statusMessage.text}</span>
              </div>
            )}
          </div>

          {/* 1. Liste des profils de clés API */}
          <fieldset className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <legend className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Clés API enregistrées ({config.profiles.length})
              </legend>
              <button
                type="button"
                onClick={() => {
                  setIsAddFormOpen((prev) => !prev);
                  setStatusMessage(null);
                }}
                aria-expanded={isAddFormOpen}
                aria-controls={addFormId}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAddFormOpen ? 'Fermer le formulaire' : 'Ajouter une clé'}</span>
              </button>
            </div>

            <div className="space-y-2">
              {config.profiles.map((profile) => {
                const isActive = profile.id === config.activeProfileId;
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
                        onClick={async () => {
                          if (isActive) return;
                          try {
                            await onSelectProfile(profile.id);
                            setStatusMessage({
                              type: 'success',
                              text: `Clé active basculée sur « ${profile.name} » (${profile.model}).`,
                            });
                          } catch (err: unknown) {
                            setStatusMessage({
                              type: 'error',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Impossible de changer le profil Gemini actif.',
                            });
                          }
                        }}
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
                            <span className="text-sm font-medium text-zinc-100">
                              {profile.name}
                            </span>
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
                            onClick={() => {
                              syncEditFormFromProfile(profile, mergedActiveModels);
                              setIsEditingActive((prev) => !prev);
                            }}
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
                            onClick={() => setPendingDeleteId(profile.id)}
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
                            onClick={() => handleConfirmDelete(profile)}
                            className="px-2.5 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 font-medium cursor-pointer"
                          >
                            Confirmer
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(null)}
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

          {/* 2. Modèle Gemini associé au profil actif */}
          {activeProfile && (
            <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Modèle Gemini associé à « {activeProfile.name} »
                  </h3>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Mémorisé pour cette clé et appliqué immédiatement aux audits, au chat et aux projections.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isLoadingModels}
                  onClick={() => handleRefreshModels({ profileId: activeProfile.id })}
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
                <label
                  htmlFor={editModelSelectId}
                  className="block text-xs font-medium text-zinc-300"
                >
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
                  onChange={(e) => handleChangeActiveModelImmediate(e.target.value)}
                  className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-100 font-mono focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2 focus:border-emerald-500 disabled:opacity-60"
                >
                  {mergedActiveModels.map((modelOpt) => (
                    <option key={modelOpt.id} value={modelOpt.id}>
                      {modelOpt.label}
                    </option>
                  ))}
                  <option value={CUSTOM_MODEL_OPTION}>Autre modèle (saisie manuelle)…</option>
                </select>
                {modelsSourceNote && (
                  <p className="text-[11px] text-zinc-400">{modelsSourceNote}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={editThinkingSelectId}
                  className="block text-xs font-medium text-zinc-300"
                >
                  Niveau de réflexion (Thinking)
                </label>
                <select
                  id={editThinkingSelectId}
                  name="activeThinkingLevel"
                  aria-describedby={editThinkingHelpId}
                  disabled={isSubmitting}
                  value={activeProfile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL}
                  onChange={(e) =>
                    handleChangeActiveThinkingImmediate(e.target.value as GeminiThinkingLevel)
                  }
                  className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-100 focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2 focus:border-emerald-500 disabled:opacity-60"
                >
                  {GEMINI_THINKING_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p id={editThinkingHelpId} className="text-[11px] text-zinc-400">
                  Appliqué aux modèles compatibles (Gemini 4 Helium/Hydrogen et Gemini 3). Ignoré automatiquement sur Gemini 2.5 et générations plus anciennes.
                </p>
              </div>

              {/* Panneau d'édition avancée (renommer, modèle manuel, remplacer la clé) */}
              {isEditingActive && (
                <form
                  id={editSectionId}
                  onSubmit={handleSaveEditSubmit}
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
                        onChange={(e) => setEditName(e.target.value)}
                        onBlur={() => setEditNameTouched(true)}
                        aria-invalid={editNameTouched && editName.trim().length < 2}
                        className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  )}

                  {editModelSelect === CUSTOM_MODEL_OPTION && (
                    <div className="space-y-1">
                      <label
                        htmlFor={editCustomModelId}
                        className="block text-xs font-medium text-zinc-300"
                      >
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
                        onChange={(e) => setEditCustomModel(e.target.value)}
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
                        onChange={setEditApiKey}
                        placeholder={`Clé actuelle : ${activeProfile.maskedKey}`}
                        showKey={showEditKey}
                        onToggleShowKey={() => setShowEditKey((prev) => !prev)}
                        toggleLabel={showEditKey ? 'Masquer la clé saisie' : 'Afficher la clé saisie'}
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingActive(false)}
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
          )}

          {/* 3. Formulaire d'ajout d'une nouvelle clé nommée */}
          {isAddFormOpen && (
            <form
              id={addFormId}
              onSubmit={handleAddProfileSubmit}
              noValidate
              className="rounded-xl border border-emerald-500/30 bg-zinc-950/60 p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-zinc-100">
                  Nouvelle clé API Gemini
                </h3>
                <span className="text-[11px] text-zinc-400">
                  Masquée après enregistrement
                </span>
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
                    onChange={(e) => setAddName(e.target.value)}
                    onBlur={() => setAddTouched((prev) => ({ ...prev, name: true }))}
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
                    onChange={setAddApiKey}
                    onBlur={() => setAddTouched((prev) => ({ ...prev, apiKey: true }))}
                    invalid={addKeyInvalid}
                    errorId={addKeyErrorId}
                    showKey={showAddKey}
                    onToggleShowKey={() => setShowAddKey((prev) => !prev)}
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
                    onClick={() => handleRefreshModels({ apiKey: addApiKey.trim() }, 'add')}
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
                  onChange={(e) => setAddModelSelect(e.target.value)}
                  className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm font-mono text-zinc-100 focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2 focus:border-emerald-500"
                >
                  {mergedAddModels.map((modelOpt) => (
                    <option key={modelOpt.id} value={modelOpt.id}>
                      {modelOpt.label}
                    </option>
                  ))}
                  <option value={CUSTOM_MODEL_OPTION}>Autre modèle (saisie manuelle)…</option>
                </select>
                {addModelsSourceNote && (
                  <p className="text-[11px] text-zinc-400">{addModelsSourceNote}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={addThinkingSelectId}
                  className="block text-xs font-medium text-zinc-300"
                >
                  Niveau de réflexion (Thinking)
                </label>
                <select
                  id={addThinkingSelectId}
                  name="addThinkingLevel"
                  aria-describedby={addThinkingHelpId}
                  value={addThinkingLevel}
                  onChange={(e) => setAddThinkingLevel(e.target.value as GeminiThinkingLevel)}
                  className="w-full min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-100 focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2 focus:border-emerald-500"
                >
                  {GEMINI_THINKING_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p id={addThinkingHelpId} className="text-[11px] text-zinc-400">
                  Recommandé sur « Moyen — medium » pour Gemini 4 Helium (ignoré sur Gemini 2.5 et antérieurs).
                </p>
              </div>

              {addModelSelect === CUSTOM_MODEL_OPTION && (
                <div className="space-y-1">
                  <label
                    htmlFor={addCustomModelId}
                    className="block text-xs font-medium text-zinc-300"
                  >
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
                    onChange={(e) => setAddCustomModel(e.target.value)}
                    onBlur={() => setAddTouched((prev) => ({ ...prev, model: true }))}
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
                    onChange={(e) => setAddActivate(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                  />
                  <label htmlFor={addActivateId} className="text-xs text-zinc-300 cursor-pointer">
                    Activer immédiatement après l&apos;ajout
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddFormOpen(false)}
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
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-between gap-3 text-[11px] text-zinc-400 shrink-0">
          <span>
            En cas de quota dépassé sur une clé, FinDash ne bascule jamais automatiquement sur une autre clé.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 transition-colors cursor-pointer shrink-0"
          >
            Terminer
          </button>
        </div>
      </div>
    </NativeDialog>
  );
};

export const GeminiConfigModal = memo(GeminiConfigModalComponent);
export default GeminiConfigModal;

function mergeModelOptions(
  list: ReadonlyArray<GeminiModelOption>,
  activeModel?: string
): GeminiModelOption[] {
  const seen = new Set<string>();
  const result: GeminiModelOption[] = [];
  const defaultHelium = FALLBACK_GEMINI_MODELS.find((m) => m.id === DEFAULT_GEMINI_MODEL);
  if (defaultHelium && !list.some((m) => m.id === defaultHelium.id)) {
    seen.add(defaultHelium.id);
    result.push(defaultHelium);
  }
  for (const item of list) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      result.push(item);
    }
  }
  if (activeModel && !seen.has(activeModel)) {
    result.unshift({ id: activeModel, label: activeModel });
  }
  return result;
}
