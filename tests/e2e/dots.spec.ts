import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, sameSharpness } from './helpers';

// Points say how many pixels they take. In the headset each of them is as large beside the things around it as on the monitor.

/** How much larger than a plane of the world the point is. */
async function beside(page: Page): Promise<number> {
  const count = async (c: 'yellow' | 'cyan') => { const e = await eyes(page, c); return e.left.count + e.right.count; };
  const plane = await count('yellow');
  expect(plane).toBeGreaterThan(100);
  return Math.sqrt((await count('cyan')) / plane);
}

for (const mode of ['raf', 'cockpit']) for (const dots of ['three', 'number', 'height', 'number&opens']) {
  test(`points are as large as on the monitor: ${mode}, ${dots}`, async ({ page }) => {
    await sameSharpness(page);
    await page.addInitScript({ path: 'dist/test/emulator.js' });
    await page.addInitScript({ path: 'dist/tab2vr.user.js' });
    await page.goto(`/?three=three&mode=${mode}&dots=${dots}`);
    await expect.poll(() => frames(page)).toBeGreaterThan(5);
    const flat = await beside(page);
    await enterVr(page);
    await expect.poll(async () => Math.abs((await beside(page)) / flat - 1), { timeout: 15_000 }).toBeLessThan(0.08);
  });
}

test('a mark in a map keeps its size: only what an eye sees gets larger points', async ({ page }) => {
  await sameSharpness(page);
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?three=three&mode=raf&dots=number&dotmap');
  const mark = () => page.evaluate(() => (window as { __mark?: number }).__mark ?? 0);
  await expect.poll(mark).toBeGreaterThan(20);
  const flat = await mark(), before = await beside(page);
  await enterVr(page);
  await expect.poll(async () => Math.abs((await beside(page)) / before - 1), { timeout: 15_000 }).toBeLessThan(0.08); // the points of the world have their new size
  const drawn = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(drawn + 5);
  expect(await mark()).toBe(flat);
});
