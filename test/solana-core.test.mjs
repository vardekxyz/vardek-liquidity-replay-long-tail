import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeBase58, decodeBase58 } from '../lib/solana/base58.mjs';
import { Reader, decodeTokenTransfer, classify, liquidityChanges, PROGRAMS, EVENT_IX_TAG } from '../lib/solana/lp-events.mjs';
import { normalizeTransaction } from '../lib/solana/normalize.mjs';
import { enumerateWindow, scanWindow } from '../lib/solana/coverage.mjs';
import { createRpc } from '../lib/solana/rpc.mjs';

const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const key = (n) => encodeBase58(Buffer.alloc(32, n)); // deterministic fake pubkeys

test('base58 round-trips bytes with leading zeros', () => {
  const b = Buffer.from([0, 0, 1, 2, 255]);
  assert.deepEqual([...decodeBase58(encodeBase58(b))], [...b]);
});

test('Reader decodes little-endian integers, u128 and pubkeys and refuses short bodies', () => {
  const buf = Buffer.alloc(8 + 16 + 32 + 1);
  buf.writeBigUInt64LE(18446744073709551615n, 0);
  buf.writeBigUInt64LE(1n, 8); buf.writeBigUInt64LE(2n, 16); // u128 = 2<<64 | 1
  Buffer.alloc(32, 7).copy(buf, 24);
  buf[56] = 1;
  const r = new Reader(buf);
  assert.equal(r.u64(), 18446744073709551615n);
  assert.equal(r.u128(), (2n << 64n) | 1n);
  assert.equal(r.pubkey(), key(7));
  assert.equal(r.u8(), 1);
  assert.throws(() => r.u8(), /too short/);
});

test('token Transfer and TransferChecked decode; other programs and tags do not', () => {
  const t = Buffer.alloc(9); t[0] = 3; t.writeBigUInt64LE(500n, 1);
  assert.deepEqual(decodeTokenTransfer({ programId: TOKEN, accounts: [key(1), key(2), key(3)], data: t }), { source: key(1), destination: key(2), amount: 500n });
  const c = Buffer.alloc(10); c[0] = 12; c.writeBigUInt64LE(7n, 1); c[9] = 6;
  assert.equal(decodeTokenTransfer({ programId: TOKEN, accounts: [key(1), key(4), key(2), key(3)], data: c }).amount, 7n);
  assert.equal(decodeTokenTransfer({ programId: key(9), accounts: [key(1), key(2), key(3)], data: t }), null);
  const m = Buffer.alloc(9); m[0] = 7; // MintTo
  assert.equal(decodeTokenTransfer({ programId: TOKEN, accounts: [key(1), key(2), key(3)], data: m }), null);
});

