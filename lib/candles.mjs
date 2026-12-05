// CoinGecko on-chain pool OHLCV: request building, response validation, UTC alignment, paging and window stats.
// Pure functions (no key, no network) so they are unit-tested; lib/coingecko.ts does the server-side fetch.
// API: GET {base}/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}?aggregate=&before_timestamp=&limit=&currency=&token=
// Candles are [unix_seconds, open, high, low, close, volume_usd], newest first; older pages use before_timestamp =
// oldest - 1 (https://docs.coingecko.com/reference/pool-ohlcv-contract-address).

export const PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
export const DEMO_BASE = 'https://api.coingecko.com/api/v3';

/** Keep each key on its own first-party host. Never retry a key against the other plan. */
export function providerConfig(proKey, demoKey) {
  if (proKey) return { base: PRO_BASE, header: 'x-cg-pro-api-key', key: proKey };
  if (demoKey) return { base: DEMO_BASE, header: 'x-cg-demo-api-key', key: demoKey };
  return null;
}

export const AGGREGATES = { minute: [1, 5, 15], hour: [1, 4, 12], day: [1] };
const UNIT = { minute: 60, hour: 3600, day: 86400 };

export class CandleError extends Error {
  constructor(message, kind, status) {
    super(message);
    this.kind = kind; // 'config' | 'unauthorized' | 'rate-limited' | 'upstream' | 'shape' | 'empty'
    this.status = status;
  }
}

export function intervalSeconds(timeframe, aggregate) {
  if (!AGGREGATES[timeframe]?.includes(aggregate)) throw new CandleError(`unsupported interval ${timeframe}/${aggregate}`, 'config');
  return UNIT[timeframe] * aggregate;
}

export function ohlcvUrl({ pool, timeframe, aggregate, beforeTimestamp, limit = 1000, currency = 'usd', token = 'base', base = PRO_BASE }) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(pool ?? '')) throw new CandleError('invalid pool address', 'config');
  intervalSeconds(timeframe, aggregate);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new CandleError('limit must be 1..1000', 'config');
  const u = new URL(`${base}/onchain/networks/solana/pools/${pool}/ohlcv/${timeframe}`);
  u.searchParams.set('aggregate', String(aggregate));
  u.searchParams.set('limit', String(limit));
  u.searchParams.set('currency', currency);
  u.searchParams.set('token', token);
  if (beforeTimestamp != null) u.searchParams.set('before_timestamp', String(beforeTimestamp));
  return u;
}

export function classifyHttp(status) {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'rate-limited';
  return 'upstream';
}

/** Validate one response body -> { candles (ascending), meta } */
export function parseOhlcv(body, { timeframe, aggregate }) {
  const list = body?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) throw new CandleError('response has no ohlcv_list', 'shape');
  const step = intervalSeconds(timeframe, aggregate);
  const candles = list.map((row) => {
    if (!Array.isArray(row) || row.length !== 6) throw new CandleError('candle is not [t,o,h,l,c,v]', 'shape');
    const [t, o, h, l, c, v] = row.map(Number);
    if (!Number.isSafeInteger(t) || [o, h, l, c, v].some((x) => !Number.isFinite(x) || x < 0)) throw new CandleError('candle has invalid numbers', 'shape');
    if (t % step !== 0) throw new CandleError(`candle ${t} is not aligned to ${step}s UTC boundaries`, 'shape');
    if (h < Math.max(o, c, l) || l > Math.min(o, c, h)) throw new CandleError(`candle ${t} has inconsistent high/low`, 'shape');
    return { t, o, h, l, c, v };
  });
  candles.sort((a, b) => a.t - b.t);
  for (let i = 1; i < candles.length; i++) if (candles[i].t === candles[i - 1].t) throw new CandleError(`duplicate candle ${candles[i].t}`, 'shape');
  const meta = body?.meta ?? {};
  return { candles, meta: { base: meta.base ?? null, quote: meta.quote ?? null } };
}

/**
 * Collect candles covering [from, to) by paging older with before_timestamp.
 * fetchPage(url) -> parsed JSON body (throws CandleError on HTTP errors). Returns ascending candles within range,
 * the number of pages and whether the range start was reached (otherwise the series is reported as truncated).
 */
export async function collectRange({ pool, timeframe, aggregate, from, to, fetchPage, maxPages = 10, token = 'base', currency = 'usd', base = PRO_BASE }) {
  const step = intervalSeconds(timeframe, aggregate);
  const out = new Map();
  let before = to - 1;
  let pages = 0;
  let reachedStart = false;
  let meta = null;
  while (pages < maxPages) {
    const body = await fetchPage(ohlcvUrl({ pool, timeframe, aggregate, beforeTimestamp: before, token, currency, base }));
    pages++;
    const parsed = parseOhlcv(body, { timeframe, aggregate });
    meta ??= parsed.meta;
    if (parsed.candles.length === 0) break;
    for (const c of parsed.candles) if (c.t >= from - step && c.t < to) out.set(c.t, c);
    const oldest = parsed.candles[0].t;
    if (oldest <= from) { reachedStart = true; break; }
    before = oldest - 1;
  }
  const candles = [...out.values()].filter((c) => c.t + step > from).sort((a, b) => a.t - b.t);
  return { candles, pages, reachedStart, meta, step };
}

/** Floor a unix time to the candle boundary (UTC). */
export const floorTo = (t, step) => Math.floor(t / step) * step;

/** Price/volume stats for [from, to): first open, last close, change, high/low, volume sum, missing buckets. */
export function windowStats(candles, from, to, step) {
  const inside = candles.filter((c) => c.t >= from && c.t < to);
  const expected = Math.round((to - from) / step);
  if (!inside.length) return { candles: 0, expected, missing: expected, open: null, close: null, changePct: null, high: null, low: null, volume: 0 };
  const open = inside[0].o;
  const close = inside.at(-1).c;
  return {
    candles: inside.length,
    expected,
    missing: expected - inside.length, // CoinGecko omits empty intervals unless include_empty_intervals=true
    open, close,
    changePct: open > 0 ? ((close - open) / open) * 100 : null,
    high: Math.max(...inside.map((c) => c.h)),
    low: Math.min(...inside.map((c) => c.l)),
    volume: inside.reduce((s, c) => s + c.v, 0),
  };
}

/** Largest absolute close-to-close move between consecutive windows of `span` seconds (for picking demo windows). */
export function materialMoves(candles, span, step, { minPct = 1 } = {}) {
  const byT = new Map(candles.map((c) => [c.t, c]));
  const res = [];
  for (const c of candles) {
    if (c.t % span !== 0) continue;
    const end = byT.get(c.t + span - step);
    if (!end) continue;
    const pct = ((end.c - c.o) / c.o) * 100;
    if (Math.abs(pct) >= minPct) res.push({ t0: c.t, t1: c.t + span, open: c.o, close: end.c, changePct: pct });
  }
  return res.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
}
