import type { Metadata } from 'next';
import Link from 'next/link';
import { LivePool } from '@/components/live-pool';
import { POOL } from '@/lib/live-market.mjs';

export const metadata: Metadata = {
  title: 'Live SOL / USDC',
  description: 'Live pool snapshots, indexed swaps, and verified Meteora withdrawals.',
};

export default function LivePage() {
  return (
    <section className="container live-page">
      <div className="live-heading">
        <div><p>Meteora DAMM v2 / Solana</p><h1>SOL / USDC</h1></div>
        <div className="live-mode" aria-label="Terminal mode">
          <Link href="/replay/meteora-sol-usdc-dec2-removal">Replay</Link><span aria-current="page">Live pool</span>
        </div>
      </div>
      <LivePool />
      <p className="live-credit">
        Market data: <a href="https://www.coingecko.com/en/api">Powered by CoinGecko</a>.
        Withdrawals: finalized Solana transactions checked against Meteora events and vault transfers.
        <a href={`https://www.geckoterminal.com/solana/pools/${POOL}`}> Verify pool on GeckoTerminal</a>
      </p>
    </section>
  );
}
