import {
  EPSILON,
  isQuotedAccountType,
  round2,
  type AccountValuation,
  type CloseEligibility,
  type LedgerData,
  type LedgerTransaction,
  type SimulationPreview,
  type UnifiedPatrimoineSummary,
  type ValuationMarketData,
} from './portfolioTypes';
import {
  computeAccountValuation,
  computeCashPocketOrigin,
  normalizeCrowdfundingProject,
  replayBourseTicker,
  replayCryptoAsset,
} from './valuationCalculators';

/**
 * Calcule la consolidation unifiée Foyer vs Suivi Familial (`PEA_Cassio` / `PEA_Orphee`).
 * Les comptes `family_children` sont strictement exclus du patrimoine foyer et de Bilan Vivant.
 */
export function computeUnifiedPatrimoineSummary(
  ledger: LedgerData,
  marketData: ValuationMarketData
): UnifiedPatrimoineSummary {
  const accountsById: Record<string, AccountValuation> = {};
  const householdEnvelopes: AccountValuation[] = [];
  const childAccounts: AccountValuation[] = [];

  let householdTotal = 0;
  let equitiesTotalEur = 0;
  let cryptoTotalEur = 0;
  let crowdfundingTotalEur = 0;
  let offMarketTotalEur = 0;
  let householdDailyChange = 0;
  let availableEur = 0;
  let blockedEur = 0;

  let childTotal = 0;
  let childStocks = 0;
  let childCash = 0;
  let childDaily = 0;

  for (const account of ledger.accounts) {
    const val = computeAccountValuation(ledger, account, marketData);
    accountsById[account.id] = val;

    if (account.status !== 'active') continue;

    if (account.scope === 'family_children') {
      childAccounts.push(val);
      childTotal += val.totalValueEur;
      childStocks += val.stocksValueEur;
      childCash += val.cashEur;
      childDaily += val.dailyChangeEur;
      continue;
    }

    householdEnvelopes.push(val);
    householdTotal += val.totalValueEur;
    if (account.locked) {
      blockedEur += val.totalValueEur;
    } else {
      availableEur += val.totalValueEur;
    }

    if (isQuotedAccountType(account.type)) {
      householdDailyChange += val.dailyChangeEur;
    }

    if (account.type === 'STOCK_PORTFOLIO') {
      equitiesTotalEur += val.totalValueEur;
    } else if (account.type === 'CRYPTO') {
      cryptoTotalEur += val.totalValueEur;
    } else if (account.type === 'CROWDFUNDING') {
      crowdfundingTotalEur += val.totalValueEur;
    } else {
      offMarketTotalEur += val.totalValueEur;
    }
  }

  const roundedHouseholdTotal = round2(householdTotal);
  const roundedHouseholdDaily = round2(householdDailyChange);
  const prevHousehold = round2(roundedHouseholdTotal - roundedHouseholdDaily);

  const roundedChildTotal = round2(childTotal);
  const roundedChildDaily = round2(childDaily);
  const prevChild = round2(roundedChildTotal - roundedChildDaily);

  return {
    accountsById,
    household: {
      totalValueEur: roundedHouseholdTotal,
      equitiesTotalEur: round2(equitiesTotalEur),
      cryptoTotalEur: round2(cryptoTotalEur),
      crowdfundingTotalEur: round2(crowdfundingTotalEur),
      offMarketTotalEur: round2(offMarketTotalEur),
      dailyChangeEur: roundedHouseholdDaily,
      dailyChangePct:
        prevHousehold > 0 ? round2((roundedHouseholdDaily / prevHousehold) * 100) : null,
      availableEur: round2(availableEur),
      blockedEur: round2(blockedEur),
      bilanVivantEnvelopes: householdEnvelopes,
    },
    familyChildren: {
      accounts: childAccounts,
      totalValueEur: roundedChildTotal,
      stocksValueEur: round2(childStocks),
      cashEur: round2(childCash),
      dailyChangeEur: roundedChildDaily,
      dailyChangePct: prevChild > 0 ? round2((roundedChildDaily / prevChild) * 100) : null,
    },
  };
}

export function getLastFrozenSnapshotDate(ledger: LedgerData): string | null {
  if (ledger.monthlySnapshots.length === 0) return null;
  let latest = ledger.monthlySnapshots[0].date;
  for (const snap of ledger.monthlySnapshots) {
    if (snap.date > latest) latest = snap.date;
  }
  return latest;
}

function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