// --- a synthetic DAMM v2 remove_liquidity transaction in getTransaction "json" shape ---
const P = PROGRAMS.dammV2;
const POOL = key(11), VA = key(12), VB = key(13), UA = key(14), UB = key(15), MA = key(16), MB = key(17), SIGNER = key(18), POS = key(19);
function removeTx({ outA = 1000n, outB = 2000n, eventA = 1000n, eventB = 2000n, pool = POOL, changeType = 1, err = null } = {}) {
  const keys = [SIGNER, POOL, POS, UA, UB, VA, VB, MA, MB, key(20), P.instructions.remove_liquidity.accounts.length ? key(21) : key(21), TOKEN, P.address, key(22)];
  const idx = (k) => keys.indexOf(k);
  const ixData = Buffer.concat([Buffer.from(P.instructions.remove_liquidity.discriminator, 'hex'), Buffer.alloc(24)]);
  const tr = (amt) => { const d = Buffer.alloc(9); d[0] = 3; d.writeBigUInt64LE(amt, 1); return d; };
  const ev = Buffer.alloc(16 + 32 * 3 + 8 * 6 + 16 + 8 * 2 + 1);
  Buffer.from(EVENT_IX_TAG + P.events.EvtLiquidityChange.discriminator, 'hex').copy(ev, 0);
  let o = 16;
  for (const k of [pool, POS, SIGNER]) { decodeBase58(k).copy(ev, o); o += 32; }
  for (const v of [eventA, eventB, eventA, eventB, 5n, 6n]) { ev.writeBigUInt64LE(v, o); o += 8; }
  ev.writeBigUInt64LE(77n, o); o += 16; // liquidity_delta
  o += 16; // thresholds
  ev[o] = changeType;
  const accounts = [key(21), POOL, POS, UA, UB, VA, VB, MA, MB, key(20), SIGNER, TOKEN, TOKEN, key(22), P.address].map(idx);
  return {
    slot: 100, blockTime: 1700000000, version: 0,
    transaction: { signatures: ['S1'], message: { accountKeys: keys, instructions: [{ programIdIndex: idx(P.address), accounts, data: encodeBase58(ixData) }] } },
    meta: {
      err, fee: 5000, preBalances: keys.map(() => 0), postBalances: keys.map(() => 0), loadedAddresses: { writable: [], readonly: [] },
      innerInstructions: [{ index: 0, instructions: [
        { programIdIndex: idx(TOKEN), accounts: [idx(VA), idx(UA), idx(key(21))], data: encodeBase58(tr(outA)), stackHeight: 2 },
        { programIdIndex: idx(TOKEN), accounts: [idx(VB), idx(UB), idx(key(21))], data: encodeBase58(tr(outB)), stackHeight: 2 },
        { programIdIndex: idx(P.address), accounts: [idx(key(22))], data: encodeBase58(ev), stackHeight: 2 },
      ] }],
      preTokenBalances: [], postTokenBalances: [],
    },
  };
}

test('a remove_liquidity with matching vault transfers is a confirmed removal', () => {
  const tx = normalizeTransaction('S1', removeTx());
  assert.deepEqual(classify(tx, 'dammV2').unknown, []);
  const [c] = liquidityChanges(tx, 'dammV2', POOL);
  assert.equal(c.kind, 'remove');
  assert.equal(c.confirmed, true);
  assert.equal(c.amounts.tokenA, 1000n);
  assert.equal(c.amounts.tokenB, 2000n);
  assert.equal(c.instruction.name, 'remove_liquidity');
});

test('vault transfers that disagree with the event leave the removal unconfirmed', () => {
  const [c] = liquidityChanges(normalizeTransaction('S1', removeTx({ outA: 999n })), 'dammV2', POOL);
  assert.equal(c.confirmed, false);
  assert.equal(c.checks.vaultTransfers, false);
});

test('events of another pool, adds and failed transactions are not removals of this pool', () => {
  assert.deepEqual(liquidityChanges(normalizeTransaction('S1', removeTx({ pool: key(99) })), 'dammV2', POOL), []);
  assert.equal(liquidityChanges(normalizeTransaction('S1', removeTx({ changeType: 0 })), 'dammV2', POOL)[0].kind, 'add');
  assert.deepEqual(liquidityChanges(normalizeTransaction('S1', removeTx({ err: { InstructionError: [0, 'Custom'] } })), 'dammV2', POOL), []);
});

// --- coverage with a scripted RPC ---
function fakeRpc(pages, txs = {}) {
  let i = 0;
  return createRpc({
    endpoint: 'http://localhost/rpc',
    fetcher: async (_, init) => {
      const { id, method, params } = JSON.parse(init.body);
      let result;
      if (method === 'getSignaturesForAddress') result = pages[i++] ?? [];
      else if (method === 'getTransaction') result = txs[params[0]] ?? null;
      return { ok: true, status: 200, headers: new Map(), text: async () => JSON.stringify({ jsonrpc: '2.0', id, result }) };
    },
  });
}
const sig = (s, slot, blockTime, err = null) => ({ signature: s, slot, blockTime, err });

test('enumeration crosses the lower boundary and keeps only in-window signatures', async () => {
  const r = await enumerateWindow(fakeRpc([[sig('a', 30, 300), sig('b', 20, 200), sig('c', 10, 100)]]), POOL, 150, 250);
  assert.deepEqual(r.inWindow.map((s) => s.signature), ['b']);
  assert.equal(r.lower.signature, 'c');
  assert.deepEqual(r.reasons, []);
});

