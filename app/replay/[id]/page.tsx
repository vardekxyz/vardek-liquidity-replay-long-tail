import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PriceChart } from '@/components/price-chart';
import { poolCandles } from '@/lib/coingecko';
import { loadReplay, replayIds, explorerLinks, type Replay } from '@/lib/replays';
import { windowStats, floorTo } from '@/lib/candles.mjs';
import { formatUnits, unitsToNumber, utc, usd } from '@/lib/format.mjs';
import { conclusion } from '@/lib/conclusion.mjs';
import { Arrow } from '@/components/chrome';
import { CopyAction } from '@/components/copy-action';
import { ReplaySession, ReplayJump, EventStatus, EventEvidence, MarketReadout, WithdrawalReadout } from '@/components/replay-session';

export const revalidate = 3600; // CoinGecko data is refreshed at least hourly (terms allow at most 24 h)

export function generateStaticParams() {
  return replayIds().map((id) => ({ id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const r = loadReplay((await params).id);
  return r ? { title: r.title, description: r.summary } : {};
}

const VERDICT_LABEL = {
  'removal-found': 'LP removal confirmed',
  'covered-no-removal': 'Covered · no LP removal',
  incomplete: 'Coverage incomplete',
} as const;

const GAP_LABELS: Record<string, string> = {
  'boundary-not-crossed:history-exhausted': 'The index ended before the start of the window was verified',
  'budget:transactions': 'The scan hit its transaction-check limit',
  'provider-disagreement': 'The RPC providers returned different signature sets',
};

const COVERAGE_DEFINITION = [
  'Finalized getSignaturesForAddress(pool) was paged down until a signature older than the window start appeared, or until the transaction that created the pool (nothing can precede it); slots never increased, no signature repeated, no RPC call failed.',
  'Every successful in-window transaction was fetched at finalized commitment, and its slot and first signature match.',
  'Every instruction of the pool’s program in those transactions has a known discriminator from the program’s pinned official IDL.',
  'Reverted transactions are counted separately from fetch or decode gaps: they cannot move liquidity.',
  'If a second RPC provider was used, it must return the same signature set for corroboration.',
];

export default async function ReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const r = loadReplay((await params).id);
  if (!r) notFound();
  const { t0, t1 } = r.window;
  const cg = await poolCandles({ pool: r.pool, timeframe: r.interval.timeframe, aggregate: r.interval.aggregate, from: r.context.from, to: r.context.to, token: r.priceToken });
  const step = cg.ok ? cg.step : (r.interval.timeframe === 'hour' ? 3600 : 60) * r.interval.aggregate;
  const win = cg.ok ? windowStats(cg.candles, t0, t1, step) : null;
  const first = r.removals[0];
  // USD value of the other pair token (e.g. SOL in a Mog/SOL pool): CoinGecko's series for that token in the same pool.
  const STABLE = new Set(['USDC', 'USDT']);
  const other = [r.pair.a, r.pair.b].find((t) => t.symbol !== r.priceSymbol && !STABLE.has(t.symbol));
  const otherCg = other && first
    ? await poolCandles({ pool: r.pool, timeframe: r.interval.timeframe, aggregate: r.interval.aggregate, from: floorTo(first.blockTime, step) - 30 * step, to: floorTo(first.blockTime, step) + step, token: other.mint })
    : null;
  const lastCloseAtOrBefore = (res: typeof cg | null, t: number) => (res && res.ok ? [...res.candles].reverse().find((c) => c.t + step <= t)?.c ?? null : null);
  const usdOf = (sym: string, t: number): number | null =>
    sym === r.priceSymbol ? lastCloseAtOrBefore(cg, t) : STABLE.has(sym) ? 1 : other && sym === other.symbol ? lastCloseAtOrBefore(otherCg, t) : null;
  const concl = conclusion({ verdict: r.scan.verdict, changePct: win?.changePct ?? null, removals: r.removals.length, reasons: r.scan.reasons, covered: r.scan.covered, priceSymbol: r.priceSymbol });
  const markers = r.removals.map((m, i) => ({ t: m.blockTime, href: `#withdrawal-${i + 1}`, label: `Withdrawal · ${utc(m.blockTime).slice(11, 16)}` }));

  const withdrawals = r.removals.map(m => {
    const ua = usdOf(r.pair.a.symbol, m.blockTime);
    const ub = usdOf(r.pair.b.symbol, m.blockTime);
    return { t: m.blockTime, estimate: ua == null || ub == null ? null :
      unitsToNumber(m.tokenAOut, r.pair.a.decimals) * ua + unitsToNumber(m.tokenBOut, r.pair.b.decimals) * ub };
  });
  const pairLabel = r.pair.b.symbol === 'USDC' ? `${r.pair.a.symbol}/USDC` : `${r.pair.b.symbol}/${r.pair.a.symbol}`;

  const shortCase = (entry: Replay) => {
    const pair = entry.pair.b.symbol === 'USDC' ? `${entry.pair.a.symbol}/USDC` : `${entry.pair.b.symbol}/${entry.pair.a.symbol}`;
    const finding = entry.scan.verdict === 'removal-found' ? (entry.scan.covered ? 'Withdrawal' : 'Withdrawal · partial scan') : entry.scan.verdict === 'covered-no-removal' ? 'None found' : 'Partial scan';
    return `${pair} · ${finding}`;
  };
  const adjacent = r.compare ? loadReplay(r.compare.id) : null;
  const comparable = adjacent && adjacent.pool === r.pool && adjacent.priceToken === r.priceToken &&
    adjacent.interval.timeframe === r.interval.timeframe && adjacent.interval.aggregate === r.interval.aggregate &&
    adjacent.context.from === r.context.from && adjacent.context.to === r.context.to &&
    (adjacent.window.t1 === t0 || t1 === adjacent.window.t0);
  const paired = comparable && adjacent ? [r, adjacent].sort((a, b) => a.window.t0 - b.window.t0) : [];
  const timeRange = (entry: Replay) => `${utc(entry.window.t0).slice(11, 16)}–${utc(entry.window.t1).slice(11, 16)}`;
  const windowFinding = (entry: Replay) => entry.scan.verdict === 'covered-no-removal' ? 'None found' :
    entry.scan.verdict === 'removal-found' ? 'Withdrawal' : 'Partial scan';
  const orderedIds = [r.id, ...(r.compare ? [r.compare.id] : []), ...replayIds()].filter((id, i, all) => all.indexOf(id) === i);
  const related = orderedIds.map(loadReplay).filter((entry): entry is Replay => entry !== null);
  const primaryAction = first
    ? <ReplayJump className="replay-primary-action" id="withdrawal-1" time={first.blockTime}><span className="sr-only">Show withdrawal evidence</span><span aria-hidden="true">View proof</span><span className="mono" aria-hidden="true">{utc(first.blockTime, { seconds: true }).slice(11, 19)}</span><Arrow /></ReplayJump>
    : <ReplayJump className="replay-primary-action" id="coverage" time={t1} panel="coverage"><span className="sr-only">{r.scan.covered ? 'Check scan coverage' : 'See coverage gaps'}</span><span aria-hidden="true">Check coverage</span><Arrow /></ReplayJump>;
  return (
    <>
      <header className="container terminal-heading replay-top">
        <div className="replay-instrument">
          <h1>{pairLabel.replace('/', ' / ')}</h1>
          <div className="replay-session-meta"><span>{r.dexLabel}</span><time dateTime={new Date(t0 * 1000).toISOString()}>{utc(t0).slice(0, 10)} · {utc(t0).slice(11, 16)}–{utc(t1).slice(11, 16)} UTC</time></div>
        </div>
        <div className="replay-top-actions">
          <span className={`signal ${r.scan.verdict}`}>{VERDICT_LABEL[r.scan.verdict]}</span>
          {!r.scan.covered && r.scan.verdict === 'removal-found' && <span className="signal incomplete">Partial scan</span>}
          <Link className="replay-live-link" href="/live">Live pool <Arrow /></Link>
        </div>
      </header>

      <ReplaySession key={r.id} t0={t0} t1={t1} eventTimes={r.removals.map(m => m.blockTime)}>
      <section className="container replay-workspace terminal-grid" aria-label="Replay workspace">
        <nav className="terminal-cases" aria-label="Replay windows">
          <h2>Replay cases</h2>
          <Link className="windows-link" href="/windows"><span>All saved windows</span><Arrow /></Link>
          {related.map(entry => (
            <Link href={`/replay/${entry.id}`} aria-current={entry.id === r.id ? 'page' : undefined} key={entry.id}>
              <span>{shortCase(entry)}</span>
              <small>{utc(entry.window.t0).slice(11, 16)}–{utc(entry.window.t1).slice(11, 16)} UTC</small>
            </Link>
          ))}
        </nav>
        <div className="mobile-replay-switcher" data-paired={paired.length === 2}>
          {paired.length === 2 && (
            <nav className="paired-windows" aria-label="Compare adjacent windows in the same pool">
              {paired.map(entry => (
                <Link key={entry.id} href={`/replay/${entry.id}`} aria-current={entry.id === r.id ? 'page' : undefined}>
                  <span className="mono">{timeRange(entry)} <span className="sr-only">UTC</span></span>
                  <span className="pair-finding" data-verdict={entry.scan.verdict}>{windowFinding(entry)}</span>
                </Link>
              ))}
            </nav>
          )}
          <Link className="mobile-windows-link" href="/windows">{paired.length === 2 ? <>All<span className="sr-only"> saved windows</span></> : `All ${related.length} saved windows`} <Arrow /></Link>
        </div>
        <div className="app terminal-chart" id="chart">
          <div className="app-bar">
            <h2 className="title" id="price-h">Price &amp; volume</h2>
            <span className="mono chart-resolution">{r.interval.aggregate}{r.interval.timeframe === 'hour' ? 'h' : 'm'} · USD</span>
            {primaryAction}
          </div>
          <div className="kpis">
            <MarketReadout candles={cg.ok ? cg.candles : []} step={step} />
            <WithdrawalReadout events={withdrawals} covered={r.scan.covered} />
            <div className="kpi replay-signatures"><p className="k">Signatures indexed</p><p className="v">{r.scan.signaturesInWindow.toLocaleString('en-US')}</p></div>
            <div className="replay-mobile-primary">{primaryAction}</div>
          </div>
          {cg.ok ? (
            <>
              <PriceChart candles={cg.candles} step={step} window={r.window} domain={r.context} markers={markers} priceLabel={`${r.priceSymbol} price (USD)`} />
              {!cg.reachedStart && <p className="chart-note">Price series does not cover the full chart range.</p>}
            </>
          ) : (
            <p className="notice" role="alert">{cg.message} The on-chain evidence does not depend on price data.</p>
          )}
          <p className="attribution">
            <a href="https://www.coingecko.com/en/api?utm_source=vardek-liquidity-replay&utm_medium=referral" rel="noopener">Powered by CoinGecko API</a> · Finalized liquidity events from Solana
          </p>
        </div>

        <aside className="replay-proof terminal-events" id="evidence" tabIndex={-1} aria-labelledby="ev-h">
          <p className="label">On-chain evidence</p>
          <h2 id="ev-h">{r.removals.length ? 'Confirmed withdrawal' : r.scan.covered ? 'No withdrawal found' : 'Coverage incomplete'}</h2>
          {r.removals.length === 0 ? (
            <p className="muted">{r.scan.covered ? 'No successful withdrawal was found in the checked pool window.' : 'The scan cannot establish whether liquidity was withdrawn.'}</p>
          ) : r.removals.map((m, i) => <RemovalCard key={m.signature} r={r} m={m} id={`withdrawal-${i + 1}`} usdA={usdOf(r.pair.a.symbol, m.blockTime)} usdB={usdOf(r.pair.b.symbol, m.blockTime)} />)}
          <div className="proof-links">
            <ReplayJump id="coverage" time={t1} panel="coverage" className="proof-link">{r.scan.covered ? (r.scan.crossCheck?.ok ? 'Coverage: matched across two RPCs' : 'Coverage: one RPC') : 'Coverage: incomplete'} <Arrow /></ReplayJump>
            {r.compare && <Link className="proof-link" href={`/replay/${r.compare.id}`}>Compare the other window <Arrow /></Link>}
          </div>
        </aside>
      </section>

      <section className="section container terminal-coverage" id="coverage" tabIndex={-1} aria-labelledby="cov-h">
        <div className="section-head">
          <div><p className="label">02 / Coverage</p><h2 id="cov-h">Coverage</h2></div>
          <span className={`chip ${r.scan.covered ? 'covered-no-removal' : 'incomplete'}`}>{r.scan.covered ? 'Window covered' : 'Window not covered'}</span>
        </div>
        <div className="two-col">
          <p className="lead" style={{ margin: 0 }}>
            {r.scan.covered
              ? (r.scan.crossCheck?.ok ? 'Both RPCs returned the same finalized signatures for this pool. All successful transactions were fetched and decoded.' : 'One RPC enumerated the finalized signatures for this pool. All successful transactions were fetched and decoded.')
              : `Decoded ${r.scan.fetched.toLocaleString('en-US')} of ${(r.scan.signaturesInWindow - r.scan.failedInWindow).toLocaleString('en-US')} successful indexed transactions. Full-window coverage is incomplete.`}
          </p>
          <div>
            <dl className="kv">
              <dt>Signatures in window</dt><dd>{r.scan.signaturesInWindow.toLocaleString('en-US')} ({r.scan.failedInWindow.toLocaleString('en-US')} reverted on-chain)</dd>
              <dt>Transactions decoded</dt><dd>{r.scan.fetched.toLocaleString('en-US')} successful, {r.scan.invokingProgram.toLocaleString('en-US')} invoked {r.dexLabel}</dd>
              <dt>Program instructions</dt><dd className="mono" style={{ fontSize: 12.5 }}>{Object.entries(r.scan.instructionCounts).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'}</dd>
              <dt>Lower boundary</dt><dd>{r.scan.lowerBoundary ? <>{r.scan.lowerBoundary.kind === 'pool-creation' ? 'the pool’s creation transaction' : 'first signature before the window'} · slot {r.scan.lowerBoundary.slot.toLocaleString('en-US')} · {utc(r.scan.lowerBoundary.blockTime, { seconds: true })}</> : 'not reached'}</dd>
              <dt>Index provider</dt><dd>{r.scan.provider}{r.scan.crossCheck ? ` · cross-checked with ${r.scan.crossCheck.provider}: ${r.scan.crossCheck.ok ? `same ${r.scan.crossCheck.count.toLocaleString('en-US')} signatures` : `disagrees (${r.scan.crossCheck.onlyFirst}/${r.scan.crossCheck.onlySecond})`}` : ' · single provider'}</dd>
              <dt>Pool address</dt><dd className="sig">{r.pool} <CopyAction label="Copy pool address" value={r.pool} /></dd>
              <dt>Decoder</dt><dd><a href={`${r.scan.idl.repo}/tree/${r.scan.idl.commit}`} rel="noopener" style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>official IDL @ {r.scan.idl.commit.slice(0, 7)}</a></dd>
              {r.scan.reasons.length > 0 && (<><dt>Gaps</dt><dd>{r.scan.reasons.map(reason => GAP_LABELS[reason] ?? reason).join(' · ')}</dd></>)}
            </dl>
            <details className="definition">
              <summary>What “covered” means</summary>
              <ol>{COVERAGE_DEFINITION.map((d) => <li key={d}>{d}</li>)}</ol>
            </details>
          </div>
        </div>
      </section>

      <section className="section container terminal-coverage" aria-labelledby="concl-h">
        <div className="section-head">
          <div><p className="label">03 / Conclusion</p><h2 id="concl-h">What you can conclude</h2></div>
        </div>
        <div className="conclusion">
          <p className="label">{VERDICT_LABEL[r.scan.verdict]}</p>
          <p className="headline">{concl.headline}</p>
          <p>{concl.body}</p>

        </div>
      </section>
      </ReplaySession>
    </>
  );
}

function RemovalCard({ r, m, id, usdA, usdB }: { r: Replay; id: string; m: Replay['removals'][number]; usdA: number | null; usdB: number | null }) {
  const a = r.pair.a;
  const b = r.pair.b;
  const va = usdA != null ? unitsToNumber(m.tokenAOut, a.decimals) * usdA : null;
  const vb = usdB != null ? unitsToNumber(m.tokenBOut, b.decimals) * usdB : null;
  const est = va != null && vb != null ? va + vb : null;
  const checks = [
    ['Removal event decoded from the program’s own event CPI', m.checks.eventDecoded],
    [`Emitted by ${m.instruction} on this pool account`, m.checks.parentInstruction && m.checks.poolAccount],
    ['Vault token transfers equal the event amounts', m.checks.vaultTransfers],
  ] as const;
  return (
    <article className="withdrawal-card" id={id} tabIndex={-1} aria-label={`Withdrawal at ${utc(m.blockTime, { seconds: true })}`}>
      <ReplayJump id={id} time={m.blockTime} className="terminal-event-jump"><EventStatus time={m.blockTime}>{utc(m.blockTime, { seconds: true }).slice(11)}</EventStatus></ReplayJump>
      <EventEvidence time={m.blockTime}>
      <p className="withdrawal-amounts"><strong>{formatUnits(m.tokenAOut, a.decimals, { maxFraction: 4 })} {a.symbol}</strong><strong>{formatUnits(m.tokenBOut, b.decimals, { maxFraction: 2 })} {b.symbol}</strong></p>
      {est != null && <p className="chart-note">≈ {usd(est)} · candle-close estimate</p>}
      <div className="links-row">{explorerLinks(m.signature).map((l) => <a key={l.href} className="btn secondary small" href={l.href} rel="noopener">Verify on {l.label} <Arrow /></a>)}</div>
      <details className="definition">
        <summary>Transaction details</summary>
        <dl className="kv">
          <dt>Slot</dt><dd>{m.slot.toLocaleString('en-US')}</dd>
          <dt>LP owner</dt><dd className="sig">{m.owner}</dd>
          <dt>Transaction</dt><dd className="sig">{m.signature}</dd>
        </dl>
        <ul className="checks">{checks.map(([label, ok]) => <li key={label} className={ok ? '' : 'fail'}>{label}</li>)}</ul>
      </details>
      </EventEvidence>
    </article>
  );
}
