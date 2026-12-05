import { test, expect } from '@playwright/test';

for (const width of [320, 390, 430]) {
  test(`one-handed replay and no sideways tape scrolling at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    const checkWidth = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const replay = '/replay/mog-sol-liquidity-pulled?at=1796236017';
    await page.goto(replay);
    const dock = page.locator('.terminal-dock');
    await expect(dock).toHaveCSS('position', 'fixed');
    await expect(page.getByRole('slider', {name:'Replay time'})).toHaveValue('1796236017');
    if (process.env.E2E_EXPECT_PRICES) {
      const chart = page.getByRole('img', {name:/price \(USD\)/});
      await expect(chart).toBeVisible();
      const bounds = await chart.boundingBox();
      const dockBounds = await dock.boundingBox();
      expect(bounds?.y ?? Infinity).toBeLessThan(285);
      expect(bounds!.y + Math.min(bounds!.height, 160)).toBeLessThan(dockBounds!.y);
    }
    await page.getByRole('button', {name:'Evidence', exact:true}).click();
    await expect(page.getByRole('link', {name:'Verify on Solana Explorer'})).toBeVisible();
    await page.getByRole('button', {name:'Coverage', exact:true}).click();
    await expect(page.getByRole('heading', {name:'Coverage', exact:true})).toBeVisible();
    expect(await checkWidth()).toBeLessThanOrEqual(1);
    await page.goto('/');
    expect(await checkWidth()).toBeLessThanOrEqual(1);
    await page.route('**/api/live', async route => {
      const ts=Date.now();
      await route.fulfill({ json:{
        market:{ok:true,checkedAt:ts,data:{price:64.3195,reserves:242348560.14,move5m:-0.21,volume24h:13131311.12}},
        swaps:{ok:true,checkedAt:ts,data:[{id:'one',tx:'1'.repeat(88),time:ts-86400000,side:'buy',usd:123456.78,price:64.3195}]},
        liquidity:{ok:false},
      }});
    });
    await page.goto('/live');
    const tape = page.locator('.live-table-scroll');
    await expect(tape.getByRole('link', {name:/view buy transaction/i})).toBeVisible();
    expect(await tape.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
    const switcher = page.getByRole('group', {name:'Live views'});
    await switcher.getByRole('button',{name:/^Withdrawals/}).click();
    await expect(page.getByRole('heading',{name:'Verified withdrawals'})).toBeVisible();
    await expect(tape).toBeHidden();
    await expect(page.getByRole('img',{name:/SOL swap prices/})).toBeVisible();
    expect(await checkWidth()).toBeLessThanOrEqual(1);
  });
}
