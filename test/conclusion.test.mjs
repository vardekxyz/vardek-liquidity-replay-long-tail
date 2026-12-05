import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conclusion } from '../lib/conclusion.mjs';

test('a found removal is framed as coincidence, never causation', () => {
  const c = conclusion({ verdict: 'removal-found', changePct: -2.4, removals: 1, priceSymbol: 'SOL' });
  assert.match(c.headline, /1 confirmed LP removal coincided with a -2\.40% move in SOL/);
  assert.match(c.body, /does not show that the removal caused the move/);
});

test('covered-no-removal states the scope of the claim', () => {
  const c = conclusion({ verdict: 'covered-no-removal', changePct: 1.5 });
  assert.match(c.headline, /No LP withdrawal found in this pool/);
  assert.match(c.body, /Within that coverage/);
});

test('incomplete never says there was no withdrawal, and lists the reasons', () => {
  const c = conclusion({ verdict: 'incomplete', changePct: 1.5, reasons: ['fetch-failed:null'] });
  assert.match(c.headline, /Coverage incomplete/);
  assert.match(c.body, /NOT evidence that there was none/);
  assert.match(c.body, /fetch-failed:null/);
  assert.doesNotMatch(c.headline, /No LP withdrawal found/);
});

test('missing candles are said out loud', () => {
  assert.match(conclusion({ verdict: 'removal-found', changePct: null, removals: 2 }).headline, /could not be measured/);
});
