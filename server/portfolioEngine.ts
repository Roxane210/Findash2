/**
 * Moteur de calcul unifié FinDash v4.5.0 (#2 & #5).
 * Module pur sans I/O disque : façade ré-exportant les modules de server/portfolio/.
 */

export type {
  AccountType,
  AccountScope,
  AccountStatus,
  LedgerAccount,
  TransactionUniverse,
  BourseOpType,
  CashOpType,
  CryptoOpType,
  LedgerOpType,
  LedgerTransaction,
  OffMarketBalance,
  CrowdfundingProject,
  MonthlySnapshotLine,
  MonthlySnapshot,
  LedgerData,
  MarketQuoteInput,
  CryptoQuoteInput,
  ValuationMarketData,
  BoursePositionValuation,
  CryptoPositionValuation,
  AccountValuation,
  UnifiedPatrimoineSummary,
  ReplayTickerResult,
  ReplayCryptoResult,
  SimulationPreview,
  CloseEligibility,
} from './portfolio/portfolioTypes';

export {
  round2,
  round6,
  isQuotedAccountType,
  convertOriginToEur,
  sanitizeSheetTabName,
  sortBourseTransactions,
  sortTransactionsByDateAndCreated,
} from './portfolio/portfolioTypes';

export {
  replayBourseTicker,
  computeCashPocketOrigin,
  resolveQuoteForTicker,
  collectActiveLedgerQuoteSymbols,
  computeStockAccountValuation,
  replayCryptoAsset,
  computeCryptoAccountValuation,
  normalizeCrowdfundingProject,
  computeCrowdfundingAccountValuation,
  computeOffMarketAccountValuation,
  computeAccountValuation,
} from './portfolio/valuationCalculators';

export {
  computeUnifiedPatrimoineSummary,
  getLastFrozenSnapshotDate,
  simulateTransactionMutation,
  canCloseAccount,
} from './portfolio/ledgerRulesAndMutations';
