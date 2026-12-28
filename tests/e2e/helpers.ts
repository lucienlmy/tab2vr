import { expect, type Locator, type Page } from '@playwright/test';
import type { XRDevice } from 'iwer';
import type { Tab2VR } from '../../src/core';

declare global {
  interface Window {
    __tab2vr: Tab2VR;
    __xrDevice: XRDevice;
    __fixture?: { frames: number; connected: number; pressed: number[]; axes: number[]; events: string[]; loading?: boolean; portrait?: boolean; warming?: boolean; astray?: boolean; waits?: boolean; worlds?: number; reflected?: number; prepare?: () => void; trail?: (much: number) => void; close?: () => void };
  }
}

export const frames = (page: Page) => page.evaluate(() => window.__fixture?.frames ?? 0);
export const xrFrames = (page: Page) => page.evaluate(() => window.__tab2vr.frameStats.frames);

/** Before the page opens: the picture keeps the size of the eye, however quick the graphics card is. */
export const sameSharpness = (page: Page) => page.addInitScript(() => localStorage.setItem('tab2vr.settings', JSON.stringify({ autoSharp: false })));

export async function enterVr(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Enter VR' }).click();
  await expect.poll(() => xrFrames(page)).toBeGreaterThan(10);
}

/** What is straight ahead is asked for a second time after some fast frames in a row, which a busy computer may not have for long: a head turned before that is straight ahead then. Here the first answer stays. */
export async function zeroSettled(page: Page): Promise<void> {
  await page.evaluate(() => { (window.__tab2vr as unknown as { firstPose: object | null }).firstPose = null; });
  await expect.poll(() => page.evaluate(() => (window.__tab2vr as unknown as { recenterPending: boolean }).recenterPending), { timeout: 20_000 }).toBe(false);
}

/** Before the page opens, but after the emulator, which brings its own XRFrame: a big world is still loading, every frame in VR takes `ms`. Until `looksAround` lets it run. */
export const slowStart = (page: Page, ms: number) => page.addInitScript((slow) => {
  const state = Object.assign(window, { __slowStart: { on: true, frames: 0 } }).__slowStart, { getViewerPose } = XRFrame.prototype;
  let seen: XRFrame | null = null;
  XRFrame.prototype.getViewerPose = function (space) {
    if (state.on && seen !== this) { state.frames++; for (const end = performance.now() + slow; performance.now() < end;); }
    seen = this;
    return getViewerPose.call(this, space);
  };
}, ms);

/** The player looks 34° to the side meanwhile, then the world runs smoothly: by how much what is straight ahead has moved, radians, and whether it can move no more. */
export const looksAround = (page: Page): Promise<{ moved: number; settled: boolean }> => page.evaluate(async () => {
  const t = window.__tab2vr as unknown as { rig: { centerYaw: number } | null; directVr: { rig: { yaw: number } } | null; frameStats: { frames: number }; firstPose: object | null };
  const front = () => t.directVr ? t.directVr.rig.yaw : t.rig!.centerYaw, from = front();
  const pass = async (n: number) => { for (const end = t.frameStats.frames + n; t.frameStats.frames < end;) await new Promise((r) => setTimeout(r, 5)); };
  for (let i = 1; i <= 6; i++) { const a = i * 0.05; window.__xrDevice.quaternion.set(0, Math.sin(a), 0, Math.cos(a)); await pass(1); }
  const slow = (window as unknown as { __slowStart: { on: boolean; frames: number } }).__slowStart;
  if (slow.frames < 6) throw new Error(`only ${slow.frames} frames were slow: this shows nothing`);
  slow.on = false;
  await pass(60);
  return { moved: Math.abs(front() - from), settled: !t.firstPose };
});