test('history that ends before the window start is incomplete, never empty-covered', async () => {
  const r = await enumerateWindow(fakeRpc([[sig('a', 30, 300)], []]), POOL, 150, 250);
  assert.equal(r.lower, null);
  assert.ok(r.reasons.includes('boundary-not-crossed:history-exhausted'));
});

test('duplicate signatures and increasing slots are reported', async () => {
  const r = await enumerateWindow(fakeRpc([[sig('a', 30, 300), sig('b', 40, 200), sig('b', 10, 200), sig('c', 5, 100)]]), POOL, 150, 250);
  assert.ok(r.reasons.includes('enumeration:slot-order'));
  assert.ok(r.reasons.includes('enumeration:duplicate-signature'));
});

test('scanWindow: covered window with a confirmed removal -> removal-found; missing tx -> incomplete', async () => {
  const tx = removeTx(); tx.transaction.signatures = ['b']; tx.slot = 20;
  const ok = await scanWindow({ rpc: fakeRpc([[sig('b', 20, 200), sig('c', 10, 100)]], { b: tx }), programKey: 'dammV2', pool: POOL, t0: 150, t1: 250 });
  assert.equal(ok.verdict, 'removal-found');
  assert.equal(ok.coverage.covered, true);
  const miss = await scanWindow({ rpc: fakeRpc([[sig('b', 20, 200), sig('c', 10, 100)]], {}), programKey: 'dammV2', pool: POOL, t0: 150, t1: 250, retryDelayMs: 0 });
  assert.equal(miss.verdict, 'incomplete');
  assert.ok(miss.coverage.reasons.includes('fetch-failed:null'));
});

test('scanWindow: only failed transactions in a crossed window -> covered-no-removal', async () => {
  const r = await scanWindow({ rpc: fakeRpc([[sig('b', 20, 200, { InstructionError: [0, 'x'] }), sig('c', 10, 100)]]), programKey: 'dammV2', pool: POOL, t0: 150, t1: 250 });
  assert.equal(r.verdict, 'covered-no-removal');
  assert.equal(r.coverage.failedInWindow, 1);
});

test('rpc retries 429 with Retry-After and then gives up with a typed error; budget is enforced', async () => {
  let n = 0;
  const slept = [];
  const rpc = createRpc({ endpoint: 'http://localhost/x', retries: 2, sleep: async (ms) => slept.push(ms), fetcher: async () => { n++; return { ok: false, status: 429, headers: new Map([['retry-after', '2']]), text: async () => '' }; } });
  await assert.rejects(rpc.finalizedSlot(), (e) => e.kind === 'http' && e.status === 429);
  assert.equal(n, 3);
  assert.deepEqual(slept, [2000, 2000]);
  const small = createRpc({ endpoint: 'http://localhost/x', budget: 1, fetcher: async (_, i) => ({ ok: true, status: 200, headers: new Map(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(i.body).id, result: 1 }) }) });
  await small.finalizedSlot();
  await assert.rejects(small.finalizedSlot(), (e) => e.kind === 'budget');
});

test('rpc refuses non-https endpoints and never echoes the endpoint in errors', async () => {
  assert.throws(() => createRpc({ endpoint: 'http://example.com/?api-key=SECRET' }), (e) => !String(e.message).includes('SECRET'));
  const rpc = createRpc({ endpoint: 'https://example.com/?api-key=SECRET', retries: 0, fetcher: async () => { throw new TypeError('boom'); } });
  await assert.rejects(rpc.finalizedSlot(), (e) => !String(e.message).includes('SECRET'));
});

test('an anchor must reference the pool and be at or after the window end; then paging starts below it', async () => {
  const anchorTx = (pool, blockTime) => ({ slot: 40, blockTime, transaction: { signatures: ['z'], message: { accountKeys: [pool], instructions: [] } }, meta: { err: null } });
  const ok = await enumerateWindow(fakeRpc([[sig('b', 20, 200), sig('c', 10, 100)]], { z: anchorTx(POOL, 260) }), POOL, 150, 250, { anchor: 'z' });
  assert.deepEqual(ok.reasons, []);
  assert.equal(ok.anchor.slot, 40);
  assert.deepEqual(ok.inWindow.map((s) => s.signature), ['b']);
  const early = await enumerateWindow(fakeRpc([], { z: anchorTx(POOL, 240) }), POOL, 150, 250, { anchor: 'z' });
  assert.deepEqual(early.reasons, ['anchor:invalid']);
  const other = await enumerateWindow(fakeRpc([], { z: anchorTx(key(98), 300) }), POOL, 150, 250, { anchor: 'z' });
  assert.deepEqual(other.reasons, ['anchor:invalid']);
});

