# Replay validation before submission

**Audience:** a Solana market writer or risk analyst who needs to verify a liquidity claim before sharing it.

**Task:** Start with a pool address, a UTC window, and a claim that someone withdrew liquidity. Hand back one link with the result, the proof or coverage limit, and the time it took to verify.

1. For the demo, show the paired Mog/SOL windows first. Both prices rose; only one contains a verified withdrawal. Share the cursor at the withdrawal and open that link in a fresh tab. Do not frame either price move as caused by the liquidity outcome.
2. Run a blind case before adding another product feature: have one independent reviewer pick a Meteora DAMM v2 pool and a bounded window without revealing their expected answer. Use the existing CLI with a strict budget. Recheck any positive against the finalized transaction and vault transfers; treat a coverage gap as inconclusive. Keep the reviewer’s expected result separate until the report is ready.
3. Pass if the reviewer correctly distinguishes confirmed, covered-no-withdrawal, and incomplete, can verify a linked transaction or inspect coverage without help, and says whether they would use this report in a real post or incident thread. Record elapsed time and where they got stuck. Do not claim demand until a reviewer brings another case or pays for a pilot.
4. Only then consider a bounded “Check a window” UI. One DEX, a small time range, hard RPC limits, durable immutable reports, and explicit coverage gaps. Keep live index/source timestamps separate from verified replay evidence.

**Out of scope for judging:** trading, signals, broad indexing, unsupported DEXs, or representing curated case studies as an arbitrary-pool service.

## Phone acceptance check

Start on the second Mog/SOL window with no instruction besides “Compare this with the preceding window, then show me the transaction.” The previous window should be one tap from the initial chart; returning to the second window should also be one tap. The two dates and results must remain visible without opening the all-cases menu. The proof action should still work if candles are unavailable. Use the same mainnet pool, price token, candle interval, and chart time domain on both sides; do not infer price causation from a visual match.

Record independently: whether the reviewer finds the previous window in 10 seconds, opens the proof in 20, and explains why “none found” in a checked window is different from “partial scan.” Browser checks cover navigation and touch targets, not comprehension. Leave the judge's verdict unclaimed until a real trial has run.

## Proof-first flow

- From the chart at any cursor time, “Show withdrawal evidence” is visible without scrolling or scrubbing. Use it with touch and keyboard. It pauses playback, jumps to the exact event, opens Evidence and focuses the proof card, even when CoinGecko is unavailable.
- The checked window with no withdrawal has a direct “Check scan coverage” action. On mobile, Evidence and Coverage retain the cursor and share control without showing playback controls. Returning to Chart preserves the cursor.
- Copy from Evidence, reopen the link in a fresh tab, and confirm the same panel and exact on-chain timestamp. Repeat with Coverage and with a fragment-only proof link. Test a clipped viewport and focus visibility above the fixed dock.

Design references: [TradingView replay start points](https://www.tradingview.com/blog/en/selecting-bar-replay-starting-point-44104/) informed direct time jumps; [NN/g progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/) informed keeping the proof route visible and the details optional; [WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/) informed non-drag actions, touch target size and focus visibility near the dock. Browser coverage is not an independent usability study.
