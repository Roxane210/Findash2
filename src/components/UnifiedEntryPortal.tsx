import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calculator,
  CheckCircle2,
  Coins,
  Edit3,
  Info,
  Landmark,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wallet,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { NativeDialog } from './ui/NativeDialog';
import { formatEURGlobal, formatUSDGlobal, usePrivacy } from '../context/PrivacyContext';
import { apiFetch } from '../services/appAuth';
import {
  MOCK_FX_RATES,
  MOCK_LAST_FROZEN_SNAPSHOT_DATE,
  computeAccountCashOrigin,
  convertToEur,
  round2,
  round6,
  simulateBourseTickerChronology,
  type MockAccount,
  type MockBourseOpType,
  type MockCashOpType,
  type MockCryptoAsset,
  type MockCryptoOpType,
  type MockOpType,
  type MockPosition,
  type MockTransaction,
  type V450MockState,
} from '../services/v450LedgerTypes';

export type PortalTabId = 'BOURSE' | 'CRYPTO' | 'HORS_BOURSE' | 'CROWDFUNDING';

export interface UnifiedEntryPortalProps {
  state: V450MockState;
  fxRatesOverride?: Record<string, number>;
  lastFrozenSnapshotDate?: string | null;
  showDemoTriggers?: boolean;
  externalError?: string | null;
  externalNotice?: string | null;
  initialTab?: PortalTabId;
  initialAccountId?: string;
  initialOpType?: MockOpType;
  editingTransaction?: MockTransaction | null;
  onCancelEdit: () => void;
  onSubmitBourseOrCash: (payload: {
    editingId?: string;
    accountId: string;
    universe: 'BOURSE' | 'CASH';
    opType: MockBourseOpType | MockCashOpType;
    date: string;
    ticker?: string;
    name?: string;
    tickerYahoo?: string;
    qty?: number;
    price?: number;
    fee?: number;
    ratio?: number;
    totalAmount: number;
    currency: 'EUR' | 'USD' | 'GBP' | 'CHF';
    fxRate?: number;
    note?: string;
  }) => void;
  onSubmitCrypto: (payload: {
    editingId?: string;
    symbol: string;
    name: string;
    opType: MockCryptoOpType;
    date: string;
    qty: number;
    totalAmountEur: number;
    note?: string;
  }) => void;
  onDeleteCryptoTx: (txId: string) => void;
  onUpdateOffMarket: (payload: {
    accountId: string;
    balanceEur: number;
    balanceOrigin?: number;
    currency?: 'EUR' | 'USD';
    updatedAt: string;
  }) => void;
  onUpsertCrowdfunding: (payload: {
    mode: 'create' | 'update';
    projectId?: string;
    name?: string;
    platform?: string;
    initialAmount?: number;
    annualRate?: number;
    startDate?: string;
    endDate?: string;
    interestReceived?: number;
    capitalRepaid?: number;
  }) => void;
  onDeleteCrowdfundingProject: (projectId: string) => void;
  onNavigateSettingsAccounts: () => void;
}

const PORTAL_TABS: Array<{ id: PortalTabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'BOURSE', label: 'Bourse & ETF', icon: Layers },
  { id: 'CRYPTO', label: 'Cryptomonnaies', icon: Coins },
  { id: 'HORS_BOURSE', label: 'Hors-Bourse & AV', icon: Landmark },
  { id: 'CROWDFUNDING', label: 'Crowdfunding', icon: Building2 },
];

const BOURSE_OP_OPTIONS: Array<{ value: MockBourseOpType | MockCashOpType; label: string; group: 'TITRE' | 'CASH' }> = [
  { value: 'ACHAT', label: 'Achat', group: 'TITRE' },
  { value: 'VENTE', label: 'Vente', group: 'TITRE' },
  { value: 'DIVIDENDE', label: 'Dividende', group: 'TITRE' },
  { value: 'OST_GRATUIT', label: 'OST Gratuite', group: 'TITRE' },
  { value: 'ROMPUS', label: 'Rompus', group: 'TITRE' },
  { value: 'SPLIT', label: 'Split', group: 'TITRE' },
  { value: 'REGROUPEMENT', label: 'Regroupement', group: 'TITRE' },
  { value: 'APPORT', label: 'Apport Cash', group: 'CASH' },
  { value: 'RETRAIT', label: 'Retrait Cash', group: 'CASH' },
  { value: 'AJUSTEMENT', label: 'Ajustement Cash', group: 'CASH' },
];

function isCashOp(op: string): op is MockCashOpType {
  return op === 'APPORT' || op === 'RETRAIT' || op === 'AJUSTEMENT' || op === 'SOLDE_INITIAL';
}

