import Link from 'next/link';
import { loadReplay, replayIds } from '@/lib/replays';
import { formatUnits, utc } from '@/lib/format.mjs';
import styles from './home.module.css';
import { Arrow } from '@/components/chrome';

const VERDICT = { 'removal-found': 'LP removal confirmed', 'covered-no-removal': 'Covered · no removal', incomplete: 'Coverage incomplete' } as const;

export default function Home() {
  // the paired demo first (removal, then its same-pool comparison), anything else after
  const FEATURED = ['mog-sol-liquidity-pulled', 'mog-sol-launch-no-removal'];
  const rank = (id: string) => (FEATURED.includes(id) ? FEATURED.indexOf(id) : FEATURED.length);
  const replays = replayIds().sort((x, y) => rank(x) - rank(y)).map((id) => loadReplay(id)!).filter(Boolean);
  const exhibit = loadReplay(FEATURED[0]);
  const comparison = loadReplay(FEATURED[1]);
  const event = exhibit?.removals[0];
  const eventProgress = exhibit && event ? (event.blockTime - exhibit.window.t0) / (exhibit.window.t1 - exhibit.window.t0) * 100 : 0;
  return (
    <>
      <section className="container hero home-hero">
        <div>
          <p className="label eyebrow-dot">Solana market intelligence · Liquidity</p>
          <h1>Did the liquidity leave?</h1>
          <p className="lead">
            Compare the price move with confirmed Solana withdrawals. Share one replay with the chart, the transaction,
            and exactly what was checked.
          </p>
          <div className="actions">
            <Link className="btn" href="/replay/mog-sol-liquidity-pulled">Open the replay <Arrow /></Link>
            <Link className="btn secondary" href="/live">Live SOL / USDC <Arrow /></Link>
          </div>
        </div>
        {exhibit && comparison && event && (
          <aside className={styles.exhibit} aria-labelledby="sample-replay">
            <div className={styles.sampleHeader}>
              <div><p className="label">Featured replay · Dec 2, UTC</p><h2 id="sample-replay">MOG / SOL</h2></div>
              <span className="chip removal-found">Withdrawal confirmed</span>
            </div>
            <p className={styles.venue}>{exhibit.dexLabel} · one pool, two adjacent windows</p>
            <div className={styles.windowPair}>
              <Link href={`/replay/${comparison.id}`} className={styles.windowCard}>
                <span className="label">{utc(comparison.window.t0).slice(11, 16)}–{utc(comparison.window.t1).slice(11, 16)}</span>
                <span>No withdrawal found <Arrow /></span>
              </Link>
              <Link href={`/replay/${exhibit.id}`} className={styles.windowCard}>
                <span className="label">{utc(exhibit.window.t0).slice(11, 16)}–{utc(exhibit.window.t1).slice(11, 16)}</span>
                <span>Withdrawal confirmed <Arrow /></span>
              </Link>
            </div>
            <div className={styles.track} aria-hidden="true">
              <span className={styles.midpoint} />
              <span className={styles.event} style={{ left: `${50 + eventProgress / 2}%` }} />
            </div>
            <div className={styles.transaction}>
              <time className="label" dateTime={new Date(event.blockTime * 1000).toISOString()}>{utc(event.blockTime, { seconds: true }).slice(11)}</time>
              <strong>{formatUnits(event.tokenAOut, exhibit.pair.a.decimals, { maxFraction: 2 })} {exhibit.pair.a.symbol} withdrawn</strong>
            </div>
          </aside>
        )}
      </section>

      <section className="section container home-section" id="replays" aria-labelledby="replays-h">
        <div className="section-head">
          <div>
            <p className="label">01 / Replays</p>
            <h2 id="replays-h">Inspect the evidence.</h2>
          </div>
          <Link className="btn secondary" href="/windows">Compare all saved windows <Arrow /></Link>
        </div>
        <div className="replay-grid">
          {replays.map((r) => (
            <Link key={r.id} href={`/replay/${r.id}`} className="replay-card">
              <p className="label">{r.dexLabel} · {r.pair.b.symbol === 'USDC' ? `${r.pair.a.symbol}/USDC` : `${r.pair.b.symbol}/${r.pair.a.symbol}`}</p>
              <h3>{r.title}</h3>
              <p>{r.summary}</p>
              <div className="foot">
                <span className={`chip ${r.scan.verdict}`}>{VERDICT[r.scan.verdict]}</span>
                {!r.scan.covered && r.scan.verdict === 'removal-found' && <span className="chip incomplete">Partial window</span>}
                <span className="mono muted" style={{ fontSize: 12 }}>{utc(r.window.t0).slice(0, 16)}–{utc(r.window.t1).slice(11)}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="section container home-section" id="method" aria-labelledby="method-h">
        <div className="section-head">
          <div>
            <p className="label">02 / Method</p>
            <h2 id="method-h">Proven, or marked as unproven.</h2>
          </div>
        </div>
        <div className="method-grid">
          <div>
            <p className="label">A · Price</p>
            <h3>CoinGecko candles</h3>
            <p>On-chain pool OHLCV from the CoinGecko API, fetched server-side, validated for UTC alignment and consistency, refreshed at least hourly. Shows the price move and supplies the candle-close estimate for withdrawn tokens.</p>
          </div>
          <div>
            <p className="label">B · Evidence</p>
            <h3>Three-way confirmation</h3>
            <p>A withdrawal counts only when the DEX program’s own event, the remove instruction on this pool account, and the token transfers out of the pool’s vaults all agree — decoded with the program’s official IDL pinned to a commit.</p>
          </div>
          <div id="coverage">
            <p className="label">C · Coverage</p>
            <h3>Coverage is a result</h3>
            <p>A covered window has a proven lower boundary and every successful transaction decoded. The paired Mog windows matched a second RPC’s signature set. Egglon shows a separately verified withdrawal in a partial scan. Missing coverage cannot establish a negative result.</p>
          </div>
        </div>
      </section>

      <section className="section container home-section" id="data" aria-labelledby="data-h">
        <div className="section-head">
          <div>
            <p className="label">03 / Data sources</p>
            <h2 id="data-h">Two independent records.</h2>
          </div>
        </div>
        <div className="two-col">
          <dl className="kv">
            <dt>Price & volume</dt><dd>CoinGecko API · on-chain pool OHLCV (GeckoTerminal)</dd>
            <dt>Liquidity events</dt><dd>Finalized Solana transactions · getSignaturesForAddress, getTransaction</dd>
            <dt>Decoder</dt><dd>Official Meteora DAMM v2 IDL, pinned to a commit</dd>
            <dt>Cross-check</dt><dd>Reported per case; partial scans are labeled</dd>
          </dl>
          <p className="lead" style={{ margin: 0 }}>
            The on-chain evidence for every replay is committed as public chain data, including the raw finalized transaction of
            each confirmed withdrawal, so anyone can re-run the decoder. Price data is fetched from CoinGecko and is not committed to the repository.
          </p>
        </div>
        <p className="attribution">Price data: <a href="https://www.coingecko.com/en/api?utm_source=vardek-liquidity-replay&utm_medium=referral" rel="noopener">Powered by CoinGecko API</a></p>
      </section>
    </>
  );
}
