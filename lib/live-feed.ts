import 'server-only';

import { unstable_cache } from 'next/cache';
import { providerConfig, DEMO_BASE } from './candles.mjs';
import { parseMarket, parseSwaps, liquidityCandidates, isSignature, POOL, SOL, USDC } from './live-market.mjs';
import { createRpc } from './solana/rpc.mjs';
import { normalizeTransaction } from './solana/normalize.mjs';
import { liquidityChanges } from './solana/lp-events.mjs';
import { formatUnits } from './format.mjs';

type Read<T> = { ok: true; checkedAt: number; data: T } | { ok: false };
type Removal = { id: string; tx: string; time: number; sol: string; usdc: string };
type Liquidity = { mode: 'indexed' | 'sample'; checked: number; requested: number; sampled: number; reverted: number; removals: Removal[] };
export type LiveFeed = {
  market: Read<ReturnType<typeof parseMarket>>;
  swaps: Read<ReturnType<typeof parseSwaps>>;
  liquidity: Read<Liquidity>;
};

const ROOT = `/networks/solana/pools/${POOL}`;
const PUBLIC = 'https://api.geckoterminal.com/api/v2';
const config = () => providerConfig(process.env.COINGECKO_API_KEY, process.env.COINGECKO_DEMO_API_KEY);

async function get(url: string, headers?: Record<string, string>) {
  const res = await fetch(url, { headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(4500) });
  if (!res.ok) throw new Error('Upstream response unavailable');
  return res.json();
}

async function marketData(suffix: string) {
  const provider = config();
  if (provider) {
    try { return await get(`${provider.base}/onchain${ROOT}${suffix}`, { [provider.header]: provider.key }); }
    catch { /* same data family, public GeckoTerminal fallback */ }
  }
  return get(`${PUBLIC}${ROOT}${suffix}`);
}

const market = unstable_cache(async () => {
  const data = parseMarket(await marketData(''));
  return { checkedAt: Date.now(), data };
}, ['vardek-live-market-v1', POOL], { revalidate: 20 });
const swaps = unstable_cache(async () => {
  const data = parseSwaps(await marketData('/trades'));
  return { checkedAt: Date.now(), data };
}, ['vardek-live-swaps-v1', POOL], { revalidate: 20 });

const liquidity = unstable_cache(async () => {
  const provider = config();
  const rpc = createRpc({ endpoint: process.env.LIVE_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
    timeoutMs: 4000, budget: 9, retries: 0 });
  let mode: Liquidity['mode'] = 'sample';
  let signatures: string[] | null = null;
  let sampled = 0, reverted = 0;
  if (provider && provider.base !== DEMO_BASE) {
    try {
      signatures = liquidityCandidates(await get(`${provider.base}/onchain${ROOT}/liquidity_events?kind=remove&per_page=5`,
        { [provider.header]: provider.key }));
      mode = 'indexed';
    } catch { /* tiers differ; fall back to bounded finalized sample */ }
  }
  if (signatures === null) {
    const recent = await rpc.signatures(POOL, { limit: 24 });
    if (!Array.isArray(recent)) throw new Error('Invalid finalized signature response');
    sampled = recent.length;
    reverted = recent.filter(s => s?.err != null).length;
    signatures = recent.filter(s => s?.err === null && isSignature(s?.signature)).slice(0, 8).map(s => s.signature);
  }
  const verified = await Promise.allSettled(signatures.map(async (signature): Promise<Removal[]> => {
    const raw = await rpc.transaction(signature);
    const tx = normalizeTransaction(signature, raw);
    if (!tx.success || !Number.isSafeInteger(tx.blockTime)) throw new Error('Incomplete finalized transaction');
    return liquidityChanges(tx, 'dammV2', POOL).flatMap((change) => {
      if (!change.confirmed || change.vaults?.mintA !== SOL || change.vaults?.mintB !== USDC) return [];
      return [{ id: `${signature}-${change.eventPath}`, tx: signature, time: tx.blockTime * 1000,
        sol: formatUnits(change.amounts.tokenA!, 9, { maxFraction: 6 }), usdc: formatUnits(change.amounts.tokenB!, 6, { maxFraction: 6 }) }];
    });
  }));
  const checked = verified.filter((row) => row.status === 'fulfilled').length;
  if (signatures.length && checked === 0) throw new Error('Finalized checks unavailable');
  const removals = verified.flatMap((row) => row.status === 'fulfilled' ? row.value : []).sort((a, b) => b.time - a.time);
  return { checkedAt: Date.now(), data: { mode, checked, requested: signatures.length, sampled, reverted, removals } satisfies Liquidity };
}, ['vardek-live-liquidity-v2', POOL], { revalidate: 75 });

async function read<T>(run: () => Promise<{ data: T; checkedAt: number }>): Promise<Read<T>> {
  try { return { ok: true, ...(await run()) }; } catch { return { ok: false }; }
}

export async function fetchLiveFeed(): Promise<LiveFeed> {
  const [m, s, l] = await Promise.all([read(market), read(swaps), read(liquidity)]);
  return { market: m, swaps: s, liquidity: l };
}
