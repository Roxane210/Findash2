import React, { useState, useEffect } from 'react';
import {
  fetchAllPortfolioData,
  requestPortfolioAnalysis,
  askGemini,
  requestStockRetirementAudit,
  AIAnalysisResult,
  AllPortfolioData,
} from '../services/geminiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import {
  Sparkles,
  RefreshCw,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Coins,
  Send,
  HelpCircle,
  Copy,
  Check,
  Building2,
  Bitcoin,
  LineChart,
  PieChart,
  ArrowRight,
  Zap,
  Briefcase,
  Layers,
  Globe,
  Landmark,
} from 'lucide-react';

export default function AIAnalysis() {
  const [portfolioData, setPortfolioData] = useState<AllPortfolioData | null>(null);
  const [analysis, setAnalysis] = useState<AIAnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    'overview' | 'pea' | 'cto' | 'peapme' | 'revolut' | 'crypto' | 'crowdfunding' | 'actions' | 'chat' | 'stock-retirement'
  >('overview');

  // Stock Retirement Audit State
  const [auditStockName, setAuditStockName] = useState('');
  const [auditTicker, setAuditTicker] = useState('');
  const [auditBudget, setAuditBudget] = useState<number | ''>('');
  const [auditContext, setAuditContext] = useState('');
  const [auditResult, setAuditResult] = useState<string | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  // Chat State
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string; time: string }>>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const runAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      setLoadingStep('1/3 : Récupération des données multi-comptes (Patrimoine, PEA, CTO, PEA PME, Revolut, Crypto, Crowdfunding)...');
      const data = await fetchAllPortfolioData();
      setPortfolioData(data);

      setLoadingStep('2/3 : Consolidation des métriques et positions détaillées...');
      await new Promise((r) => setTimeout(r, 400));

      setLoadingStep('3/3 : Audit approfondi par Google Gemini...');
      const result = await requestPortfolioAnalysis(data);
      setAnalysis(result);
    } catch (err: any) {
      console.error('Analysis error:', err);
      setError(err?.message || 'Une erreur est survenue lors de l\'analyse IA.');
    } finally {
      setLoading(false);
      setLoadingStep('');
    }
  };

  useEffect(() => {
    runAnalysis();
  }, []);

  const handleSendMessage = async (customPrompt?: string) => {
    const textToSend = customPrompt || chatInput;
    if (!textToSend.trim() || !portfolioData || chatLoading) return;

    const userMsg = {
      role: 'user' as const,
      text: textToSend,
      time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
    };

    setChatMessages((prev) => [...prev, userMsg]);
    if (!customPrompt) setChatInput('');
    setChatLoading(true);

    try {
      const history = chatMessages.map((m) => ({ role: m.role, text: m.text }));
      const response = await askGemini(portfolioData, textToSend, history);
      const assistantMsg = {
        role: 'assistant' as const,
        text: response,
        time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      };
      setChatMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      const errorMsg = {
        role: 'assistant' as const,
        text: `⚠️ Erreur : ${err?.message || 'Impossible d\'obtenir une réponse de Gemini.'}`,
        time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      };
      setChatMessages((prev) => [...prev, errorMsg]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleRunStockAudit = async (overrideStock?: string, overrideTicker?: string) => {
    const stock = overrideStock || auditStockName;
    const ticker = overrideTicker !== undefined ? overrideTicker : auditTicker;
    if (!stock.trim() || !portfolioData || auditLoading) return;

    if (overrideStock) setAuditStockName(overrideStock);
    if (overrideTicker !== undefined) setAuditTicker(overrideTicker);

    setAuditLoading(true);
    setAuditResult(null);

    try {
      const result = await requestStockRetirementAudit(portfolioData, {
        stockName: stock.trim(),
        tickerOrIsin: ticker.trim() || undefined,
        targetBudgetEur: typeof auditBudget === 'number' && auditBudget > 0 ? auditBudget : undefined,
        currentHoldingContext: auditContext.trim() || undefined,
      });
      setAuditResult(result);
    } catch (err: any) {
      setAuditResult(`⚠️ Erreur lors de l'audit retraite : ${err?.message || 'Échec de contact du moteur Gemini.'}`);
    } finally {
      setAuditLoading(false);
    }
  };

  const copyReportMarkdown = () => {
    if (!analysis) return;
    const reportText = `
# Rapport d'Audit Financier Gemini
**Score de Santé:** ${analysis.healthScore}/100 | **Profil:** ${analysis.riskProfile}

## Synthèse Exécutive
${analysis.executiveSummary}

## Points Forts
${analysis.keyStrengths.map((s) => `- ${s}`).join('\n')}

## Points de Vigilance & Risques
${analysis.keyRisks.map((r) => `- ${r}`).join('\n')}

## Répartition & Allocation
${analysis.assetAllocationAnalysis.diagnosis}
*Suggestions:* ${analysis.assetAllocationAnalysis.suggestions}

## Analyse PEA
- Dividendes: ${analysis.peaAnalysis.dividendCommentary}
- Recommandations: ${analysis.peaAnalysis.actionableAdvice}

${analysis.ctoAnalysis ? `## Analyse CTO\n- ${analysis.ctoAnalysis.summary}\n- Recommandations: ${analysis.ctoAnalysis.actionableAdvice}` : ''}

${analysis.peaPmeAnalysis ? `## Analyse PEA PME\n- ${analysis.peaPmeAnalysis.summary}\n- Recommandations: ${analysis.peaPmeAnalysis.actionableAdvice}` : ''}

${analysis.revolutAnalysis ? `## Analyse Revolut Actions\n- ${analysis.revolutAnalysis.summary}\n- Recommandations: ${analysis.revolutAnalysis.actionableAdvice}` : ''}

## Analyse Crypto
${analysis.cryptoAnalysis.exposureEvaluation} (${analysis.cryptoAnalysis.riskLevel})

## Analyse Crowdfunding
${analysis.crowdfundingAnalysis.liquidityCommentary}

## Plan d'Action Stratégique
${analysis.recommendations
  .map((rec) => `### [${rec.priority}] ${rec.title} (${rec.category})\n${rec.description}\n*Impact attendu:* ${rec.impact}`)
  .join('\n\n')}
    `.trim();

    navigator.clipboard.writeText(reportText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getPriorityColor = (priority: string) => {
    switch (priority.toLowerCase()) {
      case 'haute':
        return 'bg-rose-500/10 text-rose-400 border-rose-500/30';
      case 'moyenne':
        return 'bg-amber-500/10 text-amber-400 border-amber-500/30';
      default:
        return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30';
    }
  };

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-emerald-400 border-emerald-500/40 bg-emerald-500/5';
    if (score >= 60) return 'text-teal-400 border-teal-500/40 bg-teal-500/5';
    if (score >= 40) return 'text-amber-400 border-amber-500/40 bg-amber-500/5';
    return 'text-rose-400 border-rose-500/40 bg-rose-500/5';
  };

  return (
    <div className="space-y-8 pb-16">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-zinc-800/80 pb-6">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-zinc-100">
                Analyse IA du Portefeuille
              </h1>
              <p className="text-sm text-zinc-400 mt-0.5">
                Audit complet multi-comptes (PEA, CTO, PEA PME, Revolut, Crypto, Crowdfunding) propulsé par Gemini
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {analysis && (
            <button
              onClick={copyReportMarkdown}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800/80 transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Rapport copié' : 'Copier le rapport'}
            </button>
          )}

          <button
            onClick={runAnalysis}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Analyse en cours...' : 'Relancer l\'analyse IA'}
          </button>
        </div>
      </div>

      {/* Loading State */}
      {loading && (
        <Card className="border-emerald-500/20 bg-zinc-900/60 p-8 text-center">
          <div className="max-w-md mx-auto space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <Sparkles className="w-6 h-6 animate-pulse" />
            </div>
            <h3 className="text-lg font-semibold text-zinc-100">Analyse globale multi-comptes par Gemini</h3>
            <p className="text-sm text-zinc-400 font-mono bg-zinc-950/60 py-2 px-3 rounded-lg border border-zinc-800">
              {loadingStep || 'Traitement des métriques financières...'}
            </p>
            <div className="w-full bg-zinc-800 h-1.5 rounded-full overflow-hidden">
              <div className="bg-emerald-500 h-full w-2/3 animate-[pulse_1s_ease-in-out_infinite]" />
            </div>
          </div>
        </Card>
      )}

      {/* Error State */}
      {error && !loading && (
        <div className="p-6 rounded-xl bg-rose-950/30 border border-rose-900/50 text-rose-300 flex items-start gap-4">
          <AlertTriangle className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-2">
            <h3 className="font-semibold text-rose-200">Erreur lors de l'analyse</h3>
            <p className="text-sm text-rose-300/90">{error}</p>
            <button
              onClick={runAnalysis}
              className="mt-2 text-xs font-medium px-3 py-1.5 rounded-md bg-rose-900/40 hover:bg-rose-900/70 border border-rose-800/60 text-white inline-block transition-colors"
            >
              Réessayer l'analyse
            </button>
          </div>
        </div>
      )}

      {/* Analysis Result */}
      {analysis && !loading && (
        <div className="space-y-8">
          {/* Top Score Cards */}
          <div className="grid gap-4 md:grid-cols-3">
            {/* Score Card */}
            <Card className={`border ${getScoreColor(analysis.healthScore)} p-6 flex flex-col justify-between`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Score de Santé Financière</span>
                <Zap className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-4 flex items-baseline gap-3">
                <span className="text-4xl font-extrabold tracking-tight text-white">{analysis.healthScore}</span>
                <span className="text-sm text-zinc-500 font-medium">/ 100</span>
              </div>
              <div className="mt-3 text-xs text-zinc-400">
                {analysis.healthScore >= 75
                  ? 'Excellente structure et diversification équilibrée.'
                  : analysis.healthScore >= 55
                  ? 'Portefeuille robuste avec des axes d\'optimisation ciblés.'
                  : 'Points de vigilance à traiter rapidement.'}
              </div>
            </Card>

            {/* Risk Profile Card */}
            <Card className="border-zinc-800 bg-zinc-900/40 p-6 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Profil de Risque</span>
                <TrendingUp className="w-4 h-4 text-teal-400" />
              </div>
              <div className="mt-4">
                <span className="text-2xl font-bold text-zinc-100">{analysis.riskProfile}</span>
              </div>
              <div className="mt-3 text-xs text-zinc-400">
                Multi-véhicules (PEA, CTO, PEA PME, Revolut, Crypto, Crowdfunding)
              </div>
            </Card>

            {/* Quick Actions summary */}
            <Card className="border-zinc-800 bg-zinc-900/40 p-6 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Recommandations Clés</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-4">
                <span className="text-2xl font-bold text-zinc-100">
                  {analysis.recommendations.length} pistes
                </span>
              </div>
              <div className="mt-3 text-xs text-zinc-400 flex items-center gap-2">
                <span className="inline-block w-2 h-2 rounded-full bg-rose-500" />
                <span>
                  {analysis.recommendations.filter((r) => r.priority.toLowerCase() === 'haute').length} priorités hautes
                </span>
              </div>
            </Card>
          </div>

          {/* Executive Summary */}
          <Card className="border-zinc-800 bg-zinc-900/50">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold text-zinc-100 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                Synthèse Exécutive de l'Expert Gemini
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-line">
                {analysis.executiveSummary}
              </p>
            </CardContent>
          </Card>

          {/* Strengths & Risks Matrix */}
          <div className="grid gap-6 md:grid-cols-2">
            {/* Strengths */}
            <Card className="border-emerald-950/40 bg-zinc-900/40">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold text-emerald-400 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Points Forts du Portefeuille
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5">
                  {analysis.keyStrengths.map((strength, index) => (
                    <li key={index} className="flex items-start gap-2.5 text-xs md:text-sm text-zinc-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-2 shrink-0" />
                      <span>{strength}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            {/* Risks & Vigilance */}
            <Card className="border-amber-950/40 bg-zinc-900/40">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold text-amber-400 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  Points de Vigilance & Risques
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5">
                  {analysis.keyRisks.map((risk, index) => (
                    <li key={index} className="flex items-start gap-2.5 text-xs md:text-sm text-zinc-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mt-2 shrink-0" />
                      <span>{risk}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>

          {/* Detailed Audit Navigation Tabs */}
          <div className="space-y-6">
            <div className="flex items-center gap-1.5 overflow-x-auto border-b border-zinc-800 pb-2">
              <button
                onClick={() => setActiveTab('overview')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'overview'
                    ? 'bg-zinc-800 text-emerald-400 border border-zinc-700'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <PieChart className="w-3.5 h-3.5 inline mr-1.5" />
                Allocation Globale
              </button>
              <button
                onClick={() => setActiveTab('pea')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'pea'
                    ? 'bg-zinc-800 text-emerald-400 border border-zinc-700'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <LineChart className="w-3.5 h-3.5 inline mr-1.5" />
                PEA ({portfolioData?.pea?.length || 0})
              </button>
              <button
                onClick={() => setActiveTab('cto')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'cto'
                    ? 'bg-zinc-800 text-emerald-400 border border-zinc-700'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <Briefcase className="w-3.5 h-3.5 inline mr-1.5" />
                CTO ({portfolioData?.cto?.length || 0})
              </button>
              <button
                onClick={() => setActiveTab('peapme')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'peapme'
                    ? 'bg-zinc-800 text-emerald-400 border border-zinc-700'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5 inline mr-1.5" />
                PEA PME ({portfolioData?.peaPme?.length || 0})
              </button>
              <button
                onClick={() => setActiveTab('revolut')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'revolut'
                    ? 'bg-zinc-800 text-emerald-400 border border-zinc-700'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <Globe className="w-3.5 h-3.5 inline mr-1.5" />
                Revolut Actions ({portfolioData?.revolut?.length || 0})
              </button>
              <button
                onClick={() => setActiveTab('crypto')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'crypto'
                    ? 'bg-zinc-800 text-emerald-400 border border-zinc-700'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <Bitcoin className="w-3.5 h-3.5 inline mr-1.5" />
                Crypto ({portfolioData?.crypto?.length || 0})
              </button>
              <button
                onClick={() => setActiveTab('crowdfunding')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'crowdfunding'
                    ? 'bg-zinc-800 text-emerald-400 border border-zinc-700'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5 inline mr-1.5" />
                Crowdfunding
              </button>
              <button
                onClick={() => setActiveTab('actions')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'actions'
                    ? 'bg-zinc-800 text-emerald-400 border border-zinc-700'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <Zap className="w-3.5 h-3.5 inline mr-1.5" />
                Plan ({analysis.recommendations.length})
              </button>
              <button
                onClick={() => setActiveTab('stock-retirement')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'stock-retirement'
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 inline mr-1.5" />
                Audit Action & Rente Retraite
              </button>
              <button
                onClick={() => setActiveTab('chat')}
                className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  activeTab === 'chat'
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5 inline mr-1.5" />
                Poser une question à Gemini
              </button>
            </div>

            {/* TAB: Overview Allocation */}
            {activeTab === 'overview' && (
              <div className="grid gap-6 md:grid-cols-2">
                <Card className="border-zinc-800 bg-zinc-900/40">
                  <CardHeader>
                    <CardTitle className="text-sm font-semibold text-zinc-100">
                      Diagnostic de Répartition
                    </CardTitle>
                    <CardDescription>Évaluation de l'équilibre du patrimoine multi-comptes</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-sm text-zinc-300 leading-relaxed">
                      {analysis.assetAllocationAnalysis.diagnosis}
                    </p>
                    <div className="p-3.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-400">
                      <strong className="text-zinc-200 block mb-1">Cible d'Allocation Recommandée :</strong>
                      {analysis.assetAllocationAnalysis.targetAllocationText}
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-zinc-800 bg-zinc-900/40">
                  <CardHeader>
                    <CardTitle className="text-sm font-semibold text-zinc-100">
                      Conseils de Rééquilibrage
                    </CardTitle>
                    <CardDescription>Optimisation de l'exposition globale</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-sm text-zinc-300 leading-relaxed">
                      {analysis.assetAllocationAnalysis.suggestions}
                    </p>
                    <div className="p-3.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-400">
                      <strong className="text-zinc-200 block mb-1">Perspective à Moyen Terme :</strong>
                      {analysis.futureOutlook}
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* TAB: PEA */}
            {activeTab === 'pea' && (
              <div className="space-y-6">
                <div className="grid gap-6 md:grid-cols-2">
                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Top & Flop des Positions PEA
                      </CardTitle>
                      <CardDescription>Lignes motrices et lignes sous-performantes</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div>
                        <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider block mb-2">
                          Moteurs de Performance
                        </span>
                        <ul className="space-y-1.5">
                          {analysis.peaAnalysis.topPerformers.map((p, i) => (
                            <li key={i} className="text-xs text-zinc-300 flex items-center gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                              {p}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="pt-2 border-t border-zinc-800">
                        <span className="text-xs font-semibold text-rose-400 uppercase tracking-wider block mb-2">
                          Lignes à Surveiller / Alléger
                        </span>
                        <ul className="space-y-1.5">
                          {analysis.peaAnalysis.underperformers.map((p, i) => (
                            <li key={i} className="text-xs text-zinc-300 flex items-center gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                              {p}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Dividendes & Stratégie PEA
                      </CardTitle>
                      <CardDescription>Rendement passif et recommandations</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div>
                        <span className="text-xs font-semibold text-teal-400 uppercase tracking-wider block mb-1">
                          Flux de Dividendes
                        </span>
                        <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
                          {analysis.peaAnalysis.dividendCommentary}
                        </p>
                      </div>
                      <div className="pt-3 border-t border-zinc-800">
                        <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider block mb-1">
                          Plan d'Action PEA
                        </span>
                        <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
                          {analysis.peaAnalysis.actionableAdvice}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Detailed PEA Positions Table */}
                {portfolioData?.pea && portfolioData.pea.length > 0 && (
                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Positions Détaillées du PEA ({portfolioData.pea.length} lignes actives)
                      </CardTitle>
                      <CardDescription>Données en temps réel synchronisées</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left text-zinc-300">
                          <thead className="bg-zinc-950/60 text-zinc-400 uppercase tracking-wider text-[11px] border-b border-zinc-800">
                            <tr>
                              <th className="py-2.5 px-3">Entreprise</th>
                              <th className="py-2.5 px-3">Ticker</th>
                              <th className="py-2.5 px-3 text-right">Actions</th>
                              <th className="py-2.5 px-3 text-right">PRU</th>
                              <th className="py-2.5 px-3 text-right">Cours</th>
                              <th className="py-2.5 px-3 text-right">Valeur</th>
                              <th className="py-2.5 px-3 text-right">+/- Value Latente</th>
                              <th className="py-2.5 px-3 text-right">Dividendes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60">
                            {portfolioData.pea.map((row: any, i: number) => (
                              <tr key={i} className="hover:bg-zinc-800/30 transition-colors">
                                <td className="py-2 px-3 font-medium text-white">{row.nom}</td>
                                <td className="py-2 px-3 font-mono text-zinc-400">{row.ticker}</td>
                                <td className="py-2 px-3 text-right font-mono">{row.actions}</td>
                                <td className="py-2 px-3 text-right font-mono">{row.pru.toFixed(2)} €</td>
                                <td className="py-2 px-3 text-right font-mono">{row.cours.toFixed(2)} €</td>
                                <td className="py-2 px-3 text-right font-mono font-medium text-white">{row.valeur.toLocaleString('fr-FR')} €</td>
                                <td className={`py-2 px-3 text-right font-mono font-medium ${row.pvMv >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                  {row.pvMv >= 0 ? '+' : ''}{row.pvMv.toLocaleString('fr-FR')} € ({row.perfPct >= 0 ? '+' : ''}{row.perfPct.toFixed(1)}%)
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-teal-400">{row.dividendes > 0 ? `${row.dividendes.toFixed(2)} €` : '-'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            {/* TAB: CTO */}
            {activeTab === 'cto' && (
              <div className="space-y-6">
                <div className="grid gap-6 md:grid-cols-2">
                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Analyse du Compte-Titres Ordinaire (CTO)
                      </CardTitle>
                      <CardDescription>Exposition aux ETFs mondiaux et indiciels</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-sm text-zinc-300 leading-relaxed">
                        {analysis.ctoAnalysis?.summary || 'Compte axé sur la diversification via des ETFs indiciels internationaux et sectoriels.'}
                      </p>
                      {analysis.ctoAnalysis?.topPerformers && (
                        <div>
                          <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider block mb-1">
                            Lignes phares CTO
                          </span>
                          <ul className="space-y-1">
                            {analysis.ctoAnalysis.topPerformers.map((item, idx) => (
                              <li key={idx} className="text-xs text-zinc-300 flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Conseils Stratégiques CTO
                      </CardTitle>
                      <CardDescription>Optimisation fiscale et structure de portefeuille</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="p-3.5 rounded-lg bg-zinc-950 border border-zinc-800">
                        <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider block mb-1">
                          Recommandations de l'IA
                        </span>
                        <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
                          {analysis.ctoAnalysis?.actionableAdvice || 'Favoriser l\'accumulation long terme sur les ETFs broad-market et arbitrer les lignes redondantes.'}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* CTO Positions Table */}
                {portfolioData?.cto && portfolioData.cto.length > 0 && (
                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Positions Détaillées CTO ({portfolioData.cto.length} lignes)
                      </CardTitle>
                      <CardDescription>Positions enregistrées dans la feuille Travail_CTO_PEAPME</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left text-zinc-300">
                          <thead className="bg-zinc-950/60 text-zinc-400 uppercase tracking-wider text-[11px] border-b border-zinc-800">
                            <tr>
                              <th className="py-2.5 px-3">Titre / ETF</th>
                              <th className="py-2.5 px-3">Ticker</th>
                              <th className="py-2.5 px-3 text-right">Actions</th>
                              <th className="py-2.5 px-3 text-right">PRU</th>
                              <th className="py-2.5 px-3 text-right">Cours</th>
                              <th className="py-2.5 px-3 text-right">Valeur</th>
                              <th className="py-2.5 px-3 text-right">+/- Value Latente</th>
                              <th className="py-2.5 px-3 text-right">Dividendes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60">
                            {portfolioData.cto.map((row: any, i: number) => (
                              <tr key={i} className="hover:bg-zinc-800/30 transition-colors">
                                <td className="py-2 px-3 font-medium text-white">{row.nom}</td>
                                <td className="py-2 px-3 font-mono text-zinc-400">{row.ticker}</td>
                                <td className="py-2 px-3 text-right font-mono">{row.actions}</td>
                                <td className="py-2 px-3 text-right font-mono">{row.pru.toFixed(2)} €</td>
                                <td className="py-2 px-3 text-right font-mono">{row.cours.toFixed(2)} €</td>
                                <td className="py-2 px-3 text-right font-mono font-medium text-white">{row.valeur.toLocaleString('fr-FR')} €</td>
                                <td className={`py-2 px-3 text-right font-mono font-medium ${row.pvMv >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                  {row.pvMv >= 0 ? '+' : ''}{row.pvMv.toLocaleString('fr-FR')} € ({row.perfPct >= 0 ? '+' : ''}{row.perfPct.toFixed(1)}%)
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-teal-400">{row.dividendes > 0 ? `${row.dividendes.toFixed(2)} €` : '-'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            {/* TAB: PEA PME */}
            {activeTab === 'peapme' && (
              <div className="space-y-6">
                <div className="grid gap-6 md:grid-cols-2">
                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Audit du PEA PME
                      </CardTitle>
                      <CardDescription>Petites et moyennes capitalisations éligibles</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-sm text-zinc-300 leading-relaxed">
                        {analysis.peaPmeAnalysis?.summary || 'Poche investie sur les PME/ETI françaises pour bénéficier de l\'exonération fiscale sur les plus-values.'}
                      </p>
                      {analysis.peaPmeAnalysis?.topPositions && (
                        <div>
                          <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider block mb-1">
                            Lignes phares PEA PME
                          </span>
                          <ul className="space-y-1">
                            {analysis.peaPmeAnalysis.topPositions.map((item, idx) => (
                              <li key={idx} className="text-xs text-zinc-300 flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Conseils PEA PME
                      </CardTitle>
                      <CardDescription>Gestion du risque et de la volatilité</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="p-3.5 rounded-lg bg-zinc-950 border border-zinc-800">
                        <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider block mb-1">
                          Avis de l'analyste
                        </span>
                        <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
                          {analysis.peaPmeAnalysis?.actionableAdvice || 'Horizon de placement long terme recommandé pour absorber les fluctuations cycliques des small caps.'}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* PEA PME Positions Table */}
                {portfolioData?.peaPme && portfolioData.peaPme.length > 0 && (
                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Positions Détaillées PEA PME ({portfolioData.peaPme.length} lignes)
                      </CardTitle>
                      <CardDescription>Titres cotés du PEA PME</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left text-zinc-300">
                          <thead className="bg-zinc-950/60 text-zinc-400 uppercase tracking-wider text-[11px] border-b border-zinc-800">
                            <tr>
                              <th className="py-2.5 px-3">Entreprise</th>
                              <th className="py-2.5 px-3">Ticker</th>
                              <th className="py-2.5 px-3 text-right">Actions</th>
                              <th className="py-2.5 px-3 text-right">PRU</th>
                              <th className="py-2.5 px-3 text-right">Cours</th>
                              <th className="py-2.5 px-3 text-right">Valeur</th>
                              <th className="py-2.5 px-3 text-right">+/- Value Latente</th>
                              <th className="py-2.5 px-3 text-right">Dividendes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60">
                            {portfolioData.peaPme.map((row: any, i: number) => (
                              <tr key={i} className="hover:bg-zinc-800/30 transition-colors">
                                <td className="py-2 px-3 font-medium text-white">{row.nom}</td>
                                <td className="py-2 px-3 font-mono text-zinc-400">{row.ticker}</td>
                                <td className="py-2 px-3 text-right font-mono">{row.actions}</td>
                                <td className="py-2 px-3 text-right font-mono">{row.pru.toFixed(2)} €</td>
                                <td className="py-2 px-3 text-right font-mono">{row.cours.toFixed(2)} €</td>
                                <td className="py-2 px-3 text-right font-mono font-medium text-white">{row.valeur.toLocaleString('fr-FR')} €</td>
                                <td className={`py-2 px-3 text-right font-mono font-medium ${row.pvMv >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                  {row.pvMv >= 0 ? '+' : ''}{row.pvMv.toLocaleString('fr-FR')} € ({row.perfPct >= 0 ? '+' : ''}{row.perfPct.toFixed(1)}%)
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-teal-400">{row.dividendes > 0 ? `${row.dividendes.toFixed(2)} €` : '-'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            {/* TAB: Revolut */}
            {activeTab === 'revolut' && (
              <div className="space-y-6">
                <div className="grid gap-6 md:grid-cols-2">
                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Analyse Portefeuille Revolut Actions & ETFs
                      </CardTitle>
                      <CardDescription>Actions internationales, Tech US et devises</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-sm text-zinc-300 leading-relaxed">
                        {analysis.revolutAnalysis?.summary || 'Portefeuille tourné vers les leaders technologiques et industriels mondiaux.'}
                      </p>
                      {analysis.revolutAnalysis?.usExposureSummary && (
                        <div className="p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300">
                          <strong className="text-zinc-200 block mb-1">Exposition US :</strong>
                          {analysis.revolutAnalysis.usExposureSummary}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Conseils & Impact Devises
                      </CardTitle>
                      <CardDescription>Évolution EUR/USD et gestion du risque</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="p-3.5 rounded-lg bg-zinc-950 border border-zinc-800">
                        <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider block mb-1">
                          Recommandations Revolut
                        </span>
                        <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
                          {analysis.revolutAnalysis?.actionableAdvice || 'Réinvestir les dividendes en USD pour faire travailler les intérêts composés sans frottement de change.'}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Revolut Positions Table */}
                {portfolioData?.revolut && portfolioData.revolut.length > 0 && (
                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Positions Détaillées Revolut ({portfolioData.revolut.length} lignes actives)
                      </CardTitle>
                      <CardDescription>Positions agrégées à partir de Revolut_action_data</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left text-zinc-300">
                          <thead className="bg-zinc-950/60 text-zinc-400 uppercase tracking-wider text-[11px] border-b border-zinc-800">
                            <tr>
                              <th className="py-2.5 px-3">Actif</th>
                              <th className="py-2.5 px-3">Ticker</th>
                              <th className="py-2.5 px-3">Secteur</th>
                              <th className="py-2.5 px-3 text-right">Actions</th>
                              <th className="py-2.5 px-3 text-right">PRU (€)</th>
                              <th className="py-2.5 px-3 text-right">Coût Achat (€)</th>
                              <th className="py-2.5 px-3 text-right">Dividendes</th>
                              <th className="py-2.5 px-3 text-right">Devise</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60">
                            {portfolioData.revolut.map((row: any, i: number) => (
                              <tr key={i} className="hover:bg-zinc-800/30 transition-colors">
                                <td className="py-2 px-3 font-medium text-white">{row.nom}</td>
                                <td className="py-2 px-3 font-mono text-zinc-400">{row.ticker}</td>
                                <td className="py-2 px-3 text-zinc-400">{row.secteur}</td>
                                <td className="py-2 px-3 text-right font-mono">{row.actions}</td>
                                <td className="py-2 px-3 text-right font-mono">{row.pruEur.toFixed(2)} €</td>
                                <td className="py-2 px-3 text-right font-mono font-medium text-white">{row.coutAchatEur.toLocaleString('fr-FR')} €</td>
                                <td className="py-2 px-3 text-right font-mono text-teal-400">{row.dividendesEur > 0 ? `${row.dividendesEur.toFixed(2)} €` : '-'}</td>
                                <td className="py-2 px-3 text-right font-mono text-zinc-400">{row.devise}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            {/* TAB: Crypto */}
            {activeTab === 'crypto' && (
              <Card className="border-zinc-800 bg-zinc-900/40">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Analyse du Portefeuille Crypto
                      </CardTitle>
                      <CardDescription>Évaluation de l'exposition et de la volatilité</CardDescription>
                    </div>
                    <span className="text-xs px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 font-medium">
                      Risque : {analysis.cryptoAnalysis.riskLevel}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                      Pondération & Diagnostic
                    </h4>
                    <p className="text-sm text-zinc-300 leading-relaxed">
                      {analysis.cryptoAnalysis.exposureEvaluation}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-zinc-950/80 border border-zinc-800">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-1.5">
                      Recommandations de Gestion Crypto
                    </h4>
                    <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
                      {analysis.cryptoAnalysis.recommendations}
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* TAB: Crowdfunding */}
            {activeTab === 'crowdfunding' && (
              <Card className="border-zinc-800 bg-zinc-900/40">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold text-zinc-100">
                    Audit du Crowdfunding Immobilier
                  </CardTitle>
                  <CardDescription>Gestion de la liquidité, des taux et des échéances</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                        Qualité du Rendement
                      </h4>
                      <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
                        {analysis.crowdfundingAnalysis.yieldQuality}
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">
                        Liquidité & Immobilisation
                      </h4>
                      <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
                        {analysis.crowdfundingAnalysis.liquidityCommentary}
                      </p>
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-900/40">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-1.5">
                      Gestion des Prochaines Échéances
                    </h4>
                    <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
                      {analysis.crowdfundingAnalysis.upcomingMaturitiesAdvice}
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* TAB: Actions */}
            {activeTab === 'actions' && (
              <div className="space-y-4">
                {analysis.recommendations.map((rec, idx) => (
                  <Card key={idx} className="border-zinc-800 bg-zinc-900/40 hover:border-zinc-700 transition-all">
                    <CardContent className="p-5">
                      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`text-xs px-2.5 py-0.5 rounded-full border font-semibold ${getPriorityColor(
                              rec.priority
                            )}`}
                          >
                            Priorité {rec.priority}
                          </span>
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
                            {rec.category}
                          </span>
                        </div>
                      </div>
                      <h3 className="text-base font-semibold text-zinc-100 mb-1.5">{rec.title}</h3>
                      <p className="text-sm text-zinc-300 leading-relaxed mb-3">{rec.description}</p>
                      <div className="flex items-center gap-2 text-xs text-emerald-400 bg-emerald-500/5 px-3 py-1.5 rounded-lg border border-emerald-500/10">
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          <strong>Impact attendu :</strong> {rec.impact}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {/* TAB: Stock Retirement Audit */}
            {activeTab === 'stock-retirement' && (
              <div className="space-y-6">
                <Card className="border-zinc-800 bg-zinc-900/40">
                  <CardHeader className="border-b border-zinc-800/80 pb-4">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                        <div>
                          <CardTitle className="text-base font-semibold text-zinc-100 flex items-center gap-2">
                            Audit Action, Profil Risque Modéré & Rente Retraite
                          </CardTitle>
                          <CardDescription>
                            Analysez une action d'entreprise : adéquation au profil de risque faible/modéré, pérennité des dividendes pour la retraite, et alternatives comparables de même secteur.
                          </CardDescription>
                        </div>
                      </div>
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300">
                        <Coins className="w-3.5 h-3.5 text-amber-400" />
                        <span>Objectif : <strong className="text-zinc-100">Dividendes & Rente Retraite</strong></span>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-6 space-y-6">
                    {/* Profil Context Banner */}
                    <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-800/30 flex items-start gap-3">
                      <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                      <div className="text-xs text-zinc-300 leading-relaxed">
                        <strong className="text-emerald-300">Cadre d'analyse spécifique retraite activé :</strong> L'intelligence artificielle Gemini évalue l'action sélectionnée avec un niveau d'exigence strict orienté <em>préservation du capital (bêta faible, solidité bilancielle)</em> et <em>rendement en dividende pérenne et sécurisé</em>, en tenant compte de vos comptes existants (PEA, CTO, Revolut).
                      </div>
                    </div>

                    {/* Preset shortcuts */}
                    <div>
                      <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 block mb-2">
                        Exemples d'actions à évaluer pour la retraite :
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {[
                          { name: 'Sanofi', ticker: 'SAN.PA', label: 'Sanofi (Santé - Dividende régulier)' },
                          { name: 'Air Liquide', ticker: 'AI.PA', label: 'Air Liquide (Industrie défensive & Aristocrate)' },
                          { name: 'Vinci', ticker: 'DG.PA', label: 'Vinci (Infrastructures / Concessions récurrentes)' },
                          { name: 'TotalEnergies', ticker: 'TTE.PA', label: 'TotalEnergies (Énergie - Rendement élevé)' },
                          { name: 'Realty Income', ticker: 'O', label: 'Realty Income (Immobilier US - Dividendes mensuels)' },
                          { name: 'LVMH', ticker: 'MC.PA', label: 'LVMH (Luxe mondial - Croissance vs Dividende)' },
                          { name: 'Kering', ticker: 'KER.PA', label: 'Kering (Luxe cyclique - Audit du risque dividende)' },
                        ].map((preset, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              setAuditStockName(preset.name);
                              setAuditTicker(preset.ticker);
                              handleRunStockAudit(preset.name, preset.ticker);
                            }}
                            disabled={auditLoading}
                            className="text-xs px-3 py-1.5 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer text-left"
                          >
                            📈 {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Audit Form */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleRunStockAudit();
                      }}
                      className="space-y-4 pt-2 border-t border-zinc-800/60"
                    >
                      <div className="grid gap-4 md:grid-cols-2">
                        <div>
                          <label className="text-xs font-medium text-zinc-300 block mb-1.5">
                            Nom de l'entreprise / Action <span className="text-rose-400">*</span>
                          </label>
                          <input
                            type="text"
                            value={auditStockName}
                            onChange={(e) => setAuditStockName(e.target.value)}
                            placeholder="ex: Sanofi, Air Liquide, Danone, Schneider, Realty Income..."
                            required
                            disabled={auditLoading}
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
                          />
                        </div>

                        <div>
                          <label className="text-xs font-medium text-zinc-300 block mb-1.5">
                            Ticker ou ISIN <span className="text-zinc-500">(optionnel)</span>
                          </label>
                          <input
                            type="text"
                            value={auditTicker}
                            onChange={(e) => setAuditTicker(e.target.value)}
                            placeholder="ex: SAN.PA, AI.PA, MC, O, FR0000120271..."
                            disabled={auditLoading}
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
                          />
                        </div>
                      </div>

                      <div className="grid gap-4 md:grid-cols-2">
                        <div>
                          <label className="text-xs font-medium text-zinc-300 block mb-1.5">
                            Montant d'investissement projeté <span className="text-zinc-500">(optionnel)</span>
                          </label>
                          <input
                            type="number"
                            value={auditBudget}
                            onChange={(e) => setAuditBudget(e.target.value === '' ? '' : Number(e.target.value))}
                            placeholder="ex: 2 500 €"
                            disabled={auditLoading}
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
                          />
                        </div>

                        <div>
                          <label className="text-xs font-medium text-zinc-300 block mb-1.5">
                            Précision ou question spécifique <span className="text-zinc-500">(optionnel)</span>
                          </label>
                          <input
                            type="text"
                            value={auditContext}
                            onChange={(e) => setAuditContext(e.target.value)}
                            placeholder="ex: À loger en PEA, comparaison avec mes valeurs énergétiques actuelles..."
                            disabled={auditLoading}
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
                          />
                        </div>
                      </div>

                      <div className="pt-2 flex justify-end">
                        <button
                          type="submit"
                          disabled={!auditStockName.trim() || auditLoading}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm"
                        >
                          <ShieldCheck className={`w-4 h-4 ${auditLoading ? 'animate-spin' : ''}`} />
                          {auditLoading ? 'Audit retraite & simulation de rente en cours...' : 'Auditer l\'Action pour ma Retraite (Gemini)'}
                        </button>
                      </div>
                    </form>

                    {/* Results container */}
                    {auditResult && (
                      <div className="mt-6 pt-6 border-t border-zinc-800">
                        <div className="p-5 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-zinc-800 pb-3 gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5" />
                              Rapport d'Évaluation Retraite & Dividendes Gemini
                            </span>
                            <span className="text-xs text-zinc-500">
                              Adéquation mesurée par rapport à votre patrimoine ({portfolioData?.pea?.length || 0} PEA, {portfolioData?.cto?.length || 0} CTO, {portfolioData?.revolut?.length || 0} Revolut)
                            </span>
                          </div>
                          <div className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line prose prose-invert max-w-none">
                            {auditResult}
                          </div>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}

            {/* TAB: Chat */}
            {activeTab === 'chat' && (
              <Card className="border-zinc-800 bg-zinc-900/40 flex flex-col min-h-[500px]">
                <CardHeader className="border-b border-zinc-800 pb-3">
                  <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                    Assistant IA Dédié à votre Portefeuille
                  </CardTitle>
                  <CardDescription>
                    Posez n'importe quelle question sur vos données d'investissement réelles (PEA, CTO, PEA PME, Revolut, Crypto, Crowdfunding)
                  </CardDescription>
                </CardHeader>

                <CardContent className="flex-1 flex flex-col justify-between p-4 space-y-4">
                  {/* Suggestions pills */}
                  {chatMessages.length === 0 && (
                    <div className="py-6 text-center space-y-4">
                      <div className="w-10 h-10 mx-auto rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-emerald-400">
                        <HelpCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-semibold text-zinc-200">Exemples de questions suggérées</h4>
                        <p className="text-xs text-zinc-400 mt-1">Cliquez sur une question pour l'envoyer directement</p>
                      </div>
                      <div className="flex flex-wrap justify-center gap-2 max-w-2xl mx-auto pt-2">
                        {[
                          'Détaille-moi mes positions sur mon CTO et leurs performances',
                          'Quelle action de mon PEA est la plus sûre pour générer des dividendes à la retraite ?',
                          'Sanofi est-elle une bonne valeur de rendement défensif pour mes futurs revenus ?',
                          'Air Liquide vs TotalEnergies : laquelle privilégier pour compléter ma pension ?',
                          'Quelles sont mes actions sur Revolut et leur coût d\'achat ?',
                          'Quelles sont mes positions dans mon PEA PME ?',
                          'Quelle est ma position la plus rentable dans le PEA ?',
                          'Comment réallouer mes cryptos vers des actions de rendement pérennes ?',
                        ].map((suggestion, i) => (
                          <button
                            key={i}
                            onClick={() => handleSendMessage(suggestion)}
                            className="text-xs px-3 py-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer text-left"
                          >
                            {suggestion}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Messages list */}
                  {chatMessages.length > 0 && (
                    <div className="flex-1 overflow-y-auto space-y-3 pr-1 max-h-[420px]">
                      {chatMessages.map((msg, i) => (
                        <div
                          key={i}
                          className={`flex flex-col ${
                            msg.role === 'user' ? 'items-end' : 'items-start'
                          }`}
                        >
                          <div
                            className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-xs md:text-sm leading-relaxed ${
                              msg.role === 'user'
                                ? 'bg-emerald-600 text-white rounded-br-none'
                                : 'bg-zinc-800 text-zinc-200 border border-zinc-700 rounded-bl-none'
                            }`}
                          >
                            <p className="whitespace-pre-line">{msg.text}</p>
                          </div>
                          <span className="text-[10px] text-zinc-500 mt-1 px-1">{msg.time}</span>
                        </div>
                      ))}

                      {chatLoading && (
                        <div className="flex items-center gap-2 text-xs text-zinc-400 bg-zinc-800/50 p-3 rounded-xl max-w-xs border border-zinc-700/50">
                          <Sparkles className="w-4 h-4 animate-spin text-emerald-400" />
                          Gemini formule sa réponse...
                        </div>
                      )}
                    </div>
                  )}

                  {/* Input area */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendMessage();
                    }}
                    className="pt-3 border-t border-zinc-800 flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Posez une question à Gemini sur n'importe quel compte (PEA, CTO, Revolut, PEA PME, etc.)..."
                      disabled={chatLoading}
                      className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
                    />
                    <button
                      type="submit"
                      disabled={!chatInput.trim() || chatLoading}
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Envoyer
                    </button>
                  </form>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