/** After `slowStart`: the headset only guesses at first, and says so: it takes the head to look 30° to the side. What is straight ahead then, and once it knows better, radians. */
export const guessesAtFirst = (page: Page) => page.addInitScript(() => {
  const { getViewerPose } = XRFrame.prototype, state = Object.assign(window, { __guess: { on: true } }).__guess;
  XRFrame.prototype.getViewerPose = function (space) {
    const pose = getViewerPose.call(this, space);
    if (state.on && pose) Object.defineProperty(pose, 'emulatedPosition', { value: true });
    return pose;
  };
  addEventListener('DOMContentLoaded', () => window.__xrDevice.quaternion.set(0, Math.sin(Math.PI / 12), 0, Math.cos(Math.PI / 12)));
});
export const knowsBetter = (page: Page): Promise<{ guessed: number; known: number }> => page.evaluate(async () => {
  const t = window.__tab2vr as unknown as { rig: { centerYaw: number } | null; directVr: { rig: { yaw: number } } | null; frameStats: { frames: number } };
  const front = () => t.directVr ? t.directVr.rig.yaw : t.rig!.centerYaw, w = window as unknown as { __guess: { on: boolean }; __slowStart: { on: boolean; frames: number } };
  const pass = async (n: number) => { for (const end = t.frameStats.frames + n; t.frameStats.frames < end;) await new Promise((r) => setTimeout(r, 5)); };
  await pass(4);
  const guessed = Math.abs(front());
  w.__guess.on = false; window.__xrDevice.quaternion.set(0, 0, 0, 1);
  await pass(4);
  if (w.__slowStart.frames < 6) throw new Error(`only ${w.__slowStart.frames} frames were slow: this shows nothing`);
  w.__slowStart.on = false;
  await pass(20);
  return { guessed, known: Math.abs(front()) };
});

export interface Blob { count: number; x: number; y: number }

/** The pictures of the controllers have letters and icons in all colours. They are tested in buttons.spec.ts, everywhere else they are in the way. */
export async function putCardsAway(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const t = window.__tab2vr as unknown as { help: { draw(): void; drawDirect(): null } | null; presenting: boolean; frameStats: { frames: number } };
    if (!t.help || !t.presenting || Object.hasOwn(t.help, 'draw')) return;
    t.help.draw = () => {};
    t.help.drawDirect = () => null;
    for (const end = t.frameStats.frames + 2, last = performance.now() + 2000; t.presenting && t.frameStats.frames < end && performance.now() < last;) await new Promise((r) => setTimeout(r, 10));
  });
}

/** Where a colour is in each half of the screen: x and y are the average position within the half, 0…1; y grows downwards. */
export async function eyes(page: Page, color: 'red' | 'yellow' | 'magenta' | 'cyan' | 'white', cards = false, from = 80): Promise<{ left: Blob; right: Blob }> {
  if (!cards) await putCardsAway(page);
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async ([data, name, from]) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, c.width, c.height);
    const half = c.width / 2;
    const out = [{ count: 0, x: 0, y: 0 }, { count: 0, x: 0, y: 0 }];
    for (let y = from; y < c.height; y++) { // below the panel
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        const [r, g, b] = [px[i]! > 110, px[i + 1]! > 110, px[i + 2]! > 110];
        const low = (v: number) => v < 60;
        const hit = name === 'red' ? r && low(px[i + 1]!) && low(px[i + 2]!)
          : name === 'yellow' ? r && g && low(px[i + 2]!)
          : name === 'cyan' ? px[i + 1]! > 180 && px[i + 2]! > 180 && low(px[i]!) // not the panel's blue
          : name === 'white' ? Math.min(px[i]!, px[i + 1]!, px[i + 2]!) > 245
          : r && b && low(px[i + 1]!);
        if (!hit) continue;
        const o = out[x < half ? 0 : 1]!;
        o.count++;
        o.x += (x % half) / half;
        o.y += y / c.height;
      }
    }
    for (const o of out) if (o.count) { o.x /= o.count; o.y /= o.count; }
    return { left: out[0]!, right: out[1]! };
  }, [png, color, from] as const);
}

