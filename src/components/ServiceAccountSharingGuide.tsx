import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Share2,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  Lock,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  FileSpreadsheet,
  Users,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';

interface ServiceAccountSharingGuideProps {
  clientEmail: string | null;
  spreadsheetId: string | null;
  isConfigured: boolean;
  onRefreshStatus?: () => void;
  isLoading?: boolean;
}

export const ServiceAccountSharingGuide: React.FC<ServiceAccountSharingGuideProps> = ({
  clientEmail,
  spreadsheetId,
  isConfigured,
  onRefreshStatus,
  isLoading = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [copied, setCopied] = useState(false);
  const [activeStep, setActiveStep] = useState<number>(1);

  const emailToShare =
    clientEmail || 'findash-agent@votre-projet.iam.gserviceaccount.com';

  const handleCopyEmail = async () => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(emailToShare);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = emailToShare;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      console.error('Failed to copy email:', e);
    }
  };

  const sheetUrl =
    spreadsheetId && !spreadsheetId.startsWith('2PACX-')
      ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`
      : null;

  const steps = [
    {
      number: 1,
      title: 'Copier l\'adresse email du Compte de Service',
      description: 'Cette adresse est le robot sécurisé dédié à votre instance FinDash et à vos agents IA autonomes.',
      action: (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 mt-2">
          <div className="flex-1 px-3 py-2 rounded-xl bg-zinc-950/80 border border-zinc-800 font-mono text-xs text-emerald-300 break-all select-all flex items-center justify-between">
            <span>{emailToShare}</span>
          </div>
          <button
            onClick={handleCopyEmail}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0 ${
              copied
                ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Copié !</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copier l'email</span>
              </>
            )}
          </button>
        </div>
      ),
    },
    {
      number: 2,
      title: 'Ouvrir le partage sur votre Google Sheet',
      description: 'Ouvrez votre fichier Google Sheets financier puis cliquez sur le bouton bleu « Partager » situé en haut à droite.',
      action: sheetUrl ? (
        <div className="mt-2">
          <a
            href={sheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Ouvrir ma feuille Google Sheets</span>
            <ExternalLink className="w-3 h-3 ml-0.5" />
          </a>
        </div>
      ) : null,
    },
    {
      number: 3,
      title: 'Ajouter le compte de service avec le rôle « Éditeur » ou « Lecteur »',
      description: 'Collez l\'adresse copiée dans le champ « Ajouter des personnes... » et choisissez le rôle souhaité :',
      details: [
        'Rôle « Lecteur » : suffisant pour que FinDash et l\'agent IA consultent et analysent toutes vos données en direct.',
        'Rôle « Éditeur » : recommandé si vous souhaitez permettre l\'export et la mise à jour bidirectionnelle depuis le Dashboard.',
        'Décochez l\'option « Envoyer une notification » (le compte de service est un robot sans boîte mail personnelle).',
        'Cliquez sur « Enregistrer » / « OK ».',
      ],
    },
    {
      number: 4,
      title: 'Verrouiller et privatiser votre Google Sheet (Recommandé)',
      description: 'Maintenant que le compte de service a un accès direct autorisé, votre feuille n\'a plus besoin d\'être publique :',
      details: [
        'Dans « Accès général », passez de « Tous les utilisateurs disposant du lien » à « Accès limité » (Restricted).',
        'Si la feuille était publiée sur le web : allez dans Fichier > Partager > Publier sur le web et cliquez sur « Arrêter la publication ».',
        'Vos données patrimoniales sont dorénavant 100 % privées et protégées.',
      ],
    },
  ];

  return (
    <div className="rounded-2xl border border-zinc-800 bg-gradient-to-b from-zinc-900/90 to-zinc-950 overflow-hidden shadow-lg shadow-black/40">
      {/* Header bar */}
      <div
        onClick={() => setIsExpanded(!isExpanded)}
        className="p-4 sm:p-5 flex items-center justify-between cursor-pointer select-none bg-zinc-900/40 hover:bg-zinc-850/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
            <Share2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">
                Guide de partage sécurisé & Compte de Service (IA 24/7)
              </h3>
              {isConfigured ? (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  <CheckCircle2 className="w-3 h-3" />
                  Prêt & Connecté
                </span>
              ) : (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  <AlertTriangle className="w-3 h-3" />
                  Action requise
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Étapes pour autoriser l'accès privé à votre Google Sheet sans aucune publication publique
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white bg-zinc-800/60 hover:bg-zinc-700 transition-colors"
            aria-label={isExpanded ? 'Réduire' : 'Développer'}
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Expandable Content */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeInOut' }}
          >
            <div className="p-4 sm:p-6 border-t border-zinc-800/80 space-y-6">
              {/* Context callout */}
              <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-500/20 text-xs text-zinc-300 flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong className="text-white">Pourquoi cette méthode est la plus sûre ?</strong>{' '}
                  Contrairement aux liens publics où n'importe qui ayant l'URL peut lire votre portefeuille, le partage direct avec votre compte de service restreint l'accès <em>exclusivement</em> à vous-même et au code de FinDash via chiffrement JWT Google IAM officiel.
                </div>
              </div>

              {/* Steps timeline */}
              <div className="space-y-4">
                {steps.map((s) => (
                  <div
                    key={s.number}
                    className={`p-4 rounded-xl border transition-all ${
                      activeStep === s.number
                        ? 'bg-zinc-900/90 border-emerald-500/40 shadow-sm'
                        : 'bg-zinc-950/50 border-zinc-800/70 hover:border-zinc-700'
                    }`}
                    onClick={() => setActiveStep(s.number)}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 transition-colors ${
                          activeStep === s.number
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {s.number}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs sm:text-sm font-semibold text-white flex items-center justify-between">
                          <span>{s.title}</span>
                        </h4>
                        <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                          {s.description}
                        </p>

                        {s.action && <div className="mt-2">{s.action}</div>}

                        {s.details && (
                          <ul className="mt-2.5 space-y-1.5 pl-1">
                            {s.details.map((detail, idx) => (
                              <li
                                key={idx}
                                className="text-[11px] text-zinc-300 flex items-start gap-2 leading-relaxed"
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-1.5 shrink-0" />
                                <span>{detail}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Status footer with action */}
              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-t border-zinc-800/60">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    Fichier configuré :{' '}
                    <code className="text-zinc-200 font-mono text-[11px]">
                      {spreadsheetId ? `${spreadsheetId.slice(0, 16)}...` : 'Automatique'}
                    </code>
                  </span>
                </div>

                {onRefreshStatus && (
                  <button
                    onClick={onRefreshStatus}
                    disabled={isLoading}
                    className="flex items-center justify-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 hover:text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-xl transition-all cursor-pointer"
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                    <span>Vérifier la connexion en direct</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
