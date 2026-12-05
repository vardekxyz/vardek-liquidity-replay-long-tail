import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readdirSync, readFileSync } from 'node:fs';

const ids = readdirSync('fixtures/replays').filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const replay = (id: string) => JSON.parse(readFileSync(`fixtures/replays/${id}.json`, 'utf8'));
const selectPanel = async (page: import('@playwright/test').Page, name: string) => {
  const panel = page.getByRole('group', {name:'Workspace panels'}).getByRole('button', {name, exact:true});
  if (await panel.isVisible()) await panel.click();
};
const pairText = (r: ReturnType<typeof replay>) => r.pair.b.symbol === 'USDC' ? `${r.pair.a.symbol} / USDC` : `${r.pair.b.symbol} / ${r.pair.a.symbol}`;
const keyed = !!process.env.E2E_EXPECT_PRICES; // set when the server under test has a CoinGecko key

test('home lists every replay with its verdict', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('liquidity');
  for (const id of ids) await expect(page.locator(`a.replay-card[href="/replay/${id}"]`)).toBeVisible();
  await expect(page.getByText('Powered by CoinGecko API').first()).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'MOG / SOL' }).getByText('237.69 SOL withdrawn')).toBeVisible();
});

for (const id of ids) {
  test(`replay ${id}: evidence, coverage, conclusion, attribution`, async ({ page }) => {
    const r = replay(id);
    await page.goto(`/replay/${id}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(pairText(r));
    await selectPanel(page, 'Coverage');
    await expect(page.getByRole('heading', { name: 'Coverage' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What you can conclude' })).toBeVisible();
    if (r.scan.verdict === 'incomplete') await expect(page.getByText('NOT evidence that there was none')).toBeVisible();
    await selectPanel(page, 'Evidence');
    for (const [i, m] of r.removals.entries()) {
      const card = page.locator(`#withdrawal-${i + 1}`);
      await expect(card.locator(`a[href="https://explorer.solana.com/tx/${m.signature}"]`)).toBeVisible();
      await card.getByText('Transaction details').click();
      await expect(card.getByText(m.signature)).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Copy link at cursor' })).toBeVisible();
    if (r.compare) {
      await expect(page.getByRole('link', {name:'Compare the other window'})).toHaveAttribute('href', `/replay/${r.compare.id}`);
    }
    await selectPanel(page, 'Chart');
    await expect(page.locator('.app .attribution')).toBeVisible();
    await expect(page.locator('.app .attribution')).toContainText('Powered by CoinGecko API');
    if (keyed) {
      await expect(page.getByRole('img', { name: /price \(USD\)/ })).toBeVisible();
      if (r.removals.length) {
        const marker = page.locator('.chart .marker');
        await expect(marker).toHaveCount(r.removals.length);
        await page.getByRole('link', {name: /show withdrawal evidence/}).first().click();
        await expect(page).toHaveURL(/#withdrawal-1$/);
        await expect(page.locator('#withdrawal-1')).toBeInViewport();
      }
    } else {
      await expect(page.locator('.notice[role=alert]')).toContainText('Price data is unavailable');
    }
    // no horizontal page scroll at any width
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} (${n.any[0]?.message ?? ""})`).join(" | ")}`)).toEqual([]);
  });
}

test('the browser never receives the CoinGecko key or calls CoinGecko directly', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (req) => { if (/coingecko|geckoterminal/i.test(req.url())) external.push(req.url()); });
  for (const id of ids) await page.goto(`/replay/${id}`);
  expect(external).toEqual([]);
  const html = await page.content();
  expect(html).not.toMatch(/x-cg-(?:pro|demo)-api-key|COINGECKO_(?:DEMO_)?API_KEY/);
});

test('unknown replay is a 404', async ({ page }) => {
  const res = await page.goto('/replay/does-not-exist');
  expect(res?.status()).toBe(404);
});

test('the share button drops unrelated parameters and includes the replay cursor', async ({ page }) => {
  await page.goto('/replay/mog-sol-liquidity-pulled?from=ephemeral#withdrawal-1');
  await page.getByRole('button', { name: 'Copy link at cursor' }).click();
  const success = page.getByRole('status').filter({ hasText: 'Replay moment copied' });
  const fallback = page.getByRole('textbox', { name: 'Replay URL' });
  await expect(success.or(fallback)).toBeVisible();
  const expected = new URL('/replay/mog-sol-liquidity-pulled', page.url());
  expected.searchParams.set('at', String(replay('mog-sol-liquidity-pulled').removals[0].blockTime));
  expected.hash = 'withdrawal-1';
  if (await fallback.isVisible()) await expect(fallback).toHaveValue(expected.href);
  else {
    await page.context().grantPermissions(['clipboard-read']);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expected.href);
  }
});

