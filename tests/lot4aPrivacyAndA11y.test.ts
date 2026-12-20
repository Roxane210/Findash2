import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  formatCurrencyGlobal,
  setPrivacyStateForTests,
} from '../src/context/PrivacyContext';

describe('FinDash v4.8.0 — Lot 4A Mode Discret & Accessibilité WCAG 2.2 AA', () => {
  afterEach(() => {
    setPrivacyStateForTests(false);
  });

  it('formatCurrencyGlobal masque EUR, USD, GBP et CHF lorsque le Mode Discret est actif', () => {
    setPrivacyStateForTests(false);
    assert.ok(formatCurrencyGlobal(1234.5, 'EUR').includes('€'));
    assert.ok(formatCurrencyGlobal(1234.5, 'USD').includes('$'));
    assert.ok(formatCurrencyGlobal(1234.5, 'GBP').includes('GBP'));
    assert.ok(formatCurrencyGlobal(1234.5, 'CHF').includes('CHF'));

    setPrivacyStateForTests(true);
    assert.equal(formatCurrencyGlobal(1234.5, 'EUR'), '•••• €');
    assert.equal(formatCurrencyGlobal(1234.5, 'USD'), '•••• $');
    assert.equal(formatCurrencyGlobal(1234.5, 'GBP'), '•••• GBP');
    assert.equal(formatCurrencyGlobal(1234.5, 'CHF'), '•••• CHF');

    // bypassPrivacy permet explicitement l'affichage non masqué si requis
    assert.ok(
      formatCurrencyGlobal(1234.5, 'GBP', { bypassPrivacy: true }).includes('1') &&
        formatCurrencyGlobal(1234.5, 'GBP', { bypassPrivacy: true }).includes('GBP')
    );
  });

  it('les tableaux triables de Crowdfunding et DividendsPEA utilisent des <button> dans <th scope="col" aria-sort=...>', async () => {
    const crowdfundingSrc = await fs.readFile(
      path.resolve(process.cwd(), 'src', 'pages', 'Crowdfunding.tsx'),
      'utf8'
    );
    const dividendsSrc = await fs.readFile(
      path.resolve(process.cwd(), 'src', 'pages', 'DividendsPEA.tsx'),
      'utf8'
    );

    assert.equal(/<th\b[^>]*\bonClick\b/.test(crowdfundingSrc), false);
    assert.equal(/<th\b[^>]*\bonClick\b/.test(dividendsSrc), false);

    assert.ok(crowdfundingSrc.includes('aria-sort={'));
    assert.ok(crowdfundingSrc.includes('aria-description="Triable"'));
    assert.ok(crowdfundingSrc.includes('scope="col"'));

    assert.ok(dividendsSrc.includes('aria-sort={'));
    assert.ok(dividendsSrc.includes('aria-description="Triable"'));
    assert.ok(dividendsSrc.includes('scope="col"'));
  });

  it('la modale d’édition Crowdfunding associe htmlFor/id sur ses champs et UnifiedEntryPortal déplace le focus des onglets', async () => {
    const crowdfundingSrc = await fs.readFile(
      path.resolve(process.cwd(), 'src', 'pages', 'Crowdfunding.tsx'),
      'utf8'
    );
    const portalSrc = await fs.readFile(
      path.resolve(process.cwd(), 'src', 'components', 'UnifiedEntryPortal.tsx'),
      'utf8'
    );

    for (const suffix of [
      '-name`',
      '-platform`',
      '-rate`',
      '-end-date`',
      '-realized-interest`',
      '-add-dividend`',
      '-expected-interest`',
      '-remaining-capital`',
    ]) {
      assert.ok(
        crowdfundingSrc.includes(`htmlFor={\`\${editFieldIdPrefix}${suffix}}`),
        `htmlFor manquant pour ${suffix}`
      );
      assert.ok(
        crowdfundingSrc.includes(`id={\`\${editFieldIdPrefix}${suffix}}`),
        `id manquant pour ${suffix}`
      );
    }

    assert.ok(portalSrc.includes('tabButtonRefs.current[nextIdx]?.focus()'));
  });
});
