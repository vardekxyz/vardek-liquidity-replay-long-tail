#!/usr/bin/env node
// Scan one pool window for LP removals with a coverage verdict. Read-only RPC; writes JSON under data/ (ignored).
//   op run -- node evidence/scan-window.mjs dammV2 <pool> <t0 ISO|unix> <t1 ISO|unix> [--concurrency 8]
//        [--max-tx 20000] [--cross https://api.mainnet-beta.solana.com] [--out data/scan-<...>.json]
// RPC: SOLANA_RPC_URL, or HELIUS_API_KEY (the URL is built here and never printed).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRpc } from '../lib/solana/rpc.mjs';
import { scanWindow, crossCheck } from '../lib/solana/coverage.mjs';
import { endpointFromEnv } from './rpc-env.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const concurrency = Number(flag('--concurrency', '8'));
const maxTx = Number(flag('--max-tx', '20000'));
const cross = flag('--cross', null);
const outArg = flag('--out', null);
const enumerate = flag('--enumerate', null);
const anchor = flag('--anchor', null); // a pool signature after t1 to start paging from (verified) // search mode: enumerate another address (never 'covered')
const [programKey, pool, a, b] = args;
const toUnix = (v) => (/^\d+$/.test(v ?? '') ? Number(v) : Math.floor(Date.parse(v) / 1000));
const t0 = toUnix(a);
const t1 = toUnix(b);
if (!programKey || !pool || !Number.isSafeInteger(t0) || !Number.isSafeInteger(t1) || t0 >= t1) {
  console.error('usage: scan-window.mjs dammV2 <pool> <t0> <t1> [--cross URL] [--out FILE]');
  process.exit(2);
}

const { endpoint, provider } = endpointFromEnv();
const rpc = createRpc({ endpoint, budget: maxTx + 1000 });
const started = Date.now();
let last = 0;
const res = await scanWindow({
  rpc, programKey, pool, t0, t1, concurrency, maxTx, provider, ...(enumerate ? { enumerateAddress: enumerate } : {}), anchor,
  keepRaw: (_, ch) => ch.some((c) => c.kind === 'remove'),
  onProgress: (d, n) => { if (Date.now() - last > 10000) { last = Date.now(); console.error(`fetched ${d}/${n}`); } },
});
if (cross) {
  const rpc2 = createRpc({ endpoint: cross, budget: 2000 });
  res.crossCheck = { provider: new URL(cross).hostname, ...(await crossCheck(rpc2, pool, t0, t1, res.signatureSet, { anchor, creationProven: res.coverage.lowerBoundary?.kind === 'pool-creation' })) };
  if (!res.crossCheck.ok) {
    res.coverage.reasons.push('provider-disagreement');
    res.coverage.covered = false; // a disagreeing second index means the window is not proven
    if (res.verdict === 'covered-no-removal') res.verdict = 'incomplete';
  }
}
res.generatedAt = new Date().toISOString();
res.elapsedSeconds = Math.round((Date.now() - started) / 1000);
const big = (_, v) => (typeof v === 'bigint' ? v.toString() : v);
const out = outArg ?? `data/scan-${programKey}-${pool.slice(0, 8)}-${t0}-${t1}.json`;
mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
writeFileSync(out, JSON.stringify(res, big, 1));
console.log(JSON.stringify({ out, verdict: res.verdict, coverage: { ...res.coverage, instructionCounts: res.coverage.instructionCounts }, removals: res.removals.length, unconfirmed: res.unconfirmedRemovals.length, adds: res.adds.length, crossCheck: res.crossCheck ?? null, elapsedSeconds: res.elapsedSeconds }, big, 1));
