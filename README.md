# Vardek Liquidity Replay

**Did liquidity leave when the price moved?** A shareable replay of a Solana DEX pool that puts CoinGecko price and
volume candles next to LP-removal evidence you can re-check yourself from finalized Solana transactions.

Each replay shows an event result and a separate coverage status. A confirmed withdrawal can coexist with incomplete coverage:

| Result | Meaning |
|---|---|
| **LP removal confirmed** | A removal in the window, proven three ways (see below). It *coincided* with the move; that is not causation. |
| **Covered · no LP removal** | The scanner met its coverage checks for the window and found no verified withdrawal in the provider-returned signatures. |
| **Coverage incomplete** | Something could not be proven (index page never reached the window start, a fetch failed, an unknown instruction…). The app says so instead of reporting "no withdrawal". |

Built for CoinGecko × Superteam **Long Tail** (Analytics, Data & Media track).

## Live demo

- [Open the live Saved windows overview](https://vardek-liquidity-replay.vercel.app/windows).
- [Mog/SOL: withdrawal confirmed](https://vardek-liquidity-replay.vercel.app/replay/mog-sol-liquidity-pulled) — +69% across the window; a finalized withdrawal of 237.69 SOL and about 416 million MOG at 18:26:57 UTC.
- [Mog/SOL: +240%, no withdrawal in the checked window](https://vardek-liquidity-replay.vercel.app/replay/mog-sol-launch-no-removal) — same pool, same 1-minute candles, the launch half-hour: covered from the pool's creation transaction, no LP removal.
- Contrast case: [SOL/USDC on Meteora](https://vardek-liquidity-replay.vercel.app/replay/meteora-sol-usdc-dec2-removal) — a one-dollar LP exit while SOL moved under 1%.
- Independent benchmark: [Egglon/SOL, Nov 25](https://vardek-liquidity-replay.vercel.app/replay/egglon-sol-bounded-withdrawal?at=1795628944). A bounded scan confirmed the 17:49:04 UTC withdrawal but decoded only 1 of 1,268 successful indexed transactions; it makes no full-window claim.


### Screenshots

| Desktop archive | Mobile chart |
|---|---|
| ![Saved windows showing the two adjacent MOG/SOL cases](docs/screenshots/01-saved-windows.png) | ![MOG/SOL chart with View proof beside the metrics](docs/screenshots/02-mobile-chart.png) |

| Exact withdrawal proof | Incomplete window coverage |
|---|---|
| ![MOG/SOL finalized withdrawal at 18:26:57 UTC](docs/screenshots/03-mobile-exact-proof.png) | ![Egglon/SOL coverage: 1 of 1,268 successful indexed transactions decoded](docs/screenshots/04-mobile-partial-coverage.png) |

Screenshots are from the live app and retain CoinGecko attribution where price data appears.

## Replay controls

Open **Saved windows** to compare the archived windows across pools and see the two adjacent Mog/SOL cases on one pool timeline. Each row links to the replay and, when available, the exact timestamp of the verified transaction. Missing price data does not hide the on-chain findings.

Use Play, the UTC scrubber or the start/end buttons to rewind a fixed case. Price and volume advance as candles **close**; verified transactions enter the evidence panel at their recorded on-chain timestamp. Selecting a transaction jumps the shared cursor to that event. On phones, the two adjacent Mog windows are one tap apart. **View proof** opens the withdrawal at its exact second; **Check coverage** shows what was inspected in a window with no confirmed withdrawal. Chart, Evidence, and Coverage share one cursor. **Copy link** preserves the current view and UTC timestamp. The workspace is historical, not a live feed.

## Live pool

Open `/live` for the SOL/USDC Meteora DAMM v2 pool used in the stable-pair example. The browser requests a shared snapshot every 20 seconds while visible. CoinGecko provides prices, reserves and indexed swaps; the price strip plots CoinGecko’s reported SOL prices at indexed swaps, not interpolated candles. Filter the tape by buys or sells; on phones the transaction link sits under each timestamp so there is no sideways scrolling. Swaps and Withdrawals can be switched without scrolling through the full tape; the price strip stays visible. Indexed swaps are not presented as independently finalized. For withdrawals, the server verifies up to five indexed removal candidates, or samples up to 24 finalized signatures and decodes at most eight successes when indexed removals are unavailable. A missing result is not proof of no withdrawal. The historical replay is unchanged.

## The evidence behind the demo

| Replay | Window (UTC) | Transactions enumerated | Lower boundary | Second RPC | Result |
|---|---|---|---|---|---|
| liquidity-pulled | 2026-12-02 18:00–18:30 | 2,495 (all decoded) | signature at 17:59:57 | same 2,495 | removal confirmed |
| launch-no-removal | 2026-12-02 17:30–18:00 | 5,198 (19 reverted on-chain; all 5,179 successes decoded) | the pool's creation tx | same 5,198 | covered, no removal |
| SOL/USDC | 2026-12-02 06:00–08:00 | 10,285 (2,887 reverted on-chain) | signature at 05:59:54 | same 10,285 | removal confirmed |
| Egglon/SOL | 2026-11-25 17:44–17:55 | 1,288 (20 reverted; 1 of 1,268 successes decoded) | not proven | not run | removal confirmed; coverage incomplete |

Raw finalized transactions of the confirmed removals are in `fixtures/raw/`; `pnpm test` re-decodes them offline.

## How CoinGecko API is used

- **On-chain pool OHLCV** — `GET /onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=1&before_timestamp=…`
  (Pro API, `x-cg-pro-api-key`) supplies the price and volume candles for the replay window and its context.
  Older candles are paged with `before_timestamp = oldest − 1`; candles are validated (UTC-aligned to the interval,
  consistent high/low, no duplicates) before they are drawn.
- The candles drive the analysis: the move inside the window, the chart’s context around the first removal, the
  USD estimate of the removed amounts using the last completed candle at or before the event (not an exact execution price), and the material-move search that picked the
  replay windows (`scripts/cg-spike.mjs`).
- Requests run **server-side only** (`lib/coingecko.ts` imports `server-only`); the key never reaches the browser.
  Responses are cached by Next.js for at most one hour; **no raw CoinGecko API responses or candle files are committed**.
- Attribution "Powered by CoinGecko API" is shown next to every chart.

## How Solana is used

- `evidence/scan-window.mjs` pages the pool’s **finalized** signature index with
  `getSignaturesForAddress`, fetches successful transactions within the scan budget with `getTransaction`, and
  decodes their pool instructions using the **official IDL pinned to a commit** (`scripts/pin-idls.mjs` → `lib/solana/program-tables.json`).
- A removal is **confirmed** only when (1) the program's own Anchor event self-CPI (`EvtLiquidityChange`,
  `change_type = 1` for Meteora DAMM v2) decodes for this pool, (2) it was emitted by
  the remove instruction on this pool account, and (3) the SPL token transfers out of the two pool vaults equal the
  event's amounts.
- A window is **covered** when the signature index was paged past the window start (or reached the transaction that
  created the pool), every successful in-window transaction was fetched and matched, and every relevant program instruction was known. Reverted transactions are counted separately from fetch or decode gaps.
  The two Mog windows and the original SOL/USDC case cross-check their signature sets against a second RPC. The bounded Egglon example does not. In ad hoc scans the second provider is optional; when supplied, disagreement makes the window incomplete.
- The evidence for each replay is committed as public chain data (`fixtures/replays/*.json`, raw removal
  transactions in `fixtures/raw/`), so the replays render and the decoder tests run without any key.

## Setup

Requirements: Node 22.18 or newer within the 22.x LTS series, and pnpm.

```bash
pnpm install --frozen-lockfile
pnpm test                 # unit tests (no keys, no network)
pnpm build && pnpm start  # without a CoinGecko key the replays render the evidence and an explicit price-data notice
```

Open `http://localhost:3000/windows` to compare the fixtures. No wallet is needed.

With price data (server-only key, never `NEXT_PUBLIC_`): copy `.env.example` to `.env.local` and set
`COINGECKO_API_KEY` — or keep only a 1Password reference and run under `op run`:

```bash
COINGECKO_API_KEY='op://<vault>/<item>/<field>' op run -- pnpm dev
```

To preview the free tier, configure only `COINGECKO_DEMO_API_KEY` with a Demo key. The server uses the Demo host and header together. Verify all example windows before switching a live deployment; historical limits differ by plan.

Rebuilding the on-chain evidence (archive RPC; Helius or any provider with full history):

```bash
HELIUS_API_KEY='op://…' op run -- node evidence/scan-window.mjs dammV2 <pool> <from ISO> <to ISO> --cross https://api.mainnet-beta.solana.com
HELIUS_API_KEY='op://…' op run -- node evidence/build-replay.mjs --scan data/<scan>.json --id <slug> --interval minute:5 --context <ISO>/<ISO>
```

End-to-end checks: `pnpm exec playwright install chromium && pnpm test:e2e` (desktop, mobile, dark; axe WCAG 2.2 AA).

## What was built since Dec 1, 2026

Built during Long Tail: the replay and Saved windows views, the shareable time cursor, CoinGecko candle
integration and validation, the Meteora withdrawal decoder and its three-way verification, and the per-window
scan and coverage reporting.

Reused from earlier Vardek Market Intelligence research: a finalized RPC client and transaction normalizer
(adapted here), and the Base58 codec (unchanged apart from attribution). File headers identify verified upstream
revisions, not the exact starting revision of the two adapted modules.

## Credits

- Price and volume data: [CoinGecko API](https://www.coingecko.com/en/api) (on-chain pool OHLCV, GeckoTerminal).
- Program layouts: discriminators and event layouts derived from [MeteoraAg/damm-v2-sdk](https://github.com/MeteoraAg/damm-v2-sdk) (MIT) ([upstream license notice](third-party/METEORA-LICENSE.txt)), pinned to a commit; only derived facts are stored (`lib/solana/program-tables.json`).

## Limitations

- Coincidence, not causation. A removal inside a window does not explain the move.
- Coverage is per pool. Liquidity of the same pair in other pools is out of scope.
- "Covered" relies on the address index and the stated scan checks. Where used, agreement with a second provider is corroboration, not proof of ledger completeness.
- Removals through programs that never touch the pool's vaults cannot exist by construction, but liquidity moved
  by other means (e.g. transferring a position NFT) is not a withdrawal and is not shown.

## License

Original Vardek Liquidity Replay contributions are licensed under the [MIT License](LICENSE). The [Meteora upstream MIT notice](third-party/METEORA-LICENSE.txt) applies to the material credited to Meteora above.
