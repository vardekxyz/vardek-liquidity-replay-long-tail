import { test, expect } from '@playwright/test';

test('saved windows compares pools, coverage and exact-moment proof', async ({ page }) => {
  await page.goto('/replay/mog-sol-liquidity-pulled');
  await page.getByRole('link', { name: 'All saved windows', exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/windows$/);
  await expect(page.getByRole('heading', { name: 'Saved windows' })).toBeVisible();
  await expect(page.getByText('4 windows', { exact: true })).toBeVisible();
  await expect(page.getByText('3 pools', { exact: true })).toBeVisible();

  const mog = page.getByRole('region', { name: 'MOG / SOL', exact: true });
  const rows = mog.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('17:30–18:00');
  await expect(rows.nth(0)).toContainText('No withdrawal found');
  await expect(rows.nth(0)).toContainText('5,198 indexed signatures');
  await expect(rows.nth(1)).toContainText('18:00–18:30');
  await expect(rows.nth(1)).toContainText('Withdrawal confirmed');
  await expect(rows.nth(1)).toContainText('2 RPCs agreed');
  if (process.env.E2E_EXPECT_PRICES) {
    await expect(rows.nth(0)).toContainText(/[-+]?[\d.]+%/);
  } else {
    await expect(rows.nth(0)).toContainText('Unavailable');
  }
  const egglon = page.getByRole('region', { name: 'EGGLON / SOL' });
  await expect(egglon).toContainText('Partial scan');
  await expect(egglon).toContainText('Withdrawal confirmed');
  const proof = rows.nth(1).getByRole('link', { name: 'Proof at 18:26:57' });
  expect((await proof.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await proof.click();
  await expect(page).toHaveURL(/\?at=1796236017#withdrawal-1$/);
  await expect(page.getByRole('slider', { name: 'Replay time', includeHidden: true })).toHaveValue('1796236017');
  await expect(page.getByRole('link', { name: 'Verify on Solana Explorer' })).toBeVisible();
});

for (const width of [320, 390, 430]) {
  test(`all windows fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await page.goto('/windows');
    await expect(page.getByRole('heading', { name: 'Saved windows' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await expect(page.getByRole('link', { name: /Open MOG \/ SOL, .*17:30–18:00/ })).toBeVisible();
  });
}
