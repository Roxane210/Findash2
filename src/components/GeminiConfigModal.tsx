import React, { memo, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Check, KeyRound, Loader2, ShieldAlert, X } from 'lucide-react';
import { NativeDialog } from './ui/NativeDialog';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  FALLBACK_GEMINI_MODELS,
  getThinkingLevelShortLabel,
  type FetchGeminiModelsResult,
  type GeminiConfigPublic,
  type GeminiModelOption,
  type GeminiProfilePublic,
  type GeminiThinkingLevel,
} from '../services/geminiConfigClient';
import { CUSTOM_MODEL_OPTION, mergeModelOptions } from './gemini/geminiConfigShared';
import { GeminiProfileList } from './gemini/GeminiProfileList';
import {
  GeminiActiveProfileSection,
  GeminiAddProfileForm,
} from './gemini/GeminiProfileEditor';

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
  const addFormId = useId();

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
        setAddAvailableModels(mergeModelOptions(result.models));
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

  const handleSelectProfileClick = async (profile: GeminiProfileView) => {
    if (profile.id === config.activeProfileId) return;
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
  };

  const handleToggleEditProfile = (profile: GeminiProfileView) => {
    syncEditFormFromProfile(profile, mergedActiveModels);
    setIsEditingActive((prev) => !prev);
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
                Changez de clé API et associez à chacune son propre modèle. Aucune bascule
                automatique vers une clé facturée.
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
                <code className="font-mono text-amber-100">DATA_ENCRYPTION_KEY</code> dans Portainer
                / <code className="font-mono text-amber-100">.env</code> pour chiffrer vos clés API
                Gemini en AES-256-GCM sur le disque.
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

          <GeminiProfileList
            profiles={config.profiles}
            activeProfileId={config.activeProfileId}
            isSubmitting={isSubmitting}
            isLoadingConfig={isLoadingConfig}
            isAddFormOpen={isAddFormOpen}
            addFormId={addFormId}
            isEditingActive={isEditingActive}
            editSectionId={editSectionId}
            pendingDeleteId={pendingDeleteId}
            onToggleAddForm={() => {
              setIsAddFormOpen((prev) => !prev);
              setStatusMessage(null);
            }}
            onSelectProfile={handleSelectProfileClick}
            onToggleEditProfile={handleToggleEditProfile}
            onRequestDelete={(profileId) => setPendingDeleteId(profileId)}
            onConfirmDelete={handleConfirmDelete}
            onCancelDelete={() => setPendingDeleteId(null)}
          />

          {activeProfile && (
            <GeminiActiveProfileSection
              activeProfile={activeProfile}
              editSectionId={editSectionId}
              mergedActiveModels={mergedActiveModels}
              modelsSourceNote={modelsSourceNote}
              isLoadingModels={isLoadingModels}
              isSubmitting={isSubmitting}
              isEditingActive={isEditingActive}
              editModelSelect={editModelSelect}
              editCustomModel={editCustomModel}
              editName={editName}
              editApiKey={editApiKey}
              showEditKey={showEditKey}
              editNameTouched={editNameTouched}
              onRefreshModels={() => handleRefreshModels({ profileId: activeProfile.id })}
              onChangeActiveModelImmediate={handleChangeActiveModelImmediate}
              onChangeActiveThinkingImmediate={handleChangeActiveThinkingImmediate}
              onSaveEditSubmit={handleSaveEditSubmit}
              onEditNameChange={setEditName}
              onEditNameBlur={() => setEditNameTouched(true)}
              onEditCustomModelChange={setEditCustomModel}
              onEditApiKeyChange={setEditApiKey}
              onToggleShowEditKey={() => setShowEditKey((prev) => !prev)}
              onCancelEdit={() => setIsEditingActive(false)}
            />
          )}

          {isAddFormOpen && (
            <GeminiAddProfileForm
              addFormId={addFormId}
              addName={addName}
              addApiKey={addApiKey}
              showAddKey={showAddKey}
              addModelSelect={addModelSelect}
              addThinkingLevel={addThinkingLevel}
              addCustomModel={addCustomModel}
              addActivate={addActivate}
              addModelsSourceNote={addModelsSourceNote}
              mergedAddModels={mergedAddModels}
              isLoadingAddModels={isLoadingAddModels}
              isSubmitting={isSubmitting}
              addNameInvalid={addNameInvalid}
              addKeyInvalid={addKeyInvalid}
              addCustomModelInvalid={addCustomModelInvalid}
              onSubmit={handleAddProfileSubmit}
              onNameChange={setAddName}
              onNameBlur={() => setAddTouched((prev) => ({ ...prev, name: true }))}
              onApiKeyChange={setAddApiKey}
              onApiKeyBlur={() => setAddTouched((prev) => ({ ...prev, apiKey: true }))}
              onToggleShowAddKey={() => setShowAddKey((prev) => !prev)}
              onModelSelectChange={setAddModelSelect}
              onThinkingLevelChange={setAddThinkingLevel}
              onCustomModelChange={setAddCustomModel}
              onCustomModelBlur={() => setAddTouched((prev) => ({ ...prev, model: true }))}
              onActivateChange={setAddActivate}
              onRefreshAddModels={() => handleRefreshModels({ apiKey: addApiKey.trim() }, 'add')}
              onCancel={() => setIsAddFormOpen(false)}
            />
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-between gap-3 text-[11px] text-zinc-400 shrink-0">
          <span>
            En cas de quota dépassé sur une clé, FinDash ne bascule jamais automatiquement sur une
            autre clé.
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
