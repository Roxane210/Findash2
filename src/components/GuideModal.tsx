import React, { useState, useEffect } from 'react';
import { APP_VERSION } from '../config/appVersion';
import {
  X,
  FileText,
  Download,
  Copy,
  Check,
  ExternalLink,
  Table,
  Smartphone,
  Info,
  Link2,
  Sparkles,
  Layers,
  Database,
  CheckCircle2,
  ShieldCheck,
  AlertCircle,
  Key,
  Lock,
  Server,
  RefreshCw,
  BookOpen,
  EyeOff,
} from 'lucide-react';
import { checkServiceAccountStatus } from '../services/googleSheets';
import { NativeDialog } from './ui/NativeDialog';

interface GuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SHEET_ID = '2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1';

export const GUIDE_RAW_TEXT = `================================================================================
      FINDASH v${APP_VERSION} - GUIDE D'UTILISATION, SOURCES GOOGLE SHEETS & SÉCURITÉ
================================================================================

Ce document récapitule le fonctionnement global de FinDash v${APP_VERSION}, les modes de
connexion sécurisés (Compte de Service IAM 100 % privé en lecture/écriture vs
OAuth Workspace vs flux CSV de secours), ainsi que l'architecture exacte des
16 onglets du classeur Google Sheets maître.

================================================================================
1. LE CLASSEUR MAÎTRE GOOGLE SHEETS & MODES D'ACCÈS
================================================================================
Mode principal recommandé (100 % Privé, Écriture 1-Clic & IA 24/7) :
Connexion serveur directe via Google Sheets API v4 et Compte de Service IAM (JWT).
Partagez votre feuille privée avec l'adresse client_email du robot (copiable en
1 clic sur la page /sheets) avec le rôle "Éditeur" (requis pour "Figer le patrimoine")
et réglez l'accès général sur "Accès limité".

Mode de repli legacy (uniquement si aucun Compte de Service n'est configuré) :
2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1

================================================================================
2. LISTE DÉTAILLÉE DES 16 ONGLETS ET DE LEURS URLs DIRECTES
================================================================================

--- 1. ACTIONS PEA (GID : 0) ---
* Pages FinDash alimentées : Dividendes PEA, Historique PEA, Overview
* Rôle : Journal chronologique des transactions PEA (Achats, Ventes, Dividendes perçus)
* Colonnes attendues : Date | Ticker | Société | Type (BUY/SELL/DIV) | Quantité | Prix | Total
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=0
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=0

--- 2. TRAVAIL_PEA (GID : 1954309916) ---
* Pages FinDash alimentées : PEA (Positions actives)
* Rôle : Synthèse des lignes actives en portefeuille (PRU, quantité, cours, valorisation, PV/MV latente)
* Colonnes attendues : Ticker | Société | Quantité | PRU | Cours actuel | Valeur | PV/MV latente | Dividendes
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=1954309916
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=1954309916

--- 3. ACTIONS_CTO_PEA_PME (GID : 1539711208) ---
* Pages FinDash alimentées : CTO, PEA PME, Dividendes
* Rôle : Transactions d'achats, ventes et dividendes pour CTO et PEA-PME
* Colonne pivot indispensable : "Compte" ("Ordinaire" pour CTO, "PEA-PME" pour PEA PME)
* Colonnes attendues : Date | Compte | Ticker | Société | Type | Quantité | Prix | Total
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=1539711208
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=1539711208

--- 4. TRAVAIL_CTO_PEAPME (GID : 1165556749) ---
* Pages FinDash alimentées : CTO, PEA PME
* Rôle : Tableau de synthèse consolidé des positions détenues sur le Compte-Titres et le PEA PME
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=1165556749
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=1165556749

--- 5. REVOLUT_ACTION_DATA (GID : 1715849347) ---
* Pages FinDash alimentées : Revolut (Actions), Dividendes (Journal & Bar Chart 12 mois)
* Rôle : Journal complet de 448+ transactions Revolut (achats, ventes, dividendes, splits)
* Colonnes attendues : Date (format JJ/MM/AAAA ou AAAA-MM-JJ) | Ticker | Type transaction (BUY, SELL, DIVIDEND, SPLIT) | Quantité | Prix Unitaire | Montant Total | Devise (USD/EUR) | Taux de change (FX)
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=1715849347
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=1715849347

--- 6. TRAVAIL_REVOLUT (GID : 604417662) ---
* Pages FinDash alimentées : Dividendes (secours), Synthèse Revolut
* Rôle : Tableau de synthèse Revolut avec formules Google Finance (=GOOGLEFINANCE)
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=604417662
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=604417662

--- 7. CROWDFUNDING (GID : 809040591) ---
* Pages FinDash alimentées : Crowdfunding
* Rôle : Suivi des 29 opérations immobilières actives (taux, dates, remboursements et intérêts perçus)
* Colonnes attendues : Nom opération | Plateforme | Montant investi | Date début | Date prévisionnelle | Taux (%) | Remboursement capital | Intérêts perçus | Statut
* Règle clé : Marquer "Remboursé" pour les projets échus (FinDash filtre automatiquement les encours actifs)
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=809040591
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=809040591

--- 8. CRYPTO (GID : 1482184136) ---
* Pages FinDash alimentées : Crypto, Vue d'ensemble
* Rôle : Quantités de tokens détenus (BTC, ETH, SOL) avec valorisation en temps réel via CoinGecko
* Colonnes attendues : Nom | Ticker | Quantité
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=1482184136
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=1482184136

--- 9. PATRIMOINE (GID : 202478253) ---
* Pages FinDash alimentées : Vue d'ensemble, Dashboard
* Rôle : Répartition globale par grande enveloppe (PEA, CTO, Revolut, Crypto, Crowdfunding, AV, Liquidités, Immobilier)
* Colonnes attendues : Nom / Actif | Valeur
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=202478253
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=202478253

--- 10. PATRIMOINE_DÉTAIL (GID : 524707751) ---
* Pages FinDash alimentées : Vue d'ensemble (secours et audit)
* Rôle : Inventaire exhaustif actif par actif avec statut bloqué/disponible et dates
* Colonnes attendues : Nom | Valeur | Bloqué | Type | Date_Enregistrement
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=524707751
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=524707751

--- 11. HISTORIQUE (GID : 826876759) ---
* Pages FinDash alimentées : Vue d'ensemble, Historique
* Rôle : Relevés chronologiques de la valeur globale du patrimoine (alimente les graphiques 1A, 3A, 5A, Max)
* Colonnes attendues : Date | Valeur
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=826876759
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=826876759

--- 12. DIVIDENDES_ANNUEL (GID : 1609636632) ---
* Pages FinDash alimentées : Dividendes (Historique annuel)
* Rôle : Table d'archivage des dividendes annuels perçus par année
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=1609636632
* URL Web directe :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pubhtml/sheet?headers=false&gid=1609636632

--- 13. PEA_FRANCE (GID : 1065869327) ---
* Pages FinDash alimentées : PEA France (/pea-france), Actions Consolidées (mode Foyer)
* Rôle : Journal des ordres du PEA Épouse (réconciliation automatique des liquidités avec la ligne "PEA France" de Patrimoine, zéro double comptage)
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=1065869327

--- 14. PEA_CASSIO (GID : 108274019) ---
* Pages FinDash alimentées : PEA Enfants (/pea-enfants) — Strictement exclu du patrimoine personnel
* Rôle : Compte d'actions enfant Cassio (colonne B "Symbole" = Ticker + Nom, gestion des actions gratuites à 0 €)
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=108274019

--- 15. PEA_ORPHEE (GID : 480993108) ---
* Pages FinDash alimentées : PEA Enfants (/pea-enfants) — Strictement exclu du patrimoine personnel
* Rôle : Compte d'actions enfant Orphée (colonne B "Symbole" = Ticker + Nom, gestion des actions gratuites à 0 €)
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=480993108

--- 16. HISTORIQUE_TABLEAU (GID : 1626661139) ---
* Pages FinDash alimentées : Historique > Archives Détaillées (/history)
* Rôle : Matrice d'archives historiques détaillées poste par poste
* URL Flux CSV direct :
  https://docs.google.com/spreadsheets/d/e/2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1/pub?output=csv&gid=1626661139

================================================================================
3. ZOOM PARTICULIER : ACTIONS REVOLUT & NOUVEAU GRAPHIQUE 12 MOIS
================================================================================

A. Extraction depuis l'application mobile Revolut :
   1. Ouvrez l'application mobile Revolut sur votre smartphone.
   2. Rendez-vous dans la section "Investir" (ou Trading).
   3. Appuyez sur les trois points "..." ou "Relevés" (Statements).
   4. Choisissez "Compte de trading" > "Transactions" (CSV ou Excel).
   5. Définissez la période désirée.

B. Structure des colonnes de l'onglet "Revolut_action_data" :
   - Date : Date d'exécution (supporte JJ/MM/AAAA ou AAAA-MM-JJ).
   - Ticker : Symbole boursier officiel (ex: MSFT, GOOGL, AMZN, KO, CRWD, DXSA, EXSG).
   - Type transaction : BUY (Achat), SELL (Vente), DIVIDEND (Dividende), SPLIT (Division).
   - Quantité : Nombre de parts (supporte les fractions ex: 2.4512).
   - Prix Unitaire : Prix d'exécution en devise du titre (USD ou EUR).
   - Montant Total : Montant total net.
   - Devise : USD pour actions américaines, EUR pour titres européens.
   - Taux de change (FX) : Taux EUR/USD au jour de l'opération (ex: 1.0850).

C. Nouveau graphique en barres Recharts des 12 derniers mois glissants :
   FinDash intègre désormais un graphique en barres récapitulatif des dividendes mensuels
   sur les 12 derniers mois glissants avec :
   - Découpage par enveloppe (PEA en émeraude, Revolut en framboise, CTO en bleu ciel, PEA-PME en violet).
   - Ligne de repère de la moyenne mensuelle récurrente (pointillé doré).
   - Métriques clés : Rente totale 12 mois, moyenne mensuelle récurrente, mois record et régularité.

================================================================================
4. BONNES PRATIQUES & CONSEILS DE GESTION
================================================================================

1. Formules sécurisées : Évitez de publier des cellules avec #N/A ou #VALEUR!.
   Privilégiez la fonction =SIERREUR(ma_formule; 0).

2. Format des nombres : FinDash gère automatiquement les formats français avec
   virgule (1 250,50 €) et anglophones (1250.50).

3. Actualisation des données : Cliquez sur "Actualiser" dans FinDash ou rechargez la page
   pour récupérer instantanément les dernières modifications du tableur.

================================================================================
5. SÉCURISATION & ACCÈS PRIVÉ VIA COMPTE DE SERVICE (AUTONOMIE AGENT IA)
================================================================================

Pour fermer l'accès public au fichier Google Sheets tout en permettant à FinDash
et à l'agent IA d'accéder aux données 24h/24 et 7j/7 sans session utilisateur active :

1. Créer un Compte de Service dans Google Cloud Console :
   - Allez sur https://console.cloud.google.com/iam-admin/serviceaccounts
   - Cliquez sur "+ Créer un compte de service" (nom: findash-agent).
   - Dans l'onglet "Clés", cliquez sur "Ajouter une clé > Créer une clé > JSON".
   - Téléchargez le fichier de clé .json.

2. Partager votre Google Sheet privé :
   - Ouvrez votre Google Sheet privé.
   - Cliquez sur "Partager" en haut à droite.
   - Collez l'adresse du robot (ex: findash-agent@projet.iam.gserviceaccount.com).
   - Attribuez le rôle "Lecteur" et validez.

3. Déclarer la clé sur votre serveur FinDash :
   - Déposez le fichier sous le nom "service-account.json" à la racine de l'applet,
     OU renseignez la variable d'environnement GOOGLE_SERVICE_ACCOUNT_KEY.
   - Renseignez GOOGLE_SHEET_ID avec l'identifiant réel de votre classeur.

4. Désactiver définitivement la publication web publique :
   - Google Sheets : Fichier > Partager > Publier sur le web > Paramètres > Arrêter la publication.
   - Votre classeur est désormais 100% confidentiel.
================================================================================`;

