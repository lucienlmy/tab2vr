// The player goes into VR from the title of a page, and the game draws with a renderer of another kind. A session takes pictures either of WebGL or of WebGPU:
// it can't go on with the other, and the player must not be left in the dark.
import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, xrFrames } from './helpers';

// WebGPU on the processor: works on any machine, slowly.
test.use({ launchOptions: { args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test.describe.configure({ timeout: 90_000 });

const inVr = (page: Page) => page.evaluate(() => !!(window.__tab2vr as unknown as { session: object | null }).session);
const log = (page: Page) => page.evaluate(() => (window.__tab2vr.report() as { log: string[] }).log);
const play = (page: Page) => page.evaluate(() => { dispatchEvent(new Event('fixture:play')); });
const both = async (page: Page, color: 'red' | 'yellow') => {
  await expect.poll(async () => { const { left, right } = await eyes(page, color); return Math.min(left.count, right.count); }, { timeout: 20_000, message: color }).toBeGreaterThan(300);
};

async function open(page: Page, query: string, binding = true): Promise<string[]> {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  if (binding) await page.addInitScript({ path: 'dist/test/emulator-webgpu.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?three=swap-gpu&' + query);
  await expect.poll(() => frames(page), { timeout: 30_000 }).toBeGreaterThan(20);
  await enterVr(page);
  await both(page, 'yellow');
  return errors;
}

// The emulator asks a context that the page has just closed for its colours, and gets none. A headset does not.
const real = (l: string) => /error/i.test(l) && !/GL error: 0|reading '0'/.test(l);
// A page that closes its WebGPU renderer takes the graphics device away from the session, and VR ends with that.
const closes = (title: string) => (title === 'gpu' ? ['hidden'] : ['hidden', 'closed']);

for (const [title, game] of [['gl', 'gpu'], ['webgl', 'gpu'], ['gpu', 'gl'], ['gpu', 'webgl']] as const) for (const how of closes(title)) {
  test(`${title} to ${game}, ${how}: VR closes soon and says why, a press on the page opens it in the game`, async ({ page }) => {
    const errors = await open(page, `title=${title}&game=${game}&how=${how}`);
    await play(page);
    await expect.poll(() => inVr(page), { timeout: 15_000, message: 'VR is closed' }).toBe(false);
    await expect(page.getByText('click anywhere to open VR again')).toBeVisible();
    await page.mouse.click(900, 600);
    await expect.poll(() => inVr(page), { timeout: 20_000, message: 'VR again' }).toBe(true);
    await both(page, 'red');
    expect((await log(page)).filter(real)).toEqual([]);
    expect(errors.filter(real)).toEqual([]);
  });
}

test('gl to gpu in a browser that shows no WebGPU in VR: VR closes and says what to turn on', async ({ page }) => {
  await open(page, 'title=gl&game=gpu', false);
  await play(page);
  await expect.poll(() => inVr(page), { timeout: 15_000, message: 'VR is closed' }).toBe(false);
  await expect(page.getByText('chrome://flags/#webxr-webgpu-binding')).toBeVisible();
});

for (const kind of ['gpu', 'gl']) for (const how of closes(kind)) test(`${kind} to ${kind}, ${how}: VR goes on in the game`, async ({ page }) => {
  const errors = await open(page, `title=${kind}&game=${kind}&how=${how}`);
  await play(page);
  // The page shows the game at once, VR a moment later.
  await expect.poll(() => log(page), { timeout: 15_000 }).toContainEqual(expect.stringContaining('VR goes on in the new 3D view'));
  const from = await xrFrames(page);
  await expect.poll(() => xrFrames(page), { timeout: 15_000 }).toBeGreaterThan(from + 10);
  await both(page, 'red');
  expect(await inVr(page), 'still in VR').toBe(true);
  expect(errors.filter(real)).toEqual([]);
});
