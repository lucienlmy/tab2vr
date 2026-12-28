import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, headsetLenses, xrFrames } from './helpers';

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

test('a pipeline that bends its picture like the lens of a camera: with the lenses of a headset both eyes see everything where it is', async ({ page: plain, context }, info) => {
  const look = async (page: Page, query: string, bends: boolean) => {
    const errors = await open(page, 'mode=pipeline' + query);
    await headsetLenses(page);
    await enterVr(page);
    const { detail } = await page.evaluateHandle(() => {
      const { detail: d } = window.__tab2vr as unknown as { detail: { frame(): boolean; told: { scale: number; free: boolean } } | null };
      if (d) { d.frame = () => false; d.told = { scale: 1, free: false }; }
      return { detail: !!d };
    }).then((h) => h.jsonValue());
    expect(detail).toBe(true);
    const log = () => page.evaluate(() => (window.__tab2vr.report() as unknown as { log: string[] }).log.join('\n'));
    if (bends) await expect.poll(log, { timeout: 40_000 }).toContain('bends it like a lens');
    await page.waitForTimeout(2000);
    if (!bends) expect(await log()).not.toContain('bends it');
    const red = await eyes(page, 'red');
    await info.attach('vr' + query, { path: await page.screenshot({ path: info.outputPath(`vr${bends ? '-bent' : ''}.png`) }).then(() => info.outputPath(`vr${bends ? '-bent' : ''}.png`)), contentType: 'image/png' });
    expect(errors).toEqual([]);
    return red;
  };
  const straight = await look(plain, '', false), page = await context.newPage(), bent = await look(page, '&bulge=0.9', true);
  info.annotations.push({ type: 'numbers', description: JSON.stringify({ straight, bent }) });
  for (const side of ['left', 'right'] as const) {
    expect(straight[side].count).toBeGreaterThan(300);
    expect(Math.abs(bent[side].x - straight[side].x), side).toBeLessThan(0.006);
    expect(Math.abs(bent[side].y - straight[side].y), side).toBeLessThan(0.006);
    expect(bent[side].count / straight[side].count, `${side}: as large as it is`).toBeGreaterThan(0.9);
    expect(bent[side].count / straight[side].count, `${side}: as large as it is`).toBeLessThan(1.1);
  }
  // The slider of the page is followed.
  await page.evaluate(() => { (window.__fixture as unknown as { bulge(n: number): void }).bulge(0.01); (window.__tab2vr as unknown as { eyePipeline: { lensAgain(): void } }).eyePipeline.lensAgain(); });
  await expect.poll(() => page.evaluate(() => (window.__tab2vr.report() as unknown as { log: string[] }).log.join('\n')), { timeout: 40_000 }).toContain('does not bend it any more');
  await page.waitForTimeout(1500);
  const after = await eyes(page, 'red');
  for (const side of ['left', 'right'] as const) expect(Math.abs(after[side].x - straight[side].x), side).toBeLessThan(0.006);
});

test('an old three.js with a pipeline: a page that stops its loop leaves its last picture in both eyes, also when the player comes back to VR meanwhile', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('tab2vr.settings', JSON.stringify({ fullPicture: true })); });
  const errors = await open(page, 'mode=pipeline&rebuilds'), rebuild = (on: boolean) => page.evaluate((on) => (window.__fixture as unknown as { rebuild(on: boolean): void }).rebuild(on), on);
  const still = async (what: string) => {
    const at = await xrFrames(page);
    await expect.poll(() => xrFrames(page), { message: 'the headset gets its frames', timeout: 30_000 }).toBeGreaterThan(at + 12);
    const held = await eyes(page, 'red');
    for (const eye of ['left', 'right'] as const) {
      expect(Math.abs(held[eye].count - before[eye].count), `${what}, ${eye}`).toBeLessThan(before[eye].count * 0.2);
      expect(Math.abs(held[eye].x - before[eye].x), `${what}, ${eye}`).toBeLessThan(0.02);
    }
  };
  await enterVr(page);
  await page.waitForTimeout(800);
  const before = await eyes(page, 'red');
  expect(before.left.count).toBeGreaterThan(100);
  await rebuild(true);
  await still('the loop stands');
  await page.evaluate(() => { window.__xrDevice.quaternion.set(0, Math.sin(0.1), 0, Math.cos(0.1)); });
  await expect.poll(async () => (await eyes(page, 'red')).left.x, 'it stays where it is while the head turns').toBeGreaterThan(before.left.x + 0.05);
  await page.evaluate(() => { window.__xrDevice.quaternion.set(0, 0, 0, 1); });
  await page.getByRole('button', { name: 'Exit VR' }).click();
  await expect(page.getByRole('button', { name: 'Enter VR' })).toBeVisible();
  await enterVr(page);
  await still('a second time in VR');
  await rebuild(false);
  const drawn = await frames(page);
  await expect.poll(() => frames(page), { message: 'the page goes on', timeout: 30_000 }).toBeGreaterThan(drawn + 5);
  expect((await eyes(page, 'red')).left.count, 'the page draws').toBeGreaterThan(before.left.count * 0.8);
  expect(errors).toEqual([]);
});
