import { expect, test } from '@playwright/test';
import { enterVr, eyes, frames, sameSharpness } from './helpers';

test.setTimeout(90_000); // on a slow processor
for (const three of ['three', 'three-r150']) for (const how of ['hide', 'take', 'move', 'camera', 'count', 'number', 'clip', 'scenes', 'cameras', 'turns']) test(`${three}: both eyes see the same two worlds, drawn one after the other into one picture: ${how}`, async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await sameSharpness(page);
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/?three=${three}&mode=two&how=${how}&hud=off`);
  await expect.poll(() => frames(page)).toBeGreaterThan(20);
  await enterVr(page);
  await page.evaluate(() => { window.__xrDevice.ipd = 0; }); // from one place the eyes have to see the same
  await page.waitForTimeout(1500);
  const red = await eyes(page, 'red'), yellow = await eyes(page, 'yellow'), all = JSON.stringify({ red, yellow });
  for (const { left, right } of [red, yellow]) {
    expect(left.count, all).toBeGreaterThan(300);
    expect(Math.abs(right.count - left.count), all).toBeLessThan(left.count * 0.05);
    expect(right.x, all).toBeCloseTo(left.x, 1);
    expect(right.y, all).toBeCloseTo(left.y, 1);
  }
  expect(errors).toEqual([]);
});
