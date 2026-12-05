'use client';

import { useEffect, useRef, useState } from 'react';
import { LivePriceStrip } from './live-price-strip';
import { POLL_MS } from '@/lib/live-market.mjs';
import type { LiveFeed } from '@/lib/live-feed';

type Success<T> = Extract<T, { ok: true }>;
type Stored = { [K in keyof LiveFeed]?: Success<LiveFeed[K]> };
const DECIMALS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const DOLLARS = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const dollars = (value: number | null | undefined) => value == null ? '—' : DOLLARS.format(value);
const utc = (ms: number) => new Date(ms).toISOString().slice(11, 19) + ' UTC';
const when = (ms: number, now: number) => new Date(ms).toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10)
  ? utc(ms) : new Date(ms).toISOString().slice(0, 10) + ' ' + utc(ms);
const blank: LiveFeed = { market: { ok: false }, swaps: { ok: false }, liquidity: { ok: false } };

function feedLabel(last: number | undefined, now: number, failed: boolean, delayed: number, ready: boolean) {
  if (last == null) return ready ? 'Unavailable' : 'Connecting';
  if (failed || now - last > delayed) return 'Delayed';
  return 'Updating';
}

export function LivePool() {
  const [data, setData] = useState<Stored>({});
  const [status, setStatus] = useState<LiveFeed>(blank);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(0);
  const [view, setView] = useState<'swaps' | 'withdrawals'>('swaps');
  const [side, setSide] = useState<'all' | 'buy' | 'sell'>('all');
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const swapIds = useRef<Set<string> | null>(null);
  const swapChecked = useRef(0);

  useEffect(() => {
    let closed = false;
    let controller: AbortController | null = null;
    async function check() {
      if (closed || document.visibilityState === 'hidden' || controller) return;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 16000);
      try {
        const response = await fetch('/api/live', { signal: controller.signal });
        if (!response.ok) throw new Error('Feed unavailable');
        const next: LiveFeed = await response.json();
        if (closed) return;
        setStatus(next);
        if (next.swaps.ok && next.swaps.checkedAt >= swapChecked.current) {
          swapChecked.current = next.swaps.checkedAt;
          const prior = swapIds.current;
          const ids = new Set(next.swaps.data.map(row => row.id));
          const arrived = new Set([...ids].filter(id => prior && !prior.has(id)));
          setNewIds(arrived);
          swapIds.current = ids;
        }
        setData(old => ({
          market: next.market.ok && next.market.checkedAt >= (old.market?.checkedAt ?? 0) ? next.market : old.market,
          swaps: next.swaps.ok && next.swaps.checkedAt >= (old.swaps?.checkedAt ?? 0) ? next.swaps : old.swaps,
          liquidity: next.liquidity.ok && next.liquidity.checkedAt >= (old.liquidity?.checkedAt ?? 0) ? next.liquidity : old.liquidity,
        }));
      } catch {
        if (!closed) setStatus(blank);
      } finally {
        window.clearTimeout(timeout);
        controller = null;
        if (!closed) { setReady(true); setNow(Date.now()); }
      }
    }
    void check();
    const timer = window.setInterval(check, POLL_MS);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    document.addEventListener('visibilitychange', check);
    return () => {
      closed = true;
      controller?.abort();
      window.clearInterval(timer);
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  const market = data.market?.data;
  const swaps = data.swaps?.data ?? [];
  const liquidity = data.liquidity?.data;
  const marketState = feedLabel(data.market?.checkedAt, now, !status.market.ok, 65000, ready);
  const tradeState = feedLabel(data.swaps?.checkedAt, now, !status.swaps.ok, 65000, ready);
  const lpState = feedLabel(data.liquidity?.checkedAt, now, !status.liquidity.ok, 180000, ready);
  const latest = swaps[0];
  const displayed = side === 'all' ? swaps : swaps.filter(row => row.side === side);
  return <>
    <div className="live-topline">
      <span className="live-state" data-state={marketState} role="status">Market: {marketState}</span>
      <span>Refreshes every 20s while open</span>
      {data.market && <span>Snapshot checked {utc(data.market.checkedAt)}</span>}
    </div>
    <div className="live-metrics">
      <div><span>SOL price</span><strong>{dollars(market?.price)}</strong></div>
      <div><span>5m change</span><strong className={market?.move5m != null && market.move5m < 0 ? 'live-sell' : 'live-buy'}>{market?.move5m == null ? '—' : (market.move5m > 0 ? '+' : '') + DECIMALS.format(market.move5m) + '%'}</strong></div>
      <div><span>Pool liquidity</span><strong>{dollars(market?.reserves)}</strong></div>
      <div><span>24h volume</span><strong>{dollars(market?.volume24h)}</strong></div>
    </div>
    <div className="live-pool-workspace" data-view={view}>
      <div className="live-price-panel"><LivePriceStrip swaps={swaps} /></div>
      <div className="live-view-tabs" role="group" aria-label="Live views">
        <button type="button" aria-pressed={view === 'swaps'} onClick={() => setView('swaps')}>Swaps <span>{swaps.length || ''}</span></button>
        <button type="button" aria-pressed={view === 'withdrawals'} onClick={() => setView('withdrawals')}>Withdrawals <span>{liquidity?.removals.length || ''}</span></button>
      </div>
      <div className="live-grid">
      <section className="live-panel live-swaps" aria-labelledby="swaps-title">
        <div className="live-panel-header"><h2 id="swaps-title">Latest swaps</h2><span className="live-state" data-state={tradeState}>{tradeState}</span></div>
        <p className="live-panel-note">{latest ? 'Latest indexed swap: ' + when(latest.time, now) + (now - latest.time > 180000 ? ' · over 3 min old' : '') : 'Provider-indexed swap feed. Finality is not independently checked.'}</p>
        {swaps.length > 0 && <div className="live-filters" role="group" aria-label="Filter swaps">
          {(['all', 'buy', 'sell'] as const).map(s => <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)}>{s === 'all' ? 'All swaps' : s === 'buy' ? 'Buys' : 'Sells'}</button>)}
          <span>{displayed.length} shown</span>
        </div>}
        <div className="live-table-scroll">
          <table>
            <thead><tr><th>Time UTC</th><th>Side</th><th>SOL price</th><th>Value</th><th className="tape-tx-desktop">Txn</th></tr></thead>
            <tbody>{displayed.map(row => (
              <tr key={row.id} data-new={newIds.has(row.id)}>
                <td><span className="tape-time">{when(row.time, now).replace(' UTC', '')}</span><a className="tape-tx-mobile" href={`https://explorer.solana.com/tx/${row.tx}`} aria-label={`View ${row.side} transaction ${row.tx.slice(0, 8)}`}>Txn ↗</a></td><td className={row.side === 'buy' ? 'live-buy' : 'live-sell'}>{row.side === 'buy' ? 'Buy' : 'Sell'}</td>
                <td>{dollars(row.price)}</td><td>{dollars(row.usd)}</td>
                <td className="tape-tx-desktop"><a href={`https://explorer.solana.com/tx/${row.tx}`} aria-label={`View ${row.side} transaction ${row.tx.slice(0, 8)}`}>{row.tx.slice(0, 6)} ↗</a></td>
              </tr>
            ))}</tbody>
          </table>
          {swaps.length > 0 && displayed.length === 0 && <p className="live-panel-note">No {side === 'buy' ? 'buys' : 'sells'} in this snapshot.</p>}
          {!swaps.length && <p className="live-panel-note">{!ready ? 'Loading the pool tape…' : data.swaps ? 'No indexed swaps in the latest response.' : 'Swap data unavailable.'}</p>}
        </div>
      </section>
      <section className="live-panel live-liquidity" aria-labelledby="withdrawals-title">
        <div className="live-panel-header"><h2 id="withdrawals-title">Verified withdrawals</h2><span className="live-state" data-state={lpState}>{lpState}</span></div>
        <p className="live-panel-note">{data.liquidity ? 'Checked ' + utc(data.liquidity.checkedAt) : 'Checking finalized Solana transactions.'}</p>
        {liquidity && <p className="live-panel-note">{liquidity.mode === 'indexed'
          ? `Indexed candidates: ${liquidity.checked}/${liquidity.requested} checked.`
          : `Sampled ${liquidity.sampled} finalized signatures (${liquidity.reverted} reverted); decoded ${liquidity.checked}/${liquidity.requested} selected successes.`} This is not a complete pool history.</p>}
        {liquidity?.removals.map(row => <article key={row.id} className="live-removal">
          <p>{when(row.time, now)}</p><strong>{row.sol} SOL + {row.usdc} USDC</strong>
          <a href={`https://explorer.solana.com/tx/${row.tx}`}>Verify on Solana Explorer ↗</a>
        </article>)}
        {!liquidity?.removals.length && <p className="live-panel-note">{liquidity ? 'No withdrawal verified in this check. Other transactions may contain removals.' : ready ? 'Finalized liquidity data unavailable.' : 'Waiting for the first check.'}</p>}
        <LinkToReplay />
      </section>
      </div>
    </div>
  </>;
}

function LinkToReplay() {
  return <a className="live-replay-link" href="/replay/meteora-sol-usdc-dec2-removal">Inspect a verified historical withdrawal ↗</a>;
}
