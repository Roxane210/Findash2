import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyPositionLiquidity,
  evaluateFiscalConstraint,
  getLiquidityLabelFr,
} from '../shared/liquidityRules';

describe('shared/liquidityRules — Classification Disponible vs Bloqué', () => {
  it('classe une enveloppe Crowdfunding hybride par position (cash libre Disponible, projet Bloqué)', () => {
    const cashBucket = classifyPositionLiquidity({
      accountType: 'CROWDFUNDING',
      positionKind: 'crowdfunding_cash',
      envelopeLabel: 'Plateforme Crowdfunding 1',
    });
    const projectBucket = classifyPositionLiquidity({
      accountType: 'CROWDFUNDING',
      positionKind: 'crowdfunding_project',
      envelopeLabel: 'Plateforme Crowdfunding 1',
    });
    const defaultCrowdBucket = classifyPositionLiquidity({
      accountType: 'CROWDFUNDING',
    });

    assert.equal(cashBucket, 'available');
    assert.equal(getLiquidityLabelFr(cashBucket), 'Disponible');
    assert.equal(projectBucket, 'blocked');
    assert.equal(getLiquidityLabelFr(projectBucket), 'Bloqué');
    assert.equal(defaultCrowdBucket, 'blocked');
  });

  it('classe PEA, PEA-PME, CTO, Assurance Vie, Crypto et Livrets en Disponible', () => {
    assert.equal(
      classifyPositionLiquidity({ accountType: 'STOCK_PORTFOLIO', positionKind: 'etf', envelopeLabel: 'PEA Compte 1' }),
      'available'
    );
    assert.equal(
      classifyPositionLiquidity({ accountType: 'STOCK_PORTFOLIO', positionKind: 'equity', envelopeLabel: 'PEA-PME 1' }),
      'available'
    );
    assert.equal(
      classifyPositionLiquidity({ accountType: 'STOCK_PORTFOLIO', positionKind: 'equity', envelopeLabel: 'CTO Compte 1' }),
      'available'
    );
    assert.equal(
      classifyPositionLiquidity({ accountType: 'LIFE_INSURANCE', positionKind: 'life_insurance' }),
      'available'
    );
    assert.equal(
      classifyPositionLiquidity({ accountType: 'CRYPTO', positionKind: 'crypto' }),
      'available'
    );
    assert.equal(
      classifyPositionLiquidity({ accountType: 'SAVINGS', positionKind: 'cash' }),
      'available'
    );
  });

  it('classe PER, fonds verrouillés et positions contractuellement bloquées en Bloqué', () => {
    assert.equal(
      classifyPositionLiquidity({ accountType: 'OTHER', positionKind: 'per', envelopeLabel: 'PER Individuel' }),
      'blocked'
    );
    assert.equal(
      classifyPositionLiquidity({ accountType: 'OTHER', envelopeLabel: 'PER Retraite 1' }),
      'blocked'
    );
    assert.equal(
      classifyPositionLiquidity({ accountType: 'OTHER', positionKind: 'locked_fund' }),
      'blocked'
    );
    assert.equal(
      classifyPositionLiquidity({ accountType: 'SAVINGS', isContractuallyLocked: true }),
      'blocked'
    );
  });

  it('évalue la contrainte fiscale PEA (< 5 ans) et Assurance Vie (< 8 ans) et donne priorité à la surcharge coffre', () => {
    const refNow = new Date('2026-12-23T12:00:00Z');

    const immaturePea = evaluateFiscalConstraint({
      envelopeKind: 'PEA',
      openingDate: '2024-06',
      now: refNow,
    });
    assert.equal(immaturePea.hasFiscalConstraint, true);
    assert.match(immaturePea.fiscalConstraintNote || '', /PEA < 5 ans/);

    const maturePea = evaluateFiscalConstraint({
      envelopeKind: 'PEA',
      openingDate: '2018-01',
      now: refNow,
    });
    assert.equal(maturePea.hasFiscalConstraint, false);

    const immatureAv = evaluateFiscalConstraint({
      envelopeKind: 'LIFE_INSURANCE',
      openingDate: '2021-04-15',
      now: refNow,
    });
    assert.equal(immatureAv.hasFiscalConstraint, true);
    assert.match(immatureAv.fiscalConstraintNote || '', /Assurance Vie < 8 ans/);

    const overridden = evaluateFiscalConstraint({
      envelopeKind: 'LIFE_INSURANCE',
      openingDate: '2010-01',
      now: refNow,
      vaultOverrideHasConstraint: true,
      vaultOverrideNote: 'Clause fiscale active (coffre)',
    });
    assert.equal(overridden.hasFiscalConstraint, true);
    assert.equal(overridden.fiscalConstraintNote, 'Clause fiscale active (coffre)');
  });
});
