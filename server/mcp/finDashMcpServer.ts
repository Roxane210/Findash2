import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { APP_VERSION } from '../../src/config/appVersion';
import { getMcpReadModel, type McpReadModel } from '../agentPortfolioService';
import { round2 } from '../portfolioEngine';

export interface FinDashMcpDeps {
  readonly loadReadModel?: (options?: { forceRefresh?: boolean }) => Promise<McpReadModel>;
  readonly nowProvider?: () => Date;
}

const SUPPORTED_CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'] as const;

const getHouseholdSummaryArgsSchema = z.object({
  anonymize: z.boolean().optional().default(false),
  currency: z.string().trim().min(3).max(8).optional().default('EUR'),
  includeChildrenSeparate: z.boolean().optional().default(false),
});

const getAllocationBreakdownArgsSchema = z.object({
  groupBy: z.enum(['assetClass', 'envelope', 'currency']),
  anonymize: z.boolean().optional().default(false),
});

const listPositionsArgsSchema = z.object({
  envelope: z.string().trim().min(1).max(80).optional(),
  assetClass: z.string().trim().min(1).max(80).optional(),
  anonymize: z.boolean().optional().default(false),
  includeChildrenSeparate: z.boolean().optional().default(false),
});

const getCashflowScheduleArgsSchema = z.object({
  horizonMonths: z.number().int().min(1).max(60).optional().default(12),
  anonymize: z.boolean().optional().default(false),
});

const listCrowdfundingArgsSchema = z.object({
  status: z.enum(['active', 'completed', 'delayed', 'all']).optional().default('active'),
  anonymize: z.boolean().optional().default(false),
});

const getPerformanceHistoryArgsSchema = z.object({
  months: z.number().int().min(1).max(120).optional().default(12),
  anonymize: z.boolean().optional().default(false),
});

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const FIN_DASH_MCP_TOOLS: ReadonlyArray<Tool> = [
  {
    name: 'get_household_summary',
    description:
      'Synthèse lecture seule du Patrimoine Foyer (total, Disponible vs Bloqué selon la règle unique FinDash, performance globale et date de valorisation). PEA Enfants strictement exclu par défaut.',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        anonymize: {
          type: 'boolean',
          default: false,
          description: 'Active le mode liste blanche sans montants absolus.',
        },
        currency: {
          type: 'string',
          default: 'EUR',
          description: 'Devise d’affichage (EUR, USD, GBP, CHF).',
        },
        includeChildrenSeparate: {
          type: 'boolean',
          default: false,
          description: 'Inclut un bloc childrenPea séparé sans jamais l’ajouter au total foyer.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_allocation_breakdown',
    description:
      'Répartition du Patrimoine Foyer par classe d’actifs, enveloppe ou devise (hors PEA Enfants).',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      required: ['groupBy'],
      properties: {
        groupBy: {
          type: 'string',
          enum: ['assetClass', 'envelope', 'currency'],
          description: 'Axe de regroupement.',
        },
        anonymize: {
          type: 'boolean',
          default: false,
          description: 'Masque les valorisations et ne conserve que les poids (%).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_positions',
    description:
      'Liste filtrable des positions du foyer (et comptes enfants séparés si includeChildrenSeparate=true).',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        envelope: {
          type: 'string',
          description: 'Filtre sur identifiant ou libellé d’enveloppe.',
        },
        assetClass: {
          type: 'string',
          description: 'Filtre sur classe d’actifs.',
        },
        anonymize: {
          type: 'boolean',
          default: false,
          description: 'Liste blanche stricte sans quantités, PRU ni montants.',
        },
        includeChildrenSeparate: {
          type: 'boolean',
          default: false,
          description: 'Inclut les comptes enfants dans un bloc séparé childrenPea.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_cashflow_schedule',
    description:
      'Échéancier prévisionnel des dividendes, coupons et remboursements Crowdfunding sur un horizon de 1 à 60 mois.',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        horizonMonths: {
          type: 'integer',
          minimum: 1,
          maximum: 60,
          default: 12,
          description: 'Horizon en mois (1 à 60).',
        },
        anonymize: {
          type: 'boolean',
          default: false,
          description: 'Omet les montants absolus et conserve dates, sources et taux %.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_crowdfunding_projects',
    description:
      'Liste des projets Crowdfunding immobilier filtrés par statut (active, completed, delayed, all).',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['active', 'completed', 'delayed', 'all'],
          default: 'active',
          description: 'Filtre de statut.',
        },
        anonymize: {
          type: 'boolean',
          default: false,
          description: 'Omet les montants investis/intérêts et conserve plateforme, projet, taux % et échéance.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_performance_history',
    description:
      'Série chronologique mensuelle des rendements nets d’apports (Modified Dietz, toujours en Base EUR) sur 1 à 120 mois.',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        months: {
          type: 'integer',
          minimum: 1,
          maximum: 120,
          default: 12,
          description: 'Nombre de mois récents (1 à 120).',
        },
        anonymize: {
          type: 'boolean',
          default: false,
          description: 'Omet les gains et apports en euros et conserve les rendements nets (%).',
        },
      },
      additionalProperties: false,
    },
  },
];

function convertEur(valueEur: number, currency: string, fxRates: Readonly<Record<string, number>>): number {
  const ccy = currency.toUpperCase();
  if (ccy === 'EUR') return round2(valueEur);
  const rate = fxRates[ccy];
  if (!rate || !Number.isFinite(rate) || rate <= 0) return round2(valueEur);
  return round2(valueEur * rate);
}

function mcpTextResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload as Record<string, unknown>,
  };
}

function mcpErrorResult(message: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message }],
  };
}

