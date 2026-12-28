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

for (const mode of ['raf', 'cockpit']) for (const dots of ['three', 'number', 'height']) {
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