export function simulateTransactionMutation(
  ledger: LedgerData,
  params: {
    mode: 'create' | 'update' | 'delete';
    candidateTx?: LedgerTransaction;
    targetTxId?: string;
  }
): SimulationPreview {
  const errors: string[] = [];
  const lastFrozenSnapshotDate = getLastFrozenSnapshotDate(ledger);

  const existingTx = params.targetTxId
    ? ledger.transactions.find((t) => t.id === params.targetTxId)
    : undefined;

  if ((params.mode === 'update' || params.mode === 'delete') && !existingTx) {
    return {
      ok: false,
      errors: ['Opération introuvable dans le Ledger.'],
      warningBeforeFrozenSnapshot: false,
      lastFrozenSnapshotDate,
      before: { qty: 0, pruOrCmp: 0, cashOrigin: 0 },
      after: { qty: 0, pruOrCmp: 0, cashOrigin: 0 },
    };
  }

  const txRef = params.mode === 'delete' ? existingTx! : params.candidateTx!;
  const account = ledger.accounts.find((a) => a.id === txRef.accountId);
  if (!account) {
    errors.push('Compte cible introuvable.');
  } else if (account.status === 'closed' && params.mode !== 'delete') {
    errors.push('Impossible de saisir ou modifier une opération sur un compte clos.');
  }

  const warningBeforeFrozenSnapshot = Boolean(
    lastFrozenSnapshotDate &&
      ((txRef.date && txRef.date <= lastFrozenSnapshotDate) ||
        (existingTx?.date && existingTx.date <= lastFrozenSnapshotDate))
  );

  if (params.mode !== 'delete') {
    if (!isValidIsoDate(txRef.date)) {
      errors.push('Date invalide : format AAAA-MM-JJ requis.');
    }

    if (txRef.universe === 'BOURSE') {
      if (!txRef.ticker || !txRef.ticker.trim()) {
        errors.push('Le ticker du titre est obligatoire.');
      }
      if (txRef.opType === 'SPLIT' || txRef.opType === 'REGROUPEMENT') {
        if (!txRef.ratio || !Number.isFinite(txRef.ratio) || txRef.ratio <= 0) {
          errors.push('Le ratio Split / Regroupement doit être strictement supérieur à 0.');
        }
      } else if (txRef.opType !== 'DIVIDENDE' && txRef.opType !== 'ROMPUS') {
        if (!txRef.qty || !Number.isFinite(txRef.qty) || txRef.qty <= 0) {
          errors.push('La quantité doit être strictement supérieure à 0.');
        }
      } else if (!txRef.totalAmount || !Number.isFinite(txRef.totalAmount) || txRef.totalAmount <= 0) {
        errors.push('Le montant du dividende / rompus doit être strictement supérieur à 0.');
      }
    } else if (txRef.universe === 'CRYPTO') {
      if (!txRef.ticker || !txRef.ticker.trim()) {
        errors.push('Le symbole crypto est obligatoire.');
      }
      const q = Number(txRef.qty ?? NaN);
      if (
        !Number.isFinite(q) ||
        (txRef.opType === 'SET_BALANCE' ? q < 0 : q <= 0)
      ) {
        errors.push('La quantité crypto saisie est invalide.');
      }
    } else if (txRef.universe === 'CASH') {
      const amt = Number(txRef.totalAmount ?? NaN);
      if (!Number.isFinite(amt) || (txRef.opType !== 'AJUSTEMENT' && amt <= 0)) {
        errors.push('Le montant du mouvement cash doit être strictement supérieur à 0.');
      }
    }
  }

  // Construction du jeu de transactions simulé
  let simulatedTransactions = [...ledger.transactions];
  if (params.mode === 'delete' && params.targetTxId) {
    simulatedTransactions = simulatedTransactions.filter((t) => t.id !== params.targetTxId);
  } else if (params.mode === 'update' && params.targetTxId && params.candidateTx) {
    simulatedTransactions = simulatedTransactions.map((t) =>
      t.id === params.targetTxId ? params.candidateTx! : t
    );
  } else if (params.mode === 'create' && params.candidateTx) {
    simulatedTransactions.push(params.candidateTx);
  }

  const cashBefore = computeCashPocketOrigin(ledger.transactions, txRef.accountId);
  const cashAfter = computeCashPocketOrigin(simulatedTransactions, txRef.accountId);

  if (txRef.universe === 'CASH') {
    if (cashAfter < -0.005) {
      errors.push(
        `Solde cash négatif interdit sur ${account?.name ?? txRef.accountId} (${cashAfter} ${txRef.currency}).`
      );
    }
    return {
      ok: errors.length === 0,
      errors,
      warningBeforeFrozenSnapshot,
      lastFrozenSnapshotDate,
      before: { qty: 0, pruOrCmp: 0, cashOrigin: cashBefore },
      after: { qty: 0, pruOrCmp: 0, cashOrigin: cashAfter },
    };
  }

  if (txRef.universe === 'BOURSE' && txRef.ticker?.trim()) {
    const tickersToCheck = new Set<string>([txRef.ticker.trim().toUpperCase()]);
    if (existingTx?.ticker?.trim()) {
      tickersToCheck.add(existingTx.ticker.trim().toUpperCase());
    }

    const primaryTicker = txRef.ticker.trim().toUpperCase();
    const beforePrimary = replayBourseTicker(ledger.transactions, txRef.accountId, primaryTicker);
    const afterPrimary = replayBourseTicker(simulatedTransactions, txRef.accountId, primaryTicker);

    for (const tk of tickersToCheck) {
      const check = replayBourseTicker(simulatedTransactions, txRef.accountId, tk);
      if (!check.ok && check.error) {
        errors.push(check.error);
      }
    }

    return {
      ok: errors.length === 0,
      errors,
      warningBeforeFrozenSnapshot,
      lastFrozenSnapshotDate,
      before: {
        qty: beforePrimary.qty,
        pruOrCmp: round2(beforePrimary.pruOrigin),
        cashOrigin: cashBefore,
      },
      after: {
        qty: afterPrimary.qty,
        pruOrCmp: round2(afterPrimary.pruOrigin),
        cashOrigin: cashAfter,
      },
    };
  }

  if (txRef.universe === 'CRYPTO' && txRef.ticker?.trim()) {
    const sym = txRef.ticker.trim().toUpperCase();
    const beforeCrypto = replayCryptoAsset(ledger.transactions, txRef.accountId, sym);
    const afterCrypto = replayCryptoAsset(simulatedTransactions, txRef.accountId, sym);
    if (!afterCrypto.ok && afterCrypto.error) {
      errors.push(afterCrypto.error);
    }

    return {
      ok: errors.length === 0,
      errors,
      warningBeforeFrozenSnapshot,
      lastFrozenSnapshotDate,
      before: {
        qty: beforeCrypto.qty,
        pruOrCmp: beforeCrypto.cmpEur,
        cashOrigin: cashBefore,
      },
      after: {
        qty: afterCrypto.qty,
        pruOrCmp: afterCrypto.cmpEur,
        cashOrigin: cashAfter,
      },
    };
  }

  return {
    ok: errors.length === 0,
    errors,
    warningBeforeFrozenSnapshot,
    lastFrozenSnapshotDate,
    before: { qty: 0, pruOrCmp: 0, cashOrigin: cashBefore },
    after: { qty: 0, pruOrCmp: 0, cashOrigin: cashAfter },
  };
}

