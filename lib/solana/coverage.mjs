// Window coverage for one pool: is every finalized transaction that references the pool in [t0, t1) accounted for,
// and did any of them confirm an LP removal?
//
// Definition (also rendered in the app). A window W = [t0, t1) (unix seconds, UTC) is COVERED for pool P iff
//  1. finalized getSignaturesForAddress(P) was paged from the newest signature down until a signature with
//     blockTime < t0 appeared (lower boundary crossed), slots never increased, no signature repeated, every
//     in-window entry carried a blockTime, and no RPC call failed;
//  2. every successful in-window transaction was fetched (finalized) and its slot and first signature match;
//  3. every instruction of the pool's program in those transactions has a known discriminator (pinned IDL);
//  4. (optional) a second provider returned the same in-window signature set; without it the verdict says so.
// Lower boundary, second form: when the address index runs out of history inside the window, the window is still
// bounded if the oldest successful transaction is the instruction that CREATED this pool account (nothing can
// reference the pool before it exists; only failed transactions may precede it).
// Agave indexes getSignaturesForAddress over all account keys of the sanitized message, ALT-loaded ones included
// (anza-xyz/agave rpc/src/transaction_status_service.rs), so the enumeration finds every tx that references P.
// Failed transactions cannot move liquidity; they are counted, not decoded.
// Result: 'removal-found' (≥1 confirmed removal) | 'covered-no-removal' | 'incomplete' (with reasons). An incomplete
// window is never reported as "no removal".
import { createHash } from 'node:crypto';
import { normalizeTransaction } from './normalize.mjs';
import { accountOf, classify, liquidityChanges, PROGRAMS } from './lp-events.mjs';

// anchor: optional signature to start paging from (exclusive). It must be a finalized transaction that references
// `pool` with blockTime >= t1; then everything older than it is enumerated exactly as from the tip.
export async function enumerateWindow(rpc, pool, t0, t1, { maxPages = 400, anchor = null } = {}) {
  const reasons = [];
  let anchorInfo = null;
  if (anchor) {
    try {
      const tx = await rpc.transaction(anchor);
      const keys = tx ? [...tx.transaction.message.accountKeys, ...(tx.meta?.loadedAddresses?.writable ?? []), ...(tx.meta?.loadedAddresses?.readonly ?? [])] : [];
      if (!tx || tx.blockTime == null || tx.blockTime < t1 || !keys.includes(pool)) reasons.push('anchor:invalid');
      else anchorInfo = { signature: anchor, slot: tx.slot, blockTime: tx.blockTime };
    } catch (e) { reasons.push(`rpc:${e.kind ?? 'error'}`); }
    if (!anchorInfo) return { inWindow: [], lower: null, newest: null, pages: 0, anchor: null, reasons };
  }
  const inWindow = [];
  let before = anchorInfo?.signature;
  let lastSlot = anchorInfo?.slot ?? Infinity;
  const seen = new Set();
  let lower = null;
  let newest = null;
  let pages = 0;
  try {
    while (!lower) {
      if (pages >= maxPages) { reasons.push('budget:signature-pages'); break; }
      const page = await rpc.signatures(pool, { before, limit: 1000 });
      pages++;
      if (!Array.isArray(page)) { reasons.push('rpc:bad-signature-page'); break; }
      if (page.length === 0) { reasons.push('boundary-not-crossed:history-exhausted'); break; }
      for (const s of page) {
        if (newest === null) newest = { signature: s.signature, slot: s.slot, blockTime: s.blockTime };
        if (seen.has(s.signature)) { reasons.push('enumeration:duplicate-signature'); continue; }
        seen.add(s.signature);
        if (s.slot > lastSlot) reasons.push('enumeration:slot-order');
        lastSlot = s.slot;
        if (s.blockTime == null) {
          // only matters if it could fall inside the window; ordering by slot still bounds it
          if (!lower) reasons.push('enumeration:missing-blocktime');
          continue;
        }
        if (s.blockTime < t0) { lower = { signature: s.signature, slot: s.slot, blockTime: s.blockTime }; break; }
        if (s.blockTime < t1) inWindow.push({ signature: s.signature, slot: s.slot, blockTime: s.blockTime, err: s.err ?? null });
      }
      before = page.at(-1).signature;
    }
  } catch (e) {
    reasons.push(`rpc:${e.kind ?? 'error'}`);
  }
  if (newest && newest.blockTime != null && newest.blockTime < t1) {
    // the newest signature is already before t1: fine only because paging started at the tip
  }
  return { inWindow, lower, newest, pages, anchor: anchorInfo, reasons: [...new Set(reasons)] };
}

