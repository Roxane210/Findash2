import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { apiFetch, fetchSheetData, parseNumericString, parseFinancialDate } from '../services/googleSheets';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { computeNetFiscalMetrics } from '../services/financeAnalytics';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
import {
  Loader2,
  Calendar,
  TrendingUp,
  Clock,
  Sparkles,
  Building2,
  Wallet,
  CheckCircle2,
  AlertCircle,
  Percent,
  Search,
  Download,
  Filter,
  Layers,
  ArrowUpRight,
  RefreshCw,
  Plus,
} from 'lucide-react';

interface CrowdfundingLedgerSummaryPayload {
  success: boolean;
  dataSourceMode: 'sheets' | 'local_master';
  ledger: {
    accounts: Array<{ id: string }>;
    crowdfundingProjects: Array<{
      id: string;
      accountId: string;
      name: string;
      platform: string;
      initialAmount: number;
      startDate: string;
      annualRate: number;
      endDate: string;
      realizedInterest: number;
      expectedInterest: number;
      remainingCapital: number;
      status: 'ACTIVE' | 'REPAID';
    }>;
  };
}

interface CrowdfundingProject {
  id: string;
  nom: string;
  compte: string;
  investissementInitial: number;
  dateDebut: string;
  dateDebutParsed: Date | null;
  pourcentageAnnuel: number;
  dateFin: string;
  dateFinParsed: Date | null;
  interetsRealises: number;
  interetsPrevus: number;
  valeurEncoreInvestie: number;
  statut: string;
  isCompleted: boolean;
  isOverdue: boolean;
  daysOverdue: number;
}

function parseFrenchDate(dateStr: any): Date | null {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  if (!s) return null;
  const parsed = parseFinancialDate(s);
  if (!parsed || isNaN(parsed.timestamp) || parsed.year < 2015 || parsed.year > 2040) return null;
  return new Date(parsed.timestamp);
}

function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean }): string {
  return formatEURGlobal(val, options);
}

const ACCOUNT_COLORS: Record<string, string> = {
  Crowd: '#f59e0b',
  'PEA PME': '#10b981',
  Autre: '#6366f1',
};

