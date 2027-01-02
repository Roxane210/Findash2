import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import {
  DEFAULT_GEMINI_MODEL,
  FALLBACK_GEMINI_MODELS,
  type GeminiModelOption,
} from '../../services/geminiConfigClient';

export const CUSTOM_MODEL_OPTION = '__custom__';

export function mergeModelOptions(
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

export interface ApiKeyFieldProps {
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

export const ApiKeyField: React.FC<ApiKeyFieldProps> = ({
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