test('playback advances, pauses and reaches confirmed evidence at its exact timestamp', async ({ page }) => {
  const r = replay('mog-sol-liquidity-pulled');
  await page.clock.install();
  await page.goto('/replay/mog-sol-liquidity-pulled');
  const cursor = page.getByRole('slider', { name: 'Replay time', includeHidden: true });
  await expect(cursor).toHaveValue(String(r.window.t1));
  await page.getByRole('button', { name: 'Go to start' }).click();
  await expect(cursor).toHaveValue(String(r.window.t0));
  const chartMarkers = page.locator('.chart .marker');
  await expect(chartMarkers).toHaveCount(0);
  await expect(page.getByText('Not reached', {exact:true})).toBeVisible();
  await selectPanel(page, 'Evidence');
  await expect(page.getByText('Ahead of cursor')).toBeVisible();
  await expect(page.getByRole('link', {name:'Verify on Solana Explorer'})).toHaveCount(0);
  await selectPanel(page, 'Chart');
  await page.getByRole('combobox', { name: 'Playback speed' }).selectOption('16');
  await page.getByRole('button', { name: 'Play replay' }).click();
  await page.clock.runFor(2500);
  expect(Number(await cursor.inputValue())).toBeGreaterThan(r.window.t0 + 20);
  await page.getByRole('button', { name: 'Pause replay' }).click();
  const paused = await cursor.inputValue();
  await page.clock.runFor(2500);
  await expect(cursor).toHaveValue(paused);
  await selectPanel(page, 'Evidence');
  await page.locator('.terminal-event-jump').click();
  await expect(cursor).toHaveValue(String(r.removals[0].blockTime));
  await expect(page.getByRole('link', {name:'Verify on Solana Explorer'})).toBeVisible();
  await selectPanel(page, 'Chart');
  if (keyed) await expect(chartMarkers).toHaveCount(1);
});

test('the replay window rail changes case and resets the cursor', async ({ page }) => {
  const alternate = replay('mog-sol-launch-no-removal');
  await page.goto('/replay/mog-sol-liquidity-pulled');
  const rail = page.getByRole('navigation', { name: 'Replay windows', exact: true });
  const cases = await rail.isVisible() ? rail : page.getByRole('navigation', {name:'Compare adjacent windows in the same pool'});
  await cases.locator('a[href="/replay/mog-sol-launch-no-removal"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(pairText(alternate));
  await expect(cases.locator('a[aria-current=page]')).toContainText('None found');
  await expect(page.getByRole('slider', { name: 'Replay time', includeHidden: true })).toHaveValue(String(alternate.window.t1));
});

test('one-tap comparison on mobile preserves chart mode and correctly names each window', async ({ page }) => {
  await page.goto('/replay/mog-sol-liquidity-pulled');
  const compare = page.getByRole('navigation', { name: 'Compare adjacent windows in the same pool' });
  if (!(await compare.isVisible())) return;
  await expect(compare.locator('[aria-current=page]')).toContainText('18:00–18:30');
  const prior = compare.getByRole('link', {name: /17:30–18:00/});
  await expect(prior).toContainText('None found');
  const hit = await prior.boundingBox();
  expect(hit?.height).toBeGreaterThanOrEqual(44);
  await prior.tap();
  await expect(page).toHaveURL(/mog-sol-launch-no-removal$/);
  await expect(compare.locator('[aria-current=page]')).toContainText('17:30–18:00');
  await expect(page.locator('.terminal-session')).toHaveAttribute('data-panel', 'chart');
  await compare.getByRole('link', {name: /18:00–18:30/}).tap();
  await expect(page).toHaveURL(/mog-sol-liquidity-pulled$/);
  const proof = page.getByRole('link',{name:'Show withdrawal evidence', exact:true});
  await expect(proof).toBeVisible();
  expect((await proof.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await proof.tap();
  await expect(page.getByRole('link', {name: 'Verify on Solana Explorer'})).toBeVisible();
});

test('the exact-moment link restores its cursor, but does not inherit unrelated parameters', async ({ page }) => {
  const r = replay('mog-sol-liquidity-pulled');
  await page.goto('/replay/mog-sol-liquidity-pulled?campaign=ignored');
  const cursor = page.getByRole('slider', { name: 'Replay time', includeHidden: true });
  await page.getByRole('button', { name: 'Go to start' }).click();
  await cursor.press('ArrowRight');
  const at = String(r.window.t0 + 1);
  await expect(cursor).toHaveValue(at);
  await page.getByRole('button', { name: 'Copy link at cursor' }).click();
  const fallback = page.getByRole('textbox', { name: 'Replay URL' });
  const copied = page.getByRole('status').filter({ hasText: 'Replay moment copied' });
  await expect(copied.or(fallback)).toBeVisible();
  let url: string;
  if (await fallback.isVisible()) url = await fallback.inputValue();
  else {
    await page.context().grantPermissions(['clipboard-read']);
    url = await page.evaluate(() => navigator.clipboard.readText());
  }
  expect(new URL(url).search).toBe('?at=' + at);
  await page.goto(url);
  await expect(cursor).toHaveValue(at);
  await page.goto('/replay/mog-sol-liquidity-pulled?at=-1');
  await expect(cursor).toHaveValue(String(r.window.t1));
});

test('the independent case keeps verified withdrawal and incomplete coverage distinct', async ({ page }) => {
  await page.goto('/replay/egglon-sol-bounded-withdrawal?at=1795628944');
  await expect(page.getByRole('slider',{name:'Replay time'})).toHaveValue('1795628944');
  await expect(page.locator('.replay-top-actions')).toContainText('Partial scan');
  await selectPanel(page,'Evidence');
  await expect(page.getByRole('link',{name:'Verify on Solana Explorer'})).toHaveAttribute('href',/2ALszBGLTmUq/);
  await selectPanel(page,'Coverage');
  await expect(page.getByText('Decoded 1 of 1,268 successful indexed transactions.')).toBeVisible();
  await expect(page.getByText('additional withdrawals may exist', {exact:false})).toBeVisible();
});
