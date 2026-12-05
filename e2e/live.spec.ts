import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('live tape refreshes and retains the last good quote on upstream failure', async ({ page }) => {
  await page.clock.install();
  let requests = 0;
  await page.route('**/api/live', async route => {
    requests++;
    const checkedAt = Date.now();
    const tx = '1'.repeat(88);
    if (requests >= 3) { await route.fulfill({ status: 503, json: {} }); return; }
    await route.fulfill({ json: {
      market: { ok: true, checkedAt, data: { price: requests === 1 ? 64 : 65, reserves: 500000, move5m: -0.5, volume24h: 3000 } },
      swaps: { ok: true, checkedAt, data: [{ id: String(requests), tx, time: checkedAt, side: 'buy', usd: 21, price: 64 }] },
      liquidity: { ok: true, checkedAt, data: { mode:'sample', checked:1, requested:1, sampled:1, reverted:0,
        removals: [{ id:'test-finalized', tx, time:checkedAt, sol:'1', usdc:'64' }] } },
    } });
  });
  await page.goto('/live');
  await expect(page.getByRole('heading', { name: 'SOL / USDC' })).toBeVisible();
  await expect(page.getByText('Market: Updating')).toBeVisible();
  await expect(page.locator('.live-metrics')).toContainText('$64');
  const views = page.getByRole('group', {name:'Live views'});
  if (await views.isVisible()) await views.getByRole('button', {name:/^Withdrawals/}).click();
  await expect(page.getByText('1 SOL + 64 USDC')).toBeVisible();
  if (await views.isVisible()) {
    await expect(page.getByRole('heading', {name:'Latest swaps'})).toBeHidden();
    await views.getByRole('button', {name:/^Swaps/}).click();
  }
  await expect(page.getByRole('img', {name: /SOL swap prices/})).toBeVisible();
  await page.getByRole('button', {name: 'Sells', exact: true}).click();
  await expect(page.getByText('No sells in this snapshot.')).toBeVisible();
  await page.getByRole('button', {name: 'All swaps'}).click();
  await page.clock.runFor(20050);
  await expect(page.locator('.live-metrics')).toContainText('$65');
  await expect(page.locator('tbody tr[data-new=true]')).toHaveCount(1);
  await page.clock.runFor(20050);
  await expect(page.getByText('Market: Delayed')).toBeVisible();
  await expect(page.locator('.live-metrics')).toContainText('$65');
  await expect(page.getByRole('link', { name: 'Replay', exact: true })).toHaveAttribute('href', '/replay/meteora-sol-usdc-dec2-removal');
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map(v => v.id)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
