import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatUnits, unitsToNumber, utc, usd, pct } from '../lib/format.mjs';

test('formatUnits is exact for u64 amounts, decimals 0..9, and large values', () => {
  assert.equal(formatUnits('1234567', 6), '1.234567');
  assert.equal(formatUnits('1000000', 6), '1');
  assert.equal(formatUnits('18446744073709551615', 9), '18,446,744,073.709551615');
  assert.equal(formatUnits(5n, 0), '5');
  assert.equal(formatUnits('1', 9), '0.000000001');
  assert.equal(formatUnits('123456789', 9, { maxFraction: 4 }), '0.1234');
  assert.equal(formatUnits('-2500000', 6), '-2.5');
  assert.throws(() => formatUnits('1', -1), /decimals/);
});

test('unitsToNumber keeps sub-unit precision for display math', () => {
  assert.equal(unitsToNumber('1500000000', 9), 1.5);
  assert.equal(unitsToNumber(123n, 2), 1.23);
});

test('utc renders unix seconds as UTC, never local time', () => {
  assert.equal(utc(0), '1970-01-01 00:00 UTC');
  assert.equal(utc(1796295599, { seconds: true }), '2026-12-03 10:59:59 UTC');
});

test('usd and pct formatting, with dashes for missing values', () => {
  assert.equal(usd(1234.5), '$1,235');
  assert.equal(usd(-12.345), '-$12.35');
  assert.equal(usd(0.01234), '$0.0123');
  assert.equal(usd(null), '—');
  assert.equal(pct(1.234), '+1.23%');
  assert.equal(pct(-0.5), '-0.50%');
  assert.equal(pct(undefined), '—');
});

test('micro-priced tokens keep four significant digits instead of rounding to $0.0000', () => {
  assert.equal(usd(0.00002431), '$0.00002431');
  assert.equal(usd(0.000007147), '$0.000007147');
  assert.equal(usd(0), '$0.0000');
});