/**
 * Vérifie si un compte peut être clos : exige 0 titre/crypto détenu et 0 solde (cash/hors-bourse/crowdfunding).
 */
export function canCloseAccount(ledger: LedgerData, accountId: string): CloseEligibility {
  const account = ledger.accounts.find((a) => a.id === accountId);
  if (!account) {
    return { canClose: false, reason: 'Compte introuvable.' };
  }
  if (account.status === 'closed') {
    return { canClose: false, reason: 'Ce compte est déjà clos.' };
  }

  if (account.type === 'STOCK_PORTFOLIO') {
    const cash = computeCashPocketOrigin(ledger.transactions, account.id);
    if (Math.abs(cash) >= 0.01) {
      return {
        canClose: false,
        reason: `Clôture refusée : la poche de cash vaut encore ${cash.toFixed(2)} ${account.currency}.`,
      };
    }
    const tickers = new Set<string>();
    for (const tx of ledger.transactions) {
      if (tx.accountId === account.id && tx.universe === 'BOURSE' && tx.ticker?.trim()) {
        tickers.add(tx.ticker.trim().toUpperCase());
      }
    }
    for (const tk of tickers) {
      const res = replayBourseTicker(ledger.transactions, account.id, tk);
      if (res.qty > EPSILON) {
        return {
          canClose: false,
          reason: `Clôture refusée : il reste ${res.qty} titre(s) ${tk} sur ce compte.`,
        };
      }
    }
    return { canClose: true };
  }

  if (account.type === 'CRYPTO') {
    const symbols = new Set<string>();
    for (const tx of ledger.transactions) {
      if (tx.accountId === account.id && tx.universe === 'CRYPTO' && tx.ticker?.trim()) {
        symbols.add(tx.ticker.trim().toUpperCase());
      }
    }
    for (const sym of symbols) {
      const res = replayCryptoAsset(ledger.transactions, account.id, sym);
      if (res.qty > EPSILON) {
        return {
          canClose: false,
          reason: `Clôture refusée : il reste ${res.qty} ${sym} détenu(s) sur ce compte.`,
        };
      }
    }
    return { canClose: true };
  }

  if (account.type === 'CROWDFUNDING') {
    const activeRemaining = ledger.crowdfundingProjects
      .filter((p) => p.accountId === account.id)
      .map(normalizeCrowdfundingProject)
      .reduce((sum, p) => sum + (p.status === 'ACTIVE' ? p.remainingCapital : 0), 0);
    if (activeRemaining >= 0.01) {
      return {
        canClose: false,
        reason: `Clôture refusée : ${activeRemaining.toFixed(2)} € d'encours Crowdfunding restent actifs.`,
      };
    }
    return { canClose: true };
  }

  const offMarket = ledger.offMarketBalances.find((b) => b.accountId === account.id);
  if (
    offMarket &&
    (Math.abs(offMarket.balanceEur) >= 0.01 || Math.abs(offMarket.balanceOrigin ?? 0) >= 0.01)
  ) {
    return {
      canClose: false,
      reason: `Clôture refusée : le solde du compte vaut encore ${offMarket.balanceEur.toFixed(2)} €.`,
    };
  }
  return { canClose: true };
}
