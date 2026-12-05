import type { LiveFeed } from '@/lib/live-feed';
type Swap = Extract<LiveFeed['swaps'], { ok: true }>['data'][number];
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

export function LivePriceStrip({ swaps }: { swaps: Swap[] }) {
  const points = swaps.filter((swap): swap is Swap & { price: number } => swap.price != null && swap.price > 0);
  if (!points.length) return null;
  const W = 680, H = 115, left = 60, right = 12, top = 14, bottom = 22;
  const min = Math.min(...points.map(p => p.price)), max = Math.max(...points.map(p => p.price));
  const pad = (max - min) * .15 || min * .0002;
  const lo = min - pad, hi = max + pad;
  const start = Math.min(...points.map(p => p.time)), end = Math.max(...points.map(p => p.time));
  const x = (ms: number) => start === end ? (W + left - right) / 2 : left + (ms - start) / (end - start) * (W - left - right);
  const y = (price: number) => top + (hi - price) / (hi - lo) * (H - top - bottom);
  const value = (price: number) => dollars.format(price);
  const ticks = start === end ? [start] : [start, end];
  return <figure className="live-price-strip">
    <figcaption>SOL price at recent swaps <small>{points.length} indexed swaps · not candles</small></figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`SOL swap prices reported by CoinGecko from ${value(min)} to ${value(max)} across ${points.length} indexed trades`}>
      {[lo, (lo + hi) / 2, hi].map(price => <g key={price}><line x1={left} x2={W - right} y1={y(price)} y2={y(price)} /><text x={left - 7} y={y(price) + 4} textAnchor="end">{value(price)}</text></g>)}
      {ticks.map(t => <text key={t} x={x(t)} y={H - 5} textAnchor={ticks.length === 1 ? 'middle' : t === start ? 'start' : 'end'}>{hhmm(t)} UTC</text>)}
      {points.slice().reverse().map(point => <circle key={point.id} cx={x(point.time)} cy={y(point.price)} r={3.5} className={point.side === 'buy' ? 'live-dot-buy' : 'live-dot-sell'}><title>{hhmm(point.time)} UTC · {point.side} · {value(point.price)}</title></circle>)}
    </svg>
  </figure>;
}