function addMonthsIso(baseDate: Date, monthsToAdd: number): string {
  const d = new Date(
    Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth() + monthsToAdd, baseDate.getUTCDate())
  );
  return d.toISOString().slice(0, 10);
}

export interface ExecutedToolResult {
  toolName: string;
  anonymize: boolean;
  isError: boolean;
  result: ReturnType<typeof mcpTextResult> | ReturnType<typeof mcpErrorResult>;
}

export async function executeFinDashMcpTool(
  toolName: string,
  rawArgs: unknown,
  deps?: FinDashMcpDeps
): Promise<ExecutedToolResult> {
  const loadModel = deps?.loadReadModel ?? ((opts) => getMcpReadModel(opts));
  const now = deps?.nowProvider?.() ?? new Date();
  const argsObj = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  switch (toolName) {
    case 'get_household_summary': {
      const parsed = getHouseholdSummaryArgsSchema.safeParse(argsObj);
      if (!parsed.success) {
        return {
          toolName,
          anonymize: false,
          isError: true,
          result: mcpErrorResult(`Paramètres invalides : ${parsed.error.message}`),
        };
      }
      const { anonymize, currency, includeChildrenSeparate } = parsed.data;
      const upperCcy = currency.toUpperCase();
      if (!SUPPORTED_CURRENCIES.includes(upperCcy as (typeof SUPPORTED_CURRENCIES)[number])) {
        return {
          toolName,
          anonymize,
          isError: true,
          result: mcpErrorResult(
            `Devise non supportée : ${upperCcy}. Devises autorisées : ${SUPPORTED_CURRENCIES.join(', ')}.`
          ),
        };
      }

      const model = await loadModel();
      const hs = model.householdSummary;

      const basePayload = anonymize
        ? {
            anonymized: true,
            currency: upperCcy,
            valuationDate: hs.valuationDate,
            availableSharePct: hs.availableSharePct,
            blockedSharePct: hs.blockedSharePct,
            dailyChangePct: hs.dailyChangePct,
            globalLatentGainPct: hs.globalLatentGainPct,
          }
        : {
            anonymized: false,
            currency: upperCcy,
            valuationDate: hs.valuationDate,
            totalValue: convertEur(hs.totalValueEur, upperCcy, model.fxRates),
            availableValue: convertEur(hs.availableEur, upperCcy, model.fxRates),
            blockedValue: convertEur(hs.blockedEur, upperCcy, model.fxRates),
            availableSharePct: hs.availableSharePct,
            blockedSharePct: hs.blockedSharePct,
            dailyChange: convertEur(hs.dailyChangeEur, upperCcy, model.fxRates),
            dailyChangePct: hs.dailyChangePct,
            globalLatentGainPct: hs.globalLatentGainPct,
          };

      const payload: Record<string, unknown> = { ...basePayload };
      if (includeChildrenSeparate) {
        payload.childrenPea = anonymize
          ? {
              includedInHouseholdNetWorth: false,
              accounts: model.childrenPea.accounts.map((acc) => ({
                accountId: acc.accountId,
                label: acc.label,
                latentGainPct: acc.latentGainPct,
                positionsCount: acc.positions.length,
              })),
            }
          : {
              includedInHouseholdNetWorth: false,
              combinedValue: convertEur(model.childrenPea.combinedValueEur, upperCcy, model.fxRates),
              accounts: model.childrenPea.accounts.map((acc) => ({
                accountId: acc.accountId,
                label: acc.label,
                totalValue: convertEur(acc.totalValueEur, upperCcy, model.fxRates),
                stocksValue: convertEur(acc.stocksValueEur, upperCcy, model.fxRates),
                cashValue: convertEur(acc.cashEur, upperCcy, model.fxRates),
                latentGainPct: acc.latentGainPct,
              })),
            };
      }

      return { toolName, anonymize, isError: false, result: mcpTextResult(payload) };
    }

    case 'get_allocation_breakdown': {
      const parsed = getAllocationBreakdownArgsSchema.safeParse(argsObj);
      if (!parsed.success) {
        return {
          toolName,
          anonymize: false,
          isError: true,
          result: mcpErrorResult(`Paramètres invalides : ${parsed.error.message}`),
        };
      }
      const { groupBy, anonymize } = parsed.data;
      const model = await loadModel();
      const sourceSegments =
        groupBy === 'assetClass'
          ? model.allocationByAssetClass
          : groupBy === 'envelope'
            ? model.allocationByEnvelope
            : model.allocationByCurrency;

      const payload = {
        anonymized: anonymize,
        groupBy,
        currency: 'EUR',
        segments: sourceSegments.map((seg) =>
          anonymize
            ? {
                key: seg.key,
                label: seg.label,
                sharePct: seg.sharePct,
              }
            : {
                key: seg.key,
                label: seg.label,
                valueEur: seg.valueEur,
                sharePct: seg.sharePct,
              }
        ),
      };

      return { toolName, anonymize, isError: false, result: mcpTextResult(payload) };
    }

    case 'list_positions': {
      const parsed = listPositionsArgsSchema.safeParse(argsObj);
      if (!parsed.success) {
        return {
          toolName,
          anonymize: false,
          isError: true,
          result: mcpErrorResult(`Paramètres invalides : ${parsed.error.message}`),
        };
      }
      const { envelope, assetClass, anonymize, includeChildrenSeparate } = parsed.data;
      const model = await loadModel();

      if (envelope && !includeChildrenSeparate) {
        const envLower = envelope.trim().toLowerCase();
        const matchesChild = model.childAccountIdentifiers.some(
          (id) => id.toLowerCase() === envLower || id.toLowerCase().includes(envLower)
        );
        if (matchesChild) {
          return {
            toolName,
            anonymize,
            isError: true,
            result: mcpErrorResult(
              "Accès refusé : le compte demandé est un PEA Enfant isolé hors Patrimoine Foyer. Activez includeChildrenSeparate=true pour le consulter séparément."
            ),
          };
        }
      }

      const envFilter = envelope?.trim().toLowerCase();
      const acFilter = assetClass?.trim().toLowerCase();

      const filteredHousehold = model.positions.filter((p) => {
        if (
          envFilter &&
          p.envelopeId.toLowerCase() !== envFilter &&
          p.envelopeLabel.toLowerCase() !== envFilter
        ) {
          return false;
        }
        if (acFilter && p.assetClass.toLowerCase() !== acFilter) {
          return false;
        }
        return true;
      });

      const payload: Record<string, unknown> = {
        anonymized: anonymize,
        count: filteredHousehold.length,
        positions: filteredHousehold.map((p) =>
          anonymize
            ? {
                envelope: p.envelopeLabel,
                assetClass: p.assetClass,
                ticker: p.ticker,
                name: p.name,
                currency: p.currency,
                liquidity: p.liquidity,
                weightInHouseholdPct: p.weightInHouseholdPct,
                latentGainPct: p.latentGainPct,
              }
            : {
                envelopeId: p.envelopeId,
                envelope: p.envelopeLabel,
                assetClass: p.assetClass,
                ticker: p.ticker,
                name: p.name,
                currency: p.currency,
                liquidity: p.liquidity,
                quantity: p.quantity,
                pruEur: p.pruEur,
                currentPriceEur: p.currentPriceEur,
                valueEur: p.valueEur,
                latentGainEur: p.latentGainEur,
                latentGainPct: p.latentGainPct,
                weightInHouseholdPct: p.weightInHouseholdPct,
              }
        ),
      };

      if (includeChildrenSeparate) {
        const filteredChildAccounts = model.childrenPea.accounts
          .filter((acc) => {
            if (!envFilter) return true;
            return (
              acc.accountId.toLowerCase() === envFilter ||
              acc.label.toLowerCase() === envFilter
            );
          })
          .map((acc) => ({
            accountId: acc.accountId,
            label: acc.label,
            ...(anonymize ? {} : { totalValueEur: acc.totalValueEur }),
            latentGainPct: acc.latentGainPct,
            positions: acc.positions
              .filter((cp) => !acFilter || acFilter === 'actions & etf')
              .map((cp) =>
                anonymize
                  ? {
                      ticker: cp.ticker,
                      name: cp.name,
                      currency: cp.currency,
                      weightInAccountPct: cp.weightInAccountPct,
                      latentGainPct: cp.latentGainPct,
                    }
                  : {
                      ticker: cp.ticker,
                      name: cp.name,
                      currency: cp.currency,
                      shares: cp.shares,
                      pruEur: cp.pruEur,
                      currentPriceEur: cp.currentPriceEur,
                      valueEur: cp.valueEur,
                      latentGainPct: cp.latentGainPct,
                      weightInAccountPct: cp.weightInAccountPct,
                    }
              ),
          }));

        payload.childrenPea = {
          includedInHouseholdNetWorth: false,
          ...(anonymize ? {} : { combinedValueEur: model.childrenPea.combinedValueEur }),
          accounts: filteredChildAccounts,
        };
      }

      return { toolName, anonymize, isError: false, result: mcpTextResult(payload) };
    }

    case 'get_cashflow_schedule': {
      const parsed = getCashflowScheduleArgsSchema.safeParse(argsObj);
      if (!parsed.success) {
        return {
          toolName,
          anonymize: false,
          isError: true,
          result: mcpErrorResult(`Paramètres invalides : ${parsed.error.message}`),
        };
      }
      const { horizonMonths, anonymize } = parsed.data;
      const model = await loadModel();
      const maxIso = addMonthsIso(now, horizonMonths);

      const items = model.cashflowSchedule.filter((item) => item.date <= maxIso);
      const payload = {
        anonymized: anonymize,
        horizonMonths,
        cutoffDate: maxIso,
        count: items.length,
        items: items.map((item) =>
          anonymize
            ? {
                kind: item.kind,
                date: item.date,
                monthKey: item.monthKey,
                source: item.source,
                label: item.label,
                yieldPct: item.yieldPct,
                status: item.status,
              }
            : {
                kind: item.kind,
                date: item.date,
                monthKey: item.monthKey,
                source: item.source,
                label: item.label,
                estimatedAmountEur: item.estimatedAmountEur,
                yieldPct: item.yieldPct,
                status: item.status,
              }
        ),
      };

      return { toolName, anonymize, isError: false, result: mcpTextResult(payload) };
    }

    case 'list_crowdfunding_projects': {
      const parsed = listCrowdfundingArgsSchema.safeParse(argsObj);
      if (!parsed.success) {
        return {
          toolName,
          anonymize: false,
          isError: true,
          result: mcpErrorResult(`Paramètres invalides : ${parsed.error.message}`),
        };
      }
      const { status, anonymize } = parsed.data;
      const model = await loadModel();

      const filtered = model.crowdfundingProjects.filter((p) =>
        status === 'all' ? true : p.status === status
      );

      const payload = {
        anonymized: anonymize,
        statusFilter: status,
        count: filtered.length,
        projects: filtered.map((p) =>
          anonymize
            ? {
                platform: p.platform,
                name: p.name,
                annualRatePct: p.annualRatePct,
                status: p.status,
                endDate: p.endDate,
                ...(p.daysOverdue !== undefined ? { daysOverdue: p.daysOverdue } : {}),
              }
            : {
                id: p.id,
                platform: p.platform,
                name: p.name,
                annualRatePct: p.annualRatePct,
                status: p.status,
                startDate: p.startDate,
                endDate: p.endDate,
                ...(p.daysOverdue !== undefined ? { daysOverdue: p.daysOverdue } : {}),
                investedEur: p.investedEur,
                remainingCapitalEur: p.remainingCapitalEur,
                realizedInterestEur: p.realizedInterestEur,
                expectedInterestEur: p.expectedInterestEur,
              }
        ),
      };

      return { toolName, anonymize, isError: false, result: mcpTextResult(payload) };
    }

    case 'get_performance_history': {
      const parsed = getPerformanceHistoryArgsSchema.safeParse(argsObj);
      if (!parsed.success) {
        return {
          toolName,
          anonymize: false,
          isError: true,
          result: mcpErrorResult(`Paramètres invalides : ${parsed.error.message}`),
        };
      }
      const { months, anonymize } = parsed.data;
      const model = await loadModel();

      const allMonths: Array<{
        monthKey: string;
        year: number;
        month: number;
        returnPct: number | null;
        deltaAmountEur: number | null;
        netContributionsEur: number | null;
      }> = [];

      for (const yr of model.performanceHistory.years) {
        for (const m of yr.months) {
          if (m.returnPct === null) continue;
          allMonths.push({
            monthKey: `${yr.year}-${String(m.month).padStart(2, '0')}`,
            year: yr.year,
            month: m.month,
            returnPct: m.returnPct,
            deltaAmountEur: m.deltaAmountEur,
            netContributionsEur: m.netContributionsEur,
          });
        }
      }

      const recentMonths = allMonths.slice(-months);
      const payload = {
        anonymized: anonymize,
        baseCurrency: 'EUR' as const,
        method: model.performanceHistory.method,
        monthsRequested: months,
        monthsReturned: recentMonths.length,
        annualSummaries: model.performanceHistory.years.map((yr) => ({
          year: yr.year,
          ytdReturnPct: yr.ytdReturnPct,
        })),
        series: recentMonths.map((item) =>
          anonymize
            ? {
                monthKey: item.monthKey,
                returnPct: item.returnPct,
              }
            : {
                monthKey: item.monthKey,
                returnPct: item.returnPct,
                deltaAmountEur: item.deltaAmountEur,
                netContributionsEur: item.netContributionsEur,
              }
        ),
      };

      return { toolName, anonymize, isError: false, result: mcpTextResult(payload) };
    }

    default:
      return {
        toolName,
        anonymize: false,
        isError: true,
        result: mcpErrorResult(`Outil MCP inconnu : ${toolName}`),
      };
  }
}

export function createFinDashMcpServer(deps?: FinDashMcpDeps): Server {
  const server = new Server(
    {
      name: 'findash-private-mcp',
      version: APP_VERSION,
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...FIN_DASH_MCP_TOOLS],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const toolName = request.params.name;
    const args = request.params.arguments ?? {};
    const executed = await executeFinDashMcpTool(toolName, args, deps);
    return executed.result;
  });

  return server;
}