export default function Crowdfunding() {
  const navigate = useNavigate();
  const { isPrivate, taxMode } = usePrivacy();
  const { syncVersion } = usePortfolioTotals();
  const [rawData, setRawData] = useState<any[]>([]);
  const [localProjects, setLocalProjects] = useState<CrowdfundingProject[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & search
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'overdue' | 'on_track'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<'dateFin' | 'initial' | 'rate' | 'realized'>('dateFin');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const localPayload = await apiFetch('/api/ledger/summary')
        .then(async (res) =>
          res.ok ? ((await res.json()) as CrowdfundingLedgerSummaryPayload) : null
        )
        .catch(() => null);

      if (
        localPayload &&
        localPayload.success &&
        (localPayload.dataSourceMode === 'local_master' ||
          localPayload.ledger.accounts.length > 0)
      ) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const mapped: CrowdfundingProject[] = localPayload.ledger.crowdfundingProjects.map((p) => {
          const dateDebutParsed = parseFrenchDate(p.startDate);
          const dateFinParsed = parseFrenchDate(p.endDate);
          const isCompleted = p.status === 'REPAID' || p.remainingCapital <= 0.005;
          const valeurEncoreInvestie = isCompleted ? 0 : Math.max(0, p.remainingCapital);
          const isDatePassed = dateFinParsed ? dateFinParsed.getTime() < today.getTime() : false;
          const isOverdue = !isCompleted && isDatePassed && valeurEncoreInvestie > 0;
          const daysOverdue =
            isOverdue && dateFinParsed
              ? Math.max(
                  1,
                  Math.floor((today.getTime() - dateFinParsed.getTime()) / (1000 * 60 * 60 * 24))
                )
              : 0;

          return {
            id: p.id,
            nom: p.name,
            compte: p.platform || 'Crowd',
            investissementInitial: p.initialAmount,
            dateDebut: p.startDate,
            dateDebutParsed,
            pourcentageAnnuel: p.annualRate,
            dateFin: p.endDate,
            dateFinParsed,
            interetsRealises: p.realizedInterest,
            interetsPrevus: p.expectedInterest,
            valeurEncoreInvestie,
            statut: isCompleted ? 'REPAID' : 'ACTIVE',
            isCompleted,
            isOverdue,
            daysOverdue,
          };
        });

        setLocalProjects(mapped);
        setRawData([]);
        return;
      }

      setLocalProjects(null);
      const sheetData = await fetchSheetData('Crowdfunding');
      setRawData(sheetData);
    } catch (err: any) {
      setError(err.message || 'Erreur lors du chargement des données de crowdfunding');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [syncVersion]);

  useEffect(() => {
    const onLedgerUpdated = () => {
      void loadData();
    };
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    return () => window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
  }, []);

  // Parse and normalize project items
  const projects: CrowdfundingProject[] = useMemo(() => {
    if (localProjects !== null) return localProjects;
    if (!rawData || rawData.length === 0) return [];

    return rawData
      .map((row, index) => {
        const nom = String(
          row['Nom opération crowdfunding immobilier'] ||
            row['Nom'] ||
            row['Projet'] ||
            row['Opération'] ||
            ''
        ).trim();

        if (!nom || nom.toLowerCase().includes('chargement') || nom.toLowerCase().includes('total')) {
          return null;
        }

        const compte = String(row['Compte'] || 'Crowd').trim();

        let initial = row['Investissement initial'] ?? row['Investissement'] ?? row['Montant'] ?? 0;
        if (typeof initial !== 'number') initial = parseNumericString(initial) || 0;

        const dateDebut = String(row['Date de début'] || row['Date début'] || '').trim();
        const dateDebutParsed = parseFrenchDate(dateDebut);

        let rate = row['Pourcentage annuel'] ?? row['Taux'] ?? row['Taux annuel'] ?? 0;
        if (typeof rate !== 'number') {
          rate = parseNumericString(rate) || 0;
        }

        const dateFin = String(row['DAte de fin'] || row['Date de fin'] || row['Date fin'] || '').trim();
        const dateFinParsed = parseFrenchDate(dateFin);

        let realGains =
          row['Intérets réalisés'] ??
          row['Intérêts réalisés'] ??
          row['Plus value réalisé'] ??
          row['Gains réels'] ??
          row['Intérêts perçus'] ??
          0;
        if (typeof realGains !== 'number') realGains = parseNumericString(realGains) || 0;

        let expectedGains =
          row['Intérêt prévus'] ??
          row['Intérêts prévus'] ??
          row['PLUS VALUE Prévu'] ??
          row['Gains estimés'] ??
          0;
        if (typeof expectedGains !== 'number') expectedGains = parseNumericString(expectedGains) || 0;

        const rawRemaining = row['Valeur encore investie'] ?? row['Encours'] ?? row['En cours'];
        const hasRemainingCol =
          rawRemaining !== undefined && rawRemaining !== null && String(rawRemaining).trim() !== '';
        let remaining = hasRemainingCol
          ? typeof rawRemaining === 'number'
            ? rawRemaining
            : parseNumericString(rawRemaining) || 0
          : initial;

        const statut = String(row['Statut'] || row['État'] || row['Etat'] || '').trim();
        const lowerStatut = statut.toLowerCase();
        const isStatutCompleted =
          lowerStatut.includes('rembours') ||
          lowerStatut.includes('termin') ||
          lowerStatut.includes('clos') ||
          lowerStatut.includes('soldé') ||
          lowerStatut.includes('solde') ||
          lowerStatut.includes('finalis');

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const isDatePassed = dateFinParsed ? dateFinParsed.getTime() < today.getTime() : false;
        const isCompleted = isStatutCompleted || (hasRemainingCol && remaining <= 0);
        const valeurEncoreInvestie = isCompleted ? 0 : remaining > 0 ? remaining : initial;
        const isOverdue = !isCompleted && isDatePassed && valeurEncoreInvestie > 0;
        const daysOverdue =
          isOverdue && dateFinParsed
            ? Math.max(1, Math.floor((today.getTime() - dateFinParsed.getTime()) / (1000 * 60 * 60 * 24)))
            : 0;

        return {
          id: `crowd-${index}-${nom}`,
          nom,
          compte,
          investissementInitial: initial,
          dateDebut,
          dateDebutParsed,
          pourcentageAnnuel: rate,
          dateFin,
          dateFinParsed,
          interetsRealises: realGains,
          interetsPrevus: expectedGains,
          valeurEncoreInvestie,
          statut,
          isCompleted,
          isOverdue,
          daysOverdue,
        };
      })
      .filter((p): p is CrowdfundingProject => p !== null && p.investissementInitial > 0);
  }, [localProjects, rawData]);

  const completedProjects = useMemo(
    () => projects.filter((p) => p.isCompleted),
    [projects]
  );

  // Aggregate KPI metrics
  const metrics = useMemo(() => {
    const activeProjects = projects.filter((p) => !p.isCompleted);
    const completedProjects = projects.filter((p) => p.isCompleted);
    const overdueProjects = activeProjects.filter((p) => p.isOverdue);

    const totalInvested = activeProjects.reduce(
      (sum, p) => sum + (p.valeurEncoreInvestie > 0 ? p.valeurEncoreInvestie : p.investissementInitial),
      0
    );

    const overdueCapital = overdueProjects.reduce(
      (sum, p) => sum + (p.valeurEncoreInvestie > 0 ? p.valeurEncoreInvestie : p.investissementInitial),
      0
    );

    const totalRealizedInterest = projects.reduce((sum, p) => sum + p.interetsRealises, 0);
    const totalExpectedInterest = activeProjects.reduce((sum, p) => sum + p.interetsPrevus, 0);
    const netFiscalExpected = computeNetFiscalMetrics(
      totalInvested + totalExpectedInterest,
      totalExpectedInterest,
      'CTO_PFU'
    );

    const weightedRate =
      totalInvested > 0
        ? activeProjects.reduce(
            (sum, p) =>
              sum +
              p.pourcentageAnnuel *
                (p.valeurEncoreInvestie > 0 ? p.valeurEncoreInvestie : p.investissementInitial),
            0
          ) / totalInvested
        : 0;

    return {
      totalInvested,
      totalActiveInvested: totalInvested,
      activeCount: activeProjects.length,
      completedCount: completedProjects.length,
      overdueCount: overdueProjects.length,
      overdueCapital,
      totalProjectsCount: projects.length,
      totalRealizedInterest,
      totalExpectedInterest,
      netExpectedInterest: netFiscalExpected.latentGainNet,
      estimatedPfuTax: netFiscalExpected.estimatedTax,
      weightedRate,
    };
  }, [projects]);

  // Yearly chart data: Les opérations échues sont prises en compte pour les intérêts réalisés passés
  const yearlyChartData = useMemo(() => {
    const map: Record<number, { year: number; realized: number; expected: number; count: number }> = {};

    projects.forEach((p) => {
      const year = p.dateFinParsed ? p.dateFinParsed.getFullYear() : null;
      if (!year || isNaN(year) || year < 2015 || year > 2035) return;

      if (!map[year]) {
        map[year] = { year, realized: 0, expected: 0, count: 0 };
      }
      map[year].realized += p.interetsRealises;
      if (!p.isCompleted) {
        map[year].expected += p.interetsPrevus;
      }
      map[year].count += 1;
    });

    return Object.values(map).sort((a, b) => a.year - b.year);
  }, [projects]);

  // Account breakdown data (uniquement sur le capital encore investi actif)
  const accountBreakdown = useMemo(() => {
    const map: Record<string, { name: string; value: number; count: number }> = {};
    const activeProjects = projects.filter((p) => !p.isCompleted);

    activeProjects.forEach((p) => {
      const acc = p.compte || 'Autre';
      if (!map[acc]) {
        map[acc] = { name: acc, value: 0, count: 0 };
      }
      const val = p.valeurEncoreInvestie > 0 ? p.valeurEncoreInvestie : p.investissementInitial;
      map[acc].value += val;
      map[acc].count += 1;
    });

    return Object.values(map);
  }, [projects]);

  // Distinct accounts for filter (uniquement comptes des projets actifs)
  const distinctAccounts = useMemo(() => {
    const accs = new Set<string>();
    projects.filter((p) => !p.isCompleted).forEach((p) => accs.add(p.compte));
    return Array.from(accs).filter(Boolean);
  }, [projects]);

  // Filtered and sorted projects: Seules les opérations actives sont affichées (les finalisées disparaissent du tableau)
  const filteredProjects = useMemo(() => {
    const activeProjects = projects.filter((p) => !p.isCompleted);

    return activeProjects
      .filter((p) => {
        if (accountFilter !== 'all' && p.compte !== accountFilter) return false;
        if (statusFilter === 'overdue' && !p.isOverdue) return false;
        if (statusFilter === 'on_track' && p.isOverdue) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchNom = p.nom.toLowerCase().includes(q);
          const matchCompte = p.compte.toLowerCase().includes(q);
          if (!matchNom && !matchCompte) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let valA = 0;
        let valB = 0;
        if (sortField === 'dateFin') {
          valA = a.dateFinParsed?.getTime() || 0;
          valB = b.dateFinParsed?.getTime() || 0;
        } else if (sortField === 'initial') {
          valA = a.valeurEncoreInvestie > 0 ? a.valeurEncoreInvestie : a.investissementInitial;
          valB = b.valeurEncoreInvestie > 0 ? b.valeurEncoreInvestie : b.investissementInitial;
        } else if (sortField === 'rate') {
          valA = a.pourcentageAnnuel;
          valB = b.pourcentageAnnuel;
        } else if (sortField === 'realized') {
          valA = a.interetsRealises;
          valB = b.interetsRealises;
        }
        return sortOrder === 'desc' ? valB - valA : valA - valB;
      });
  }, [projects, accountFilter, statusFilter, searchQuery, sortField, sortOrder]);

  const handleExportCSV = () => {
    if (filteredProjects.length === 0) return;
    const headers = [
      'Projet',
      'Compte',
      'Montant Actif Investi (€)',
      'Date Début',
      'Taux Annuel (%)',
      'Date Fin (Échéance)',
      'Intérêts Réalisés (€)',
      'Intérêts Prévus (€)',
      'Statut',
    ];
    const rows = filteredProjects.map((p) => [
      `"${p.nom.replace(/"/g, '""')}"`,
      `"${p.compte}"`,
      (p.valeurEncoreInvestie > 0 ? p.valeurEncoreInvestie : p.investissementInitial).toFixed(2),
      p.dateDebut,
      p.pourcentageAnnuel.toFixed(2),
      p.dateFin,
      p.interetsRealises.toFixed(2),
      p.interetsPrevus.toFixed(2),
      p.isOverdue ? `En retard (J+${p.daysOverdue})` : 'En cours',
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `crowdfunding_actifs_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading && rawData.length === 0 && localProjects === null) {
    return <DashboardPageSkeleton rows={6} />;
  }

  if (error) {
    return (
      <div className="p-6 text-red-400 bg-red-950/20 rounded-xl border border-red-900/50 space-y-3">
        <div className="flex items-center gap-2 font-semibold">
          <AlertCircle className="w-5 h-5 text-red-400" />
          <span>Erreur de chargement</span>
        </div>
        <p className="text-sm">{error}</p>
        <button
          onClick={loadData}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-red-900/40 hover:bg-red-900/60 text-white cursor-pointer"
        >
          Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-16">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Building2 className="w-6 h-6 text-amber-400" />
            Crowdfunding Immobilier
          </h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            Suivi des opérations actives ({metrics.activeCount} projets), rendement moyen ({metrics.weightedRate.toFixed(2)}%) et gains réalisés
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/portal?tab=CROWDFUNDING')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Gérer dans le Portail</span>
          </button>
          <button
            onClick={loadData}
            title="Actualiser les données"
            className="p-2 text-zinc-400 hover:text-white rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => navigate('/echeancier')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Calendar className="w-3.5 h-3.5 text-amber-400" />
            <span>Échéancier & Retards</span>
          </button>
          <button
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => navigate('/ai-analysis')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Audit IA Crowdfunding</span>
          </button>
        </div>
      </div>

      {/* Overdue Radar Banner */}
      {metrics.overdueCount > 0 && (
        <div className="p-4 rounded-xl bg-red-950/25 border border-red-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-red-200">
                Radar des Retards : {metrics.overdueCount} projet{metrics.overdueCount > 1 ? 's' : ''} à échéance dépassée non remboursé{metrics.overdueCount > 1 ? 's' : ''}
              </div>
              <p className="text-xs text-zinc-300 mt-0.5">
                Capital immobilisé en dépassement : <strong className="font-mono text-red-300">{formatEUR(metrics.overdueCapital)}</strong>. Ces projets restent comptabilisés dans l'encours actif tant que leur remboursement n'est pas enregistré.
              </p>
            </div>
          </div>
          <button
            onClick={() => setStatusFilter(statusFilter === 'overdue' ? 'all' : 'overdue')}
            className="px-3.5 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/30 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {statusFilter === 'overdue' ? 'Afficher tous les projets' : 'Filtrer les retards'}
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Investi (Actif) */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Total Investi (Actif)</span>
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                <Building2 className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-white tracking-tight">
              {formatEUR(metrics.totalInvested)}
            </div>
            <div className="text-xs text-zinc-400 mt-2 flex items-center gap-2">
              <span className="text-amber-400 font-medium">{metrics.activeCount} actifs</span>
              {metrics.overdueCount > 0 && (
                <>
                  <span>·</span>
                  <span className="text-red-400 font-medium">{metrics.overdueCount} en retard</span>
                </>
              )}
              <span>·</span>
              <span className="text-zinc-500">{metrics.completedCount} remboursés</span>
            </div>
          </CardContent>
        </Card>

        {/* Intérêts Réalisés */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Intérêts Réalisés (Encaissés)</span>
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 tracking-tight">
              {formatEUR(metrics.totalRealizedInterest, { showSign: true })}
            </div>
            <div className="text-xs text-zinc-400 mt-2">
              Gains encaissés (dont opérations remboursées)
            </div>
          </CardContent>
        </Card>

        {/* Intérêts Prévus */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">
                {taxMode === 'net' ? 'Intérêts Prévus (Nets PFU 30%)' : 'Intérêts Prévus Restants'}
              </span>
              <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-blue-400 tracking-tight">
              {formatEUR(
                taxMode === 'net' ? metrics.netExpectedInterest : metrics.totalExpectedInterest,
                { showSign: true }
              )}
            </div>
            <div className="text-xs text-zinc-400 mt-2">
              {taxMode === 'net'
                ? `PFU 30% déduit : -${formatEUR(metrics.estimatedPfuTax)}`
                : 'Gains contractuels bruts sur encours actif'}
            </div>
          </CardContent>
        </Card>

        {/* Taux Moyen Pondéré */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Taux Moyen Pondéré</span>
              <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                <Percent className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-purple-400 tracking-tight">
              {metrics.weightedRate.toFixed(2)} % / an
            </div>
            <div className="text-xs text-zinc-400 mt-2">
              {taxMode === 'net'
                ? `Soit ~${(metrics.weightedRate * 0.7).toFixed(2)}% net PFU / an`
                : 'Calculé sur les positions en cours'}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Gain Chart by Year */}
        <Card className="lg:col-span-2 bg-zinc-900/60 border-zinc-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-amber-400" />
              Intérêts par Année d'Échéance (€)
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Comparatif des gains réalisés encaissés vs prévus
            </CardDescription>
          </CardHeader>
          <CardContent>
            {yearlyChartData.length > 0 ? (
              <div className="h-[280px] w-full min-w-0">
                <ChartContainer>
                  <BarChart data={yearlyChartData} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                    <XAxis dataKey="year" stroke="#71717a" tick={{ fill: '#a1a1aa', fontSize: 12 }} />
                    <YAxis
                      stroke="#71717a"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#18181b',
                        borderColor: '#27272a',
                        borderRadius: '8px',
                        color: '#f4f4f5',
                        fontSize: '12px',
                      }}
                      formatter={(val: any) => [formatEUR(Number(val)), '']}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
                    <Bar name="Intérêts Réalisés" dataKey="realized" fill="#10b981" radius={[4, 4, 0, 0]} />
                    <Bar name="Intérêts Prévus" dataKey="expected" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartContainer>
              </div>
            ) : (
              <div className="h-[280px] flex items-center justify-center text-zinc-500 text-sm">
                Aucune donnée d'échéance disponible
              </div>
            )}
          </CardContent>
        </Card>

        {/* Account / Support Breakdown */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-purple-400" />
              Répartition par Compte / Support
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Volume investi par type d'enveloppe
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[200px] w-full min-w-0">
              <ChartContainer>
                <PieChart>
                  <Pie
                    data={accountBreakdown}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={75}
                    paddingAngle={4}
                  >
                    {accountBreakdown.map((entry, idx) => (
                      <Cell
                        key={`cell-${idx}`}
                        fill={ACCOUNT_COLORS[entry.name] || '#8b5cf6'}
                        stroke="#18181b"
                        strokeWidth={2}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderColor: '#27272a',
                      borderRadius: '8px',
                      color: '#f4f4f5',
                      fontSize: '12px',
                    }}
                    formatter={(val: any) => [formatEUR(Number(val)), 'Montant']}
                  />
                </PieChart>
              </ChartContainer>
            </div>
            <div className="space-y-2 mt-3 pt-3 border-t border-zinc-800 text-xs">
              {accountBreakdown.map((item) => {
                const share = metrics.totalInvested > 0 ? (item.value / metrics.totalInvested) * 100 : 0;
                return (
                  <div key={item.name} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: ACCOUNT_COLORS[item.name] || '#8b5cf6' }}
                      />
                      <span className="text-zinc-300">{item.name}</span>
                      <span className="text-zinc-500">({item.count} projets)</span>
                    </div>
                    <div className="font-medium text-white">
                      {formatEUR(item.value, { compact: true })} ({share.toFixed(0)}%)
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Projects Table & Filters */}
      <Card className="bg-zinc-900/60 border-zinc-800">
        <CardHeader className="pb-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <CardTitle className="text-base font-semibold text-white">
                Journal des Projets Crowdfunding ({filteredProjects.length})
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Opérations actives en cours ({metrics.activeCount} actives dont {metrics.overdueCount} en dépassement d'échéance · {metrics.completedCount} opérations remboursées)
              </CardDescription>
            </div>

            {/* Filter controls */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Segmented Status Filter */}
              <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-950 border border-zinc-800 text-xs">
                <button
                  onClick={() => setStatusFilter('all')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === 'all' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Tous ({metrics.activeCount})
                </button>
                <button
                  onClick={() => setStatusFilter('overdue')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === 'overdue'
                      ? 'bg-red-500/20 text-red-300 font-semibold'
                      : 'text-zinc-400 hover:text-red-300'
                  }`}
                >
                  En retard ({metrics.overdueCount})
                </button>
                <button
                  onClick={() => setStatusFilter('on_track')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === 'on_track'
                      ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                      : 'text-zinc-400 hover:text-emerald-300'
                  }`}
                >
                  À l'heure ({metrics.activeCount - metrics.overdueCount})
                </button>
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  placeholder="Rechercher un projet..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 pr-3 py-1.5 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-500/50 w-44"
                />
              </div>

              {/* Account filter */}
              {distinctAccounts.length > 1 && (
                <select
                  value={accountFilter}
                  onChange={(e) => setAccountFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-300 focus:outline-none focus:border-amber-500/50 cursor-pointer"
                >
                  <option value="all">Tous les comptes</option>
                  {distinctAccounts.map((acc) => (
                    <option key={acc} value={acc}>
                      {acc}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-950/60 border-y border-zinc-800 text-zinc-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Nom de l'Opération</th>
                  <th className="py-3 px-3 font-medium">Compte</th>
                  <th className="py-3 px-3 font-medium text-right cursor-pointer" onClick={() => {
                    setSortField('initial');
                    setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc');
                  }}>
                    Montant Actif {sortField === 'initial' && (sortOrder === 'desc' ? '↓' : '↑')}
                  </th>
                  <th className="py-3 px-3 font-medium text-center cursor-pointer" onClick={() => {
                    setSortField('rate');
                    setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc');
                  }}>
                    Taux {sortField === 'rate' && (sortOrder === 'desc' ? '↓' : '↑')}
                  </th>
                  <th className="py-3 px-3 font-medium">Début</th>
                  <th className="py-3 px-3 font-medium cursor-pointer" onClick={() => {
                    setSortField('dateFin');
                    setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc');
                  }}>
                    Échéance {sortField === 'dateFin' && (sortOrder === 'desc' ? '↓' : '↑')}
                  </th>
                  <th className="py-3 px-3 font-medium text-right cursor-pointer" onClick={() => {
                    setSortField('realized');
                    setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc');
                  }}>
                    Intérêts Réalisés {sortField === 'realized' && (sortOrder === 'desc' ? '↓' : '↑')}
                  </th>
                  <th className="py-3 px-3 font-medium text-right">Intérêts Prévus</th>
                  <th className="py-3 px-4 font-medium text-center">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {filteredProjects.map((p) => (
                  <tr key={p.id} className="hover:bg-zinc-800/30 transition-colors">
                    <td className="py-3 px-4 font-medium text-white">
                      <div className="max-w-[240px] truncate" title={p.nom}>
                        {p.nom}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-zinc-300 font-medium">
                      {p.compte}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-zinc-200">
                      {formatEUR(p.valeurEncoreInvestie > 0 ? p.valeurEncoreInvestie : p.investissementInitial)}
                    </td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums">
                      <span className="font-semibold text-amber-400">
                        {p.pourcentageAnnuel > 0 ? `${p.pourcentageAnnuel.toFixed(2)}%` : '-'}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-zinc-400">{p.dateDebut || '-'}</td>
                    <td className={`py-3 px-3 font-mono tabular-nums font-medium ${p.isOverdue ? 'text-red-400' : 'text-zinc-300'}`}>
                      {p.dateFin || '-'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {p.interetsRealises > 0 ? (
                        <span className="font-semibold text-emerald-400">
                          {formatEUR(p.interetsRealises, { showSign: true })}
                        </span>
                      ) : (
                        <span className="text-zinc-500">-</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {p.interetsPrevus > 0 ? (
                        <span className="text-blue-400 font-medium">
                          {formatEUR(taxMode === 'net' ? p.interetsPrevus * 0.7 : p.interetsPrevus, { showSign: true })}
                        </span>
                      ) : (
                        <span className="text-zinc-500">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      {p.isOverdue ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-400">
                          <AlertCircle className="w-3.5 h-3.5" />
                          Retard J+{p.daysOverdue}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                          <Clock className="w-3.5 h-3.5" />
                          En cours
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {completedProjects.length > 0 && (
        <Card className="bg-zinc-900/60 border-emerald-500/20 overflow-hidden">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Projets Remboursés ({completedProjects.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Projets clôturés au statut REPAID (encours restant = 0,00 € · intérêts réalisés conservés)
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-950/60 border-y border-zinc-800 text-zinc-400">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Projet</th>
                    <th className="py-2.5 px-3 font-medium">Plateforme / Compte</th>
                    <th className="py-2.5 px-3 font-medium text-right">Capital initial</th>
                    <th className="py-2.5 px-3 font-medium">Échéance</th>
                    <th className="py-2.5 px-3 font-medium text-right">Intérêts réalisés</th>
                    <th className="py-2.5 px-3 font-medium text-right">Encours restant</th>
                    <th className="py-2.5 px-4 font-medium text-center">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {completedProjects.map((p) => (
                    <tr key={p.id} className="hover:bg-zinc-800/30 transition-colors">
                      <td className="py-2.5 px-4 font-medium text-zinc-100">{p.nom}</td>
                      <td className="py-2.5 px-3 text-zinc-300">{p.compte}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-zinc-300">
                        {formatEUR(p.investissementInitial)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-400">
                        {p.dateFin || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-400">
                        {formatEUR(p.interetsRealises, { showSign: true })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-zinc-400">
                        {formatEUR(0)}
                      </td>
                      <td className="py-2.5 px-4 text-center whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          Remboursé (REPAID)
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
