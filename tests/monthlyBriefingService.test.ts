import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_APP_SETTINGS } from '../server/settingsStore';
import { asEurAmount } from '../src/services/peaCashDomain';
import {
  generateAndPersistMonthlyBriefing,
  getOrCreateMonthlyBriefing,
  getParisCalendarParts,
  shouldAutoTriggerMonthlyBriefing,
  updateMonthlyBriefingSteps,
} from '../server/monthlyBriefingService';

describe('monthlyBriefingService — Agent automatique du 5 du mois', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('déclenche le cron le 5 à 08h+ et le rattrapage startup dès le 5 si le mois manque', () => {
    const day4 = getParisCalendarParts(new Date(Date.UTC(2026, 11, 4, 10, 0, 0)));
    const day5Early = getParisCalendarParts(new Date(Date.UTC(2026, 11, 5, 5, 0, 0)));
    const day5Morning = getParisCalendarParts(new Date(Date.UTC(2026, 11, 5, 8, 15, 0)));
    const day8 = getParisCalendarParts(new Date(Date.UTC(2026, 11, 8, 12, 0, 0)));

    assert.equal(shouldAutoTriggerMonthlyBriefing(null, day4, 'cron'), false);
    assert.equal(shouldAutoTriggerMonthlyBriefing(null, day4, 'startup'), false);
    assert.equal(shouldAutoTriggerMonthlyBriefing(null, day5Early, 'cron'), false);
    assert.equal(shouldAutoTriggerMonthlyBriefing(null, day5Morning, 'cron'), true);
    assert.equal(shouldAutoTriggerMonthlyBriefing('2026-12', day5Morning, 'cron'), false);
    assert.equal(shouldAutoTriggerMonthlyBriefing('2026-11', day8, 'startup'), true);
    assert.equal(shouldAutoTriggerMonthlyBriefing('2026-12', day8, 'startup'), false);
  });

  it('génère, persiste atomiquement et met à jour les 3 étapes de la routine', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-briefing-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'briefing.json');

    const fixedDate = new Date(Date.UTC(2026, 11, 5, 9, 0, 0));
    const deps = {
      filePath,
      now: () => fixedDate,
      loadSettings: async () => ({
        ...DEFAULT_APP_SETTINGS,
        peaCashPockets: {
          ...DEFAULT_APP_SETTINGS.peaCashPockets,
          PEA: asEurAmount(1200),
          CTO: asEurAmount(500),
          PEA_CASSIO: asEurAmount(200),
        },
      }),
      loadMarketSummary: async () => null,
      loadAgentResume: async () => null,
      notifyWebhook: async () => ({ sent: false, provider: 'generic' as const, error: 'test' }),
    };

    const generated = await generateAndPersistMonthlyBriefing('scheduled_5th', deps);
    assert.equal(generated.monthKey, '2026-12');
    assert.equal(generated.triggerKind, 'scheduled_5th');
    assert.equal(generated.householdBlockedCashEur, 1200);
    assert.equal(generated.householdAvailableCashEur, 500);
    assert.equal(generated.householdCashTotalEur, 1700);
    assert.equal(generated.childrenCashTotalEur, 200);
    assert.ok(generated.proposals.length >= 1);

    const reloaded = await getOrCreateMonthlyBriefing(deps);
    assert.equal(reloaded.monthKey, '2026-12');

    const stepped = await updateMonthlyBriefingSteps(
      { confirmCashDone: true, reviewPlanDone: true },
      deps
    );
    assert.equal(stepped.steps.confirmCashDone, true);
    assert.equal(stepped.steps.reviewPlanDone, true);
    assert.equal(stepped.steps.freezeSnapshotDone, false);
  });
});
