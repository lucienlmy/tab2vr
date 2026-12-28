import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, xrFrames } from './helpers';

// three.js r180 draws with WebGPU, but can't give that to a headset: it learned to in r185. Many pages stay with the version they were made with.
test.use({ launchOptions: { args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test.describe.configure({ timeout: 90_000 });

async function open(page: Page, query: string): Promise<string[]> {
  for (const path of ['dist/test/emulator.js', 'dist/test/emulator-webgpu.js', 'dist/tab2vr.user.js']) await page.addInitScript({ path });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if ((m.type() === 'error' || /validation|invalid/i.test(m.text())) && !/404/.test(m.text())) errors.push(m.text()); });
  await page.goto('/?three=webgpu-r180&' + query);
  await expect.poll(() => frames(page), { timeout: 30_000 }).toBeGreaterThan(5);
  return errors;
}

for (const mode of ['raf', 'pipeline']) test(`${mode}: an old three.js on WebGPU is in VR, each eye with its own picture`, async ({ page }, info) => {
  const errors = await open(page, 'mode=' + mode);
  const flat = await eyes(page, 'red');
  await enterVr(page);
  await info.attach('vr', { body: await page.screenshot(), contentType: 'image/png' });
  const before = await frames(page);
  await expect.poll(() => frames(page), 'page logic runs in VR').toBeGreaterThan(before + 5);
  const red = await eyes(page, 'red');
  expect(red.left.count).toBeGreaterThan(100);
  expect(red.right.count).toBeGreaterThan(100);
  expect(red.left.x - red.right.x, 'a near object is further right for the left eye').toBeGreaterThan(0.01);

  await page.evaluate(() => { window.__xrDevice.position.set(0.3, 1.6, 0); });
  await expect.poll(async () => (await eyes(page, 'red')).left.x, 'the head moves the camera').toBeLessThan(red.left.x - 0.05);
  await page.evaluate(() => { window.__xrDevice.quaternion.set(0, 1, 0, 0); });
  await expect.poll(async () => (await eyes(page, 'yellow')).right.count, 'the head turns the camera').toBeGreaterThan(2000);

  const shadows = () => page.evaluate(() => [window.__tab2vr.frameStats.frames, (window.__fixture as unknown as { shadows: number }).shadows]);
  const [n0, s0] = await shadows();
  await expect.poll(async () => (await xrFrames(page)) - n0!).toBeGreaterThan(10);
  const [n1, s1] = await shadows();
  expect(s1! - s0!, 'the lamp draws its shadows once for both eyes').toBeLessThanOrEqual(n1! - n0! + 2);

  await page.getByRole('button', { name: 'Exit VR' }).click();
  await expect(page.getByRole('button', { name: 'Enter VR' })).toBeVisible();
  const after = await frames(page);
  await expect.poll(() => frames(page), 'page runs on after VR').toBeGreaterThan(after + 5);
  const back = await eyes(page, 'red');
  expect(Math.abs(back.left.count + back.right.count - flat.left.count - flat.right.count), 'the page looks as before').toBeLessThan(flat.left.count * 0.05);
  await enterVr(page); // a second entry works too
  expect(errors).toEqual([]);
});

test('an old three.js on WebGPU shows the menu of the page in VR', async ({ page }, info) => {
  const errors = await open(page, 'ui=menu');
  await enterVr(page);
  await expect.poll(() => page.evaluate(() => !!(window.__tab2vr as unknown as { ui: { visible: unknown } }).ui.visible), 'the screen is there').toBe(true);
  await page.waitForTimeout(500);
  await info.attach('vr', { body: await page.screenshot(), contentType: 'image/png' });
  expect(errors).toEqual([]);
});

test('an old three.js with a pipeline, under a ceiling that is a mirror: the player looks from his own place', async ({ page }) => {
  const errors = await open(page, 'mode=pipeline&ceiling');
  await enterVr(page);
  await expect.poll(async () => { const red = await eyes(page, 'red'); return Math.min(red.left.count, red.right.count) > 100 ? red.left.x - red.right.x : 0; }, { timeout: 30_000 }).toBeGreaterThan(0.01);
  expect(errors).toEqual([]);
});

test('an old three.js with a pipeline: what is drawn after a recorded piece of the world has its shader', async ({ page }) => {
  const errors = await open(page, 'mode=pipeline&own');
  await enterVr(page);
  await expect.poll(async () => { const red = await eyes(page, 'red'); return Math.min(red.left.count, red.right.count) > 100 ? red.left.x - red.right.x : 0; }, { timeout: 30_000 }).toBeGreaterThan(0.01);
  const before = await xrFrames(page);
  await expect.poll(() => xrFrames(page), { timeout: 30_000 }).toBeGreaterThan(before + 20);
  expect(errors).toEqual([]);
});