// enumerateAddress: search mode only (e.g. a pool vault, which bots that merely read the pool never touch). A scan
// that does not enumerate the pool itself is never reported as covered.
export async function scanWindow({ rpc, programKey, pool, t0, t1, concurrency = 8, maxTx = 20000, provider = 'unknown', keepRaw = () => false, onProgress, enumerateAddress = pool, anchor = null, retryRounds = 3, retryDelayMs = 2000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!PROGRAMS[programKey]) throw Error(`unknown program ${programKey}`);
  if (!(Number.isSafeInteger(t0) && Number.isSafeInteger(t1) && t0 < t1)) throw Error('invalid window');
  const en = await enumerateWindow(rpc, enumerateAddress, t0, t1, { anchor });
  const reasons = [...en.reasons];
  if (enumerateAddress !== pool) reasons.push('search-mode:not-pool-enumeration');
  const ok = en.inWindow.filter((s) => s.err === null);
  if (ok.length > maxTx) reasons.push('budget:transactions');
  const todo = ok.slice(0, maxTx);
  const txIndex = [];
  const changes = [];
  const instructionCounts = {};
  const raws = {};
  let next = 0;
  let done = 0;
  // A failed or empty fetch is retried later (sequentially, after the main pass); only a fetch that still fails in
  // the last round is recorded as a coverage gap.
  const retry = [];
  async function processOne(s, finalRound) {
      let raw;
      try {
        raw = await rpc.transaction(s.signature);
      } catch (e) {
        if (!finalRound && e.kind !== 'budget') { retry.push(s); return; }
        reasons.push(`fetch-failed:${e.kind ?? 'error'}`);
        txIndex.push({ signature: s.signature, slot: s.slot, blockTime: s.blockTime, fetched: false });
        return;
      }
      if (!raw && !finalRound) { retry.push(s); return; }
      done++;
      onProgress?.(done, todo.length);
      if (!raw) { reasons.push('fetch-failed:null'); txIndex.push({ signature: s.signature, slot: s.slot, blockTime: s.blockTime, fetched: false }); return; }
      let tx;
      try {
        tx = normalizeTransaction(s.signature, raw);
      } catch (e) {
        reasons.push('decode:normalize');
        txIndex.push({ signature: s.signature, slot: s.slot, blockTime: s.blockTime, fetched: true, normalized: false });
        return;
      }
      if (tx.slot !== s.slot) reasons.push('fetch:slot-mismatch');
      const c = classify(tx, programKey);
      for (const i of c.instructions) instructionCounts[i.name ?? `unknown:${i.discriminator}`] = (instructionCounts[i.name ?? `unknown:${i.discriminator}`] ?? 0) + 1;
      if (c.unknown.length) reasons.push('unknown-instruction');
      const ch = liquidityChanges(tx, programKey, pool).map((x) => ({ signature: s.signature, slot: tx.slot, blockTime: tx.blockTime, ...x }));
      changes.push(...ch);
      const rawText = JSON.stringify(raw);
      const createsPool = c.instructions.some((i) => /^(initialize_|create_pool)/.test(i.name ?? '') && accountOf(programKey, i, 'pool') === pool);
      txIndex.push({
        signature: s.signature, slot: tx.slot, blockTime: tx.blockTime, fetched: true, normalized: true, createsPool,
        invokesProgram: c.instructions.length > 0, programInstructions: c.instructions.map((i) => i.name ?? `unknown:${i.discriminator}`),
        rawSha256: createHash('sha256').update(rawText).digest('hex'),
      });
      if (keepRaw(s.signature, ch)) raws[s.signature] = raw;
  }
  async function worker() {
    while (next < todo.length) await processOne(todo[next++], false);
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, todo.length)) }, worker));
  for (let round = 1; round <= retryRounds && retry.length; round++) {
    const batch = retry.splice(0);
    await sleep(retryDelayMs * round);
    for (const s of batch) await processOne(s, round === retryRounds);
  }
  txIndex.sort((a, b) => b.slot - a.slot || (a.signature < b.signature ? -1 : 1));
  changes.sort((a, b) => a.slot - b.slot);
  let lower = en.lower;
  const exhausted = 'boundary-not-crossed:history-exhausted';
  if (!lower && reasons.includes(exhausted)) {
    const oldestOk = [...en.inWindow].reverse().find((x) => x.err === null);
    const t = oldestOk && txIndex.find((x) => x.signature === oldestOk.signature);
    if (t?.createsPool) {
      lower = { kind: 'pool-creation', signature: t.signature, slot: t.slot, blockTime: t.blockTime };
      for (let i = reasons.length - 1; i >= 0; i--) if (reasons[i] === exhausted) reasons.splice(i, 1);
    }
  }
  const uniqueReasons = [...new Set(reasons)].sort();
  const removals = changes.filter((c) => c.kind === 'remove' && c.confirmed);
  const unconfirmedRemovals = changes.filter((c) => c.kind === 'remove' && !c.confirmed);
  if (unconfirmedRemovals.length) uniqueReasons.push('removal-unconfirmed');
  const covered = uniqueReasons.length === 0 && !!lower;
  return {
    pool, programKey, program: PROGRAMS[programKey].address, window: { t0, t1 }, provider, enumeratedAddress: enumerateAddress,
    verdict: removals.length ? 'removal-found' : covered ? 'covered-no-removal' : 'incomplete',
    coverage: {
      covered,
      reasons: uniqueReasons,
      signaturePages: en.pages,
      anchor: en.anchor,
      lowerBoundary: lower ? { kind: lower.kind ?? 'older-signature', ...lower } : null,
      newestSeen: en.newest,
      signaturesInWindow: en.inWindow.length,
      failedInWindow: en.inWindow.length - ok.length,
      fetched: txIndex.filter((t) => t.fetched).length,
      invokingProgram: txIndex.filter((t) => t.invokesProgram).length,
      instructionCounts,
      rpcCalls: rpc.used,
    },
    removals,
    unconfirmedRemovals,
    adds: changes.filter((c) => c.kind === 'add'),
    txIndex,
    signatureSet: en.inWindow.map((s) => s.signature).sort(),
    raws,
  };
}

/** Second-provider check: same in-window signature set (successful and failed). */
// creationProven: the primary scan bounded the window by the pool's creation, so the second provider may also run
// out of history (it must still return exactly the same signatures).
export async function crossCheck(rpc2, pool, t0, t1, expected, { anchor = null, creationProven = false } = {}) {
  const en = await enumerateWindow(rpc2, pool, t0, t1, { anchor });
  const reasons2 = creationProven ? en.reasons.filter((r) => r !== 'boundary-not-crossed:history-exhausted') : en.reasons;
  const got = en.inWindow.map((s) => s.signature).sort();
  const exp = [...expected].sort();
  const a = new Set(got);
  const b = new Set(exp);
  return {
    ok: reasons2.length === 0 && (!!en.lower || creationProven) && got.length === exp.length && got.every((s) => b.has(s)),
    reasons: en.reasons,
    onlySecond: got.filter((s) => !b.has(s)).length,
    onlyFirst: exp.filter((s) => !a.has(s)).length,
    count: got.length,
  };
}
