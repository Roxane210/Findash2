import React, { useState } from 'react';
import { useGoogleAuth } from '../context/GoogleAuthContext';
import { FIREBASE_PROJECT_ID } from '../services/googleAuth';
import { Loader2, LogOut, CheckCircle2, AlertCircle, X, Copy, Check, ExternalLink } from 'lucide-react';

interface GoogleSignInButtonProps {
  compact?: boolean;
  className?: string;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({ compact = false, className = '' }) => {
  const { user, isAuthenticated, isLoading, error, signIn, signOut, clearError } = useGoogleAuth();
  const [copiedHost, setCopiedHost] = useState(false);

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const isUnauthorizedDomainError = Boolean(error && error.includes('Domaines autorisés'));
  const firebaseAuthSettingsUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`;

  const handleCopyHostname = async () => {
    if (!currentHost) return;
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedHost(true);
      setTimeout(() => setCopiedHost(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (isLoading) {
    return (
      <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-400 ${className}`}>
        <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
        <span>Connexion Google...</span>
      </div>
    );
  }

  if (isAuthenticated && user) {
    return (
      <div className={`flex items-center justify-between gap-2 p-1.5 rounded-xl bg-zinc-900/90 border border-emerald-500/30 text-xs ${className}`}>
        <div className="flex items-center gap-2 min-w-0 pr-1">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || 'Compte Google'}
              className="w-6 h-6 rounded-full border border-emerald-500/40 shrink-0"
            />
          ) : (
            <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center justify-center font-bold text-[10px] shrink-0">
              {(user.displayName || user.email || 'G').charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex flex-col text-left">
            <span className="text-[11px] font-semibold text-white truncate leading-tight">
              {user.displayName || user.email?.split('@')[0]}
            </span>
            <span className="text-[9px] text-emerald-400 flex items-center gap-1 font-mono leading-none mt-0.5">
              <CheckCircle2 className="w-2.5 h-2.5" />
              Sheets connecté
            </span>
          </div>
        </div>

        <button
          onClick={signOut}
          className="p-1 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          title="Déconnexion Google Workspace"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  // Official Google Sign-In Styled Button + optional inline error feedback
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <button
        onClick={signIn}
        type="button"
        className="group relative flex items-center justify-center gap-2.5 w-full px-3 py-2 rounded-xl bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-semibold shadow-md transition-all duration-200 cursor-pointer active:scale-95"
        title="Se connecter avec Google pour synchroniser en direct votre Google Sheet privé, explorer votre Drive ou exporter un bilan"
      >
        <div className="w-4 h-4 shrink-0 flex items-center justify-center">
          <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="w-full h-full block">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
            <path fill="none" d="M0 0h48v48H0z"></path>
          </svg>
        </div>
        <span className="truncate">{compact ? 'Connexion Google' : 'Se connecter avec Google'}</span>
      </button>

      {error && (
        <div className="flex flex-col gap-2 px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 leading-snug">
          <div className="flex items-start justify-between gap-1.5">
            <div className="flex items-start gap-1.5 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span className="break-words">{error}</span>
            </div>
            <button
              type="button"
              onClick={clearError}
              className="text-amber-400/80 hover:text-amber-200 shrink-0 cursor-pointer"
              title="Fermer le message"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          {isUnauthorizedDomainError && currentHost && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-amber-500/20">
              <button
                type="button"
                onClick={handleCopyHostname}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-100 cursor-pointer"
                title="Copier le nom de domaine / IP sans port"
              >
                {copiedHost ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-amber-300" />}
                <span>{copiedHost ? 'Copié !' : currentHost}</span>
              </button>
              <a
                href={firebaseAuthSettingsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-[10px] font-semibold text-amber-200"
              >
                <span>Autoriser dans Firebase</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
