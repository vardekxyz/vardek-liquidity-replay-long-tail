import type { Metadata } from 'next';
import Link from 'next/link';
import { Arrow } from '@/components/chrome';
import { poolCandles } from '@/lib/coingecko';
import { loadReplay, replayIds, type Replay } from '@/lib/replays';
import { windowStats } from '@/lib/candles.mjs';
import { pct, utc } from '@/lib/format.mjs';
import styles from './windows.module.css';

export const metadata: Metadata = {
  title: 'Saved windows',
  description: 'Browse Vardek’s saved liquidity replays, compare windows in the same Solana pool, and open the transaction evidence.',
};
export const revalidate = 3600;

function finding(r: Replay) {
  if (r.scan.verdict === 'removal-found') return 'Withdrawal confirmed';
  return r.scan.verdict === 'covered-no-removal' && r.scan.covered ? 'No withdrawal found' : 'Not established';
}

function coverage(r: Replay) {
  if (!r.scan.covered) return 'Partial scan';
  return r.scan.crossCheck?.ok ? 'Covered · 2 RPCs agreed' : 'Covered · one RPC';
}

function intervalLabel({ t0, t1 }: Replay['window']) {
  const start = utc(t0).slice(0, 16);
  const end = utc(t1).slice(0, 16);
  return `${start}–${start.slice(0, 10) === end.slice(0, 10) ? end.slice(11) : end}`;
}

export default async function SavedWindows() {
  const all = replayIds().map(loadReplay).filter((r): r is Replay => r !== null);
  const groups = new Map<string, Replay[]>();
  // Latest pool groups first, chronological within each pool. Identical ticker symbols are not a pool identity.
  for (const r of all.sort((a, b) => b.window.t0 - a.window.t0)) {
    const group = groups.get(r.pool) ?? [];
    group.push(r);
    groups.set(r.pool, group);
  }

  // Reuse the individual replay's cache key. The paired Mog windows share one request.
  const series = new Map<string, ReturnType<typeof poolCandles>>();
  const moves = new Map(await Promise.all(all.map(async (r) => {
    const opts = { pool: r.pool, ...r.interval, from: r.context.from, to: r.context.to, token: r.priceToken };
    const key = JSON.stringify(opts);
    const request = series.get(key) ?? poolCandles(opts);
    series.set(key, request);
    const result = await request;
    if (!result.ok) return [r.id, null] as const;
    const { changePct, missing } = windowStats(result.candles, r.window.t0, r.window.t1, result.step);
    return [r.id, changePct === null ? null : { value: changePct, missing }] as const;
  })));

  return (
    <section className={`container ${styles.page}`} data-saved-windows aria-labelledby="saved-title">
      <header className={styles.title}>
        <p className="label">Liquidity Replay / Archive</p>
        <h1 id="saved-title">Saved windows</h1>
        <p>Compare price moves, verified withdrawals and scan coverage. Open any window to inspect the replay.</p>
        <div className={styles.counts}><span>{all.length} windows</span><span>{groups.size} pools</span><span>Times in UTC</span></div>
      </header>

      {[...groups.values()].map((group) => {
        group.sort((a, b) => a.window.t0 - b.window.t0);
        const first = group[0];
        const from = first.window.t0;
        const to = Math.max(...group.map(r => r.window.t1));
        const span = to - from;
        const position = (t: number) => `${100 * (t - from) / span}%`;
        const lanes = group.reduce<Replay[][]>((rows, r) => {
          const available = rows.find(row => row.at(-1)!.window.t1 <= r.window.t0);
          if (available) available.push(r);
          else rows.push([r]);
          return rows;
        }, []);
        const pair = first.pair.b.symbol === 'USDC' ? `${first.pair.a.symbol} / USDC` : `${first.pair.b.symbol.toUpperCase()} / ${first.pair.a.symbol}`;
        return (
          <section className={styles.pool} key={first.pool} aria-labelledby={`pool-${first.id}`}>
            <header className={styles.poolHeader}>
              <div><h2 id={`pool-${first.id}`}>{pair}</h2><p>{first.dexLabel} <span aria-hidden="true">·</span> <span className="mono" title={first.pool}>{first.pool.slice(0, 6)}…{first.pool.slice(-4)}</span></p></div>
              <span className="label">{group.length} {group.length === 1 ? 'window' : 'windows'}</span>
            </header>
            {group.length > 1 && <div className={styles.timeline} aria-hidden="true">
              {lanes.map((lane) => <div key={lane[0].id} className={styles.track}>
                {lane.map((r) => <span key={r.id} className={styles.segment} data-coverage={r.scan.covered ? 'covered' : 'partial'} style={{ left: position(r.window.t0), width: `${100 * (r.window.t1 - r.window.t0) / span}%` }} />)}
                {lane.flatMap((r) => r.removals.map(m => <i className={styles.marker} key={`${r.id}-${m.signature}`} style={{ left: position(m.blockTime) }} />))}
              </div>)}
              <div className={styles.trackTimes}><span>{utc(from).slice(11)}</span><span>{utc(to).slice(11)}</span></div>
            </div>}
            <ul className={styles.list}>
              {group.map(r => {
                const move = moves.get(r.id);
                const event = r.removals[0];
                const href = `/replay/${r.id}`;
                return (
                  <li className={styles.row} key={r.id}>
                    <Link href={href} prefetch={false} className={styles.interval} aria-label={`Open ${pair}, ${intervalLabel(r.window)} UTC`}>
                      <time dateTime={new Date(r.window.t0 * 1000).toISOString()}>{intervalLabel(r.window)}</time><Arrow />
                    </Link>
                    <div className={styles.move}>
                      <span className="label">Price move</span>
                      <span className="mono">{move ? pct(move.value) : 'Unavailable'}</span>
                      {move && move.missing > 0 && <small>{move.missing} {move.missing === 1 ? 'interval' : 'intervals'} without candles</small>}
                    </div>
                    <div className={styles.evidence}>
                      <strong data-confirmed={r.scan.verdict === 'removal-found'}>{finding(r)}</strong>
                      {event && <Link prefetch={false} href={`${href}?at=${event.blockTime}#withdrawal-1`}>Proof at {utc(event.blockTime, { seconds: true }).slice(11, 19)} <Arrow /></Link>}
                    </div>
                    <div className={styles.coverage}><span>{coverage(r)}</span><small>{r.scan.signaturesInWindow.toLocaleString('en-US')} indexed signatures</small></div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className={styles.foot}>Coverage applies to each checked pool and window, not the whole market. Price moves use the first open and last close returned in the window. <a href="https://www.coingecko.com/en/api?utm_source=vardek-liquidity-replay&utm_medium=referral">Powered by CoinGecko API</a>.</p>
    </section>
  );
}
