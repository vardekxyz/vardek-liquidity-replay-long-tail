// What an analyst may conclude from a replay. Coincidence in time, never causation; an incomplete window is never
// read as "no withdrawal".
import { pct } from './format.mjs';

/**
 * @param {{ verdict: 'removal-found'|'covered-no-removal'|'incomplete', changePct: number|null, removals?: number, reasons?: string[], priceSymbol?: string, covered?: boolean }} p
 * @returns {{ headline: string, body: string }}
 */
export function conclusion({ verdict, changePct, removals = 0, reasons = [], priceSymbol = 'the price', covered = true }) {
  const move = changePct == null ? null : `a ${pct(changePct)} move in ${priceSymbol}`;
  if (verdict === 'removal-found') {
    return {
      headline: `${removals} confirmed LP removal${removals === 1 ? '' : 's'} ${move ? `coincided with ${move}` : 'in this window; price change could not be measured'}.`,
      body: (move ? 'The removal is verified from finalized on-chain evidence. A withdrawal in the same window does not show that the removal caused the move.' : 'The on-chain finding is independent of the chart. Price data for this window is unavailable.') + (covered ? '' : ' Coverage is incomplete; additional withdrawals may exist in this window.'),
    };
  }
  if (verdict === 'covered-no-removal') {
    return {
      headline: 'No LP withdrawal found in this pool’s checked window.',
      body: 'The scanner paged the finalized signatures returned by the pool index. Every successful transaction in that set was decoded; reverted transactions could not withdraw liquidity. Within that coverage, no successful LP withdrawal was found. Liquidity in other pools of the same pair is out of scope.',
    };
  }
  return {
    headline: 'Coverage incomplete: no conclusion about LP withdrawals.',
    body: `This window could not be fully covered (${reasons.length ? reasons.join(', ') : 'unknown reason'}). Finding no removal here is NOT evidence that there was none.`,
  };
}