/** The colors at these places of the picture, 0…1 from its upper left corner. */
export async function colorsAt(page: Page, places: ReadonlyArray<{ x: number; y: number }>): Promise<number[][]> {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async ([data, places]) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return places.map(({ x, y }) => [...ctx.getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data]);
  }, [png, places] as const);
}

/** At least so long, and at least so many frames of the headset: on a busy machine a frame may take longer than a press. */
export async function pass(page: Page, ms: number, count: number): Promise<void> {
  const session = () => page.evaluate(() => { const t = window.__tab2vr; return { on: t.presenting, frames: t.frameStats.frames }; });
  const from = await session();
  await page.waitForTimeout(ms);
  for (const end = Date.now() + 5000; from.on && Date.now() < end;) {
    const now = await session();
    if (!now.on || now.frames < from.frames || now.frames >= from.frames + count) return; // or the press has ended VR
    await page.waitForTimeout(20);
  }
}

type Hand = 'left' | 'right';
export const button = (page: Page, id: string, value: number, hand: Hand = 'right') =>
  page.evaluate(([h, i, v]) => window.__xrDevice.controllers[h]!.updateButtonValue(i, v), [hand, id, value] as const);

/** A short press of Y. The page lets go of it by itself: on a busy machine a word from here takes half a second, and that is no short press any more. */
export const tapY = (page: Page): Promise<void> => page.evaluate(async () => {
  const c = window.__xrDevice.controllers.left!, t = window.__tab2vr, from = t.frameStats.frames, start = performance.now(), took = () => performance.now() - start;
  c.updateButtonValue('y-button', 1);
  while (took() < 100 || (t.presenting && t.frameStats.frames >= from && t.frameStats.frames < from + 2 && took() < 5000)) await new Promise((done) => setTimeout(done, 5));
  c.updateButtonValue('y-button', 0);
});

/** Aims a controller at a point of the page, as it is shown on the screen in VR. The head must look straight ahead; it may stand anywhere. */
export async function aim(page: Page, x: number, y: number, hand: Hand = 'right'): Promise<void> {
  await page.evaluate(([h, px, py]) => {
    const c = window.__xrDevice.controllers[h]!;
    const head = window.__xrDevice.position;
    const side = h === 'left' ? -0.2 : 0.2;
    // three.js reports the head where the left eye is, and the screen hangs in front of that point.
    const { ui: { screen } } = window.__tab2vr as unknown as { ui: { screen: { pos: { x: number }; point(x: number, y: number): [number, number, number] } } };
    const p = screen.point(px / innerWidth, py / innerHeight);
    const d = [p[0] + screen.pos.x - head.x - side, p[1] + 0.3, p[2]] as const;
    c.position.set(head.x + side, head.y - 0.3, head.z);
    const yaw = Math.atan2(-d[0], -d[2]), pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
    const [sy, cy, sp, cp] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(pitch / 2), Math.cos(pitch / 2)];
    c.quaternion.set(cy * sp, sy * cp, -sy * sp, cy * cp);
  }, [hand, x, y] as const);
  await pass(page, 400, 12); // the ray is smoothed
}

export async function aimAt(page: Page, target: Locator, hand: Hand = 'right'): Promise<void> {
  await target.evaluate((e) => { if (e.closest('.rows')) e.scrollIntoView({ block: 'nearest' }); }); // our settings are a long list
  const b = (await target.boundingBox())!;
  await aim(page, b.x + b.width / 2, b.y + b.height / 2, hand);
}

export async function pull(page: Page, hand: Hand = 'right'): Promise<void> {
  await button(page, 'trigger', 1, hand);
  await pass(page, 100, 2);
  await button(page, 'trigger', 0, hand);
  await pass(page, 100, 2);
}

/** Before the page opens: who has asked for each shader. */
export const noteShaders = (page: Page) => page.addInitScript(() => {
  Error.stackTraceLimit = 80;
  const made: string[] = Object.assign(window, { __made: [] as string[] }).__made, note = () => { made.push(new Error().stack ?? ''); };
  const { linkProgram } = WebGL2RenderingContext.prototype;
  WebGL2RenderingContext.prototype.linkProgram = function (p) { note(); linkProgram.call(this, p); };
  if (!('GPUDevice' in window)) return;
  const { createRenderPipeline } = GPUDevice.prototype;
  GPUDevice.prototype.createRenderPipeline = function (d) { note(); return createRenderPipeline.call(this, d); };
});

