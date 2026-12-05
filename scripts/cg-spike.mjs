#!/usr/bin/env node
// CoinGecko data spike (server-side, key from the environment via `op run`). Prints status and data SHAPE only:
// never the key, never raw candles to disk (CoinGecko terms discourage storing data; nothing here is cached).
//   COINGECKO_API_KEY=op://... op run -- node scripts/cg-spike.mjs <pool> [<from ISO> <to ISO>] [--search irene]
import { PRO_BASE, collectRange, classifyHttp, CandleError, materialMoves, windowStats } from '../lib/candles.mjs';

const args = process.argv.slice(2);
const si = args.indexOf('--search');
const search = si >= 0 ? args.splice(si, 2)[1] : null;
const [pool, fromIso, toIso] = args;
const key = process.env.COINGECKO_API_KEY;
if (!key) { console.error('COINGECKO_API_KEY is not set (run under op run)'); process.exit(2); }

let calls = 0;
const headersSeen = {};
async function get(url) {
  calls++;
  const res = await fetch(url, { headers: { 'x-cg-pro-api-key': key, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  for (const h of ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'cache-control', 'age', 'retry-after']) {
    const v = res.headers.get(h);
    if (v != null) headersSeen[h] = v;
  }
  if (!res.ok) throw new CandleError(`HTTP ${res.status} for ${new URL(url).pathname}`, classifyHttp(res.status), res.status);
  return res.json();
}

const ping = await get(`${PRO_BASE}/ping`);
console.log('ping:', JSON.stringify(ping).slice(0, 80));
try {
  const k = await get(`${PRO_BASE}/key`);
  const keep = ['plan', 'rate_limit_request_per_minute', 'monthly_call_credit', 'current_total_monthly_calls', 'current_remaining_monthly_calls'];
  console.log('key:', JSON.stringify(Object.fromEntries(keep.filter((f) => f in k).map((f) => [f, k[f]]))));
} catch (e) { console.log('key endpoint:', e.kind, e.status); }

if (search) {
  const r = await get(`${PRO_BASE}/onchain/search/pools?query=${encodeURIComponent(search)}&network=solana`);
  for (const p of (r.data ?? []).slice(0, 10)) {
    const a = p.attributes ?? {};
    console.log('pool:', a.address, '|', a.name, '| dex', p.relationships?.dex?.data?.id, '| created', a.pool_created_at, '| reserve $', Math.round(Number(a.reserve_in_usd ?? 0)), '| vol24h $', Math.round(Number(a.volume_usd?.h24 ?? 0)));
  }
}

if (pool) {
  const info = await get(`${PRO_BASE}/onchain/networks/solana/pools/${pool}`);
  const a = info.data?.attributes ?? {};
  console.log('pool info:', a.name, '| dex', info.data?.relationships?.dex?.data?.id, '| created', a.pool_created_at, '| reserve $', Math.round(Number(a.reserve_in_usd ?? 0)));
  const to = toIso ? Math.floor(Date.parse(toIso) / 1000) : Math.floor(Date.now() / 1000);
  const from = fromIso ? Math.floor(Date.parse(fromIso) / 1000) : to - 3 * 86400;
  for (const [timeframe, aggregate] of [['minute', 1], ['minute', 5], ['minute', 15]]) {
    const r = await collectRange({ pool, timeframe, aggregate, from, to, fetchPage: get, maxPages: 20 });
    const s = windowStats(r.candles, from, to, r.step);
    console.log(`${timeframe}/${aggregate}: pages ${r.pages}, reachedStart ${r.reachedStart}, candles ${s.candles}/${s.expected} (missing ${s.missing}), first ${r.candles[0] ? new Date(r.candles[0].t * 1000).toISOString() : '-'}, last ${r.candles.at(-1) ? new Date(r.candles.at(-1).t * 1000).toISOString() : '-'}, change ${s.changePct?.toFixed(2)}%`);
    if (timeframe === 'minute' && aggregate === 5) {
      for (const span of [3600, 4 * 3600]) {
        const top = materialMoves(r.candles, span, r.step, { minPct: 0.5 }).slice(0, 8);
        console.log(`  top ${span / 3600}h moves:`, top.map((m) => `${new Date(m.t0 * 1000).toISOString().slice(0, 16)} ${m.changePct.toFixed(2)}%`).join(' | '));
      }
    }
  }
}
console.log('calls:', calls, 'rate-limit headers seen:', JSON.stringify(headersSeen));
