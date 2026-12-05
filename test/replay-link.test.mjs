import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replayTimeFromQuery } from '../lib/replay-link.mjs';

test('a shared cursor is exact and bounded to its replay window', () => {
  assert.equal(replayTimeFromQuery('?at=137&campaign=any', 100, 200), 137);
  assert.equal(replayTimeFromQuery('?at=100', 100, 200), 100);
  for (const search of ['', '?at=0', '?at=201', '?at=-1', '?at=101.2', '?at=100&at=103', '?at=foobar']) {
    assert.equal(replayTimeFromQuery(search, 100, 200), 200);
  }
});

test('proof anchors restore exact event time, even from a stale or missing cursor', async () => {
  const { replayLocation } = await import('../lib/replay-link.mjs');
  assert.deepEqual(replayLocation('?at=101', '#withdrawal-1', 100, 200, [147]), { time: 147, panel: 'events', target: 'withdrawal-1' });
  assert.deepEqual(replayLocation('', '#withdrawal-2', 100, 200, [147, 168]), { time: 168, panel: 'events', target: 'withdrawal-2' });
  for (const hash of ['#withdrawal-0', '#withdrawal-2', '#withdrawal-0001', '#unknown']) {
    assert.deepEqual(replayLocation('?at=101', hash, 100, 200, [147]), { time: 101, panel: 'chart', target: null });
  }
});
test('shared URLs preserve the selected view and strip unrelated state', async () => {
  const { replaySharePath, replayLocation } = await import('../lib/replay-link.mjs');
  assert.equal(replaySharePath('/replay/example', 107.75, 'coverage'), '/replay/example?at=107#coverage');
  assert.equal(replaySharePath('/replay/example', 107, 'evidence'), '/replay/example?at=107#evidence');
  assert.equal(replaySharePath('/replay/example', 107, 'unrecognized'), '/replay/example?at=107');
  assert.deepEqual(replayLocation('?at=107', '#coverage', 100, 200, []), { time: 107, panel: 'coverage', target: 'coverage' });
});
