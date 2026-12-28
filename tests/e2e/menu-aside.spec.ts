import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames } from './helpers';

const red = async (page: Page) => (await eyes(page, 'red')).left;

async function open(page: Page, three: string, canvas: readonly [number, number]): Promise<number> {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?ui=menu&three=${three}`);
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  // The emulator takes the canvas out of its place to show both eyes on it. A browser leaves it where the page has put it.
  await page.evaluate(([left, width]) => {
    const box = new DOMRect(innerWidth * left!, 0, innerWidth * width!, innerHeight);
    document.querySelector('canvas')!.getBoundingClientRect = () => box;
  }, canvas);
  await enterVr(page);
  await expect.poll(async () => (await eyes(page, 'cyan')).left.count).toBeGreaterThan(200);
  await expect.poll(async () => (await red(page)).count).toBeGreaterThan(20);
  await page.waitForTimeout(700);
  return (await red(page)).x;
}

for (const three of ['three', 'three-r150']) {
  test(`${three}: a world that the page shows beside its menu is beside it in VR, too`, async ({ browser }) => {
    const at: number[] = [], pages: Page[] = [];
    for (const canvas of [[0, 1], [0, 0.5], [0.5, 0.5]] as const) {
      const page = await browser.newPage();
      pages.push(page);
      at.push(await open(page, three, canvas));
    }
    const [whole, left, right] = at as [number, number, number];
    expect(whole - left, 'to the left').toBeGreaterThan(0.1);
    expect(right - whole, 'to the right').toBeGreaterThan(0.1);
    expect(Math.abs(whole - left - (right - whole)), 'as far').toBeLessThan(0.06);

    // Without its menu the page is a game again, and that is straight ahead.
    await pages[1]!.evaluate(() => { for (const el of document.querySelectorAll('.selected, .fading')) el.remove(); });
    await expect.poll(async () => Math.abs((await red(pages[1]!)).x - whole), { timeout: 10_000 }).toBeLessThan(0.05);
    for (const page of pages) await page.close();
  });
}

test('what the page has behind such a canvas goes aside with its world', async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?ui=menu&behind=sky');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await page.evaluate(() => { document.querySelector('canvas')!.getBoundingClientRect = () => new DOMRect(0, 0, innerWidth / 2, innerHeight); });
  await enterVr(page);
  /** Degrees to the left of what is straight ahead: the page's camera, and the middle of what is behind its canvas. */
  const turned = () => page.evaluate(() => {
    type M = { elements: number[] };
    const t = window.__tab2vr as unknown as { rig: { world: M }; active: { camera: { matrixWorld: M } }; behind: { under: { now: { mesh: { matrixWorld: M } } | null } | null } | null }, sky = t.behind?.under?.now?.mesh.matrixWorld.elements;
    if (!sky) return null;
    const b = t.rig.world.elements, left = (m: number[]) => { const on = (i: number) => -(m[8]! * b[i]! + m[9]! * b[i + 1]! + m[10]! * b[i + 2]!); return (Math.atan2(-on(0), -on(8)) * 180) / Math.PI; };
    return { world: left(t.active.camera.matrixWorld.elements), sky: left(sky) };
  });
  await expect.poll(async () => (await turned())?.world ?? 0, { timeout: 15_000 }).toBeGreaterThan(15);
  const { world, sky } = (await turned())!;
  expect(Math.abs(world - sky), `${world} and ${sky}`).toBeLessThan(1);
});