export interface SheetTabInfo {
  name: string;
  gid: string;
  csvUrl: string;
  pubhtmlUrl: string;
  pages: string;
  description: string;
  tag: string;
  tagColor: string;
}

export const TABS_DATA: SheetTabInfo[] = [
  {
    name: 'Actions PEA',
    gid: '0',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=0`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=0`,
    pages: 'Dividendes, Historique PEA, Overview',
    description: 'Journal des ordres d’achat, vente et encaissements de dividendes pour le PEA.',
    tag: 'Transactions',
    tagColor: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  },
  {
    name: 'Travail_PEA',
    gid: '1954309916',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=1954309916`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=1954309916`,
    pages: 'PEA (Positions)',
    description: 'Positions actives en portefeuille PEA, quantités, PRU, cours et plus-values latentes.',
    tag: 'Positions',
    tagColor: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  },
  {
    name: 'Actions_CTO_PEA_PME',
    gid: '1539711208',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=1539711208`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=1539711208`,
    pages: 'CTO, PEA PME, Dividendes',
    description: 'Transactions CTO et PEA PME différenciées par la colonne "Compte" (Ordinaire ou PEA-PME).',
    tag: 'Multi-comptes',
    tagColor: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
  },
  {
    name: 'Travail_CTO_PEAPME',
    gid: '1165556749',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=1165556749`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=1165556749`,
    pages: 'CTO, PEA PME',
    description: 'Synthèse des positions détenues sur le Compte-Titres Ordinaire et le PEA PME.',
    tag: 'Positions',
    tagColor: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
  },
  {
    name: 'Revolut_action_data',
    gid: '1715849347',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=1715849347`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=1715849347`,
    pages: 'Revolut (Actions), Dividendes (12M & Journal)',
    description: 'Journal complet de 448+ transactions (achats, ventes, dividendes, splits) pour calcul direct des PRU, parts et rente.',
    tag: 'Revolut Direct',
    tagColor: 'bg-rose-500/10 text-rose-400 border-rose-500/30',
  },
  {
    name: 'Travail_Revolut',
    gid: '604417662',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=604417662`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=604417662`,
    pages: 'Dividendes (secours), Synthèse Revolut',
    description: 'Synthèse avec cours Google Finance et dividendes agrégés de secours.',
    tag: 'Consolidé',
    tagColor: 'bg-zinc-800 text-zinc-300 border-zinc-700',
  },
  {
    name: 'Crowdfunding',
    gid: '809040591',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=809040591`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=809040591`,
    pages: 'Crowdfunding',
    description: '29 opérations immobilières actives. Les projets remboursés doivent porter le statut "Remboursé".',
    tag: '29 Projets',
    tagColor: 'bg-purple-500/10 text-purple-400 border-purple-500/30',
  },
  {
    name: 'Crypto',
    gid: '1482184136',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=1482184136`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=1482184136`,
    pages: 'Crypto, Vue d’ensemble',
    description: 'Quantités détenues en BTC, ETH, SOL. Valorisations en direct via l’API CoinGecko.',
    tag: 'Temps réel',
    tagColor: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
  },
  {
    name: 'Patrimoine',
    gid: '202478253',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=202478253`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=202478253`,
    pages: 'Vue d’ensemble, Dashboard',
    description: 'Répartition globale par poche d’actif (Actions, Immo, Crypto, Liquidités, AV...).',
    tag: 'Global',
    tagColor: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  },
  {
    name: 'Patrimoine_Détail',
    gid: '524707751',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=524707751`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=524707751`,
    pages: 'Vue d’ensemble (secours et audit)',
    description: 'Détail exhaustif actif par actif avec date d’enregistrement et indicateur Bloqué/Disponible.',
    tag: 'Audit',
    tagColor: 'bg-teal-500/10 text-teal-400 border-teal-500/30',
  },
  {
    name: 'Historique',
    gid: '826876759',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=826876759`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=826876759`,
    pages: 'Vue d’ensemble, Historique',
    description: 'Relevés chronologiques de la valeur totale du patrimoine pour les graphiques temporels (1A, 3A, 5A, Max).',
    tag: 'Graphiques',
    tagColor: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30',
  },
  {
    name: 'Dividendes_Annuel',
    gid: '1609636632',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=1609636632`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=1609636632`,
    pages: 'Dividendes (Archivage annuel)',
    description: 'Table d’archivage historique des dividendes globaux perçus par année civile.',
    tag: 'Archivage',
    tagColor: 'bg-violet-500/10 text-violet-400 border-violet-500/30',
  },
  {
    name: 'PEA_France',
    gid: '1065869327',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=1065869327`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=1065869327`,
    pages: 'PEA France, Actions Consolidées (Foyer)',
    description: 'Journal des opérations du PEA Épouse. Liquidités réconciliées automatiquement avec la ligne "PEA France" de Patrimoine (zéro double comptage).',
    tag: 'Foyer',
    tagColor: 'bg-teal-500/10 text-teal-400 border-teal-500/30',
  },
  {
    name: 'PEA_Cassio',
    gid: '108274019',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=108274019`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=108274019`,
    pages: 'PEA Enfants (Cassio)',
    description: 'Portefeuille d’actions enfant Cassio (Symbole = Ticker + Nom, actions gratuites à 0 €). Strictement exclu du patrimoine personnel.',
    tag: 'Hors Patrimoine',
    tagColor: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
  },
  {
    name: 'PEA_Orphee',
    gid: '480993108',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=480993108`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=480993108`,
    pages: 'PEA Enfants (Orphée)',
    description: 'Portefeuille d’actions enfant Orphée (Symbole = Ticker + Nom, actions gratuites à 0 €). Strictement exclu du patrimoine personnel.',
    tag: 'Hors Patrimoine',
    tagColor: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
  },
  {
    name: 'Historique_Tableau',
    gid: '1626661139',
    csvUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=1626661139`,
    pubhtmlUrl: `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=1626661139`,
    pages: 'Historique (Archives Détaillées)',
    description: 'Matrice chronologique complète ventilant la valeur historique de chaque enveloppe poste par poste.',
    tag: 'Archives',
    tagColor: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30',
  },
];

export const GuideModal: React.FC<GuideModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'userguide' | 'table' | 'urls' | 'security' | 'revolut' | 'raw'>('userguide');
  const [copied, setCopied] = useState(false);
  const [copiedUrlIndex, setCopiedUrlIndex] = useState<number | null>(null);
  const [allUrlsCopied, setAllUrlsCopied] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  // Live Service Account status
  const [serviceAccountStatus, setServiceAccountStatus] = useState<{
    isConfigured: boolean;
    clientEmail: string | null;
    spreadsheetId: string | null;
    availableTabs?: string[];
  } | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const refreshStatus = () => {
    setLoadingStatus(true);
    checkServiceAccountStatus()
      .then((status) => setServiceAccountStatus(status))
      .finally(() => setLoadingStatus(false));
  };

  useEffect(() => {
    if (isOpen) {
      refreshStatus();
    }
  }, [isOpen]);

  const handleCopy = () => {
    navigator.clipboard.writeText(GUIDE_RAW_TEXT);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopySingleUrl = (url: string, index: number) => {
    navigator.clipboard.writeText(url);
    setCopiedUrlIndex(index);
    setTimeout(() => setCopiedUrlIndex(null), 2000);
  };

  const handleCopyAllUrls = () => {
    const text = TABS_DATA.map(
      (t) => `[${t.name}] (GID: ${t.gid})\nCSV: ${t.csvUrl}\nWeb: ${t.pubhtmlUrl}`
    ).join('\n\n');
    navigator.clipboard.writeText(text);
    setAllUrlsCopied(true);
    setTimeout(() => setAllUrlsCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob(['\ufeff' + GUIDE_RAW_TEXT], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'GUIDE_SOURCES_GOOGLE_SHEETS.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <NativeDialog
      isOpen={isOpen}
      onClose={onClose}
      variant="modal"
      ariaLabel="Guide d'Utilisation FinDash & Sources Google Sheets"
      className="w-full max-w-5xl"
    >
      <div className="relative flex flex-col w-full h-[88vh] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-zinc-800 bg-zinc-900/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white">
                  Guide d'Utilisation FinDash & Sources Google Sheets
                </h2>
                <span className="text-xs font-mono text-emerald-400 font-semibold">
                  v{APP_VERSION}
                </span>
                {serviceAccountStatus?.isConfigured && (
                  <span className="text-xs text-cyan-300 font-medium flex items-center gap-1">
                    <span>·</span>
                    <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Compte de Service Actif</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400">
                Mode d'emploi complet des 15 modules, partage privé Compte de Service (IA 24/7 & écriture 1-clic) et référentiel des 16 onglets
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              title="Copier le texte brut du guide dans le presse-papiers"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400 font-semibold">Guide copié !</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copier le guide</span>
                </>
              )}
            </button>

            <button
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              title="Télécharger le fichier .txt avec encodage UTF-8"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Télécharger (.txt UTF-8)</span>
            </button>

            <button
              onClick={onClose}
              className="p-1.5 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer ml-2"
              title="Fermer la fenêtre"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 px-6 pt-3 border-b border-zinc-800 bg-zinc-950 overflow-x-auto">
          <button
            onClick={() => setActiveTab('userguide')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'userguide'
                ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Guide d&apos;utilisation (v{APP_VERSION})</span>
          </button>
          <button
            onClick={() => setActiveTab('table')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'table'
                ? 'border-teal-500 text-teal-400 bg-teal-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Table className="w-4 h-4" />
            <span>Tableau des 16 Onglets & Rôles</span>
          </button>
          <button
            onClick={() => setActiveTab('urls')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'urls'
                ? 'border-cyan-500 text-cyan-400 bg-cyan-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Link2 className="w-4 h-4" />
            <span>URLs Directes & Flux CSV (16 sources)</span>
          </button>
          <button
            onClick={() => setActiveTab('security')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'security'
                ? 'border-amber-500 text-amber-400 bg-amber-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Sécurité & Compte de Service (IA 24/7)</span>
          </button>
          <button
            onClick={() => setActiveTab('revolut')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'revolut'
                ? 'border-indigo-500 text-indigo-400 bg-indigo-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            <span>Tutoriel Actions Revolut</span>
          </button>
          <button
            onClick={() => setActiveTab('raw')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'raw'
                ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Texte Brut Intégral (.txt)</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 p-6 overflow-y-auto bg-zinc-950 text-zinc-200">
          {activeTab === 'userguide' && (
            <div className="space-y-6 max-w-4xl">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-3">
                <BookOpen className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1.5 text-zinc-300 leading-relaxed">
                  <p className="font-bold text-white text-sm">Bienvenue dans FinDash v{APP_VERSION} — Pilotage « Banque Privée », Multi-Portefeuilles & Écriture 1-Clic</p>
                  <p>
                    FinDash consolide vos <strong>16 feuilles Google Sheets</strong> via une connexion serveur <strong>100 % privée (Compte de Service IAM)</strong>, sépare rigoureusement les comptes enfants (<code className="text-amber-300 font-mono">PEA_Cassio</code> &amp; <code className="text-amber-300 font-mono">PEA_Orphee</code>) de votre patrimoine personnel et réconcilie automatiquement les liquidités du <code className="text-teal-300 font-mono">PEA_France</code> sans double comptage.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold">
                    <ShieldCheck className="w-4 h-4" />
                    <span>1. Connexion 16 Onglets & « Figer le patrimoine »</span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Partagez votre Google Sheet avec l'adresse <code className="text-emerald-300 font-mono">client_email</code> en rôle <strong>Éditeur</strong> pour lire vos 16 feuilles en privé et enregistrer en 1 clic (avec confirmation) un nouvel arrêté daté dans l'onglet <em>Historique</em>. Le bouton <strong>Synchroniser</strong> vide le cache serveur (60 s) à la demande.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2 text-amber-400 text-xs font-bold">
                    <EyeOff className="w-4 h-4" />
                    <span>2. Mode Discret Intégral, Brut/Net & Recherche ⌘K</span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Masquez 100 % des montants EUR (<code className="text-amber-300 font-mono">•••• €</code>), USD (<code className="text-amber-300 font-mono">•••• $</code>) et axes graphiques via l'icône <strong>Œil</strong>, basculez entre valorisation <strong>Brute</strong> et <strong>Nette de fiscalité</strong> (PS 17,2 % / PFU 30 %) et tapez <code className="text-zinc-100 font-mono">⌘K</code> ou <code className="text-zinc-100 font-mono">Ctrl+K</code> pour ouvrir instantanément n'importe quel actif.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2 text-cyan-400 text-xs font-bold">
                    <Layers className="w-4 h-4" />
                    <span>3. Actions Consolidées, PEA France & PEA Enfants</span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Visualisez votre exposition boursière globale multi-courtiers et vos doublons sur <strong>Toutes mes Actions & ETF</strong>, suivez le <strong>PEA France</strong> (épouse) ainsi que les <strong>PEA Enfants</strong> (Cassio &amp; Orphée, avec dilution PRU des actions gratuites à 0 €) et consultez votre <strong>TRI annualisé réel (XIRR)</strong>.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2 text-indigo-400 text-xs font-bold">
                    <Sparkles className="w-4 h-4" />
                    <span>4. Échéancier Unifié, Radar Retards & IA 24/7</span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Pilotez sur 12 mois vos encaissements de dividendes et remboursements immobiliers dans <strong>Échéancier & Retards</strong> (alerte automatique sur les opérations Crowdfunding dépassant leur terme contractuel) et interrogez l'Agent IA autonome.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-zinc-900/40 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-400">
                <span>
                  Documentation de référence : <code className="text-emerald-400 font-mono">docs/USER_GUIDE.md</code> &amp; <code className="text-cyan-400 font-mono">CHANGELOG.md</code> (v{APP_VERSION})
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('security')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-semibold transition-colors cursor-pointer shrink-0"
                >
                  Voir la configuration Compte de Service →
                </button>
              </div>
            </div>
          )}

          {activeTab === 'table' && (
            <div className="space-y-6">
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-start gap-3">
                <Info className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1.5 text-zinc-300">
                  <p className="font-semibold text-white">Classeur Google Sheets Maître unique :</p>
                  <p className="font-mono text-zinc-400 break-all select-all text-[11px] bg-zinc-950/70 p-1.5 rounded border border-zinc-800">
                    ID : {SHEET_ID}
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <a
                      href={`https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 font-medium underline underline-offset-2"
                    >
                      <span>Ouvrir la vue web globale (PubHTML)</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/40">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-900 border-b border-zinc-800 text-zinc-400 uppercase tracking-wider font-semibold">
                    <tr>
                      <th className="px-4 py-3">Nom exact</th>
                      <th className="px-4 py-3">GID</th>
                      <th className="px-4 py-3">Pages FinDash</th>
                      <th className="px-4 py-3">Rôle & Données</th>
                      <th className="px-4 py-3 text-center">Flux CSV direct</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {TABS_DATA.map((tab, idx) => (
                      <tr key={tab.name} className="hover:bg-zinc-900/50 transition-colors">
                        <td className="px-4 py-3 font-mono font-bold text-white whitespace-nowrap">
                          {tab.name}
                        </td>
                        <td className="px-4 py-3 font-mono text-zinc-400">
                          {tab.gid}
                        </td>
                        <td className="px-4 py-3 font-medium text-emerald-300 whitespace-nowrap">
                          {tab.pages}
                        </td>
                        <td className="px-4 py-3 text-zinc-300 max-w-sm">
                          {tab.description}
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => handleCopySingleUrl(tab.csvUrl, idx)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:text-white bg-zinc-800 hover:bg-zinc-700 rounded-md border border-zinc-700 transition-colors cursor-pointer"
                              title="Copier l'URL directe CSV"
                            >
                              {copiedUrlIndex === idx ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span className="text-emerald-400">Copié !</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copier CSV</span>
                                </>
                              )}
                            </button>
                            <a
                              href={tab.csvUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1 text-zinc-400 hover:text-white bg-zinc-800/60 hover:bg-zinc-700 rounded-md border border-zinc-700/60 transition-colors"
                              title="Télécharger / afficher le flux CSV"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'urls' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-cyan-500/10 border border-cyan-500/20">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-bold text-cyan-300 text-sm">
                    <Database className="w-4 h-4" />
                    <span>16 Sources Google Sheets connectées en temps réel</span>
                  </div>
                  <p className="text-xs text-zinc-300">
                    Chaque URL ci-dessous télécharge directement le fichier CSV de repli ou ouvre la vue web dédiée avec son GID unique.
                  </p>
                </div>
                <button
                  onClick={handleCopyAllUrls}
                  className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-cyan-300 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 rounded-xl transition-all cursor-pointer shrink-0 whitespace-nowrap"
                >
                  {allUrlsCopied ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span className="text-emerald-400">16 URLs Copiées !</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copier les 16 URLs CSV</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {TABS_DATA.map((tab, idx) => (
                  <div
                    key={tab.name}
                    className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 hover:border-zinc-700 transition-all space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-white text-sm">
                            {tab.name}
                          </span>
                          <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${tab.tagColor}`}>
                            GID : {tab.gid}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          Alimente : <span className="text-zinc-300 font-medium">{tab.pages}</span>
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-zinc-300 line-clamp-2">
                      {tab.description}
                    </p>

                    <div className="space-y-2 pt-1 border-t border-zinc-800/80">
                      {/* CSV URL Box */}
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
                          URL Directe CSV (Download / API) :
                        </span>
                        <div className="flex items-center gap-2 p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] font-mono text-zinc-300">
                          <span className="truncate flex-1 select-all">{tab.csvUrl}</span>
                          <button
                            onClick={() => handleCopySingleUrl(tab.csvUrl, idx)}
                            className="p-1 hover:text-white text-zinc-400 transition-colors cursor-pointer shrink-0"
                            title="Copier l'URL CSV"
                          >
                            {copiedUrlIndex === idx ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <a
                            href={tab.csvUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 hover:text-white text-zinc-400 transition-colors shrink-0"
                            title="Télécharger"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>

                      {/* PubHTML Web URL */}
                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span className="text-zinc-400">Vue Web Google (PubHTML)</span>
                        <a
                          href={tab.pubhtmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-zinc-400 hover:text-cyan-400 transition-colors"
                        >
                          <span>Voir dans le navigateur</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="space-y-6 max-w-4xl">
              {/* Status Banner */}
              <div
                className={`p-5 rounded-2xl border transition-all ${
                  serviceAccountStatus?.isConfigured
                    ? 'bg-emerald-500/10 border-emerald-500/30'
                    : 'bg-amber-500/10 border-amber-500/30'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div
                      className={`p-2.5 rounded-xl border mt-0.5 ${
                        serviceAccountStatus?.isConfigured
                          ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                          : 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                      }`}
                    >
                      {serviceAccountStatus?.isConfigured ? (
                        <ShieldCheck className="w-6 h-6" />
                      ) : (
                        <AlertCircle className="w-6 h-6" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-white">
                          {serviceAccountStatus?.isConfigured
                            ? 'Compte de Service Actif & Opérationnel'
                            : 'Compte de Service en attente de configuration'}
                        </h3>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold rounded-full uppercase tracking-wider border ${
                            serviceAccountStatus?.isConfigured
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          }`}
                        >
                          {serviceAccountStatus?.isConfigured ? 'Mode Privé Sécurisé' : 'Mode Fallback Actif'}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        {serviceAccountStatus?.isConfigured
                          ? 'Le serveur FinDash interroge vos onglets en toute sécurité via Google Sheets API v4. Votre classeur peut être totalement dépublié du web.'
                          : 'FinDash fonctionne actuellement avec le proxy de transition. Suivez les 3 étapes ci-dessous pour activer le Compte de Service et rendre votre classeur 100 % confidentiel.'}
                      </p>
                      {serviceAccountStatus?.clientEmail && (
                        <p className="text-[11px] font-mono text-zinc-400 pt-1">
                          Robot IAM connecté : <span className="text-emerald-300 select-all font-semibold">{serviceAccountStatus.clientEmail}</span>
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={refreshStatus}
                    disabled={loadingStatus}
                    className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-xl transition-all cursor-pointer shrink-0 self-start sm:self-center"
                    title="Actualiser le statut de la connexion"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
                    <span>Vérifier le statut</span>
                  </button>
                </div>
              </div>

              {/* Avantages IA 24/7 & Sécurité */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2 text-indigo-400 text-sm font-bold">
                    <Sparkles className="w-4 h-4" />
                    <span>Autonomie complète de l'Agent IA (24/7)</span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Contrairement à un accès utilisateur (OAuth) qui expire au bout de 60 minutes, le Compte de Service permet à l'agent IA d'analyser vos investissements en tâche de fond (de nuit, le week-end, ou via des alertes programmées) sans que vous ayez besoin d'avoir FinDash ouvert.
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2 text-emerald-400 text-sm font-bold">
                    <Lock className="w-4 h-4" />
                    <span>Confidentialité Patrimoniale Absolue</span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Vous pouvez désactiver définitivement l'option « Publier sur le web » de Google Sheets. Votre classeur redevient strictement privé : seuls votre compte personnel et l'e-mail du robot peuvent y accéder.
                  </p>
                </div>
              </div>

              {/* Guide pas à pas */}
              <div className="space-y-4">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Server className="w-4 h-4 text-amber-400" />
                  <span>Procédure de configuration pas-à-pas (3 étapes simples)</span>
                </h4>

                {/* Étape 1 */}
                <div className="p-5 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/20 text-amber-400 text-xs font-bold">1</span>
                    <h5 className="text-sm font-bold text-white">Créer le Compte de Service dans Google Cloud</h5>
                  </div>
                  <ol className="list-decimal list-inside text-xs text-zinc-300 space-y-2 pl-2">
                    <li>
                      Rendez-vous sur la console Google Cloud :{' '}
                      <a
                        href="https://console.cloud.google.com/iam-admin/serviceaccounts"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-cyan-400 hover:underline inline-flex items-center gap-1 font-medium"
                      >
                        console.cloud.google.com &gt; IAM & Admin &gt; Comptes de service
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </li>
                    <li>Cliquez sur <strong>+ Créer un compte de service</strong> en haut de la page.</li>
                    <li>Nommez-le par exemple <code className="text-emerald-300 font-mono">findash-agent</code> et validez.</li>
                    <li>Cliquez sur le compte créé, allez dans l'onglet <strong>Clés</strong>, puis <strong>Ajouter une clé &gt; Créer une clé &gt; JSON</strong>.</li>
                    <li>Un fichier de clé <code className="text-emerald-300 font-mono">.json</code> se télécharge automatiquement sur votre ordinateur.</li>
                  </ol>
                </div>

                {/* Étape 2 */}
                <div className="p-5 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold">2</span>
                    <h5 className="text-sm font-bold text-white">Partager votre Google Sheet privé avec le robot</h5>
                  </div>
                  <ol className="list-decimal list-inside text-xs text-zinc-300 space-y-2 pl-2">
                    <li>Copiez l'adresse e-mail de votre robot (qui ressemble à <code className="text-zinc-200 font-mono">findash-agent@votre-projet.iam.gserviceaccount.com</code>).</li>
                    <li>Ouvrez votre classeur Google Sheets de patrimoine.</li>
                    <li>Cliquez sur le bouton bleu <strong>Partager</strong> en haut à droite.</li>
                    <li>Collez l'adresse e-mail du robot, attribuez-lui le rôle <strong>Éditeur</strong> (recommandé pour activer « Figer le patrimoine », ou <strong>Lecteur</strong> en lecture seule), et cliquez sur <strong>Envoyer</strong>.</li>
                  </ol>
                </div>

                {/* Étape 3 */}
                <div className="p-5 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center justify-center w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-400 text-xs font-bold">3</span>
                    <h5 className="text-sm font-bold text-white">Déclarer la clé sur votre serveur FinDash</h5>
                  </div>
                  <p className="text-xs text-zinc-300">
                    Déposez le fichier JSON téléchargé à la racine du projet sous le nom <code className="text-emerald-300 font-mono">service-account.json</code> ou renseignez la variable d'environnement dans votre fichier <code className="text-zinc-200 font-mono">.env</code> :
                  </p>
                  <div className="p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] font-mono text-zinc-300 space-y-2">
                    <div className="flex items-center justify-between text-zinc-400 pb-1 border-b border-zinc-800">
                      <span>Exemple pour votre .env :</span>
                      <button
                        onClick={() => {
                          const snippet = `GOOGLE_SERVICE_ACCOUNT_KEY='{"type": "service_account", "project_id": "...", ...}'\nGOOGLE_SHEET_ID="VOTRE_GOOGLE_SHEET_ID"`;
                          navigator.clipboard.writeText(snippet);
                          setCopiedEnv(true);
                          setTimeout(() => setCopiedEnv(false), 2000);
                        }}
                        className="text-xs text-cyan-400 hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        {copiedEnv ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-400">Copié !</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copier le modèle</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="select-all text-emerald-400 overflow-x-auto whitespace-pre-wrap">
{`# Option simple : Déposer le fichier service-account.json à la racine du projet
# Ou coller le JSON complet ci-dessous :
GOOGLE_SERVICE_ACCOUNT_KEY='{"type":"service_account","project_id":"...","private_key":"...","client_email":"..."}'

# ID direct de votre classeur (présent dans l'URL entre /d/ et /edit) :
GOOGLE_SHEET_ID="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"`}
                    </pre>
                  </div>
                </div>

                {/* Étape 4 (Fermeture de l'accès public) */}
                <div className="p-5 rounded-xl bg-rose-500/10 border border-rose-500/25 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center justify-center w-6 h-6 rounded-full bg-rose-500/20 text-rose-400 text-xs font-bold">4</span>
                    <h5 className="text-sm font-bold text-rose-300">Désactiver définitivement la publication web publique</h5>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Une fois le compte de service partagé et validé via le bouton « Vérifier le statut », vous pouvez couper en toute sérénité l'accès public dans Google Sheets :
                    <br />
                    <span className="text-white font-medium">Fichier &gt; Partager &gt; Publier sur le web &gt; Paramètres de publication &gt; Arrêter la publication</span>.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'revolut' && (
            <div className="space-y-6 max-w-4xl">
              <div className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-zinc-300 space-y-2">
                <div className="flex items-center gap-2 font-bold text-indigo-300 text-sm">
                  <Sparkles className="w-4 h-4" />
                  <span>Fonctionnement de la poche Revolut Actions & Dividendes</span>
                </div>
                <p>
                  FinDash calcule en direct votre <strong>PRU (en USD et EUR)</strong>, vos parts nettes restantes, vos plus-values latentes/réalisées et vos dividendes cumulés uniquement à partir de votre journal de transactions dans l'onglet <strong className="text-white">Revolut_action_data</strong>.
                </p>
                <p>
                  Les dividendes Revolut sont également injectés dans le nouveau <strong>graphique en barres Recharts des 12 derniers mois glissants</strong> avec la couleur distinctive framboise.
                </p>
              </div>

              {/* Étape 1 */}
              <div className="p-5 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <span className="flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold">1</span>
                  Export depuis l'application mobile Revolut
                </h3>
                <ol className="list-decimal list-inside text-xs text-zinc-300 space-y-1.5 pl-2">
                  <li>Ouvrez l'application <strong>Revolut</strong> sur votre téléphone.</li>
                  <li>Allez dans la section <strong>Investir</strong> (ou Trading).</li>
                  <li>Touchez les trois petits points <strong>« ... »</strong> ou l'option <strong>Relevés (Statements)</strong>.</li>
                  <li>Sélectionnez <strong>Compte de trading &gt; Transactions</strong> (format CSV ou Excel).</li>
                  <li>Définissez la période désirée (ex: depuis l'ouverture du compte ou le dernier mois).</li>
                </ol>
              </div>

              {/* Étape 2 */}
              <div className="p-5 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <span className="flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold">2</span>
                  Structure exacte des colonnes dans « Revolut_action_data »
                </h3>
                <p className="text-xs text-zinc-400">
                  La ligne 1 de votre feuille Google Sheets doit comporter ces libellés :
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs space-y-1">
                    <span className="font-mono font-bold text-emerald-400">Date</span>
                    <p className="text-zinc-400 text-[11px]">Format supporté : <code className="text-zinc-200">JJ/MM/AAAA</code> ou <code className="text-zinc-200">AAAA-MM-JJ</code>.</p>
                  </div>
                  <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs space-y-1">
                    <span className="font-mono font-bold text-indigo-400">Ticker</span>
                    <p className="text-zinc-400 text-[11px]">Symbole officiel : <code className="text-zinc-200">MSFT, GOOGL, AMZN, KO, CRWD, DXSA, EXSG</code>.</p>
                  </div>
                  <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs space-y-1">
                    <span className="font-mono font-bold text-amber-400">Type transaction</span>
                    <p className="text-zinc-400 text-[11px]">Valeurs reconnues : <code className="text-zinc-200">BUY, SELL, DIVIDEND, SPLIT</code>.</p>
                  </div>
                  <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs space-y-1">
                    <span className="font-mono font-bold text-cyan-400">Quantité</span>
                    <p className="text-zinc-400 text-[11px]">Nombre de parts, y compris fractions : ex <code className="text-zinc-200">2.4512</code>.</p>
                  </div>
                  <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs space-y-1">
                    <span className="font-mono font-bold text-purple-400">Prix Unitaire</span>
                    <p className="text-zinc-400 text-[11px]">Prix d'exécution unitaire dans la devise du titre (ex: 415.50 $).</p>
                  </div>
                  <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs space-y-1">
                    <span className="font-mono font-bold text-emerald-400">Montant Total</span>
                    <p className="text-zinc-400 text-[11px]">Montant total exécuté net.</p>
                  </div>
                  <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs space-y-1">
                    <span className="font-mono font-bold text-yellow-400">Devise</span>
                    <p className="text-zinc-400 text-[11px]"><code className="text-zinc-200">USD</code> pour les actions US, <code className="text-zinc-200">EUR</code> pour les ETFs européens.</p>
                  </div>
                  <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs space-y-1">
                    <span className="font-mono font-bold text-blue-400">Taux de change (FX)</span>
                    <p className="text-zinc-400 text-[11px]">Taux EUR/USD au jour de la transaction (ex: 1.0850) pour convertir le PRU en euros.</p>
                  </div>
                </div>
              </div>

              {/* Étape 3 */}
              <div className="p-5 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <span className="flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold">3</span>
                  Traitement automatique des Dividendes Revolut
                </h3>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Dès qu'une ligne contient le type <strong className="text-white">DIVIDEND</strong> (ou <strong className="text-white">DIVIDENDE</strong>), FinDash l'isole automatiquement des calculs de capital restant. Il ajoute le montant aux dividendes perçus de l'action, l'intègre dans le calendrier mensuel de la page <em>Dividendes</em> et convertit le montant en euros au taux en vigueur.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'raw' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Fichier source : <code className="text-emerald-400 font-mono">public/GUIDE_SOURCES_GOOGLE_SHEETS.txt</code> (Encodage UTF-8)</span>
                <span className="text-[11px]">Documentation complète des 16 flux</span>
              </div>
              <pre className="p-4 rounded-xl bg-zinc-900 border border-zinc-800 font-mono text-[11px] text-zinc-200 leading-relaxed overflow-x-auto select-all whitespace-pre-wrap">
                {GUIDE_RAW_TEXT}
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-t border-zinc-800 bg-zinc-900/60 text-xs text-zinc-400">
          <div className="flex items-center gap-2">
            <span>FinDash v{APP_VERSION} · Synchronisation Google Sheets API v4 &amp; IA 24/7 (16 flux)</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/AUDIT_GOOGLE_SHEETS_FINDASH.pdf"
              download="AUDIT_GOOGLE_SHEETS_FINDASH.pdf"
              className="flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Audit (.pdf)</span>
            </a>
            <a
              href="/AUDIT_GOOGLE_SHEETS_FINDASH.md"
              download="AUDIT_GOOGLE_SHEETS_FINDASH.md"
              className="flex items-center gap-1.5 text-zinc-300 hover:text-white font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Audit (.md)</span>
            </a>
            <a
              href="/GUIDE_SOURCES_GOOGLE_SHEETS.txt"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-zinc-400 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <span>Ouvrir le .txt</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              onClick={onClose}
              className="px-4 py-1.5 font-medium text-white bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Fermer
            </button>
          </div>
        </div>
      </div>
    </NativeDialog>
  );
};
