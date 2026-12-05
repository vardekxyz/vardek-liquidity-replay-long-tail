import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarket, parseSwaps, liquidityCandidates, POOL, SOL, USDC } from '../lib/live-market.mjs';

const tx = '1'.repeat(88);
const row = { id: 'one', attributes: {
  tx_hash: tx, block_timestamp: '2026-12-05T00:00:00Z', from_token_address: USDC, to_token_address: SOL,
  volume_in_usd: '25', price_from_in_usd: '1', price_to_in_usd: '65',
} };
test('market readout rejects wrong pool or reserve orientation, preserves real zeroes', () => {
  const market = { data: { id: 'solana_' + POOL,
    relationships: { base_token: { data: { id: 'solana_' + SOL } }, quote_token: { data: { id: 'solana_' + USDC } } },
    attributes: { base_token_price_usd: '65', reserve_in_usd: '50', volume_usd: { h24: 0 }, price_change_percentage: { m5: '-0.3' } } } };
  assert.deepEqual(parseMarket(market), { price: 65, reserves: 50, volume24h: 0, move5m: -0.3 });
  assert.throws(() => parseMarket({ data: { ...market.data, id: 'other' } }));
  assert.throws(() => parseMarket({ data: { ...market.data, relationships: {} } }));
});
test('tape deduplicates entries, chooses the actual SOL side and rejects bad signatures', () => {
  const sell = { id: 'sell', attributes: { ...row.attributes, from_token_address: SOL, to_token_address: USDC, price_from_in_usd: '64' } };
  const invalid = { id: 'bad', attributes: { ...row.attributes, tx_hash: 'javascript:example' } };
  const data = parseSwaps({ data: [row, row, sell, invalid] });
  assert.deepEqual(data.map(x => [x.side, x.price]), [['buy', 65], ['sell', 64]]);
});
test('only validated, bounded, unique withdrawal candidates reach the RPC', () => {
  assert.deepEqual(liquidityCandidates({ data: [row, { attributes: { kind: 'remove', tx_hash: tx } },
    { attributes: { kind: 'remove', tx_hash: tx } }, { attributes: { kind: 'add', tx_hash: '2'.repeat(88) } }] }), [tx]);
});
