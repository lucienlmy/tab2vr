import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, headsetLenses } from './helpers';

// three.js's WebGPURenderer with WebGL 2 in place of WebGPU: the page asks for that, or the browser has no WebGPU.
test.describe.configure({ timeout: 90_000 });

const enter = (page: Page) => page.getByRole('button', { name: 'Enter VR' });

async function open(page: Page, query: string, three = 'webgpu'): Promise<string[]> {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
  await page.goto(`/?three=${three}&webgl&${query}`);
  await expect.poll(() => frames(page), { timeout: 30_000 }).toBeGreaterThan(5);
  return errors;
}

for (const mode of ['raf', 'pipeline', 'steps']) for (const lenses of ['even', 'uneven']) test(`${mode}, ${lenses} lenses: stereo in, the head moves the camera, clean exit and in again`, async ({ page }, info) => {
  const errors = await open(page, 'mode=' + mode);
  if (lenses === 'uneven') await headsetLenses(page);
  const flat = await eyes(page, 'red');
  expect(flat.left.count + flat.right.count, 'the page before VR').toBeGreaterThan(100);

  await enterVr(page);
  await info.attach('vr', { body: await page.screenshot(), contentType: 'image/png' });
  const before = await frames(page);
  await expect.poll(() => frames(page), 'page logic runs in VR').toBeGreaterThan(before + 5);
  const red = await eyes(page, 'red');
  expect(red.left.count).toBeGreaterThan(100);
  expect(red.right.count).toBeGreaterThan(100);
  if (lenses === 'even') expect(red.left.x - red.right.x, 'a near object is further right for the left eye').toBeGreaterThan(0.01);

  await page.evaluate(() => { window.__xrDevice.position.set(0.3, 1.6, 0); });
  await expect.poll(async () => (await eyes(page, 'red')).left.x, 'the head moves the camera').toBeLessThan(red.left.x - 0.05);
  await page.evaluate(() => { window.__xrDevice.position.set(0, 1.6, 0); });

  expect((await page.evaluate(() => (window.__tab2vr.report() as { log: string[] }).log)).filter((l) => /error/i.test(l))).toEqual([]);
  await page.getByRole('button', { name: 'Exit VR' }).click();
  await expect(enter(page)).toBeVisible();
  const after = await frames(page);
  await expect.poll(() => frames(page), 'page runs on after VR').toBeGreaterThan(after + 5);
  const back = await eyes(page, 'red');
  expect(Math.abs(back.left.count + back.right.count - flat.left.count - flat.right.count), 'the page looks as before').toBeLessThan(flat.left.count * 0.05);
  await enterVr(page);
  expect(errors).toEqual([]);
});

// WebGPU itself is in `webgpu.spec.ts`; both go through the same steps.
for (const lenses of ['even', 'uneven']) test(`a far world behind the page's own is as far away for both eyes, ${lenses} lenses`, async ({ page }) => {
  const errors = await open(page, 'mode=steps&far');
  if (lenses === 'uneven') await headsetLenses(page);
  await enterVr(page);
  // Whether that camera goes along with the player is seen when he moves.
  for (const x of [0.02, 0.05, 0.03, 0]) { await page.evaluate((x) => { window.__xrDevice.position.set(x, 1.6, 0); }, x); await page.waitForTimeout(300); }
  const far = async () => { const { left, right } = await eyes(page, 'magenta'); return left.count > 50 && right.count > 50 ? left.x - right.x : NaN; };
  await expect.poll(async () => Math.abs((await far()) - (lenses === 'even' ? 0 : 0.2424))).toBeLessThan(0.006);
  const at = (await eyes(page, 'magenta')).left;
  // It turns with the head, and a step to the side does not bring it any nearer.
  await page.evaluate(() => { window.__xrDevice.position.set(0.3, 1.6, 0); });
  await page.waitForTimeout(300);
  expect(Math.abs((await eyes(page, 'magenta')).left.x - at.x)).toBeLessThan(0.006);
  expect(errors).toEqual([]);
});