test('a transaction whose first fetch fails is retried after the main pass and the window stays covered', async () => {
  const tx = removeTx(); tx.transaction.signatures = ['b']; tx.slot = 20;
  let calls = 0;
  const rpc = createRpc({
    endpoint: 'http://localhost/rpc', retries: 0,
    fetcher: async (_, init) => {
      const { id, method } = JSON.parse(init.body);
      if (method === 'getTransaction' && calls++ === 0) return { ok: false, status: 503, headers: new Map(), text: async () => '' };
      const result = method === 'getSignaturesForAddress' ? [sig('b', 20, 200), sig('c', 10, 100)] : tx;
      return { ok: true, status: 200, headers: new Map(), text: async () => JSON.stringify({ jsonrpc: '2.0', id, result }) };
    },
  });
  const r = await scanWindow({ rpc, programKey: 'dammV2', pool: POOL, t0: 150, t1: 250, retryDelayMs: 0 });
  assert.equal(calls, 2);
  assert.equal(r.coverage.covered, true);
  assert.equal(r.verdict, 'removal-found');
});

// --- lower boundary by pool creation ---
function createTx(sigName, slot, blockTime, pool) {
  const ixName = 'initialize_customizable_pool';
  const acc = P.instructions[ixName].accounts;
  const keys = acc.map((n, i) => (n === 'pool' ? pool : key(100 + i)));
  keys.push(P.address);
  const data = Buffer.concat([Buffer.from(P.instructions[ixName].discriminator, 'hex'), Buffer.alloc(8)]);
  return {
    slot, blockTime, version: 0,
    transaction: { signatures: [sigName], message: { accountKeys: keys, instructions: [{ programIdIndex: keys.length - 1, accounts: acc.map((_, i) => i), data: encodeBase58(data) }] } },
    meta: { err: null, fee: 5000, preBalances: keys.map(() => 0), postBalances: keys.map(() => 0), loadedAddresses: { writable: [], readonly: [] }, innerInstructions: [], preTokenBalances: [], postTokenBalances: [] },
  };
}

test('history that ends at the transaction that created this pool bounds the window (covered)', async () => {
  const r = await scanWindow({ rpc: fakeRpc([[sig('b', 20, 220), sig('c', 10, 200)], []], { b: createTx('b', 20, 220, POOL), c: createTx('c', 10, 200, POOL) }), programKey: 'dammV2', pool: POOL, t0: 150, t1: 250, retryDelayMs: 0 });
  assert.equal(r.coverage.lowerBoundary.kind, 'pool-creation');
  assert.equal(r.coverage.lowerBoundary.signature, 'c');
  assert.equal(r.coverage.covered, true);
  assert.equal(r.verdict, 'covered-no-removal');
});

test('history that ends at anything other than this pool\'s creation stays incomplete', async () => {
  const other = await scanWindow({ rpc: fakeRpc([[sig('c', 10, 200)], []], { c: createTx('c', 10, 200, key(97)) }), programKey: 'dammV2', pool: POOL, t0: 150, t1: 250, retryDelayMs: 0 });
  assert.equal(other.coverage.covered, false);
  assert.ok(other.coverage.reasons.includes('boundary-not-crossed:history-exhausted'));
  const swapFirst = removeTx(); swapFirst.transaction.signatures = ['c']; swapFirst.slot = 10;
  const notCreate = await scanWindow({ rpc: fakeRpc([[sig('c', 10, 200)], []], { c: swapFirst }), programKey: 'dammV2', pool: POOL, t0: 150, t1: 250, retryDelayMs: 0 });
  assert.equal(notCreate.coverage.covered, false);
});
