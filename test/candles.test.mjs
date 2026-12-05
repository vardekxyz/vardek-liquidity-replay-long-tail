import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ohlcvUrl, parseOhlcv, collectRange, windowStats, floorTo, intervalSeconds, classifyHttp, materialMoves, CandleError, providerConfig, PRO_BASE, DEMO_BASE } from '../lib/candles.mjs';

const POOL = '8Pm2kZpnxD3hoMmt4bjStX2Pw2Z9abpbHzZxMPqxPmie';
const body = (rows) => ({ data: { attributes: { ohlcv_list: rows } }, meta: { base: { symbol: 'SOL' }, quote: { symbol: 'USDC' } } });

test('request URL carries pool, interval, before_timestamp and never a key', () => {
  const u = ohlcvUrl({ pool: POOL, timeframe: 'minute', aggregate: 5, beforeTimestamp: 1796295599 });
  assert.equal(u.pathname, `/api/v3/onchain/networks/solana/pools/${POOL}/ohlcv/minute`);
  assert.equal(u.searchParams.get('aggregate'), '5');
  assert.equal(u.searchParams.get('before_timestamp'), '1796295599');
  assert.equal(u.searchParams.get('limit'), '1000');
  assert.ok(![...u.searchParams.keys()].some((k) => /key/i.test(k)));
  assert.throws(() => ohlcvUrl({ pool: 'not a pool', timeframe: 'minute', aggregate: 5 }), CandleError);
  assert.throws(() => ohlcvUrl({ pool: POOL, timeframe: 'minute', aggregate: 2 }), /unsupported interval/);
});

test('candles come back ascending and must sit on UTC interval boundaries', () => {
  const { candles, meta } = parseOhlcv(body([[1796295300, 1, 2, 0.5, 1.5, 10], [1796295000, 1, 1, 1, 1, 0]]), { timeframe: 'minute', aggregate: 5 });
  assert.deepEqual(candles.map((c) => c.t), [1796295000, 1796295300]);
  assert.equal(meta.base.symbol, 'SOL');
  assert.throws(() => parseOhlcv(body([[1796295001, 1, 1, 1, 1, 0]]), { timeframe: 'minute', aggregate: 5 }), /not aligned/);
  assert.throws(() => parseOhlcv(body([[1796295000, 1, 0.5, 1, 1, 0]]), { timeframe: 'minute', aggregate: 5 }), /high\/low/);
  assert.throws(() => parseOhlcv(body([[1796295000, 1, 1, 1, 1, 0], [1796295000, 1, 1, 1, 1, 0]]), { timeframe: 'minute', aggregate: 5 }), /duplicate/);
  assert.throws(() => parseOhlcv({ data: {} }, { timeframe: 'minute', aggregate: 5 }), /no ohlcv_list/);
  assert.equal(floorTo(1796295299, 300), 1796295000);
  assert.equal(intervalSeconds('hour', 4), 14400);
});

test('collectRange pages older with before_timestamp = oldest - 1 until the range start', async () => {
  const step = 300, from = 1796280000, to = from + 12 * step;
  const all = Array.from({ length: 20 }, (_, i) => [from - 4 * step + i * step, 1, 1, 1, 1, i]).reverse(); // newest first
  const seen = [];
  const fetchPage = async (u) => {
    const before = Number(u.searchParams.get('before_timestamp'));
    seen.push(before);
    return body(all.filter((r) => r[0] <= before).slice(0, 5));
  };
  const r = await collectRange({ pool: POOL, timeframe: 'minute', aggregate: 5, from, to, fetchPage });
  assert.equal(r.reachedStart, true);
  assert.deepEqual(r.candles.map((c) => c.t), Array.from({ length: 12 }, (_, i) => from + i * step));
  assert.equal(seen[0], to - 1);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] < seen[i - 1]);
});

test('a short history is reported as not reaching the start (truncated), not as a complete series', async () => {
  const r = await collectRange({ pool: POOL, timeframe: 'minute', aggregate: 5, from: 1000 * 300, to: 1010 * 300, fetchPage: async () => body([[1008 * 300, 1, 1, 1, 1, 1]]), maxPages: 1 });
  assert.equal(r.reachedStart, false);
});

test('window stats: change, high/low, volume, and missing buckets when CoinGecko omits empty intervals', () => {
  const c = [{ t: 0, o: 100, h: 105, l: 99, c: 104, v: 10 }, { t: 600, o: 104, h: 110, l: 90, c: 95, v: 5 }];
  const s = windowStats(c, 0, 900, 300);
  assert.equal(s.expected, 3);
  assert.equal(s.missing, 1);
  assert.equal(s.open, 100);
  assert.equal(s.close, 95);
  assert.equal(Math.round(s.changePct * 100) / 100, -5);
  assert.equal(s.high, 110);
  assert.equal(s.low, 90);
  assert.equal(s.volume, 15);
  assert.equal(windowStats([], 0, 900, 300).open, null);
});

test('HTTP status mapping: 401/403 unauthorized, 429 rate-limited, others upstream', () => {
  assert.equal(classifyHttp(401), 'unauthorized');
  assert.equal(classifyHttp(403), 'unauthorized');
  assert.equal(classifyHttp(429), 'rate-limited');
  assert.equal(classifyHttp(503), 'upstream');
});

test('materialMoves ranks aligned windows by absolute open-to-close change', () => {
  const step = 300;
  const c = [0, 1, 2, 3, 4, 5].map((i) => ({ t: i * step, o: 100, h: 120, l: 80, c: i === 2 ? 110 : i === 5 ? 90 : 100, v: 1 }));
  const m = materialMoves(c, 3 * step, step, { minPct: 5 });
  assert.deepEqual(m.map((x) => [x.t0, Math.round(x.changePct)]), [[0, 10], [900, -10]]);
});

test('CoinGecko host and authentication are paired; Pro wins when both keys are present', () => {
  assert.deepEqual(providerConfig('synthetic-pro', 'synthetic-demo'), { base: PRO_BASE, header: 'x-cg-pro-api-key', key: 'synthetic-pro' });
  assert.deepEqual(providerConfig('', 'synthetic-demo'), { base: DEMO_BASE, header: 'x-cg-demo-api-key', key: 'synthetic-demo' });
  assert.equal(providerConfig(undefined, ''), null);
});

test('each historical page preserves the configured Demo host', async () => {
  const from = 1796280000, to = from + 600, origins = [];
  const r = await collectRange({
    pool: POOL, timeframe: 'minute', aggregate: 5, from, to, base: DEMO_BASE,
    fetchPage: async (u) => {
      origins.push(u.origin);
      const t = Math.floor(Number(u.searchParams.get('before_timestamp')) / 300) * 300;
      return body([[t, 1, 1, 1, 1, 1]]);
    },
  });
  assert.equal(r.pages, 2);
  assert.deepEqual(origins, ['https://api.coingecko.com', 'https://api.coingecko.com']);
  assert.equal(r.reachedStart, true);
});
