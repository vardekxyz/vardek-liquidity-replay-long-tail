// Decoder tests on real finalized transactions committed under fixtures/raw/ (public chain data; no key, no network).
// Signatures are read from the committed replay definitions rather than repeated here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { normalizeTransaction } from '../lib/solana/normalize.mjs';
import { liquidityChanges, classify } from '../lib/solana/lp-events.mjs';
import { decodeBase58, encodeBase58 } from '../lib/solana/base58.mjs';

const replays = readdirSync('fixtures/replays').map((f) => [f, JSON.parse(readFileSync(`fixtures/replays/${f}`, 'utf8'))]);
const dec2 = replays.find(([f]) => f === 'meteora-sol-usdc-dec2-removal.json')[1];
const removal = dec2.removals[0];
const raw = () => JSON.parse(readFileSync(`fixtures/raw/${removal.signature}.json`, 'utf8')).transaction;

test('real Meteora DAMM v2 remove_all_liquidity (Dec 2 2026 06:41:21 UTC) decodes to a confirmed removal', () => {
  const tx = normalizeTransaction(removal.signature, raw());
  assert.equal(tx.success, true);
  assert.equal(tx.slot, 476471360);
  assert.equal(new Date(tx.blockTime * 1000).toISOString(), '2026-12-02T06:41:21.000Z');
  assert.deepEqual(classify(tx, 'dammV2').unknown, []);
  const [r, ...rest] = liquidityChanges(tx, 'dammV2', dec2.pool);
  assert.equal(rest.length, 0);
  assert.equal(r.kind, 'remove');
  assert.equal(r.confirmed, true);
  assert.equal(r.instruction.name, 'remove_all_liquidity');
  assert.equal(r.amounts.tokenA, 21432054n); // 0.021432054 SOL (9 decimals)
  assert.equal(r.amounts.tokenB, 40411n); // 0.040411 USDC (6 decimals)
  assert.equal(r.amounts.owner, removal.owner);
  assert.equal(r.vaults.mintA, dec2.pair.a.mint);
  assert.equal(r.vaults.mintB, dec2.pair.b.mint);
  assert.equal(r.checks.transferredA, 21432054n);
  assert.equal(r.checks.transferredB, 40411n);
});

test('the same transaction with one vault transfer altered is no longer a confirmed removal', () => {
  const t = raw();
  const keys = [...t.transaction.message.accountKeys, ...(t.meta.loadedAddresses?.writable ?? []), ...(t.meta.loadedAddresses?.readonly ?? [])];
  let changed = false;
  for (const g of t.meta.innerInstructions) for (const ix of g.instructions) {
    const d = decodeBase58(ix.data);
    if (!changed && keys[ix.programIdIndex].startsWith('Token') && (d[0] === 3 || d[0] === 12) && d.readBigUInt64LE(1) === 21432054n) {
      d.writeBigUInt64LE(21432055n, 1);
      ix.data = encodeBase58(d);
      changed = true;
    }
  }
  assert.ok(changed);
  const [r] = liquidityChanges(normalizeTransaction(removal.signature, t), 'dammV2', dec2.pool);
  assert.equal(r.confirmed, false);
  assert.equal(r.checks.vaultTransfers, false);
});

test('every committed replay is consistent with its raw removal transactions', () => {
  for (const [f, r] of replays) {
    assert.ok(['removal-found', 'covered-no-removal', 'incomplete'].includes(r.scan.verdict), f);
    if (r.scan.verdict === 'covered-no-removal') assert.equal(r.scan.covered, true, f);
    if (r.scan.verdict !== 'removal-found') assert.equal(r.removals.length, 0, f);
    for (const m of r.removals) {
      const tx = normalizeTransaction(m.signature, JSON.parse(readFileSync(`fixtures/raw/${m.signature}.json`, 'utf8')).transaction);
      const c = liquidityChanges(tx, r.programKey, r.pool).find((x) => x.kind === 'remove');
      assert.ok(c?.confirmed, `${f}: removal must re-confirm from its raw tx`);
      assert.equal(c.amounts.tokenA.toString(), m.tokenAOut);
      assert.equal(c.amounts.tokenB.toString(), m.tokenBOut);
      assert.ok(m.blockTime >= r.window.t0 && m.blockTime < r.window.t1, `${f}: removal outside the window`);
    }
  }
});

test('Mog launch coverage separates chain reversions from missing data', () => {
  const launch = replays.find(([f]) => f === 'mog-sol-launch-no-removal.json')[1];
  assert.equal(launch.scan.verdict, 'covered-no-removal');
  assert.deepEqual(launch.scan.reasons, []);
  assert.equal(launch.scan.lowerBoundary.kind, 'pool-creation');
  assert.equal(launch.scan.signaturesInWindow, 5198);
  assert.equal(launch.scan.failedInWindow, 19);
  assert.equal(launch.scan.fetched, launch.scan.signaturesInWindow - launch.scan.failedInWindow);
  assert.equal(launch.scan.crossCheck.count, launch.scan.signaturesInWindow);
  assert.equal(launch.scan.crossCheck.ok, true);
});

test('Mog removal event reserves are not the raw SPL vault balance', () => {
  const m = replays.find(([f]) => f === 'mog-sol-liquidity-pulled.json')[1];
  const event = m.removals[0];
  const t = JSON.parse(readFileSync(`fixtures/raw/${event.signature}.json`, 'utf8')).transaction;
  const [decoded] = liquidityChanges(normalizeTransaction(event.signature, t), m.programKey, m.pool);
  const keys = [...t.transaction.message.accountKeys, ...t.meta.loadedAddresses.writable, ...t.meta.loadedAddresses.readonly];
  const post = t.meta.postTokenBalances.find((b) => keys[b.accountIndex] === decoded.vaults.b);
  assert.equal(event.reserveBAfter, '896');
  assert.equal(post?.uiTokenAmount.amount, '849145551199');
});

test('Egglon verifies a finalized withdrawal without claiming full window coverage', () => {
  const r = replays.find(([f]) => f === 'egglon-sol-bounded-withdrawal.json')[1];
  assert.equal(r.scan.verdict, 'removal-found');
  assert.equal(r.scan.covered, false);
  assert.equal(r.scan.signaturesInWindow, 1288);
  assert.equal(r.scan.failedInWindow, 20);
  assert.equal(r.scan.fetched, 1);
  assert.ok(r.scan.reasons.includes('budget:transactions'));
  assert.equal(r.removals[0].blockTime, 1795628944);
});
