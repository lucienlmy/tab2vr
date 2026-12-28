// VR asked for before there is any 3D, opens on the title, and goes on in the game, which has a canvas of its own.
import { expect, test, type Page } from '@playwright/test';
import { eyes } from './helpers';
test.setTimeout(90_000);
const same = async (page: Page, color: 'red' | 'yellow') => { const { left, right } = await eyes(page, color); return Math.min(left.count, right.count) > 300 && Math.abs(left.x - right.x) < 0.15 ? 'both eyes' : JSON.stringify({ left, right }); };
for (const title of ['plain', 'steps']) test('asked for early, title ' + title, async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.route('**/swap.js', async (r) => { await new Promise((ok) => setTimeout(ok, 4000)); await r.continue(); });
  await page.goto(`/?three=swap&title=${title}&game=plain&how=hidden`, { waitUntil: 'commit' });
  await page.getByRole('button', { name: 'Enter VR' }).click();
  await expect(page.locator('.bar span')).toContainText('VR will open when the 3D world is there');
  await expect.poll(async () => { if (await page.evaluate(() => window.__tab2vr.presenting)) return true; await page.mouse.click(300, 300); return false; }, { timeout: 30_000, intervals: [1000] }).toBe(true);
  await expect.poll(() => same(page, 'yellow'), { timeout: 15_000 }).toBe('both eyes');
  await page.evaluate(() => { dispatchEvent(new Event('fixture:play')); });
  await expect.poll(() => same(page, 'red'), { timeout: 15_000 }).toBe('both eyes');
  await page.waitForTimeout(1500);
  expect(await same(page, 'red')).toBe('both eyes');
  expect(await page.evaluate(() => window.__tab2vr.presenting)).toBe(true);
});
