import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames } from './helpers';

// Games about building and puzzles show their world at a slant, with a camera without perspective. There is no other camera on such a page.
interface Report { picture: { mode: string } | null; sceneFound: boolean; log: string[] }
const report = (page: Page) => page.evaluate(() => window.__tab2vr.report() as unknown as Report);
async function open(page: Page, query: string): Promise<string[]> {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?mirror=off&' + query);
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  return errors;
}
/** Before both eyes, and nearer than the horizon. */
async function world(page: Page): Promise<void> {
  await expect.poll(async () => { const { left, right } = await eyes(page, 'red'); return Math.min(left.count, right.count); }, { message: 'both eyes', timeout: 15_000 }).toBeGreaterThan(100);
  await expect.poll(async () => { const { left, right } = await eyes(page, 'red'); return left.x - right.x; }, { message: 'stereo', timeout: 15_000 }).toBeGreaterThan(0.005);
}

for (const three of ['three', 'three-r150', 'three-r128']) for (const [mode, picture] of [['raf', 'simple'], ['composer', 'full']] as const) {
  if (three === 'three-r128' && mode === 'composer') continue;
  test(`${three}, ${mode}: a world drawn at a slant without perspective gets depth in VR, and stays as it was on the page`, async ({ page }) => {
    const errors = await open(page, `three=${three}&mode=${mode}&slant=on`);
    await enterVr(page);
    await world(page);
    const r = await report(page);
    expect(r.picture!.mode).toBe(picture);
    expect(r.log.filter((l) => /error/i.test(l) && !/GL error: 0/.test(l))).toEqual([]);
    await page.evaluate(() => { window.__tab2vr.exit(); });
    await page.waitForTimeout(500);
    await enterVr(page);
    await world(page);
    expect(errors).toEqual([]);
  });
}

for (const slant of ['up', 'map']) test(`no world to step into: a camera without perspective that looks ${slant === 'up' ? 'straight ahead' : 'straight down'}`, async ({ page }) => {
  await open(page, `mode=raf&slant=${slant}`);
  await page.waitForTimeout(1500);
  expect((await report(page)).sceneFound).toBe(false);
  await expect(page.locator('.bar span')).toContainText('without depth');
});
