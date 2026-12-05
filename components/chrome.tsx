import Link from 'next/link';

export function SiteHeader() {
  return (
    <header className="vd-header">
      <a className="skip" href="#main">Skip to content</a>
      <div className="container vd-header-inner">
        <Link href="/" className="vd-brand" aria-label="Vardek Liquidity Replay, home">
          <strong>VARDEK</strong>
          <span className="product">Liquidity Replay</span>
        </Link>
        <nav className="vd-nav" aria-label="Primary">
          <Link href="/windows">Saved windows</Link>
          <Link href="/live">Live pool</Link>
          <Link href="/#method">Method</Link>
          <Link href="/#data">Data sources</Link>
        </nav>
        <Link className="btn small" href="/replay/mog-sol-liquidity-pulled">Open replay <Arrow /></Link>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="vd-footer">
      <div className="container">
        <div className="vd-footer-grid">
          <div>
            <p className="label">Vardek / Liquidity Replay</p>
            <p className="vd-footer-statement">Evidence before narrative.</p>
            <p className="muted" style={{ fontSize: 14, maxWidth: 320 }}>Price moves from CoinGecko, liquidity events from finalized Solana transactions. Coincidence in time, never a claim of cause.</p>
          </div>
          <nav className="vd-footer-nav" aria-label="Footer">
            <div>
              <h2>Product</h2>
              <Link href="/windows">Saved windows</Link>
              <Link href="/#method">Method</Link>
              <Link href="/#coverage">Coverage rules</Link>
            </div>
            <div>
              <h2>Data</h2>
              <a href="https://www.coingecko.com/en/api?utm_source=vardek-liquidity-replay&utm_medium=referral" rel="noopener">CoinGecko API <Arrow /></a>
              <a href="https://docs.meteora.ag" rel="noopener">Meteora DAMM v2 <Arrow /></a>
              <a href="https://solana.com/docs/rpc" rel="noopener">Solana RPC <Arrow /></a>
            </div>
            <div>
              <h2>Verify</h2>
              <a href="https://explorer.solana.com" rel="noopener">Solana Explorer <Arrow /></a>
              <a href="https://solscan.io" rel="noopener">Solscan <Arrow /></a>
            </div>
          </nav>
        </div>
        
        <div className="vd-footer-bottom">
          <small>© 2026 Vardek. Price data powered by CoinGecko API. Not financial advice.</small>
          <a href="#main">Back to top ↑</a>
        </div>
      </div>
    </footer>
  );
}

export function Arrow() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      <path d="M3 9 9 3M4.5 3H9v4.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
