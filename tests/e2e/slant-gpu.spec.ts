import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, pass, pointAt, pull, settled } from './helpers';

// The same as in slant.spec.ts, on WebGPU: there the world may come out of a pipeline. On the processor, slowly.
test.use({ launchOptions: { args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test.describe.configure({ timeout: 90_000 });

async function open(page: Page, query: string): Promise<string[]> {
  await page.addInitScript(() => { localStorage.setItem('tab2vr.settings', JSON.stringify({ fullPicture: false })); });
  for (const f of ['emulator.js', 'emulator-webgpu.js']) await page.addInitScript({ path: 'dist/test/' + f });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?three=webgpu&' + query);
  await expect.poll(() => frames(page), { timeout: 30_000 }).toBeGreaterThan(5);
  return errors;
}

for (const mode of ['raf', 'pipeline']) test(`WebGPU, ${mode}: a world drawn at a slant without perspective gets depth in VR, and stays as it was on the page`, async ({ page }) => {
  const errors = await open(page, 'slant&mode=' + mode);
  const flat = async () => { const { left, right } = await eyes(page, 'red'); return left.count + right.count; }, before = await flat();
  expect(before, 'the page before VR').toBeGreaterThan(100);
  for (let i = 0; i < 2; i++) {
    await enterVr(page);
    await expect.poll(async () => { const { left, right } = await eyes(page, 'red'); return Math.min(left.count, right.count); }, { message: 'both eyes', timeout: 20_000 }).toBeGreaterThan(100);
    await expect.poll(async () => { const { left, right } = await eyes(page, 'red'); return left.x - right.x; }, { message: 'stereo', timeout: 20_000 }).toBeGreaterThan(0.005);
    await page.evaluate(() => { window.__tab2vr.exit(); });
    await expect.poll(async () => Math.abs((await flat()) / before - 1), { message: 'the page is as it was', timeout: 20_000 }).toBeLessThan(0.05);
  }
  const { log } = await page.evaluate(() => window.__tab2vr.report() as unknown as { log: string[] });
  expect(log.filter((l) => /error/i.test(l))).toEqual([]);
  expect(errors).toEqual([]);
});

test('WebGPU: a game about building goes on in VR, and the trigger builds where the right hand points', async ({ page }) => {
  const errors = await open(page, 'mode=raf&pad=off&slant=build');
  await enterVr(page);
  const magenta = async () => { const { left, right } = await eyes(page, 'magenta'); return Math.min(left.count, right.count); };
  await expect.poll(async () => { const { left, right } = await eyes(page, 'red'); return Math.min(left.count, right.count); }, { message: 'both eyes', timeout: 20_000 }).toBeGreaterThan(20);
  expect(await magenta()).toBe(0);
  await settled(page);
  const place = [1.5, 0, 1] as const, built = () => page.evaluate(() => (window as unknown as { __built: number[][] }).__built);
  await pointAt(page, place);
  await pass(page, 1200, 30);
  await pull(page);
  await expect.poll(async () => (await built()).length, { message: 'the trigger is a click', timeout: 15_000 }).toBe(1);
  const [x, , z] = (await built())[0]!;
  expect(Math.hypot(x! - place[0], z! - place[2]), `built at ${x}, ${z}`).toBeLessThan(0.25);
  await expect.poll(magenta, { message: 'and the player sees it', timeout: 20_000 }).toBeGreaterThan(20);
  expect(errors).toEqual([]);
});
