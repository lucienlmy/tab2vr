import { expect, test, type Page } from '@playwright/test';
import { colorsAt, enterVr, frames, sameSharpness } from './helpers';

// On the processor, for the pages with WebGPU.
test.use({ launchOptions: { args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test.describe.configure({ timeout: 90_000 });

interface Inside { behind: { page: { shown: { key: string; canvas: HTMLCanvasElement } | null; look: () => void } } | null }

/** The colours high and low in both eyes, left and right of their middle. The emulator shows the headset on the page's canvas: the page itself is made black, or it would shine through there. */
async function seen(page: Page, query: string, shown: string | null = '', gpu: object | null = null, [across, down] = [[0.15, 0.35], [0.2, 0.9]]): Promise<number[][]> {
  await sameSharpness(page);
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  if (gpu) await page.addInitScript({ path: 'dist/test/emulator-webgpu.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?${query}`);
  await expect.poll(() => frames(page), { timeout: 30_000 }).toBeGreaterThan(5);
  if (gpu) await page.evaluate((how) => { (window.__tab2vr as { profile: unknown }).profile = { id: 'test', match: [], ...how }; }, gpu);
  await enterVr(page);
  const has = () => page.evaluate((of) => !!(window.__tab2vr as unknown as Inside).behind?.page.shown?.key.includes(of), shown ?? '');
  if (shown !== null) await expect.poll(has, { timeout: 30_000 }).toBe(true); else { await page.waitForTimeout(1500); expect(await has()).toBe(false); }
  await page.evaluate(() => {
    const { behind } = window.__tab2vr as unknown as Inside;
    if (behind) behind.page.look = () => {};
    for (const e of document.querySelectorAll<HTMLElement>('body, body > div[style*="z-index: -1"]')) e.style.background = '#000';
  });
  await page.waitForTimeout(400);
 
  return colorsAt(page, [0, 0.5].flatMap((eye) => down!.flatMap((y) => across!.map((x) => ({ x: eye + x, y })))));
}
const is = (c: number[], [r, g, b]: number[]) => { [r, g, b].forEach((n, i) => { expect(Math.abs(c[i]! - n!), `${c.join()} for ${[r, g, b].join()}`).toBeLessThan(40); }); };

for (const mode of ['raf', 'composer', 'game']) test(`the sky of the page is behind a canvas that lets it through, mode ${mode}`, async ({ page }) => {
  const at = await seen(page, `mode=${mode}&behind=sky`);
  for (const eye of [0, 4]) for (const i of [0, 1]) { is(at[eye + i]!, [0, 0, 255]); is(at[eye + 2 + i]!, [0, 255, 0]); }
});

test('a picture behind the canvas is the right way round', async ({ page }) => {
  const at = await seen(page, 'mode=raf&behind=picture', 'blob:');
  for (const eye of [0, 4]) [[0, 0, 255], [0, 255, 0], [255, 0, 255], [255, 255, 0]].forEach((c, i) => { is(at[eye + i]!, c); });
});

test('a picture behind the canvas is there once: past its edges there is only its light', async ({ page }) => {
  await seen(page, 'mode=raf&behind=picture', 'blob:');
  const { ends, below } = await page.evaluate(() => {
    const { canvas } = (window.__tab2vr as unknown as Inside).behind!.page.shown!, { width: w, height: h } = canvas, ctx = canvas.getContext('2d')!, at = (x: number, y: number) => [...ctx.getImageData(Math.min(w - 1, Math.floor(x * w)), Math.min(h - 1, Math.floor(y * h)), 1, 1).data];
    return { ends: [[0, 0.5], [1, 0.5], [0.5, 0], [0.5, 1], [0, 0], [1, 1]].map(([x, y]) => at(x!, y!)), below: [0.49, 0.51].map((x) => at(x, 0.85)) };
  });
  for (const c of ends) c.forEach((n, k) => { expect(Math.abs(n - ends[0]![k]!), JSON.stringify(ends)).toBeLessThan(6); });
  below[0]!.forEach((n, k) => { expect(Math.abs(n - below[1]![k]!), 'a sharp edge below the picture').toBeLessThan(40); });
});

for (const behind of ['dark', 'solid']) test(`nothing is drawn behind the world, ${behind}`, async ({ page }) => {
  await seen(page, `mode=raf&behind=${behind}`, null);
});

for (const [mode, how] of [['raf', {}], ['steps', { frameSteps: true }], ['closed', { eyePipeline: true }]] as const) test(`the sky of the page is behind a canvas that lets it through, WebGPU, mode ${mode}`, async ({ page }) => {
  const at = await seen(page, `three=webgpu&mode=${mode}&behind=sky`, '', how, [[0.015, 0.485], [0.3, 0.62]]); // past the wall of that world
  for (const eye of [0, 4]) for (const i of [0, 1]) { is(at[eye + i]!, [0, 0, 255]); is(at[eye + 2 + i]!, [0, 255, 0]); }
});

const STYLES = {
  round: 'radial-gradient(at 28% 50%, rgba(157, 164, 61, 0.5), rgb(17, 23, 125) 70%), repeating-linear-gradient(115deg, rgb(27, 134, 36) 0px, rgb(27, 134, 36) 40px, rgb(223, 30, 32) 40px, rgb(223, 30, 32) 90px)',
  corners: 'linear-gradient(to top right, transparent 20%, rgb(255, 220, 0) 60%, rgba(255, 0, 0, 0.2)), radial-gradient(circle closest-side at 60% 40%, rgb(0, 255, 255), rgb(90, 0, 90)) 10% 30% / 400px 300px no-repeat, rgb(20, 40, 200)',
  tiles: 'conic-gradient(from 45deg at 50% 50%, rgb(255, 0, 0), rgb(0, 0, 255), rgb(255, 0, 0)) 0 0 / 320px 240px, rgb(0, 90, 0)',
  modern: 'linear-gradient(in oklab 200deg, oklch(0.7 0.15 230), oklch(0.7 0.15 230) 30%, rgb(250, 240, 220) 30%)',
};
for (const [name, style] of Object.entries(STYLES)) test(`gradients are painted as the browser paints them: ${name}`, async ({ page }) => {
  await page.setContent(`<body style="margin:0;height:100vh;background:${style}">`);
  const places = [0.06, 0.2, 0.37, 0.52, 0.68, 0.83, 0.95].flatMap((x) => [0.17, 0.35, 0.5, 0.71, 0.93].map((y) => ({ x, y }))), real = await colorsAt(page, places);
  await page.goto('about:blank');
  await page.addInitScript((css) => { document.addEventListener('DOMContentLoaded', () => { document.head.insertAdjacentHTML('beforeend', `<style>body { background: ${css} !important }</style>`); }); }, style);
  await sameSharpness(page);
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf&behind=dark');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  await expect.poll(() => page.evaluate(() => !!(window.__tab2vr as unknown as Inside).behind?.page.shown)).toBe(true);
  const ours = await page.evaluate((places) => {
    const { canvas } = (window.__tab2vr as unknown as Inside).behind!.page.shown!, { width: w, height } = canvas, h = height / 2, ctx = canvas.getContext('2d')!;
    return places.map(({ x, y }) => [...ctx.getImageData(Math.floor(x * w), Math.floor(h / 2 + y * h), 1, 1).data]);
  }, places);
  const wrong = places.filter((_, i) => ours[i]!.some((n, k) => Math.abs(n - real[i]![k]!) > 12));
  expect(wrong.length, JSON.stringify(wrong.map((p) => [p, ours[places.indexOf(p)], real[places.indexOf(p)]]))).toBeLessThan(3); // a place may lie on a sharp edge
});