function fmtMoney(
  val: number,
  currency: 'EUR' | 'USD' | 'GBP' | 'CHF',
  isPrivate: boolean
): string {
  if (currency === 'EUR') return formatEURGlobal(val);
  if (currency === 'USD') return formatUSDGlobal(val);
  if (isPrivate) return `•••• ${currency}`;
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

export const UnifiedEntryPortal: React.FC<UnifiedEntryPortalProps> = ({
  state,
  fxRatesOverride,
  lastFrozenSnapshotDate = MOCK_LAST_FROZEN_SNAPSHOT_DATE,
  showDemoTriggers = true,
  externalError = null,
  externalNotice = null,
  initialTab = 'BOURSE',
  initialAccountId,
  initialOpType,
  editingTransaction,
  onCancelEdit,
  onSubmitBourseOrCash,
  onSubmitCrypto,
  onDeleteCryptoTx,
  onUpdateOffMarket,
  onUpsertCrowdfunding,
  onDeleteCrowdfundingProject,
  onNavigateSettingsAccounts,
}) => {
  const { isPrivate } = usePrivacy();

  const activeStockAccounts = useMemo(
    () =>
      state.accounts.filter(
        (a) => a.status === 'active' && a.type === 'STOCK_PORTFOLIO'
      ),
    [state.accounts]
  );

  const activeOffMarketAccounts = useMemo(
    () =>
      state.accounts.filter(
        (a) =>
          a.status === 'active' &&
          (a.type === 'SAVINGS' || a.type === 'LIFE_INSURANCE' || a.type === 'OTHER')
      ),
    [state.accounts]
  );

  const [activeTab, setActiveTab] = useState<PortalTabId>(initialTab);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [demoEditingTx, setDemoEditingTx] = useState<MockTransaction | null>(null);
  const effectiveEditingTx = editingTransaction ?? demoEditingTx;

  // --- Bourse & ETF state ---
  const [bourseAccountId, setBourseAccountId] = useState<string>(
    initialAccountId && activeStockAccounts.some((a) => a.id === initialAccountId)
      ? initialAccountId
      : activeStockAccounts[0]?.id ?? 'pea_principal'
  );
  const [bourseOpType, setBourseOpType] = useState<MockBourseOpType | MockCashOpType>(
    initialOpType &&
      BOURSE_OP_OPTIONS.some((o) => o.value === initialOpType)
      ? (initialOpType as MockBourseOpType | MockCashOpType)
      : 'ACHAT'
  );
  const [tickerMode, setTickerMode] = useState<'existing' | 'new'>('existing');
  const [selectedTicker, setSelectedTicker] = useState<string>('CW8');
  const [newTicker, setNewTicker] = useState<string>('');
  const [newTickerName, setNewTickerName] = useState<string>('');
  const [newTickerYahoo, setNewTickerYahoo] = useState<string>('');
  const [bourseDate, setBourseDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [bourseQty, setBourseQty] = useState<string>('10');
  const [boursePrice, setBoursePrice] = useState<string>('542.60');
  const [bourseFee, setBourseFee] = useState<string>('4.50');
  const [bourseRatio, setBourseRatio] = useState<string>('10');
  const [totalEditedManually, setTotalEditedManually] = useState<boolean>(false);
  const [bourseTotalInput, setBourseTotalInput] = useState<string>('5430.50');
  const [bourseFxRate, setBourseFxRate] = useState<string>('1.0800');
  const [cashAmountInput, setCashAmountInput] = useState<string>('500');
  const [cashNoteInput, setCashNoteInput] = useState<string>('');

  // --- Crypto state ---
  const [cryptoMode, setCryptoMode] = useState<'existing' | 'new'>('existing');
  const [cryptoSymbol, setCryptoSymbol] = useState<string>('BTC');
  const [newCryptoSymbol, setNewCryptoSymbol] = useState<string>('');
  const [newCryptoName, setNewCryptoName] = useState<string>('');
  const [cryptoOpType, setCryptoOpType] = useState<MockCryptoOpType>('BUY_DCA');
  const [cryptoDate, setCryptoDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [cryptoQty, setCryptoQty] = useState<string>('0.01');
  const [cryptoTotalEur, setCryptoTotalEur] = useState<string>('924');
  const [cryptoNote, setCryptoNote] = useState<string>('');
  const [editingCryptoTxId, setEditingCryptoTxId] = useState<string | null>(null);
  const [pendingDeleteCryptoTx, setPendingDeleteCryptoTx] = useState<MockTransaction | null>(null);

  // --- Hors-Bourse & AV state ---
  const [offMarketAccountId, setOffMarketAccountId] = useState<string>(
    initialAccountId && activeOffMarketAccounts.some((a) => a.id === initialAccountId)
      ? initialAccountId
      : activeOffMarketAccounts[0]?.id ?? 'livret_a'
  );
  const [offMarketBalance, setOffMarketBalance] = useState<string>('23450');
  const [offMarketIsUsd, setOffMarketIsUsd] = useState<boolean>(false);
  const [offMarketDate, setOffMarketDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );

  // --- Crowdfunding state ---
  const [cfMode, setCfMode] = useState<'create' | 'update'>('update');
  const [selectedCfProjectId, setSelectedCfProjectId] = useState<string>(
    state.crowdfundingProjects.find((p) => p.status === 'ACTIVE')?.id ??
      state.crowdfundingProjects[0]?.id ??
      ''
  );
  const [cfName, setCfName] = useState<string>('');
  const [cfPlatform, setCfPlatform] = useState<string>('ClubFunding');
  const [cfInitialAmount, setCfInitialAmount] = useState<string>('3000');
  const [cfAnnualRate, setCfAnnualRate] = useState<string>('10.0');
  const [cfStartDate, setCfStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [cfEndDate, setCfEndDate] = useState<string>(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 18);
    return d.toISOString().slice(0, 10);
  });
  const [cfInterestReceived, setCfInterestReceived] = useState<string>('75');
  const [cfCapitalRepaid, setCfCapitalRepaid] = useState<string>('1500');
  const [pendingDeleteCfId, setPendingDeleteCfId] = useState<string | null>(null);

  // Synchronisation props initiales
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialAccountId && activeStockAccounts.some((a) => a.id === initialAccountId)) {
      setBourseAccountId(initialAccountId);
    }
    if (initialAccountId && activeOffMarketAccounts.some((a) => a.id === initialAccountId)) {
      setOffMarketAccountId(initialAccountId);
    }
  }, [initialAccountId, activeStockAccounts, activeOffMarketAccounts]);

  useEffect(() => {
    if (initialOpType && BOURSE_OP_OPTIONS.some((o) => o.value === initialOpType)) {
      setBourseOpType(initialOpType as MockBourseOpType | MockCashOpType);
    }
  }, [initialOpType]);

  // Pré-remplissage Mode édition
  useEffect(() => {
    if (!editingTransaction) return;
    setDemoEditingTx(null);
    if (editingTransaction.universe === 'BOURSE' || editingTransaction.universe === 'CASH') {
      setActiveTab('BOURSE');
      setBourseAccountId(editingTransaction.accountId);
      setBourseOpType(editingTransaction.opType as MockBourseOpType | MockCashOpType);
      setBourseDate(editingTransaction.date);
      setBourseFxRate(String(editingTransaction.fxRate ?? MOCK_FX_RATES[editingTransaction.currency] ?? 1));
      if (editingTransaction.universe === 'CASH') {
        setCashAmountInput(String(editingTransaction.totalAmount));
        setCashNoteInput(editingTransaction.note ?? '');
      } else {
        setTickerMode('existing');
        setSelectedTicker(editingTransaction.ticker ?? '');
        setBourseQty(String(editingTransaction.qty ?? 0));
        setBoursePrice(String(editingTransaction.price ?? 0));
        setBourseFee(String(editingTransaction.fee ?? 0));
        setBourseRatio(String(editingTransaction.ratio ?? 10));
        setBourseTotalInput(String(editingTransaction.totalAmount));
        setTotalEditedManually(true);
      }
    } else if (editingTransaction.universe === 'CRYPTO') {
      setActiveTab('CRYPTO');
      setEditingCryptoTxId(editingTransaction.id);
      setCryptoMode('existing');
      setCryptoSymbol(editingTransaction.ticker ?? 'BTC');
      setCryptoOpType(editingTransaction.opType as MockCryptoOpType);
      setCryptoDate(editingTransaction.date);
      setCryptoQty(String(editingTransaction.qty ?? 0));
      setCryptoTotalEur(String(editingTransaction.totalAmount));
      setCryptoNote(editingTransaction.note ?? '');
    }
  }, [editingTransaction]);

  const currentBourseAccount = useMemo(
    () => activeStockAccounts.find((a) => a.id === bourseAccountId) ?? activeStockAccounts[0],
    [activeStockAccounts, bourseAccountId]
  );

  const accountPositions = useMemo(
    () => state.positions.filter((p) => p.accountId === bourseAccountId && p.qty > 0),
    [state.positions, bourseAccountId]
  );

  // Ajuster le ticker sélectionné quand on change de compte
  useEffect(() => {
    if (effectiveEditingTx) return;
    if (accountPositions.length > 0) {
      if (!accountPositions.some((p) => p.ticker === selectedTicker)) {
        setSelectedTicker(accountPositions[0].ticker);
        setBoursePrice(String(accountPositions[0].currentPriceOrigin));
      }
      setTickerMode('existing');
    } else {
      setTickerMode('new');
    }
    if (currentBourseAccount) {
      setBourseFxRate(String(MOCK_FX_RATES[currentBourseAccount.currency] ?? 1));
    }
  }, [bourseAccountId, accountPositions, currentBourseAccount, effectiveEditingTx, selectedTicker]);

  // Recalcul automatique du total sur Achat si non édité manuellement
  useEffect(() => {
    if (totalEditedManually) return;
    const q = Number(bourseQty) || 0;
    const p = Number(boursePrice) || 0;
    const f = Number(bourseFee) || 0;
    if (bourseOpType === 'ACHAT') {
      setBourseTotalInput(round2(q * p + f).toFixed(2));
    } else if (bourseOpType === 'VENTE') {
      setBourseTotalInput(round2(Math.max(0, q * p - f)).toFixed(2));
    }
  }, [bourseQty, boursePrice, bourseFee, bourseOpType, totalEditedManually]);

  const eurUsdRate = useMemo(() => {
    const raw = fxRatesOverride?.USD ?? MOCK_FX_RATES.USD ?? 1.08;
    return Number.isFinite(raw) && raw > 0 ? raw : 1.08;
  }, [fxRatesOverride]);

  // Synchroniser le solde et la devise hors-bourse lors du changement de compte
  useEffect(() => {
    const acc = activeOffMarketAccounts.find((a) => a.id === offMarketAccountId);
    const entry = state.offMarketBalances.find((b) => b.accountId === offMarketAccountId);
    const isUsd = acc?.currency === 'USD' || entry?.currency === 'USD';
    setOffMarketIsUsd(isUsd);
    if (entry) {
      if (isUsd && typeof entry.balanceOrigin === 'number' && Number.isFinite(entry.balanceOrigin)) {
        setOffMarketBalance(String(entry.balanceOrigin));
      } else {
        setOffMarketBalance(String(entry.balanceEur));
      }
      if (entry.updatedAt) {
        setOffMarketDate(entry.updatedAt);
      }
    } else {
      setOffMarketBalance('0');
    }
  }, [offMarketAccountId, activeOffMarketAccounts, state.offMarketBalances]);

  const handleToggleOffMarketUsd = (nextIsUsd: boolean) => {
    setOffMarketIsUsd(nextIsUsd);
    const currentNum = Number(offMarketBalance);
    const entry = state.offMarketBalances.find((b) => b.accountId === offMarketAccountId);
    if (nextIsUsd) {
      if (
        entry?.currency === 'USD' &&
        typeof entry.balanceOrigin === 'number' &&
        Number.isFinite(entry.balanceOrigin)
      ) {
        setOffMarketBalance(String(entry.balanceOrigin));
      } else if (Number.isFinite(currentNum) && currentNum >= 0) {
        setOffMarketBalance(String(round2(currentNum * eurUsdRate)));
      }
    } else {
      if (entry && entry.currency !== 'USD' && Number.isFinite(entry.balanceEur)) {
        setOffMarketBalance(String(entry.balanceEur));
      } else if (Number.isFinite(currentNum) && currentNum >= 0) {
        setOffMarketBalance(String(round2(currentNum / eurUsdRate)));
      }
    }
  };

  const effectiveTicker = (
    tickerMode === 'existing' ? selectedTicker : newTicker
  )
    .trim()
    .toUpperCase();
  const effectiveTickerName =
    tickerMode === 'existing'
      ? accountPositions.find((p) => p.ticker === selectedTicker)?.name ?? effectiveTicker
      : newTickerName.trim() || effectiveTicker;
  const effectiveTickerYahoo =
    tickerMode === 'existing'
      ? accountPositions.find((p) => p.ticker === selectedTicker)?.tickerYahoo ?? effectiveTicker
      : newTickerYahoo.trim() || effectiveTicker;

  // --- Simulation & Validation Bourse/Cash ---
  const bourseSimulation = useMemo(() => {
    const errors: string[] = [];
    const currency = currentBourseAccount?.currency ?? 'EUR';
    const isCash = isCashOp(bourseOpType);
    const parsedDateValid = /^\d{4}-\d{2}-\d{2}$/.test(bourseDate);
    if (!parsedDateValid) {
      errors.push('Une date valide (AAAA-MM-JJ) est requise.');
    }

    if (isCash) {
      const amount = Number(cashAmountInput);
      const currentCash = computeAccountCashOrigin(state.transactions, bourseAccountId);
      if (!Number.isFinite(amount) || (bourseOpType !== 'AJUSTEMENT' && amount <= 0)) {
        errors.push('Le montant cash doit être strictement supérieur à 0.');
      }
      const delta =
        bourseOpType === 'RETRAIT'
          ? -Math.abs(amount || 0)
          : bourseOpType === 'AJUSTEMENT'
            ? amount || 0
            : Math.abs(amount || 0);
      const nextCash = round2(currentCash + delta);
      if (nextCash < -0.005) {
        errors.push(
          `Retrait impossible : la poche de cash passerait à ${fmtMoney(nextCash, currency, false)} (solde négatif).`
        );
      }
      return {
        isCash: true as const,
        errors,
        currency,
        currentCash,
        nextCash,
        currentQty: 0,
        nextQty: 0,
        currentPru: 0,
        nextPru: 0,
      };
    }

    if (!effectiveTicker) {
      errors.push('Le ticker du titre est obligatoire.');
    }
    if (tickerMode === 'new' && !newTickerName.trim()) {
      errors.push('Le nom du nouveau titre est obligatoire.');
    }

    const q = Number(bourseQty);
    const p = Number(boursePrice);
    const f = Number(bourseFee) || 0;
    const ratio = Number(bourseRatio);
    const total = Number(bourseTotalInput);

    const isSplitOrRegroup = bourseOpType === 'SPLIT' || bourseOpType === 'REGROUPEMENT';
    const isDividendOrRompus = bourseOpType === 'DIVIDENDE' || bourseOpType === 'ROMPUS';

    if (!isDividendOrRompus && !isSplitOrRegroup) {
      if (!Number.isFinite(q) || q <= 0) {
        errors.push('La quantité doit être strictement supérieure à 0.');
      }
    }
    if (isSplitOrRegroup && (!Number.isFinite(ratio) || ratio <= 0)) {
      errors.push('Le ratio Split / Regroupement doit être strictement supérieur à 0.');
    }
    if (isDividendOrRompus && (!Number.isFinite(total) || total <= 0)) {
      errors.push('Le montant encaissé doit être strictement supérieur à 0.');
    }

    const currentReplay = effectiveTicker
      ? simulateBourseTickerChronology(state.transactions, bourseAccountId, effectiveTicker)
      : { ok: true, finalQty: 0, finalCostOrigin: 0, finalPruOrigin: 0 };

    const candidateTx: MockTransaction | null =
      effectiveTicker && parsedDateValid
        ? {
            id: effectiveEditingTx?.id ?? 'preview-candidate',
            accountId: bourseAccountId,
            universe: 'BOURSE',
            date: bourseDate,
            createdAt: effectiveEditingTx?.createdAt ?? new Date().toISOString(),
            opType: bourseOpType,
            ticker: effectiveTicker,
            name: effectiveTickerName,
            tickerYahoo: effectiveTickerYahoo,
            qty: isSplitOrRegroup ? undefined : Number.isFinite(q) ? q : 0,
            price: isSplitOrRegroup ? undefined : Number.isFinite(p) ? p : 0,
            fee: isSplitOrRegroup ? 0 : f,
            ratio: isSplitOrRegroup && Number.isFinite(ratio) ? ratio : undefined,
            totalAmount: isSplitOrRegroup ? 0 : Number.isFinite(total) ? total : 0,
            currency,
            fxRate: Number(bourseFxRate) || 1,
          }
        : null;

    const nextReplay =
      candidateTx && effectiveTicker
        ? simulateBourseTickerChronology(state.transactions, bourseAccountId, effectiveTicker, {
            candidateTx,
            replaceTxId: effectiveEditingTx?.id ?? null,
          })
        : currentReplay;

    if (!nextReplay.ok && nextReplay.error) {
      errors.push(nextReplay.error);
    }

    return {
      isCash: false as const,
      errors,
      currency,
      currentCash: computeAccountCashOrigin(state.transactions, bourseAccountId),
      nextCash: computeAccountCashOrigin(state.transactions, bourseAccountId),
      currentQty: currentReplay.finalQty,
      nextQty: nextReplay.finalQty,
      currentPru: currentReplay.finalPruOrigin,
      nextPru: nextReplay.finalPruOrigin,
    };
  }, [
    currentBourseAccount,
    bourseOpType,
    bourseDate,
    cashAmountInput,
    state.transactions,
    bourseAccountId,
    effectiveTicker,
    tickerMode,
    newTickerName,
    bourseQty,
    boursePrice,
    bourseFee,
    bourseRatio,
    bourseTotalInput,
    editingTransaction,
    effectiveTickerName,
    effectiveTickerYahoo,
    bourseFxRate,
    effectiveEditingTx,
  ]);

  // --- Simulation & Validation Crypto ---
  const cryptoSimulation = useMemo(() => {
    const errors: string[] = [];
    const sym = (cryptoMode === 'existing' ? cryptoSymbol : newCryptoSymbol).trim().toUpperCase();
    const asset = state.cryptoAssets.find((a) => a.symbol === sym);
    const currentQty = asset?.qty ?? 0;
    const currentCostEur = asset?.costEur ?? 0;
    const q = Number(cryptoQty);
    const totalEur = Number(cryptoTotalEur);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(cryptoDate)) {
      errors.push('Une date valide est requise.');
    }
    if (!sym) {
      errors.push('Le symbole crypto (ex. BTC) est obligatoire.');
    }
    if (!Number.isFinite(q) || (cryptoOpType !== 'SET_BALANCE' && q <= 0) || (cryptoOpType === 'SET_BALANCE' && q < 0)) {
      errors.push('La quantité saisie est invalide.');
    }
    if (cryptoOpType === 'BUY_DCA' && (!Number.isFinite(totalEur) || totalEur <= 0)) {
      errors.push('Le montant investi en EUR doit être supérieur à 0.');
    }

    let nextQty = currentQty;
    let nextCostEur = currentCostEur;

    if (cryptoOpType === 'BUY_DCA') {
      nextQty = round6(currentQty + (Number.isFinite(q) ? q : 0));
      nextCostEur = round2(currentCostEur + (Number.isFinite(totalEur) ? totalEur : 0));
    } else if (cryptoOpType === 'SELL_CMP') {
      if (q > currentQty + 0.000001) {
        errors.push(
          `Vente bloquée : vous tentez de vendre ${q} ${sym} alors que le stock détenu est de ${currentQty} ${sym}.`
        );
      } else {
        nextQty = Math.max(0, round6(currentQty - (Number.isFinite(q) ? q : 0)));
        nextCostEur = currentQty > 0 ? round2(currentCostEur * (nextQty / currentQty)) : 0;
      }
    } else {
      nextQty = Number.isFinite(q) ? round6(q) : currentQty;
      nextCostEur = currentCostEur;
    }

    return {
      errors,
      sym,
      currentQty,
      nextQty,
      currentCostEur,
      nextCostEur,
      currentCmp: currentQty > 0 ? round2(currentCostEur / currentQty) : 0,
      nextCmp: nextQty > 0 ? round2(nextCostEur / nextQty) : 0,
    };
  }, [
    cryptoMode,
    cryptoSymbol,
    newCryptoSymbol,
    state.cryptoAssets,
    cryptoQty,
    cryptoTotalEur,
    cryptoDate,
    cryptoOpType,
  ]);

  // --- Simulation & Validation Hors-Bourse ---
  const offMarketSimulation = useMemo(() => {
    const errors: string[] = [];
    const currentAcc = activeOffMarketAccounts.find((a) => a.id === offMarketAccountId);
    const currentEntry = state.offMarketBalances.find((b) => b.accountId === offMarketAccountId);
    const prevWasUsd =
      (currentAcc?.currency === 'USD' || currentEntry?.currency === 'USD') &&
      typeof currentEntry?.balanceOrigin === 'number' &&
      Number.isFinite(currentEntry.balanceOrigin);
    const prevBalanceOrigin = prevWasUsd ? round2(currentEntry!.balanceOrigin!) : null;
    const prevBalanceEur = prevWasUsd
      ? round2(currentEntry!.balanceOrigin! / eurUsdRate)
      : round2(currentEntry?.balanceEur ?? 0);

    const rawInput = Number(offMarketBalance);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(offMarketDate)) {
      errors.push('Une date de mise à jour valide est requise.');
    }
    if (!Number.isFinite(rawInput) || rawInput < 0) {
      errors.push(
        offMarketIsUsd
          ? 'Le solde en USD ($) doit être supérieur ou égal à 0.'
          : 'Le solde en € doit être supérieur ou égal à 0.'
      );
    }

    const nextBalanceOrigin =
      offMarketIsUsd && Number.isFinite(rawInput) ? round2(rawInput) : null;
    const nextBalanceEur = Number.isFinite(rawInput)
      ? offMarketIsUsd
        ? round2(rawInput / eurUsdRate)
        : round2(rawInput)
      : prevBalanceEur;

    return {
      errors,
      prevWasUsd,
      prevBalanceOrigin,
      prevBalance: prevBalanceEur,
      nextBalanceOrigin,
      nextBalance: nextBalanceEur,
      deltaEur: round2(nextBalanceEur - prevBalanceEur),
      deltaOrigin:
        prevBalanceOrigin !== null && nextBalanceOrigin !== null
          ? round2(nextBalanceOrigin - prevBalanceOrigin)
          : null,
    };
  }, [
    activeOffMarketAccounts,
    state.offMarketBalances,
    offMarketAccountId,
    offMarketBalance,
    offMarketDate,
    offMarketIsUsd,
    eurUsdRate,
  ]);

  // --- Simulation & Validation Crowdfunding ---
  const selectedCfProject = useMemo(
    () => state.crowdfundingProjects.find((p) => p.id === selectedCfProjectId) ?? null,
    [state.crowdfundingProjects, selectedCfProjectId]
  );

  const cfSimulation = useMemo(() => {
    const errors: string[] = [];
    if (cfMode === 'create') {
      const cap = Number(cfInitialAmount);
      if (!cfName.trim()) errors.push('Le nom du projet est obligatoire.');
      if (!cfPlatform.trim()) errors.push('La plateforme est obligatoire.');
      if (!Number.isFinite(cap) || cap <= 0) errors.push('Le capital initial doit être supérieur à 0 €.');
      return {
        errors,
        prevRemaining: 0,
        nextRemaining: Number.isFinite(cap) ? round2(cap) : 0,
        willBecomeRepaid: false,
      };
    }

    if (!selectedCfProject) {
      errors.push('Sélectionnez un projet existant.');
      return { errors, prevRemaining: 0, nextRemaining: 0, willBecomeRepaid: false };
    }

    const intRec = Number(cfInterestReceived) || 0;
    const capRep = Number(cfCapitalRepaid) || 0;
    if (intRec < 0 || capRep < 0) {
      errors.push('Les montants reçus ne peuvent pas être négatifs.');
    }
    if (capRep > selectedCfProject.remainingCapital + 0.01) {
      errors.push(
        `Le capital remboursé (${formatEURGlobal(capRep)}) dépasse l'encours restant (${formatEURGlobal(selectedCfProject.remainingCapital)}).`
      );
    }
    const nextRemaining = Math.max(0, round2(selectedCfProject.remainingCapital - capRep));
    return {
      errors,
      prevRemaining: selectedCfProject.remainingCapital,
      nextRemaining,
      willBecomeRepaid: nextRemaining <= 0,
    };
  }, [cfMode, cfName, cfPlatform, cfInitialAmount, selectedCfProject, cfInterestReceived, cfCapitalRepaid]);

  const activeCryptoTxs = useMemo(
    () =>
      state.transactions
        .filter((t) => t.universe === 'CRYPTO')
        .sort((a, b) => b.date.localeCompare(a.date)),
    [state.transactions]
  );

  const activeCfProjects = useMemo(
    () => state.crowdfundingProjects.filter((p) => p.status === 'ACTIVE'),
    [state.crowdfundingProjects]
  );
  const repaidCfProjects = useMemo(
    () => state.crowdfundingProjects.filter((p) => p.status === 'REPAID'),
    [state.crowdfundingProjects]
  );

  const triggerEditOldDemo = () => {
    const oldTx = state.transactions.find(
      (t) => t.id === 'tx-pea-mc-buy1'
    );
    if (!oldTx) return;
    setDemoEditingTx(oldTx);
    setActiveTab('BOURSE');
    setBourseAccountId(oldTx.accountId);
    setBourseOpType('ACHAT');
    setTickerMode('existing');
    setSelectedTicker(oldTx.ticker ?? 'MC');
    setBourseDate(oldTx.date);
    setBourseQty('4');
    setBoursePrice(String(oldTx.price ?? 610));
    setBourseFee('10');
    setBourseTotalInput('2450');
    setTotalEditedManually(true);
    setFeedbackMessage(
      'Mode édition rétroactive simulé : passage de l’achat initial MC de 48 à 4 titres, bloqué par la vente ultérieure du 2026-08-14.'
    );
  };

  const triggerNegativeStockDemo = () => {
    setDemoEditingTx(null);
    setActiveTab('BOURSE');
    setBourseAccountId('pea_principal');
    setBourseOpType('VENTE');
    setTickerMode('existing');
    setSelectedTicker('MC');
    setBourseDate('2026-12-18');
    setBourseQty('999');
    setBoursePrice('648.50');
    setBourseFee('0');
    setTotalEditedManually(false);
    setFeedbackMessage(null);
  };

  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % PORTAL_TABS.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + PORTAL_TABS.length) % PORTAL_TABS.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = PORTAL_TABS.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setActiveTab(PORTAL_TABS[nextIdx].id);
      tabButtonRefs.current[nextIdx]?.focus();
    }
  };

  const isDateBeforeFrozenSnapshot = Boolean(
    lastFrozenSnapshotDate &&
      ((activeTab === 'BOURSE' && bourseDate <= lastFrozenSnapshotDate) ||
        (activeTab === 'CRYPTO' && cryptoDate <= lastFrozenSnapshotDate))
  );

  const handleConfirmBourseOrCash = () => {
    if (bourseSimulation.errors.length > 0) return;
    const isCash = isCashOp(bourseOpType);
    const currency = currentBourseAccount?.currency ?? 'EUR';
    const isSplitOrRegroup = bourseOpType === 'SPLIT' || bourseOpType === 'REGROUPEMENT';
    onSubmitBourseOrCash({
      editingId: effectiveEditingTx?.id,
      accountId: bourseAccountId,
      universe: isCash ? 'CASH' : 'BOURSE',
      opType: bourseOpType,
      date: bourseDate,
      ticker: isCash ? undefined : effectiveTicker,
      name: isCash ? undefined : effectiveTickerName,
      tickerYahoo: isCash ? undefined : effectiveTickerYahoo,
      qty: isCash || isSplitOrRegroup ? undefined : Number(bourseQty) || 0,
      price: isCash || isSplitOrRegroup ? undefined : Number(boursePrice) || 0,
      fee: isCash || isSplitOrRegroup ? undefined : Number(bourseFee) || 0,
      ratio: isSplitOrRegroup ? Number(bourseRatio) || 1 : undefined,
      totalAmount: isCash
        ? bourseOpType === 'AJUSTEMENT'
          ? Number(cashAmountInput) || 0
          : Math.abs(Number(cashAmountInput) || 0)
        : isSplitOrRegroup
          ? 0
          : Number(bourseTotalInput) || 0,
      currency,
      fxRate: currency !== 'EUR' ? Number(bourseFxRate) || 1 : 1,
      note: isCash ? cashNoteInput.trim() || 'Mouvement manuel FinDash' : undefined,
    });
    setFeedbackMessage(
      `Enregistré immédiatement dans FinDash (${currentBourseAccount?.name}) · Réplication FinDash_Master mise en file (2–3 s).`
    );
  };

  return (
    <div className="space-y-5">
      {/* En-tête + Raccourcis de démonstration Mock-First */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100">
            Portail de Saisie Unifié
          </h1>
          <p className="text-xs text-zinc-400 pretty-text mt-1">
            Saisie, édition et contrôle anti-erreur en temps réel avant écriture atomique locale et
            réplication vers <code className="font-mono text-zinc-300">FinDash_Master</code>.
          </p>
        </div>

        {showDemoTriggers && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={triggerNegativeStockDemo}
              className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-rose-500/30 text-rose-300 text-[11px] font-medium cursor-pointer"
            >
              Simuler erreur bloquante
            </button>
            <button
              type="button"
              onClick={triggerEditOldDemo}
              className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-amber-500/30 text-amber-300 text-[11px] font-medium cursor-pointer"
            >
              Simuler édition rétroactive
            </button>
          </div>
        )}
      </div>

      {/* Bandeau Mode Édition */}
      {effectiveEditingTx && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-amber-200">
            <Edit3 className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              <strong>Mode édition</strong> — Modification de l&apos;opération{' '}
              <code className="font-mono">{effectiveEditingTx.id}</code> (
              {effectiveEditingTx.date})
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setDemoEditingTx(null);
              onCancelEdit();
              setTotalEditedManually(false);
            }}
            className="px-3 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-medium cursor-pointer"
          >
            Annuler l&apos;édition
          </button>
        </div>
      )}

      {/* Note informative si date antérieure au dernier arrêté mensuel figé */}
      {isDateBeforeFrozenSnapshot && lastFrozenSnapshotDate && (
        <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/25 flex items-start gap-2.5 text-xs text-blue-300">
          <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            La date sélectionnée est antérieure au dernier arrêté mensuel figé (
            <strong>{lastFrozenSnapshotDate.split('-').reverse().join('/')}</strong>). Les arrêtés
            passés de <code className="font-mono">monthlySnapshots</code> /{' '}
            <code className="font-mono">Historique</code> ne seront pas réécrits rétroactivement.
          </span>
        </div>
      )}

      {externalError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center gap-2.5 text-xs text-rose-200"
        >
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
          <span>{externalError}</span>
        </div>
      )}

      {(externalNotice || feedbackMessage) && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2.5 text-xs text-emerald-300"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{externalNotice || feedbackMessage}</span>
        </div>
      )}

      {/* Barre des 4 onglets */}
      <div
        role="tablist"
        aria-label="Univers de saisie"
        className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-zinc-900 border border-zinc-800"
      >
        {PORTAL_TABS.map((tab, idx) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabButtonRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => {
                setActiveTab(tab.id);
                setFeedbackMessage(null);
              }}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`flex-1 min-w-[140px] px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
                active
                  ? 'bg-emerald-500 text-zinc-950 font-semibold shadow-xs'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ====================================================================
          ONGLET 1 : BOURSE & ETF (3 colonnes)
         ==================================================================== */}
      {activeTab === 'BOURSE' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Colonne 1 — Sélection & Cascade */}
          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">1. Sélection &amp; Cascade</CardTitle>
              <CardDescription className="text-xs">
                Portefeuille, titre et nature d&apos;opération
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label htmlFor="portal-bourse-account" className="block font-medium text-zinc-300">
                  Portefeuille actif
                </label>
                <select
                  id="portal-bourse-account"
                  value={bourseAccountId}
                  onChange={(e) => setBourseAccountId(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                >
                  {activeStockAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency}
                      {acc.scope === 'family_children' ? ' · Enfant' : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="portal-bourse-optype" className="block font-medium text-zinc-300">
                  Nature de l&apos;opération
                </label>
                <select
                  id="portal-bourse-optype"
                  value={bourseOpType}
                  onChange={(e) => {
                    setBourseOpType(e.target.value as MockBourseOpType | MockCashOpType);
                    setTotalEditedManually(false);
                  }}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                >
                  <optgroup label="Opérations sur titres">
                    {BOURSE_OP_OPTIONS.filter((o) => o.group === 'TITRE').map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Mouvements de poche cash">
                    {BOURSE_OP_OPTIONS.filter((o) => o.group === 'CASH').map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              {!isCashOp(bourseOpType) && (
                <div className="space-y-2.5 pt-1 border-t border-zinc-800/80">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-zinc-300">Titre concerné</span>
                    <div className="inline-flex rounded-md bg-zinc-950 border border-zinc-800 p-0.5">
                      <button
                        type="button"
                        onClick={() => setTickerMode('existing')}
                        className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                          tickerMode === 'existing'
                            ? 'bg-zinc-800 text-zinc-100'
                            : 'text-zinc-400'
                        }`}
                      >
                        Détenu
                      </button>
                      <button
                        type="button"
                        onClick={() => setTickerMode('new')}
                        className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                          tickerMode === 'new' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'
                        }`}
                      >
                        Nouveau titre
                      </button>
                    </div>
                  </div>

                  {tickerMode === 'existing' && accountPositions.length > 0 ? (
                    <select
                      aria-label="Titre détenu"
                      value={selectedTicker}
                      onChange={(e) => {
                        setSelectedTicker(e.target.value);
                        const pos = accountPositions.find((p) => p.ticker === e.target.value);
                        if (pos) setBoursePrice(String(pos.currentPriceOrigin));
                      }}
                      className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                    >
                      {accountPositions.map((p) => (
                        <option key={p.id} value={p.ticker}>
                          {p.ticker} — {p.name} ({p.qty} titres)
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="space-y-2">
                      <input
                        type="text"
                        placeholder="Ticker (ex. ESE)"
                        value={newTicker}
                        onChange={(e) => setNewTicker(e.target.value)}
                        className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100 font-mono uppercase"
                      />
                      <input
                        type="text"
                        placeholder="Nom complet (ex. BNP Paribas Easy S&P 500)"
                        value={newTickerName}
                        onChange={(e) => setNewTickerName(e.target.value)}
                        className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                      />
                      <input
                        type="text"
                        placeholder="Ticker Yahoo ou code ISIN (ex. ESE.PA ou LU1646360971)"
                        value={newTickerYahoo}
                        onChange={(e) => setNewTickerYahoo(e.target.value)}
                        className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100 font-mono"
                      />
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Colonne 2 — Détails & Calculs */}
          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">2. Détails &amp; Calculs</CardTitle>
              <CardDescription className="text-xs">
                Montants en {currentBourseAccount?.currency ?? 'EUR'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3.5 text-xs">
              <div className="space-y-1.5">
                <label htmlFor="portal-bourse-date" className="block font-medium text-zinc-300">
                  Date d&apos;opération
                </label>
                <input
                  id="portal-bourse-date"
                  type="date"
                  value={bourseDate}
                  onChange={(e) => setBourseDate(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                />
              </div>

              {isCashOp(bourseOpType) ? (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="portal-cash-amount" className="block font-medium text-zinc-300">
                      Montant ({currentBourseAccount?.currency ?? 'EUR'})
                    </label>
                    <input
                      id="portal-cash-amount"
                      type="number"
                      step="0.01"
                      value={cashAmountInput}
                      onChange={(e) => setCashAmountInput(e.target.value)}
                      className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                    />
                    {bourseOpType === 'AJUSTEMENT' && (
                      <p className="text-[11px] text-zinc-400">
                        Saisir un montant positif (+) ou négatif (-) pour ajuster la poche cash.
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="portal-cash-note" className="block font-medium text-zinc-300">
                      Note libre
                    </label>
                    <input
                      id="portal-cash-note"
                      type="text"
                      placeholder="Ex. Virement mensuel ou régularisation"
                      value={cashNoteInput}
                      onChange={(e) => setCashNoteInput(e.target.value)}
                      className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                    />
                  </div>
                </>
              ) : (
                <>
                  {bourseOpType === 'SPLIT' || bourseOpType === 'REGROUPEMENT' ? (
                    <div className="space-y-1.5">
                      <label htmlFor="portal-ratio" className="block font-medium text-zinc-300">
                        Ratio numérique ({bourseOpType === 'SPLIT' ? '1 → N' : 'N → 1'})
                      </label>
                      <input
                        id="portal-ratio"
                        type="number"
                        step="0.0001"
                        value={bourseRatio}
                        onChange={(e) => setBourseRatio(e.target.value)}
                        className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                      />
                    </div>
                  ) : (
                    <>
                      {bourseOpType !== 'DIVIDENDE' && bourseOpType !== 'ROMPUS' && (
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <label htmlFor="portal-qty" className="block font-medium text-zinc-300">
                              Quantité
                            </label>
                            <input
                              id="portal-qty"
                              type="number"
                              step="0.000001"
                              value={bourseQty}
                              onChange={(e) => setBourseQty(e.target.value)}
                              className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                            />
                          </div>
                          {bourseOpType !== 'OST_GRATUIT' && (
                            <div className="space-y-1.5">
                              <label
                                htmlFor="portal-price"
                                className="block font-medium text-zinc-300"
                              >
                                Prix unitaire ({currentBourseAccount?.currency})
                              </label>
                              <input
                                id="portal-price"
                                type="number"
                                step="0.0001"
                                value={boursePrice}
                                onChange={(e) => setBoursePrice(e.target.value)}
                                className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {(bourseOpType === 'ACHAT' || bourseOpType === 'VENTE') && (
                        <div className="space-y-1.5">
                          <label htmlFor="portal-fee" className="block font-medium text-zinc-300">
                            Frais courtier ({currentBourseAccount?.currency})
                          </label>
                          <input
                            id="portal-fee"
                            type="number"
                            step="0.01"
                            value={bourseFee}
                            onChange={(e) => setBourseFee(e.target.value)}
                            className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                          />
                        </div>
                      )}

                      {bourseOpType !== 'OST_GRATUIT' && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label htmlFor="portal-total" className="font-medium text-zinc-300">
                              Montant total ({currentBourseAccount?.currency})
                            </label>
                            {bourseOpType === 'ACHAT' && totalEditedManually && (
                              <button
                                type="button"
                                onClick={() => setTotalEditedManually(false)}
                                className="text-[11px] text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                                Recalculer
                              </button>
                            )}
                          </div>
                          <input
                            id="portal-total"
                            type="number"
                            step="0.01"
                            value={bourseTotalInput}
                            readOnly={bourseOpType === 'VENTE'}
                            onChange={(e) => {
                              setTotalEditedManually(true);
                              setBourseTotalInput(e.target.value);
                            }}
                            className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono font-semibold text-zinc-100"
                          />
                          {bourseOpType === 'ACHAT' && (
                            <p className="text-[11px] text-zinc-400">
                              Éditable manuellement sur Achat pour absorber TTF ou arrondis courtier.
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              {currentBourseAccount && currentBourseAccount.currency !== 'EUR' && (
                <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
                  <label htmlFor="portal-fx" className="block font-medium text-zinc-300">
                    Taux FX (EUR / {currentBourseAccount.currency})
                  </label>
                  <input
                    id="portal-fx"
                    type="number"
                    step="0.0001"
                    value={bourseFxRate}
                    onChange={(e) => setBourseFxRate(e.target.value)}
                    className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Colonne 3 — Contrôle anti-erreur & Simulation */}
          <Card className="lg:col-span-4 flex flex-col justify-between">
            <div>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  3. Contrôle &amp; Simulation
                </CardTitle>
                <CardDescription className="text-xs">
                  Aperçu avant / après en direct
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-xs">
                {bourseSimulation.isCash ? (
                  <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Solde cash actuel</span>
                      <span className="font-mono tabular-nums text-zinc-200">
                        {fmtMoney(bourseSimulation.currentCash, bourseSimulation.currency, isPrivate)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Solde cash simulé</span>
                      <span className="font-mono tabular-nums font-semibold text-emerald-400">
                        {fmtMoney(bourseSimulation.nextCash, bourseSimulation.currency, isPrivate)}
                      </span>
                    </div>
                    {bourseSimulation.currency !== 'EUR' && (
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-1 border-t border-zinc-800">
                        <span>Équivalent EUR</span>
                        <span className="font-mono tabular-nums">
                          {formatEURGlobal(
                            convertToEur(bourseSimulation.nextCash, bourseSimulation.currency)
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Quantité détenue</span>
                      <span className="font-mono tabular-nums text-zinc-100 inline-flex items-center gap-1.5">
                        <span>{bourseSimulation.currentQty.toLocaleString('fr-FR')}</span>
                        <ArrowRight className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                        <strong className="text-emerald-400">
                          {bourseSimulation.nextQty.toLocaleString('fr-FR')}
                        </strong>
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">
                        PRU ({bourseSimulation.currency})
                      </span>
                      <span className="font-mono tabular-nums text-zinc-100 inline-flex items-center gap-1.5">
                        <span>
                          {fmtMoney(
                            bourseSimulation.currentPru,
                            bourseSimulation.currency,
                            isPrivate
                          )}
                        </span>
                        <ArrowRight className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                        <strong className="text-emerald-400">
                          {fmtMoney(
                            bourseSimulation.nextPru,
                            bourseSimulation.currency,
                            isPrivate
                          )}
                        </strong>
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-1 border-t border-zinc-800">
                      <span>Impact automatique poche cash</span>
                      <span className="font-mono">0,00 € (gestion manuelle)</span>
                    </div>
                  </div>
                )}

                {bourseSimulation.errors.length > 0 ? (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 space-y-1.5 text-rose-200"
                  >
                    <div className="flex items-center gap-2 font-semibold text-rose-300">
                      <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Validation bloquée</span>
                    </div>
                    <ul className="list-disc pl-4 space-y-1">
                      {bourseSimulation.errors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2 text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Contrôles chronologiques et métier conformes.</span>
                  </div>
                )}
              </CardContent>
            </div>

            <div className="p-6 pt-0">
              <button
                type="button"
                disabled={bourseSimulation.errors.length > 0}
                onClick={handleConfirmBourseOrCash}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
              >
                {effectiveEditingTx
                  ? 'Enregistrer la modification'
                  : 'Valider et enregistrer localement'}
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* ====================================================================
          ONGLET 2 : CRYPTOMONNAIES (3 colonnes)
         ==================================================================== */}
      {activeTab === 'CRYPTO' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Colonne 1 */}
          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">1. Actif &amp; Mode</CardTitle>
              <CardDescription className="text-xs">
                Sélection de la cryptomonnaie et opérations récentes
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-zinc-300">Actif</span>
                <div className="inline-flex rounded-md bg-zinc-950 border border-zinc-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setCryptoMode('existing')}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      cryptoMode === 'existing' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'
                    }`}
                  >
                    Existant
                  </button>
                  <button
                    type="button"
                    onClick={() => setCryptoMode('new')}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      cryptoMode === 'new' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'
                    }`}
                  >
                    Nouvel actif
                  </button>
                </div>
              </div>

              {cryptoMode === 'existing' ? (
                <select
                  aria-label="Actif crypto existant"
                  value={cryptoSymbol}
                  onChange={(e) => setCryptoSymbol(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                >
                  {state.cryptoAssets.map((a) => (
                    <option key={a.id} value={a.symbol}>
                      {a.symbol} — {a.name} ({a.qty} unités)
                    </option>
                  ))}
                </select>
              ) : (
                <div className="space-y-2">
                  <input
                    type="text"
                    placeholder="Symbole (ex. LINK)"
                    value={newCryptoSymbol}
                    onChange={(e) => setNewCryptoSymbol(e.target.value)}
                    className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono uppercase text-zinc-100"
                  />
                  <input
                    type="text"
                    placeholder="Nom (ex. Chainlink)"
                    value={newCryptoName}
                    onChange={(e) => setNewCryptoName(e.target.value)}
                    className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="crypto-optype" className="block font-medium text-zinc-300">
                  Type d&apos;opération
                </label>
                <select
                  id="crypto-optype"
                  value={cryptoOpType}
                  onChange={(e) => setCryptoOpType(e.target.value as MockCryptoOpType)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                >
                  <option value="BUY_DCA">Achat DCA</option>
                  <option value="SELL_CMP">Vente CMP</option>
                  <option value="SET_BALANCE">Ajustement d&apos;inventaire / Staking</option>
                </select>
              </div>

              <div className="pt-2 border-t border-zinc-800 space-y-2">
                <div className="font-medium text-zinc-300">Dernières opérations Crypto</div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {activeCryptoTxs.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-2 rounded-lg bg-zinc-950/70 border border-zinc-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-200 truncate">
                          {tx.ticker} · {tx.opType}
                        </div>
                        <div className="text-[11px] font-mono text-zinc-400">
                          {tx.date} · {tx.qty} · {formatEURGlobal(tx.totalAmount)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCryptoTxId(tx.id);
                            setCryptoMode('existing');
                            setCryptoSymbol(tx.ticker ?? 'BTC');
                            setCryptoOpType(tx.opType as MockCryptoOpType);
                            setCryptoDate(tx.date);
                            setCryptoQty(String(tx.qty ?? 0));
                            setCryptoTotalEur(String(tx.totalAmount));
                            setCryptoNote(tx.note ?? '');
                          }}
                          className="p-1.5 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                          title="Modifier cette saisie"
                        >
                          <Edit3 className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteCryptoTx(tx)}
                          className="p-1.5 rounded bg-zinc-900 hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                          title="Supprimer cette saisie"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Colonne 2 */}
          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">2. Détails &amp; Montants EUR</CardTitle>
              <CardDescription className="text-xs">
                Suivi de quantité et coût d&apos;achat EUR
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3.5 text-xs">
              <div className="space-y-1.5">
                <label htmlFor="crypto-date" className="block font-medium text-zinc-300">
                  Date
                </label>
                <input
                  id="crypto-date"
                  type="date"
                  value={cryptoDate}
                  onChange={(e) => setCryptoDate(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="crypto-qty" className="block font-medium text-zinc-300">
                  {cryptoOpType === 'SET_BALANCE' ? 'Nouvelle quantité totale' : 'Quantité'}
                </label>
                <input
                  id="crypto-qty"
                  type="number"
                  step="0.000001"
                  value={cryptoQty}
                  onChange={(e) => setCryptoQty(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                />
              </div>

              {cryptoOpType === 'BUY_DCA' && (
                <div className="space-y-1.5">
                  <label htmlFor="crypto-total" className="block font-medium text-zinc-300">
                    Montant investi (EUR)
                  </label>
                  <input
                    id="crypto-total"
                    type="number"
                    step="0.01"
                    value={cryptoTotalEur}
                    onChange={(e) => setCryptoTotalEur(e.target.value)}
                    className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="crypto-note" className="block font-medium text-zinc-300">
                  Note (optionnelle)
                </label>
                <input
                  id="crypto-note"
                  type="text"
                  placeholder="Ex. DCA mensuel ou récompense staking"
                  value={cryptoNote}
                  onChange={(e) => setCryptoNote(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                />
              </div>
            </CardContent>
          </Card>

          {/* Colonne 3 */}
          <Card className="lg:col-span-4 flex flex-col justify-between">
            <div>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold">3. Contrôle &amp; Simulation CMP</CardTitle>
                <CardDescription className="text-xs">
                  Impact immédiat sur le stock et le coût d&apos;achat
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-xs">
                <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Quantité {cryptoSimulation.sym}</span>
                    <span className="font-mono tabular-nums text-zinc-100 inline-flex items-center gap-1.5">
                      <span>{cryptoSimulation.currentQty}</span>
                      <ArrowRight className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                      <strong className="text-emerald-400">{cryptoSimulation.nextQty}</strong>
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Coût d&apos;achat EUR</span>
                    <span className="font-mono tabular-nums text-zinc-100 inline-flex items-center gap-1.5">
                      <span>{formatEURGlobal(cryptoSimulation.currentCostEur)}</span>
                      <ArrowRight className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                      <strong className="text-emerald-400">
                        {formatEURGlobal(cryptoSimulation.nextCostEur)}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">CMP unitaire EUR</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {formatEURGlobal(cryptoSimulation.currentCmp)} →{' '}
                      {formatEURGlobal(cryptoSimulation.nextCmp)}
                    </span>
                  </div>
                </div>

                {cryptoSimulation.errors.length > 0 ? (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 space-y-1 text-rose-200"
                  >
                    {cryptoSimulation.errors.map((err, i) => (
                      <div key={i}>{err}</div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2 text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Opération crypto prête à être enregistrée.</span>
                  </div>
                )}
              </CardContent>
            </div>

            <div className="p-6 pt-0">
              <button
                type="button"
                disabled={cryptoSimulation.errors.length > 0}
                onClick={() => {
                  onSubmitCrypto({
                    editingId: editingCryptoTxId ?? undefined,
                    symbol: cryptoSimulation.sym,
                    name:
                      cryptoMode === 'existing'
                        ? state.cryptoAssets.find((a) => a.symbol === cryptoSimulation.sym)
                            ?.name ?? cryptoSimulation.sym
                        : newCryptoName.trim() || cryptoSimulation.sym,
                    opType: cryptoOpType,
                    date: cryptoDate,
                    qty: Number(cryptoQty) || 0,
                    totalAmountEur:
                      cryptoOpType === 'BUY_DCA' ? Number(cryptoTotalEur) || 0 : 0,
                    note: cryptoNote.trim() || undefined,
                  });
                  setEditingCryptoTxId(null);
                  setFeedbackMessage(
                    `Opération Crypto (${cryptoSimulation.sym}) enregistrée localement.`
                  );
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                {editingCryptoTxId ? 'Mettre à jour la saisie' : 'Valider l’opération Crypto'}
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* ====================================================================
          ONGLET 3 : HORS-BOURSE & AV (3 colonnes)
         ==================================================================== */}
      {activeTab === 'HORS_BOURSE' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">1. Compte Hors-Bourse &amp; AV</CardTitle>
              <CardDescription className="text-xs">
                Mise à jour du dernier solde (sans historique ligne par ligne)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label htmlFor="offmarket-account" className="block font-medium text-zinc-300">
                  Compte actif
                </label>
                <select
                  id="offmarket-account"
                  value={offMarketAccountId}
                  onChange={(e) => setOffMarketAccountId(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                >
                  {activeOffMarketAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.locked ? 'Bloqué' : 'Disponible'}
                      {acc.currency !== 'EUR' ? ` · ${acc.currency}` : ''})
                    </option>
                  ))}
                </select>
              </div>

              <label
                htmlFor="offmarket-native-usd"
                className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 hover:border-zinc-700 cursor-pointer transition-colors"
              >
                <input
                  id="offmarket-native-usd"
                  type="checkbox"
                  checked={offMarketIsUsd}
                  onChange={(e) => handleToggleOffMarketUsd(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-600 bg-zinc-900 accent-amber-400 cursor-pointer shrink-0"
                />
                <span className="space-y-0.5">
                  <span className="block font-medium text-zinc-200">
                    Compte nativement en USD ($)
                  </span>
                  <span className="block text-[11px] text-zinc-400 leading-relaxed">
                    Permet la saisie directe en dollars (ex. UNFCU, Cash USD) avec conversion
                    automatique en € au taux EUR/USD ({eurUsdRate.toFixed(4)}) et double affichage
                    dans la barre latérale.
                  </span>
                </span>
              </label>

              <button
                type="button"
                onClick={onNavigateSettingsAccounts}
                className="w-full py-2 px-3 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-emerald-400 font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Créer un compte hors-bourse dans Paramètres
              </button>
            </CardContent>
          </Card>

          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">2. Nouveau solde</CardTitle>
              <CardDescription className="text-xs">
                Répliqué dans Patrimoine (colonnes G:J uniquement)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3.5 text-xs">
              <div className="space-y-1.5">
                <label htmlFor="offmarket-balance" className="block font-medium text-zinc-300">
                  {offMarketIsUsd ? 'Solde actuel ($ USD)' : 'Solde actuel (€)'}
                </label>
                <input
                  id="offmarket-balance"
                  type="number"
                  step="0.01"
                  value={offMarketBalance}
                  onChange={(e) => setOffMarketBalance(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                />
                {offMarketIsUsd && (
                  <p className="text-[11px] font-mono text-amber-300/90">
                    ≈ {formatEURGlobal(offMarketSimulation.nextBalance)} (taux EUR/USD :{' '}
                    {eurUsdRate.toFixed(4)})
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <label htmlFor="offmarket-date" className="block font-medium text-zinc-300">
                  Date de mise à jour
                </label>
                <input
                  id="offmarket-date"
                  type="date"
                  value={offMarketDate}
                  onChange={(e) => setOffMarketDate(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                />
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-4 flex flex-col justify-between">
            <div>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold">3. Simulation d&apos;écart</CardTitle>
                <CardDescription className="text-xs">
                  Aucune fausse variation quotidienne générée
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Solde précédent</span>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-zinc-300">
                        {formatEURGlobal(offMarketSimulation.prevBalance)}
                      </div>
                      {offMarketSimulation.prevBalanceOrigin !== null && (
                        <div className="text-[11px] text-amber-300/80">
                          {formatUSDGlobal(offMarketSimulation.prevBalanceOrigin)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Nouveau solde</span>
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-semibold text-emerald-400">
                        {formatEURGlobal(offMarketSimulation.nextBalance)}
                      </div>
                      {offMarketSimulation.nextBalanceOrigin !== null && (
                        <div className="text-[11px] font-medium text-amber-300">
                          {formatUSDGlobal(offMarketSimulation.nextBalanceOrigin)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800">
                    <span className="text-zinc-400">Écart</span>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-zinc-200">
                        {formatEURGlobal(offMarketSimulation.deltaEur, { showSign: true })}
                      </div>
                      {offMarketSimulation.deltaOrigin !== null && (
                        <div className="text-[11px] text-amber-300/80">
                          {formatUSDGlobal(offMarketSimulation.deltaOrigin, { showSign: true })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {offMarketSimulation.errors.length > 0 && (
                  <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200">
                    {offMarketSimulation.errors.join(' ')}
                  </div>
                )}
              </CardContent>
            </div>
            <div className="p-6 pt-0">
              <button
                type="button"
                disabled={offMarketSimulation.errors.length > 0}
                onClick={() => {
                  onUpdateOffMarket({
                    accountId: offMarketAccountId,
                    balanceEur: offMarketSimulation.nextBalance,
                    balanceOrigin: offMarketSimulation.nextBalanceOrigin ?? undefined,
                    currency: offMarketIsUsd ? 'USD' : 'EUR',
                    updatedAt: offMarketDate,
                  });
                  setFeedbackMessage(
                    offMarketIsUsd
                      ? 'Solde USD mis à jour localement avec conversion EUR live (Patrimoine G:J en file).'
                      : 'Solde Hors-Bourse mis à jour localement (Patrimoine G:J en file).'
                  );
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                Mettre à jour le solde
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* ====================================================================
          ONGLET 4 : CROWDFUNDING (3 colonnes)
         ==================================================================== */}
      {activeTab === 'CROWDFUNDING' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Colonne 1 */}
          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">1. Projets Crowdfunding</CardTitle>
              <CardDescription className="text-xs">
                Séparation stricte En cours vs Remboursé
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-950 border border-zinc-800">
                <button
                  type="button"
                  onClick={() => setCfMode('update')}
                  className={`py-1.5 rounded-md font-medium cursor-pointer ${
                    cfMode === 'update' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'
                  }`}
                >
                  Mettre à jour
                </button>
                <button
                  type="button"
                  onClick={() => setCfMode('create')}
                  className={`py-1.5 rounded-md font-medium cursor-pointer ${
                    cfMode === 'create' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'
                  }`}
                >
                  Nouveau projet
                </button>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                  En cours ({activeCfProjects.length})
                </div>
                <div className="space-y-1.5">
                  {activeCfProjects.map((p) => (
                    <div
                      key={p.id}
                      className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${
                        selectedCfProjectId === p.id && cfMode === 'update'
                          ? 'bg-zinc-800/80 border-emerald-500/40'
                          : 'bg-zinc-950/60 border-zinc-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setCfMode('update');
                          setSelectedCfProjectId(p.id);
                        }}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="font-medium text-zinc-100 truncate">{p.name}</div>
                        <div className="text-[11px] font-mono text-zinc-400">
                          {p.platform} · Encours {formatEURGlobal(p.remainingCapital)}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteCfId(p.id)}
                        className="p-1.5 rounded bg-zinc-900 hover:bg-rose-500/20 text-rose-300 cursor-pointer shrink-0"
                        title="Supprimer ce projet"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-zinc-800">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Remboursés ({repaidCfProjects.length})
                </div>
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {repaidCfProjects.map((p) => (
                    <div
                      key={p.id}
                      className="p-2 rounded-lg bg-zinc-950/40 border border-zinc-800/70 flex items-center justify-between gap-2 opacity-80"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-300 truncate">{p.name}</div>
                        <div className="text-[11px] font-mono text-zinc-400">
                          Remboursé · Intérêts {formatEURGlobal(p.realizedInterest)}
                        </div>
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[10px] font-semibold shrink-0">
                        REPAID
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Colonne 2 */}
          <Card className="lg:col-span-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">
                {cfMode === 'create' ? '2. Caractéristiques du projet' : '2. Encaissement / Remboursement'}
              </CardTitle>
              <CardDescription className="text-xs">
                {cfMode === 'create'
                  ? 'Création complète dans le portefeuille Crowdfunding'
                  : selectedCfProject?.name ?? 'Sélectionnez un projet'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {cfMode === 'create' ? (
                <>
                  <input
                    type="text"
                    placeholder="Nom du projet immobilier"
                    value={cfName}
                    onChange={(e) => setCfName(e.target.value)}
                    className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                  />
                  <input
                    type="text"
                    placeholder="Plateforme (ClubFunding, Raizers...)"
                    value={cfPlatform}
                    onChange={(e) => setCfPlatform(e.target.value)}
                    className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="cf-cap" className="text-zinc-400">
                        Capital initial (€)
                      </label>
                      <input
                        id="cf-cap"
                        type="number"
                        value={cfInitialAmount}
                        onChange={(e) => setCfInitialAmount(e.target.value)}
                        className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="cf-rate" className="text-zinc-400">
                        Taux annuel (%)
                      </label>
                      <input
                        id="cf-rate"
                        type="number"
                        step="0.1"
                        value={cfAnnualRate}
                        onChange={(e) => setCfAnnualRate(e.target.value)}
                        className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="cf-start" className="text-zinc-400">
                        Date début
                      </label>
                      <input
                        id="cf-start"
                        type="date"
                        value={cfStartDate}
                        onChange={(e) => setCfStartDate(e.target.value)}
                        className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="cf-end" className="text-zinc-400">
                        Échéance prévue
                      </label>
                      <input
                        id="cf-end"
                        type="date"
                        value={cfEndDate}
                        onChange={(e) => setCfEndDate(e.target.value)}
                        className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="cf-int" className="block font-medium text-zinc-300">
                      Intérêts perçus (€)
                    </label>
                    <input
                      id="cf-int"
                      type="number"
                      step="0.01"
                      value={cfInterestReceived}
                      onChange={(e) => setCfInterestReceived(e.target.value)}
                      className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="cf-repay" className="block font-medium text-zinc-300">
                      Capital remboursé (€)
                    </label>
                    <input
                      id="cf-repay"
                      type="number"
                      step="0.01"
                      value={cfCapitalRepaid}
                      onChange={(e) => setCfCapitalRepaid(e.target.value)}
                      className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                    />
                    <p className="text-[11px] text-zinc-400">
                      Dès que l&apos;encours atteint 0,00 €, le projet passe automatiquement au statut{' '}
                      <strong>Remboursé (REPAID)</strong>.
                    </p>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Colonne 3 */}
          <Card className="lg:col-span-4 flex flex-col justify-between">
            <div>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold">3. Simulation d&apos;encours</CardTitle>
                <CardDescription className="text-xs">
                  Passage automatique en Remboursé à 0,00 €
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Encours avant</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {formatEURGlobal(cfSimulation.prevRemaining)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Encours après</span>
                    <span className="font-mono tabular-nums font-semibold text-emerald-400">
                      {formatEURGlobal(cfSimulation.nextRemaining)}
                    </span>
                  </div>
                  {cfMode === 'update' && cfSimulation.willBecomeRepaid && (
                    <div className="pt-1 border-t border-zinc-800 text-emerald-300 font-medium">
                      Statut résultant : Remboursé (REPAID) — intérêts conservés dans l&apos;historique
                    </div>
                  )}
                </div>

                {cfSimulation.errors.length > 0 && (
                  <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200">
                    {cfSimulation.errors.join(' ')}
                  </div>
                )}
              </CardContent>
            </div>
            <div className="p-6 pt-0">
              <button
                type="button"
                disabled={cfSimulation.errors.length > 0}
                onClick={() => {
                  onUpsertCrowdfunding({
                    mode: cfMode,
                    projectId: selectedCfProject?.id,
                    name: cfName.trim(),
                    platform: cfPlatform.trim(),
                    initialAmount: Number(cfInitialAmount) || 0,
                    annualRate: Number(cfAnnualRate) || 0,
                    startDate: cfStartDate,
                    endDate: cfEndDate,
                    interestReceived: Number(cfInterestReceived) || 0,
                    capitalRepaid: Number(cfCapitalRepaid) || 0,
                  });
                  setFeedbackMessage(
                    cfMode === 'create'
                      ? 'Nouveau projet Crowdfunding créé localement.'
                      : 'Projet Crowdfunding mis à jour.'
                  );
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                {cfMode === 'create' ? 'Créer le projet' : 'Enregistrer la mise à jour'}
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* Confirmation suppression Crypto */}
      <NativeDialog
        isOpen={pendingDeleteCryptoTx !== null}
        onClose={() => setPendingDeleteCryptoTx(null)}
        ariaLabel="Supprimer l'opération crypto"
        className="w-full max-w-md"
      >
        {pendingDeleteCryptoTx && (
          <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4 text-zinc-100">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-base font-semibold">Supprimer cette opération Crypto ?</h2>
                <p className="text-xs text-zinc-400">
                  {pendingDeleteCryptoTx.date} · {pendingDeleteCryptoTx.ticker} ·{' '}
                  {pendingDeleteCryptoTx.opType}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteCryptoTx(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-xs font-medium cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteCryptoTx(pendingDeleteCryptoTx.id);
                  setPendingDeleteCryptoTx(null);
                  setFeedbackMessage('Opération Crypto supprimée.');
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
              >
                Supprimer
              </button>
            </div>
          </div>
        )}
      </NativeDialog>

      {/* Confirmation suppression projet Crowdfunding */}
      <NativeDialog
        isOpen={pendingDeleteCfId !== null}
        onClose={() => setPendingDeleteCfId(null)}
        ariaLabel="Supprimer le projet Crowdfunding"
        className="w-full max-w-md"
      >
        {pendingDeleteCfId && (
          <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4 text-zinc-100">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-base font-semibold">Supprimer ce projet Crowdfunding ?</h2>
                <p className="text-xs text-zinc-400">
                  Action réservée à la correction d&apos;une erreur de saisie.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteCfId(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-xs font-medium cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteCrowdfundingProject(pendingDeleteCfId);
                  setPendingDeleteCfId(null);
                  setFeedbackMessage('Projet Crowdfunding supprimé.');
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
              >
                Confirmer la suppression
              </button>
            </div>
          </div>
        )}
      </NativeDialog>
    </div>
  );
};

export interface LiveUnifiedEntryPortalProps {
  initialTab?: PortalTabId;
  initialAccountId?: string;
  initialOpType?: MockOpType;
  editingTransaction?: MockTransaction | null;
  onCancelEdit?: () => void;
  onNavigateSettingsAccounts?: () => void;
  onMutated?: () => void;
}

export const LEDGER_UPDATED_EVENT = 'findash:ledger-updated';

interface ServerLedgerSummaryResponse {
  success: boolean;
  dataSourceMode: 'sheets' | 'local_master';
  lastFrozenSnapshotDate: string | null;
  ledger: {
    accounts: Array<{
      id: string;
      name: string;
      type: MockAccount['type'];
      scope: MockAccount['scope'];
      locked: boolean;
      currency: string;
      status: MockAccount['status'];
      createdAt: string;
      closedAt?: string;
      sheetTabName: string;
    }>;
    transactions: MockTransaction[];
    offMarketBalances: Array<{
      accountId: string;
      balanceEur: number;
      balanceOrigin?: number;
      currency?: 'EUR' | 'USD' | 'GBP' | 'CHF';
      updatedAt: string;
    }>;
    crowdfundingProjects: V450MockState['crowdfundingProjects'];
  };
  marketData?: {
    fxRates?: Record<string, number>;
  };
  summary: {
    accountsById: Record<
      string,
      {
        positions: Array<{
          accountId: string;
          ticker: string;
          name: string;
          tickerYahoo: string;
          currency: string;
          qty: number;
          pruOrigin: number;
          currentPriceOrigin: number;
          dailyChangeEur: number;
          isStaleQuote: boolean;
        }>;
        cryptoPositions: Array<{
          symbol: string;
          name: string;
          qty: number;
          costEur: number;
          priceEur: number;
          dailyChangePct: number | null;
        }>;
      }
    >;
  };
  syncState: V450MockState['syncState'];
}

function mapServerSummaryToPortalState(payload: ServerLedgerSummaryResponse): V450MockState {
  const accounts: MockAccount[] = payload.ledger.accounts.map((a) => ({
    ...a,
    currency: (a.currency === 'USD' || a.currency === 'GBP' || a.currency === 'CHF'
      ? a.currency
      : 'EUR') as MockAccount['currency'],
    isQuoted: a.type === 'STOCK_PORTFOLIO' || a.type === 'CRYPTO',
  }));

  const positions: MockPosition[] = [];
  const cryptoAssets: MockCryptoAsset[] = [];

  for (const acc of accounts) {
    const val = payload.summary.accountsById[acc.id];
    if (!val) continue;
    for (const p of val.positions ?? []) {
      positions.push({
        id: `${p.accountId}_${p.ticker}`,
        accountId: p.accountId,
        ticker: p.ticker,
        name: p.name,
        tickerYahoo: p.tickerYahoo,
        qty: p.qty,
        pruOrigin: p.pruOrigin,
        currency: (p.currency === 'USD' || p.currency === 'GBP' || p.currency === 'CHF'
          ? p.currency
          : 'EUR') as MockPosition['currency'],
        currentPriceOrigin: p.currentPriceOrigin,
        dailyChangeOrigin: 0,
        isStaleQuote: p.isStaleQuote,
        quoteAsOfIso: new Date().toISOString(),
      });
    }
    for (const c of val.cryptoPositions ?? []) {
      cryptoAssets.push({
        id: `crypto_${c.symbol}`,
        symbol: c.symbol,
        name: c.name,
        qty: c.qty,
        costEur: c.costEur,
        priceEur: c.priceEur,
        priceUsd: round2(c.priceEur * 1.08),
        dailyChangePct: c.dailyChangePct ?? 0,
      });
    }
  }

  return {
    dataSourceMode: payload.dataSourceMode === 'local_master' ? 'local_master' : 'sheets_preview',
    reconciliationPreviewLoaded: false,
    reconciliationPreBackupCreated: null,
    acknowledgedDiscrepancyIds: [],
    accounts,
    positions,
    transactions: payload.ledger.transactions,
    cryptoAssets,
    offMarketBalances: payload.ledger.offMarketBalances,
    crowdfundingProjects: payload.ledger.crowdfundingProjects,
    annualDividendsEur: 0,
    syncState: {
      ...payload.syncState,
      lastSuccessAt: payload.syncState.lastSuccessAt ?? '',
    },
    backups: [],
    reconciliationLevel1: [],
    reconciliationLevel2: [],
  };
}

/**
 * Version connectée aux endpoints REST `/api/ledger/*` et `/api/accounts` (Jalon 5).
 */
