// The player goes from the title of a page to its game while he is in VR: another world, drawn in another way.
import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, sameSharpness } from './helpers';

test.setTimeout(90_000); // on a slow processor

/**
 * Both eyes see this colour, and at the same place. The page's own flat canvas, which `eyes` would cut in two halves, has it at mirrored places.
 * Twice, a second apart: a picture that goes away again is none.
 */
async function bothEyes(page: Page, color: 'red' | 'yellow'): Promise<void> {
  let seen = '';
  const look = async () => {
    const { left, right } = await eyes(page, color), most = Math.max(left.count, right.count);
    seen = JSON.stringify({ left, right });
    return Math.min(left.count, right.count) > 300 && Math.abs(left.count - right.count) < most * 0.2 && Math.abs(left.x - right.x) < 0.15 ? 'both eyes' : seen;
  };
  await expect.poll(look, { timeout: 15_000, message: color }).toBe('both eyes');
  await page.waitForTimeout(1000);
  expect(await look(), color + ' stays').toBe('both eyes');
  test.info().annotations.push({ type: color, description: seen });
}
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
  await bothEyes(page, 'yellow');
  await page.evaluate(() => { dispatchEvent(new Event('fixture:play')); });
  await bothEyes(page, 'red');
  if (way.endsWith('how=hidden')) { // … and back
    await page.evaluate(() => { dispatchEvent(new Event('fixture:title')); });
    await bothEyes(page, 'yellow');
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
  await bothEyes(page, 'yellow');
});
