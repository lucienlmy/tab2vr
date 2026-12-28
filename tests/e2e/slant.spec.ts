import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, pass, pull } from './helpers';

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

test('a game about building whose camera takes the shape of an eye goes on in VR, and the trigger builds where the right hand points', async ({ page }) => {
  const errors = await open(page, 'mode=raf&slant=build');
  await enterVr(page);
  const shape = () => page.evaluate(() => { const c = (window as unknown as { __slant: { left: number; right: number; top: number; bottom: number } }).__slant; return (c.right - c.left) / (c.top - c.bottom); });
  await expect.poll(shape, { message: 'the page was told another shape' }).toBeLessThan(1.5);
  const cyan = async () => { const { left, right } = await eyes(page, 'cyan'); return Math.min(left.count, right.count); };
  expect(await cyan()).toBe(0);
  for (const [n, place] of ([[1.5, 0, 1], [-1.2, 0, 2.6]] as const).entries()) {
    await page.evaluate((to) => {
      type V = { x: number; y: number; z: number; clone(): V; set(...a: number[]): V; applyMatrix4(m: object): V; multiplyScalar(k: number): V };
      const { rig, active } = window.__tab2vr as unknown as { rig: { world: { clone(): { invert(): object } }; meter: number }; active: { camera: { position: V } } };
      const { position: head, controllers } = window.__xrDevice, hand = controllers.right!, at = active.camera.position.clone().set(...to).applyMatrix4(rig.world.clone().invert()).multiplyScalar(1 / rig.meter);
      hand.position.set(head.x + 0.2, head.y - 0.3, head.z);
      const d = [at.x - hand.position.x, at.y + 0.3, at.z - hand.position.z] as const, yaw = Math.atan2(-d[0], -d[2]), pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
      const [sy, cy, sp, cp] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(pitch / 2), Math.cos(pitch / 2)];
      hand.quaternion.set(cy * sp, sy * cp, -sy * sp, cy * cp);
    }, place);
    await pass(page, 1200, 30);
    await pull(page);
    const built = () => page.evaluate(() => (window as unknown as { __built: number[][] }).__built);
    await expect.poll(async () => (await built()).length, { message: 'the trigger is a click' }).toBe(n + 1);
    const [x, , z] = (await built())[n]!;
    expect(Math.hypot(x! - place[0], z! - place[2]), `built at ${x}, ${z}`).toBeLessThan(0.25);
  }
  await expect.poll(cyan, { message: 'and the player sees it', timeout: 15_000 }).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});
