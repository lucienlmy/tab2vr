import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, settled } from './helpers';

// A board that stands higher than the page's camera, which looks up at it. The page has a button beside it.
const open = async (page: Page, query = '') => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?three=board' + query);
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
};
const log = (page: Page) => page.evaluate(() => (window.__tab2vr.report() as unknown as { log: string[] }).log);
/** The dot is where the hand's direction leads from the head. */
const dotOn = (page: Page, place: readonly [number, number, number]) => page.evaluate((to) => {
  type V = { x: number; y: number; z: number; clone(): V; set(...a: number[]): V; applyMatrix4(m: object): V; multiplyScalar(k: number): V };
  const { rig, active } = window.__tab2vr as unknown as { rig: { world: { clone(): { invert(): object } }; meter: number }; active: { camera: { position: V } } };
  const { position: head, controllers } = window.__xrDevice, hand = controllers.right!, at = active.camera.position.clone().set(...to).applyMatrix4(rig.world.clone().invert()).multiplyScalar(1 / rig.meter);
  const x = at.x - head.x, { y } = at, z = at.z - head.z, yaw = Math.atan2(-x, -z) / 2, pitch = Math.atan2(y, Math.hypot(x, z)) / 2;
  hand.position.set(head.x + 0.2, head.y - 0.3, head.z);
  hand.quaternion.set(Math.cos(yaw) * Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch), -Math.sin(yaw) * Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
}, place);
const places = async (page: Page) => {
  const under = 230, red = await eyes(page, 'red', false, under), magenta = await eyes(page, 'magenta', false, under); // the page's own button is seen above that
  for (const b of [red.left, red.right, magenta.left, magenta.right]) expect(b.count).toBeGreaterThan(20);
  return { red, magenta, high: (red.left.y + red.right.y - magenta.left.y - magenta.right.y) / 2, aside: (magenta.left.x + magenta.right.x - red.left.x - red.right.x) / 2 };
};

test('a board that the page looks up at is where the page has it, with its buttons beside it, and has depth', async ({ page }) => {
  await open(page);
  await enterVr(page);
  await expect.poll(async () => (await log(page)).join('\n'), { timeout: 15_000 }).toContain('looks up at a thing');
  await settled(page);
  const { red, high, aside } = await places(page);
  expect(Math.abs(high), 'as high as the button').toBeLessThan(0.02);
  expect(aside, 'to the left of it').toBeGreaterThan(0.1);
  expect(red.left.x - red.right.x, 'both eyes see it from their own side').toBeGreaterThan(0.005);
  // The dot of the right hand is on the red corner, and beside it: what the page finds under its mouse is what the player sees under the dot.
  const hit = () => page.evaluate(() => (window as unknown as { __fixture: { hits: string[] } }).__fixture.hits.at(-1));
  for (const [x, y, found] of [[0, 0, 'none'], [-200, 200, 'red'], [-100, 100, 'none'], [-200, 200, 'red']] as const) {
    await dotOn(page, [x, y, 10]);
    await expect.poll(hit, `the dot is at ${x}, ${y}`).toBe(found);
  }
  expect((await log(page)).filter((l) => /error/i.test(l) && !/GL error: 0/.test(l))).toEqual([]);
});

test('with a floor below, the horizon stays level', async ({ page }) => {
  await open(page, '&floor');
  await enterVr(page);
  await settled(page);
  expect((await log(page)).join('\n')).not.toContain('looks up at a thing');
  const up = await page.evaluate(() => (window.__tab2vr as unknown as { rig: { world: { elements: number[] } } }).rig.world.elements[5]!);
  expect(up).toBeCloseTo(1, 5);
});
