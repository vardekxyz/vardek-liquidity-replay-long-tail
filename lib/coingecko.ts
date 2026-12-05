import 'server-only';
// Server-only CoinGecko client for on-chain pool OHLCV. The key is read on the server and
// never reaches the browser (this module imports "server-only", so a client import fails the build).
// Caching: Next's data cache with revalidate <= 3600 s (CoinGecko terms: refresh any cache at least every 24 h);
// nothing is written to the repository.
import { CandleError, classifyHttp, collectRange, intervalSeconds, providerConfig } from './candles.mjs';

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
export type CandleResult =
  | { ok: true; candles: Candle[]; step: number; reachedStart: boolean; pages: number; fetchedAt: string }
  | { ok: false; kind: 'config' | 'unauthorized' | 'rate-limited' | 'upstream' | 'shape' | 'empty'; message: string };

const REVALIDATE_SECONDS = 3600;

export async function poolCandles(opts: {
  pool: string;
  timeframe: 'minute' | 'hour';
  aggregate: number;
  from: number;
  to: number;
  token?: string;
}): Promise<CandleResult> {
  const provider = providerConfig(process.env.COINGECKO_API_KEY, process.env.COINGECKO_DEMO_API_KEY);
  if (!provider) return { ok: false, kind: 'config', message: 'Price data is unavailable: the server has no CoinGecko API key configured.' };
  try {
    intervalSeconds(opts.timeframe, opts.aggregate);
    const r = await collectRange({
      ...opts,
      maxPages: 5,
      base: provider.base,
      fetchPage: async (url: URL) => {
        const res = await fetch(url, {
          headers: { [provider.header]: provider.key, accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
          next: { revalidate: REVALIDATE_SECONDS, tags: ['coingecko'] },
        });
        if (!res.ok) throw new CandleError(`CoinGecko HTTP ${res.status}`, classifyHttp(res.status), res.status);
        return res.json();
      },
    });
    if (!r.candles.length) return { ok: false, kind: 'empty', message: 'CoinGecko returned no candles for this pool and window.' };
    return { ok: true, candles: r.candles, step: r.step, reachedStart: r.reachedStart, pages: r.pages, fetchedAt: new Date().toISOString() };
  } catch (e) {
    if (e instanceof CandleError) {
      const msg = {
        unauthorized: 'CoinGecko rejected the API key.',
        'rate-limited': 'CoinGecko rate limit reached; try again in a minute.',
        upstream: 'CoinGecko is unavailable right now.',
        shape: `CoinGecko returned data this replay cannot verify (${e.message}).`,
        config: e.message,
        empty: 'CoinGecko returned no candles.',
      }[e.kind as string] ?? 'Price data is unavailable.';
      return { ok: false, kind: e.kind as Exclude<CandleResult, { ok: true }>['kind'], message: msg };
    }
    return { ok: false, kind: 'upstream', message: 'CoinGecko request failed (network or timeout).' };
  }
}
