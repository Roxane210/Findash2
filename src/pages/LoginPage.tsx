import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ArrowRight, ShieldCheck } from 'lucide-react';
import { useAppAuth } from '../context/AppAuthContext';
import { APP_VERSION } from '../config/appVersion';

export default function LoginPage() {
  const { authEnabled, isPreviewLocked, login, closePreviewLock } = useAppAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attemptsHint, setAttemptsHint] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setAttemptsHint(null);

    const trimmedUser = username.trim() || 'admin';
    if (!password && authEnabled) {
      setErrorMessage('Veuillez saisir votre mot de passe.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await login(trimmedUser, password, rememberMe);
      if (!res.success) {
        setErrorMessage(res.error || 'Identifiant ou mot de passe incorrect.');
        if (typeof res.retryAfterSeconds === 'number' && res.retryAfterSeconds > 0) {
          const minutes = Math.max(1, Math.ceil(res.retryAfterSeconds / 60));
          setAttemptsHint(`Accès temporairement verrouillé pendant ${minutes} min suite à plusieurs échecs.`);
        } else if (typeof res.remainingAttempts === 'number' && res.remainingAttempts > 0) {
          setAttemptsHint(
            `${res.remainingAttempts} tentative${res.remainingAttempts > 1 ? 's' : ''} restante${
              res.remainingAttempts > 1 ? 's' : ''
            } avant verrouillage temporaire.`
          );
        }
      }
    } catch {
      setErrorMessage('Impossible de joindre le serveur d’authentification. Réessayez.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-50 grid lg:grid-cols-12 selection:bg-emerald-500/30">
      {/* Left Architectural Identity Panel (Desktop) */}
      <div className="hidden lg:flex lg:col-span-7 flex-col justify-between p-12 xl:p-16 bg-zinc-950 relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.035]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        <div className="relative z-10 flex items-baseline gap-2.5">
          <span className="text-xl font-bold tracking-tight text-zinc-100">FinDash</span>
          <span className="text-xs font-mono tabular-nums text-zinc-500">v{APP_VERSION}</span>
        </div>

        <div className="relative z-10 max-w-xl space-y-6 my-auto py-12">
          <p className="text-xs font-medium text-emerald-400 tracking-wide">
            Portail patrimonial privé
          </p>
          <h1 className="text-3xl xl:text-4xl font-semibold tracking-tight text-zinc-100 leading-tight [text-wrap:balance]">
            Accès protégé à la consolidation de vos portefeuilles et comptes familiaux.
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed max-w-lg">
            Aucune donnée issue de votre classeur Google Sheets ni des routes serveur n’est chargée
            avant validation de votre session chiffrée.
          </p>

          <div className="pt-6 space-y-4 border-t border-zinc-800/80">
            <div className="grid grid-cols-12 gap-4 items-baseline">
              <span className="col-span-1 text-xs font-mono tabular-nums text-zinc-500">01.</span>
              <div className="col-span-11">
                <p className="text-sm font-medium text-zinc-200">Vérification serveur intégrale</p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Jeton signé HMAC-SHA256 et cookie HttpOnly requis sur toutes les routes API.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-12 gap-4 items-baseline pt-4 border-t border-zinc-900">
              <span className="col-span-1 text-xs font-mono tabular-nums text-zinc-500">02.</span>
              <div className="col-span-11">
                <p className="text-sm font-medium text-zinc-200">Protection Reverse Proxy NAS</p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Limitation automatique des tentatives par adresse IP et blocage d’indexation web.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-12 gap-4 items-baseline pt-4 border-t border-zinc-900">
              <span className="col-span-1 text-xs font-mono tabular-nums text-zinc-500">03.</span>
              <div className="col-span-11">
                <p className="text-sm font-medium text-zinc-200">Isolation du Compte de Service</p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Vos clés Google Cloud restent confinées dans le conteneur Node.js sur votre NAS.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-zinc-500">
          <span>FinDash Patrimoine</span>
          <span aria-hidden="true">·</span>
          <span>Accès restreint</span>
          <span aria-hidden="true">·</span>
          <span>Non indexé</span>
        </div>
      </div>

      {/* Right Authentication Form Panel */}
      <div className="col-span-12 lg:col-span-5 flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-14 bg-zinc-900/25 lg:border-l lg:border-zinc-800/80">
        <div className="w-full max-w-sm mx-auto space-y-8">
          {/* Mobile Brand Header */}
          <div className="flex items-baseline justify-between lg:hidden pb-4 border-b border-zinc-800/80">
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-bold tracking-tight text-zinc-100">FinDash</span>
              <span className="text-xs font-mono tabular-nums text-zinc-500">v{APP_VERSION}</span>
            </div>
            <span className="text-xs text-zinc-400">Accès protégé</span>
          </div>

          <div className="space-y-2">
            <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-emerald-400 mb-4">
              <Lock className="w-4 h-4" />
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-100">
              Identification requise
            </h2>
            <p className="text-sm text-zinc-400">
              Connectez-vous pour déverrouiller votre tableau de bord patrimonial.
            </p>
          </div>

          {!authEnabled && isPreviewLocked && (
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3.5 space-y-2 text-xs text-amber-200/90">
              <div className="flex items-center gap-2 font-medium text-amber-300">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Aperçu de l’écran de verrouillage</span>
              </div>
              <p className="text-amber-200/80 leading-relaxed">
                La variable <code className="font-mono text-amber-100">APP_PASSWORD</code> n’est pas
                encore définie sur cet environnement. Dans Portainer, ajoutez{' '}
                <code className="font-mono text-amber-100">APP_USERNAME</code> et{' '}
                <code className="font-mono text-amber-100">APP_PASSWORD</code> pour rendre cet écran
                obligatoire dès l’arrivée sur votre reverse proxy.
              </p>
              <button
                type="button"
                onClick={closePreviewLock}
                className="text-xs font-medium text-emerald-400 hover:text-emerald-300 underline underline-offset-4 cursor-pointer"
              >
                Revenir immédiatement au tableau de bord
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {errorMessage && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-xs text-rose-200 space-y-1"
              >
                <p className="font-medium text-rose-300">{errorMessage}</p>
                {attemptsHint && <p className="text-rose-200/80">{attemptsHint}</p>}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="findash-username" className="block text-xs font-medium text-zinc-300">
                Identifiant
              </label>
              <input
                id="findash-username"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="admin"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isSubmitting}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-zinc-900/90 border border-zinc-800 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:border-emerald-500/60 transition-colors disabled:opacity-50"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="findash-password" className="block text-xs font-medium text-zinc-300">
                Mot de passe
              </label>
              <div className="relative">
                <input
                  id="findash-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required={authEnabled}
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-sm bg-zinc-900/90 border border-zinc-800 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:border-emerald-500/60 transition-colors disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-zinc-400 hover:text-zinc-200 focus:outline-none focus-visible:text-emerald-400 cursor-pointer"
                  aria-label={
                    showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                  }
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none py-1">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                disabled={isSubmitting}
                className="w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500/50 focus:ring-offset-0 cursor-pointer accent-emerald-500"
              />
              <span className="text-xs text-zinc-300">
                Maintenir la session ouverte sur cet appareil (7 jours)
              </span>
            </label>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-500 text-zinc-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 disabled:opacity-60 cursor-pointer"
            >
              <span>{isSubmitting ? 'Vérification en cours...' : "Déverrouiller l'accès"}</span>
              {!isSubmitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
