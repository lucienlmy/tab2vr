// The player goes from the title of a page to its game while he is in VR: another world, drawn in another way.
import { expect, test } from '@playwright/test';
import { enterVr, eyes, frames, sameSharpness } from './helpers';

test.setTimeout(90_000); // on a slow processor
const ways = ['steps', 'plain'].flatMap((title) => ['steps', 'plain'].flatMap((game) => ['scene', 'camera', 'under', 'canvas', 'hidden', 'filled', 'scene&gap=3000'].map((how) => `title=${title}&game=${game}&how=${how}`)));
for (const three of ['swap', 'swap-r150']) for (const way of [...ways, 'how=pass', 'how=pass&gap=3000']) test(`${three}: from the title to the game in VR, both eyes see the game: ${way}`, async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await sameSharpness(page);
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/?three=${three}&${way}`);
  await expect.poll(() => frames(page)).toBeGreaterThan(20);
  await enterVr(page);
  await page.waitForTimeout(1500);
  const title = await eyes(page, 'yellow');
  expect(Math.min(title.left.count, title.right.count), JSON.stringify(title)).toBeGreaterThan(300);
  await page.evaluate(() => { dispatchEvent(new Event('fixture:play')); });
  let seen = '';
  await expect.poll(async () => { const red = await eyes(page, 'red'); seen = JSON.stringify(red); return Math.min(red.left.count, red.right.count); }, { timeout: 15_000, message: 'red in both eyes' }).toBeGreaterThan(300);
  const red = await eyes(page, 'red');
  expect(Math.abs(red.right.count - red.left.count), seen).toBeLessThan(red.left.count * 0.2);
  if (way.endsWith('how=hidden')) { // … and back
    await page.evaluate(() => { dispatchEvent(new Event('fixture:title')); });
    await expect.poll(async () => { const { left, right } = await eyes(page, 'yellow'); return Math.min(left.count, right.count); }, { timeout: 15_000, message: 'the title again' }).toBeGreaterThan(300);
  }
  expect(await page.evaluate(() => !!(window.__tab2vr as unknown as { session: object | null }).session), 'still in VR').toBe(true);
  expect(errors).toEqual([]);
});

test('a game that stands still stays in VR, whatever another renderer of the page draws beside it', async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await sameSharpness(page);
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?three=swap&how=still&game=plain');
  await expect.poll(() => frames(page)).toBeGreaterThan(20);
  await enterVr(page);
  await page.waitForTimeout(1000);
  await page.evaluate(() => { dispatchEvent(new Event('fixture:play')); });
  await page.waitForTimeout(4000);
  const { left, right } = await eyes(page, 'yellow');
  expect(Math.min(left.count, right.count)).toBeGreaterThan(300);
});
