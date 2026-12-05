export const POOL = '8Pm2kZpnxD3hoMmt4bjStX2Pw2Z9abpbHzZxMPqxPmie';
export const SOL = 'So11111111111111111111111111111111111111112';
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const isSignature = (value) => typeof value === 'string' && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value);
export const POLL_MS = 20000;

function number(value, signed = false) {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
  const n = Number(value);
  return Number.isFinite(n) && (signed || n >= 0) ? n : null;
}

export function parseMarket(body) {
  const d = body?.data;
  const a = d?.attributes;
  if (d?.id !== `solana_${POOL}` || d.relationships?.base_token?.data?.id !== `solana_${SOL}` ||
    d.relationships?.quote_token?.data?.id !== `solana_${USDC}` || !a) throw new Error('Pool identity mismatch');
  const price = number(a.base_token_price_usd);
  if (!price) throw new Error('No current pool price');
  return { price, reserves: number(a.reserve_in_usd), volume24h: number(a.volume_usd?.h24), move5m: number(a.price_change_percentage?.m5, true) };
}

/** @returns {{ id: string, tx: string, time: number, side: 'buy' | 'sell', usd: number | null, price: number | null }[]} */
export function parseSwaps(body) {
  if (!Array.isArray(body?.data)) throw new Error('Invalid trade response');
  const seen = new Set();
  return body.data.flatMap((row) => {
    const a = row?.attributes;
    const tx = a?.tx_hash;
    const time = Date.parse(a?.block_timestamp);
    const id = row?.id;
    const sell = a?.from_token_address === SOL && a?.to_token_address === USDC;
    const buy = a?.from_token_address === USDC && a?.to_token_address === SOL;
    if (!isSignature(tx) || !Number.isFinite(time) || typeof id !== 'string' || id.length > 200 ||
      seen.has(id) || (!buy && !sell)) return [];
    seen.add(id);
    return [{ id, tx, time, side: buy ? 'buy' : 'sell', usd: number(a.volume_in_usd),
      price: number(buy ? a.price_to_in_usd : a.price_from_in_usd) }];
  }).sort((a, b) => b.time - a.time).slice(0, 24);
}

export function liquidityCandidates(body) {
  if (!Array.isArray(body?.data)) throw new Error('Invalid liquidity response');
  return [...new Set(body.data.filter((r) => r?.attributes?.kind === 'remove')
    .map(r => r.attributes.tx_hash).filter(isSignature))].slice(0, 5);
}
