import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames } from './helpers';

// Pages that draw the scenes of three.js with a WebGPU renderer of their own. On the processor: works on any machine, slowly.
test.use({ launchOptions: { args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test.describe.configure({ timeout: 90_000 });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const line = (page: Page) => page.locator('.bar span').innerText();
const red = async (page: Page) => { const e = await eyes(page, 'red'); return Math.min(e.left.count, e.right.count); };

async function open(page: Page, query = ''): Promise<string[]> {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/test/emulator-webgpu.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?three=clothed&' + query);
  return errors;
}

test('a WebGPU renderer of the page itself, with something that looks like a context: the page draws on, and Enter VR opens it again with WebGL', async ({ page }) => {
  const errors = await open(page);
  await expect.poll(() => frames(page), { timeout: 30_000 }).toBeGreaterThan(20);
  await expect.poll(() => line(page)).toContain('press Enter VR, and the page opens again');
  await button(page, 'Enter VR').click();
  await expect.poll(() => page.evaluate(() => window.__tab2vr?.log.lines.join('\n') ?? '').catch(() => ''), { timeout: 30_000 }).toContain('the page gets no WebGPU');
  await expect.poll(() => page.evaluate(() => window.__tab2vr.ready).catch(() => false), { timeout: 30_000 }).toBe(true);
  await page.mouse.click(300, 400);
  await expect.poll(() => page.evaluate(() => window.__tab2vr.presenting), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => red(page)).toBeGreaterThan(100);
  expect(errors).toEqual([]);
  // The same tab opens it like that again.
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.__tab2vr?.ready).catch(() => false), { timeout: 30_000 }).toBe(true);
  await enterVr(page);
});

test('a WebGPU renderer of the page itself: VR asked for in the menu opens with the world, on the second visit without loading the world twice', async ({ page }) => {
  await open(page, 'start');
  await button(page, 'Enter VR').click();
  await button(page, 'Start').click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('tab2vr.withoutGpu.now:/')), { timeout: 30_000 }).toBe('tried');
  await button(page, 'Start').click();
  await expect.poll(() => page.evaluate(() => window.__tab2vr?.presenting).catch(() => false), { timeout: 30_000 }).toBe(true);
});

test('a page that needs WebGPU gets it back when it is opened once more', async ({ page }) => {
  await open(page, 'needs');
  await expect.poll(() => line(page), { timeout: 30_000 }).toContain('press Enter VR, and the page opens again');
  await button(page, 'Enter VR').click();
  await expect.poll(() => page.evaluate(() => window.__tab2vr?.log.lines.join('\n') ?? '').catch(() => ''), { timeout: 30_000 }).toContain('the page gets no WebGPU');
  await page.waitForTimeout(1000);
  await page.reload();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('tab2vr.withoutGpu:/'))).toBe('needs');
  await expect.poll(() => page.evaluate(() => (window.__tab2vr.report() as { direct: string[] | null }).direct).catch(() => null), { timeout: 30_000 }).not.toBeNull();
  await page.waitForTimeout(1500);
  expect(await line(page)).not.toContain('opens again');
});
