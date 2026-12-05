import { test, expect } from '@playwright/test';

const mog = '/replay/mog-sol-liquidity-pulled';
const time = '1796236017';

test('proof-first share round trip preserves exact event and mobile view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { sessionStorage.setItem('test-replay-copy', text); },
    } });
  });
  await page.goto(mog + '?at=1796234400');
  const primary = page.getByRole('link', { name: /Show withdrawal evidence/ }).first();
  await expect(primary).toBeInViewport();
  expect((await primary.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await primary.click();
  const proof = page.locator('#withdrawal-1');
  await expect(proof).toBeFocused();
  await expect(proof).toContainText('237.6912 SOL');
  await expect(page.getByRole('slider', { name: 'Replay time' })).toBeHidden();
  const verify = page.getByRole('link', { name: 'Verify on Solana Explorer' });
  await expect(verify).toBeInViewport();
  await expect(page).toHaveURL(new RegExp(`\\?at=${time}#withdrawal-1$`));
  await page.getByRole('button', { name: 'Copy link at cursor' }).click();
  const copied = await page.evaluate(() => sessionStorage.getItem('test-replay-copy'));
  expect(copied).toMatch(new RegExp(`\\?at=${time}#withdrawal-1$`));
  await page.goto(copied!);
  await expect(verify).toBeVisible();
  await page.getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Replay time' })).toHaveValue(time);
  await expect(page).toHaveURL(new RegExp(`\\?at=${time}$`));
  await expect(primary).toBeInViewport();
});

test('coverage is one tap from a negative window and is shareable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/replay/mog-sol-launch-no-removal?at=1796232700');
  const coverage = page.getByRole('link', { name: 'Check scan coverage' });
  await expect(coverage).toBeInViewport();
  await coverage.click();
  await expect(page.getByRole('heading', { name: 'Coverage', exact: true })).toBeVisible();
  await expect(page.locator('#coverage')).toBeFocused();
  await expect(page).toHaveURL(/\?at=1796232700#coverage$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Coverage', exact: true })).toBeVisible();
});

test('an old fragment-only proof link restores the transaction time', async ({ page }) => {
  await page.goto(mog + '#withdrawal-1');
  await expect(page.locator('#withdrawal-1')).toBeFocused();
  await expect(page.getByRole('link', { name: 'Verify on Solana Explorer' })).toBeVisible();
  await expect(page.locator('.terminal-clock')).toHaveText('18:26:57 UTC');
});