export const LiveUnifiedEntryPortal: React.FC<LiveUnifiedEntryPortalProps> = ({
  initialTab = 'BOURSE',
  initialAccountId,
  initialOpType,
  editingTransaction = null,
  onCancelEdit,
  onNavigateSettingsAccounts,
  onMutated,
}) => {
  const [liveState, setLiveState] = useState<V450MockState | null>(null);
  const [liveFxRates, setLiveFxRates] = useState<Record<string, number> | undefined>(undefined);
  const [lastFrozenDate, setLastFrozenDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const loadSummary = React.useCallback(async () => {
    try {
      const res = await apiFetch('/api/ledger/summary', { cache: 'no-store' });
      const json = (await res.json()) as ServerLedgerSummaryResponse & { error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setLiveState(mapServerSummaryToPortalState(json));
      setLiveFxRates(json.marketData?.fxRates);
      setLastFrozenDate(json.lastFrozenSnapshotDate ?? null);
      setErrorMsg(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors du chargement du Ledger.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
    const handler = () => {
      void loadSummary();
    };
    window.addEventListener(LEDGER_UPDATED_EVENT, handler);
    return () => window.removeEventListener(LEDGER_UPDATED_EVENT, handler);
  }, [loadSummary]);

  const notifyMutated = (message: string) => {
    setErrorMsg(null);
    setNoticeMsg(message);
    window.dispatchEvent(new CustomEvent(LEDGER_UPDATED_EVENT));
    onMutated?.();
  };

  if (loading && !liveState) {
    return (
      <div className="p-6 rounded-xl bg-zinc-900/60 border border-zinc-800 text-xs text-zinc-400">
        Chargement du Portail de Saisie Unifié…
      </div>
    );
  }

  if (!liveState) {
    return (
      <div role="alert" className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
        {errorMsg || 'Impossible de charger le Ledger serveur.'}
      </div>
    );
  }

  if (liveState.accounts.length === 0) {
    return (
      <div className="p-6 rounded-2xl bg-zinc-900/60 border border-zinc-800 space-y-3 text-xs">
        <h2 className="text-base font-semibold text-zinc-100">
          Aucun compte actif dans le Ledger local
        </h2>
        <p className="text-zinc-400">
          Importez vos données depuis <code className="font-mono">FinDash_Master</code> ou créez un
          premier compte dans l&apos;onglet <strong>Comptes, Bascule &amp; Sync (v4.5.0)</strong>.
        </p>
        {onNavigateSettingsAccounts && (
          <button
            type="button"
            onClick={onNavigateSettingsAccounts}
            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold cursor-pointer"
          >
            Ouvrir Comptes &amp; Bascule
          </button>
        )}
      </div>
    );
  }

  return (
    <UnifiedEntryPortal
      state={liveState}
      fxRatesOverride={liveFxRates}
      lastFrozenSnapshotDate={lastFrozenDate}
      showDemoTriggers={false}
      externalError={errorMsg}
      externalNotice={noticeMsg}
      initialTab={initialTab}
      initialAccountId={initialAccountId}
      initialOpType={initialOpType}
      editingTransaction={editingTransaction}
      onCancelEdit={() => onCancelEdit?.()}
      onNavigateSettingsAccounts={() => onNavigateSettingsAccounts?.()}
      onSubmitBourseOrCash={async (payload) => {
        setErrorMsg(null);
        setNoticeMsg(null);
        try {
          // Vérification via POST /api/ledger/simulate avant écriture
          const simBody = {
            mode: payload.editingId ? 'update' : 'create',
            targetTxId: payload.editingId,
            candidateTx: {
              accountId: payload.accountId,
              universe: payload.universe,
              date: payload.date,
              opType: payload.opType,
              ticker: payload.ticker,
              name: payload.name,
              tickerYahoo: payload.tickerYahoo,
              qty: payload.qty,
              price: payload.price,
              fee: payload.fee,
              ratio: payload.ratio,
              totalAmount: payload.totalAmount,
              currency: payload.currency,
              fxRate: payload.fxRate,
              note: payload.note,
            },
          };
          const simRes = await apiFetch('/api/ledger/simulate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(simBody),
          });
          const simJson = (await simRes.json()) as {
            success: boolean;
            error?: string;
            simulation?: { ok: boolean; errors: string[] };
          };
          if (!simRes.ok || !simJson.success || (simJson.simulation && !simJson.simulation.ok)) {
            throw new Error(
              simJson.simulation?.errors?.join(' ') || simJson.error || 'Simulation invalide.'
            );
          }

          const url = payload.editingId
            ? `/api/ledger/transactions/${encodeURIComponent(payload.editingId)}`
            : '/api/ledger/transactions';
          const res = await apiFetch(url, {
            method: payload.editingId ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(simBody.candidateTx),
          });
          const json = (await res.json()) as {
            success: boolean;
            error?: string;
            warningBeforeFrozenSnapshot?: boolean;
          };
          if (!res.ok || !json.success) {
            throw new Error(json.error || `HTTP ${res.status}`);
          }
          await loadSummary();
          onCancelEdit?.();
          notifyMutated(
            json.warningBeforeFrozenSnapshot
              ? 'Opération enregistrée dans le Ledger local (les arrêtés mensuels passés restent inchangés).'
              : 'Opération enregistrée dans le Ledger local · Réplication FinDash_Master programmée.'
          );
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
        }
      }}
      onSubmitCrypto={async (payload) => {
        setErrorMsg(null);
        setNoticeMsg(null);
        const cryptoAccount = liveState.accounts.find((a) => a.type === 'CRYPTO');
        if (!cryptoAccount) {
          setErrorMsg('Aucun compte Crypto actif trouvé dans le Ledger.');
          return;
        }
        try {
          const url = payload.editingId
            ? `/api/ledger/transactions/${encodeURIComponent(payload.editingId)}`
            : '/api/ledger/transactions';
          const res = await apiFetch(url, {
            method: payload.editingId ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              accountId: cryptoAccount.id,
              universe: 'CRYPTO',
              date: payload.date,
              opType: payload.opType,
              ticker: payload.symbol,
              name: payload.name,
              qty: payload.qty,
              totalAmount: payload.totalAmountEur,
              currency: 'EUR',
              note: payload.note,
            }),
          });
          const json = (await res.json()) as { success: boolean; error?: string };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadSummary();
          notifyMutated(`Opération Crypto (${payload.symbol}) enregistrée dans le Ledger local.`);
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur opération Crypto.');
        }
      }}
      onDeleteCryptoTx={async (txId) => {
        setErrorMsg(null);
        try {
          const res = await apiFetch(`/api/ledger/transactions/${encodeURIComponent(txId)}`, {
            method: 'DELETE',
          });
          const json = (await res.json()) as { success: boolean; error?: string };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadSummary();
          notifyMutated('Opération Crypto supprimée.');
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur suppression Crypto.');
        }
      }}
      onUpdateOffMarket={async (payload) => {
        setErrorMsg(null);
        try {
          const res = await apiFetch(
            `/api/ledger/off-market/${encodeURIComponent(payload.accountId)}`,
            {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                balanceEur: payload.balanceEur,
                balanceOrigin: payload.balanceOrigin,
                currency: payload.currency,
                updatedAt: payload.updatedAt,
              }),
            }
          );
          const json = (await res.json()) as { success: boolean; error?: string };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadSummary();
          notifyMutated('Solde Hors-Bourse mis à jour (Patrimoine G:J en file).');
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur mise à jour Hors-Bourse.');
        }
      }}
      onUpsertCrowdfunding={async (payload) => {
        setErrorMsg(null);
        const cfAcc = liveState.accounts.find((a) => a.type === 'CROWDFUNDING');
        try {
          if (payload.mode === 'create') {
            if (!cfAcc) {
              throw new Error('Aucun compte Crowdfunding actif trouvé.');
            }
            const res = await apiFetch('/api/ledger/crowdfunding', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                accountId: cfAcc.id,
                name: payload.name,
                platform: payload.platform,
                initialAmount: payload.initialAmount,
                startDate: payload.startDate,
                annualRate: payload.annualRate,
                endDate: payload.endDate,
              }),
            });
            const json = (await res.json()) as { success: boolean; error?: string };
            if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          } else if (payload.projectId) {
            const res = await apiFetch(
              `/api/ledger/crowdfunding/${encodeURIComponent(payload.projectId)}`,
              {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  interestReceived: payload.interestReceived,
                  capitalRepaid: payload.capitalRepaid,
                }),
              }
            );
            const json = (await res.json()) as { success: boolean; error?: string };
            if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          }
          await loadSummary();
          notifyMutated('Portefeuille Crowdfunding mis à jour.');
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur Crowdfunding.');
        }
      }}
      onDeleteCrowdfundingProject={async (projectId) => {
        setErrorMsg(null);
        try {
          const res = await apiFetch(
            `/api/ledger/crowdfunding/${encodeURIComponent(projectId)}`,
            { method: 'DELETE' }
          );
          const json = (await res.json()) as { success: boolean; error?: string };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadSummary();
          notifyMutated('Projet Crowdfunding supprimé.');
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur suppression Crowdfunding.');
        }
      }}
    />
  );
};

export default UnifiedEntryPortal;
