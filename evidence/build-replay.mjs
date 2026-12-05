#!/usr/bin/env node
// Turn a window scan (evidence/scan-window.mjs) into a committed replay definition fixtures/replays/<id>.json, plus
// the raw finalized transactions of confirmed removals under fixtures/raw/ (public chain data, used by offline tests).
// Pool mints come from the pool account decoded with the pinned official IDL (layout re-fetched at the pinned commit
// and checked against the pinned sha256); decimals from the mint accounts. Nothing from CoinGecko is stored.
//   op run -- node evidence/build-replay.mjs --scan data/scan-....json --id meteora-sol-usdc-removal \
//     --title "..." --summary "..." --interval minute:5 --context 2026-12-02T08:00:00Z/2026-12-02T14:00:00Z \
//     [--price-token base] [--compare other-id:"label"]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRpc } from '../lib/solana/rpc.mjs';
import { PROGRAMS, Reader } from '../lib/solana/lp-events.mjs';
import { endpointFromEnv } from './rpc-env.mjs';

const KNOWN = { So11111111111111111111111111111111111111112: 'SOL', EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC', Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT' };
const TOKEN_PROGRAMS = new Set(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']);

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const scanPath = opt('--scan');
const id = opt('--id');
if (!scanPath || !/^[a-z0-9-]{1,80}$/.test(id ?? '')) { console.error('need --scan FILE --id slug'); process.exit(2); }
const scan = JSON.parse(readFileSync(scanPath, 'utf8'));
const p = PROGRAMS[scan.programKey];
const [timeframe, agg] = (opt('--interval', 'minute:5')).split(':');
const [cFrom, cTo] = (opt('--context') ?? '').split('/').map((s) => Math.floor(Date.parse(s) / 1000));
if (!Number.isSafeInteger(cFrom) || !Number.isSafeInteger(cTo) || cFrom > scan.window.t0 || cTo < scan.window.t1) { console.error('--context must contain the window'); process.exit(2); }

// --- pool account -> mints, via the pinned IDL account layout ---
const idlUrl = `${p.source.repo.replace('github.com', 'raw.githubusercontent.com')}/${p.source.commit}/${p.source.path}`;
const idlText = await (await fetch(idlUrl, { redirect: 'error' })).text();
if (createHash('sha256').update(idlText).digest('hex') !== p.source.sha256) throw Error('IDL at the pinned commit does not match the pinned sha256');
const idl = JSON.parse(idlText);
const types = new Map(idl.types.map((t) => [t.name, t]));
function size(t) {
  const prim = { u8: 1, i8: 1, bool: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4, u64: 8, i64: 8, f64: 8, u128: 16, i128: 16, pubkey: 32 };
  if (typeof t === 'string') { if (!(t in prim)) throw Error(`variable/unknown type ${t}`); return prim[t]; }
  if (t.array) return size(t.array[0]) * t.array[1];
  if (t.defined) { const d = types.get(t.defined.name ?? t.defined); if (d?.type?.kind !== 'struct') throw Error(`not a struct ${JSON.stringify(t)}`); return d.type.fields.reduce((s, f) => s + size(f.type), 0); }
  throw Error(`unsupported type ${JSON.stringify(t)}`); // option/vec/enums are variable-size: refuse rather than guess
}
const poolType = types.get('Pool');
const disc = idl.accounts.find((a) => a.name === 'Pool').discriminator;
const { endpoint, provider } = endpointFromEnv();
const rpc = createRpc({ endpoint, budget: 20 });
const acc = (await rpc.account(scan.pool))?.value;
if (!acc || acc.owner !== p.address) throw Error('pool account missing or not owned by the program');
const data = Buffer.from(acc.data[0], 'base64');
if (!data.subarray(0, 8).equals(Buffer.from(disc))) throw Error('pool account discriminator mismatch');
let off = 8;
const fields = {};
for (const f of poolType.type.fields) {
  if (['token_a_mint', 'token_b_mint', 'base_mint', 'quote_mint'].includes(f.name)) fields[f.name] = new Reader(data, off).pubkey();
  if (Object.keys(fields).length === 2) break;
  off += size(f.type);
}
const [mintA, mintB] = scan.programKey === 'dammV2' ? [fields.token_a_mint, fields.token_b_mint] : [fields.base_mint, fields.quote_mint];
async function tokenMeta(mint) {
  const m = (await rpc.account(mint))?.value;
  if (!m || !TOKEN_PROGRAMS.has(m.owner)) throw Error(`mint ${mint} is not a token mint`);
  const decimals = Buffer.from(m.data[0], 'base64')[44];
  return { mint, symbol: opt(`--symbol-${mint}`, KNOWN[mint] ?? mint.slice(0, 4)), decimals };
}
const a = await tokenMeta(mintA);
const b = await tokenMeta(mintB);
// removals must use the same mints as the pool account
for (const r of scan.removals) if (r.vaults && (r.vaults.mintA !== mintA || r.vaults.mintB !== mintB)) throw Error(`removal ${r.signature} mints differ from the pool account`);

const priceToken = opt('--price-token', 'base');
const [cmpId, ...cmpLabel] = (opt('--compare', '') || '').split(':');
const replay = {
  id,
  title: opt('--title', `${a.symbol}/${b.symbol} replay`),
  summary: opt('--summary', ''),
  pool: scan.pool,
  programKey: scan.programKey,
  program: scan.program,
  dexLabel: p.label,
  pair: { a, b },
  priceToken,
  priceSymbol: opt('--price-symbol', priceToken === 'base' ? a.symbol : b.symbol),
  interval: { timeframe, aggregate: Number(agg) },
  window: scan.window,
  context: { from: cFrom, to: cTo },
  scan: {
    verdict: scan.verdict,
    provider: scan.provider,
    generatedAt: scan.generatedAt,
    covered: scan.coverage.covered,
    reasons: scan.coverage.reasons,
    signaturesInWindow: scan.coverage.signaturesInWindow,
    failedInWindow: scan.coverage.failedInWindow,
    fetched: scan.coverage.fetched,
    invokingProgram: scan.coverage.invokingProgram,
    instructionCounts: scan.coverage.instructionCounts,
    signaturePages: scan.coverage.signaturePages,
    lowerBoundary: scan.coverage.lowerBoundary,
    crossCheck: scan.crossCheck ? { provider: scan.crossCheck.provider, ok: scan.crossCheck.ok, count: scan.crossCheck.count, onlyFirst: scan.crossCheck.onlyFirst, onlySecond: scan.crossCheck.onlySecond } : null,
    idl: { repo: p.source.repo, commit: p.source.commit, sha256: p.source.sha256 },
    signatureSetSha256: createHash('sha256').update(scan.signatureSet.join('\n')).digest('hex'),
  },
  removals: scan.removals.map((r) => ({
    signature: r.signature, slot: r.slot, blockTime: r.blockTime, instruction: r.instruction.name,
    owner: r.amounts.owner, position: r.amounts.position ?? null,
    tokenAOut: r.amounts.tokenA, tokenBOut: r.amounts.tokenB,
    tokenAReceived: r.amounts.tokenAReceived ?? null, tokenBReceived: r.amounts.tokenBReceived ?? null,
    reserveAAfter: r.amounts.reserveAAfter ?? null, reserveBAfter: r.amounts.reserveBAfter ?? null,
    checks: { eventDecoded: r.checks.eventDecoded, parentInstruction: r.checks.parentInstruction, poolAccount: r.checks.poolAccount, vaultTransfers: r.checks.vaultTransfers === true },
  })),
  compare: cmpId ? { id: cmpId, label: cmpLabel.join(':') } : null,
};
mkdirSync(new URL('../fixtures/replays/', import.meta.url), { recursive: true });
mkdirSync(new URL('../fixtures/raw/', import.meta.url), { recursive: true });
writeFileSync(new URL(`../fixtures/replays/${id}.json`, import.meta.url), JSON.stringify(replay, null, 1) + '\n');
for (const [sig, raw] of Object.entries(scan.raws ?? {})) {
  writeFileSync(new URL(`../fixtures/raw/${sig}.json`, import.meta.url), JSON.stringify({ signature: sig, source: provider, commitment: 'finalized', transaction: raw }, null, 1) + '\n');
}
console.log(`wrote fixtures/replays/${id}.json (${replay.scan.verdict}, ${replay.removals.length} removals, ${a.symbol}/${b.symbol} decimals ${a.decimals}/${b.decimals}) and ${Object.keys(scan.raws ?? {}).length} raw txs`);
