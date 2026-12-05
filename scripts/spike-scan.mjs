#!/usr/bin/env node
// Spike: scan the newest finalized transactions of a pool, classify the pool program's instructions and report
// liquidity changes. Read-only. Output goes to stdout (no data written).
//   SOLANA_RPC_URL=... node scripts/spike-scan.mjs dammV2 <pool> [maxTx=300] [rps=4]
import { createRpc } from '../lib/solana/rpc.mjs';
import { normalizeTransaction } from '../lib/solana/normalize.mjs';
import { classify, liquidityChanges } from '../lib/solana/lp-events.mjs';

const [programKey, pool, maxTxArg = '300', rpsArg = '4'] = process.argv.slice(2);
const endpoint = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const rpc = createRpc({ endpoint, budget: Number(maxTxArg) + 20 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sigs = await rpc.signatures(pool, { limit: 1000 });
const names = new Map();
let unknown = 0, failed = 0, fetched = 0;
const changes = [];
for (const s of sigs.slice(0, Number(maxTxArg))) {
  if (s.err) { failed++; continue; }
  const raw = await rpc.transaction(s.signature);
  await sleep(1000 / Number(rpsArg));
  if (!raw) continue;
  fetched++;
  const tx = normalizeTransaction(s.signature, raw);
  const c = classify(tx, programKey);
  for (const i of c.instructions) names.set(i.name ?? `UNKNOWN:${i.discriminator}`, (names.get(i.name ?? `UNKNOWN:${i.discriminator}`) ?? 0) + 1);
  unknown += c.unknown.length;
  for (const ch of liquidityChanges(tx, programKey, pool)) changes.push({ signature: s.signature, slot: tx.slot, blockTime: tx.blockTime, ...ch });
}
const big = (_, v) => (typeof v === 'bigint' ? v.toString() : v);
console.log(JSON.stringify({ scanned: sigs.length, fetched, failed, unknown, instructionNames: Object.fromEntries(names), rpcCalls: rpc.used }, big, 1));
for (const c of changes) console.log(JSON.stringify(c, big));