/** The screen with the menu is shown, and its shader has been made in the first frame in VR. After `noteShaders`. */
export async function expectReadyMenu(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => !!(window.__tab2vr as unknown as { ui: { visible: unknown } }).ui.visible), 'the screen is there').toBe(true);
  await page.waitForTimeout(300);
  const made = (await page.evaluate(() => (window as unknown as { __made: string[] }).__made)).filter((s) => /VrScreen|OverPictures/.test(s));
  expect(made.filter((s) => /\.prepare/.test(s)).length, 'made in the first frame').toBeGreaterThan(0);
  expect(made.filter((s) => !/\.prepare/.test(s))).toEqual([]);
}

/** A screen with 72 frames in a second, by the clock of its frames: however slow the computer of the test is. */
export async function screenWith72(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let id = 0, time = 1000;
    performance.now = () => time;
    const asked = new Map<number, FrameRequestCallback>();
    window.requestAnimationFrame = (cb) => { asked.set(++id, cb); return id; };
    window.cancelAnimationFrame = (n) => { asked.delete(n); };
    const beat = () => { time += 1000 / 72; const all = [...asked.values()]; asked.clear(); for (const cb of all) cb(time); setTimeout(beat, 10); };
    setTimeout(beat, 10);
  });
}

/** Lenses that are not even, as those of a headset are. */
export const headsetLenses = (page: Page) => page.evaluate(() => {
  const own = Object.getOwnPropertyDescriptor(XRView.prototype, 'projectionMatrix')!;
  Object.defineProperty(XRView.prototype, 'projectionMatrix', { configurable: true, get(this: XRView) {
    const m = new Float32Array(own.get!.call(this) as Float32Array);
    m[8] = this.eye === 'left' ? -0.2424 : 0.2424;
    m[9] = -0.193;
    return m;
  } });
});

/** The player has come to his place in the world. That takes some looks at how high the things there lie, and a world that comes later moves away from under his hand. */
export async function settled(page: Page): Promise<void> {
  await zeroSettled(page);
  const place = () => page.evaluate(() => (window.__tab2vr as unknown as { rig: { world: { elements: number[] } } }).rig.world.elements.map((v) => v.toFixed(2)).join());
  let was = '', since = Date.now();
  await expect.poll(async () => { const now = await place(); if (now !== was) { was = now; since = Date.now(); } return Date.now() - since; }, { message: 'the player stays where he is', timeout: 20_000 }).toBeGreaterThan(2500);
}

/** The right hand points straight at a place of the page's world. */
export async function pointAt(page: Page, place: readonly [number, number, number]): Promise<void> {
  await page.evaluate((to) => {
    type V = { x: number; y: number; z: number; clone(): V; set(...a: number[]): V; applyMatrix4(m: object): V; multiplyScalar(k: number): V };
    const { rig, active } = window.__tab2vr as unknown as { rig: { world: { clone(): { invert(): object } }; meter: number }; active: { camera: { position: V } } };
    const { position: head, controllers } = window.__xrDevice, hand = controllers.right!, at = active.camera.position.clone().set(...to).applyMatrix4(rig.world.clone().invert()).multiplyScalar(1 / rig.meter);
    hand.position.set(head.x + 0.2, head.y - 0.3, head.z);
    const d = [at.x - hand.position.x, at.y + 0.3, at.z - hand.position.z] as const, yaw = Math.atan2(-d[0], -d[2]), pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
    const [sy, cy, sp, cp] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(pitch / 2), Math.cos(pitch / 2)];
    hand.quaternion.set(cy * sp, sy * cp, -sy * sp, cy * cp);
  }, place);
}
