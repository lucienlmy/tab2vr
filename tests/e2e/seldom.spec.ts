import { expect, test, type Page } from '@playwright/test';
import { enterVr, eyes, frames, xrFrames, screenWith72 } from './helpers';

// Pages that keep to fewer frames than the headset shows, or stop drawing for a while.
interface Box { position: { x: number } }
const both = async (page: Page, color: 'red' | 'yellow') => { const e = await eyes(page, color); return Math.min(e.left.count, e.right.count); };

for (const three of ['three', 'three-r150']) for (const mode of ['composer', 'hdr', 'water']) {
  test(`${three}, ${mode}: a page that draws seldom is whole in both eyes all the time`, async ({ page }, info) => {
    await page.addInitScript({ path: 'dist/test/emulator.js' });
    await page.addInitScript({ path: 'dist/tab2vr.user.js' });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (/GL_INVALID|WebGL: /.test(m.text())) errors.push(m.text()); });
    await page.goto(`/?three=${three}&mode=${mode}&every=250`);
    await page.evaluate(() => { (window.__tab2vr as { profile: unknown }).profile = { id: 'test', match: [], eyeFrames: true, eyeDelay: 0.01, pixelRatio: 1 }; });
    await expect.poll(() => frames(page)).toBeGreaterThan(3);
    await enterVr(page);
    await page.waitForTimeout(900);
    await info.attach('vr', { body: await page.screenshot(), contentType: 'image/png' });
    for (let i = 0; i < 6; i++) {
      const red = await eyes(page, 'red');
      expect(Math.min(red.left.count, red.right.count), 'no eye is black').toBeGreaterThan(100);
      expect(Math.abs(red.left.count - red.right.count)).toBeLessThan(red.left.count * 0.1);
      expect(red.left.x - red.right.x, 'stereo').toBeGreaterThan(0.01);
      await page.waitForTimeout(37);
    }
    const [a, xrA] = [await frames(page), await xrFrames(page)];
    await page.waitForTimeout(1000);
    const [b, xrB] = [await frames(page), await xrFrames(page)];
    expect(b - a, 'the page keeps its own pace').toBeLessThanOrEqual(5);
    expect(xrB - xrA, 'the headset gets more').toBeGreaterThan(b - a);

    // It stops for good: the head still looks around.
    await page.evaluate(() => { (window.__fixture as unknown as { loading: boolean }).loading = true; });
    await page.evaluate(() => window.__xrDevice.quaternion.set(0, 1, 0, 0));
    await expect.poll(() => both(page, 'yellow'), 'behind the player').toBeGreaterThan(100);
    await page.evaluate(() => { (window.__fixture as unknown as { loading: boolean }).loading = false; window.__tab2vr.exit(); });
    await page.waitForTimeout(500);
    expect(await both(page, 'red'), 'the page is back').toBeGreaterThan(50);
    expect(errors).toEqual([]);
  });
}

for (const three of ['three', 'three-r150']) test(`${three}: a page that draws seldom and copies the depth of its world past three.js: each eye has its own`, async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (/GL_INVALID|WebGL: /.test(m.text())) errors.push(m.text()); });
  await page.goto(`/?three=${three}&mode=composer&depth=kept&every=250`);
  await page.evaluate(() => { (window.__tab2vr as { profile: unknown }).profile = { id: 'test', match: [], eyeFrames: true, eyeDelay: 0.01, pixelRatio: 1 }; });
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  expect((await eyes(page, 'cyan')).left.count, 'on the monitor').toBe(0);
  await enterVr(page);
  await page.waitForTimeout(900);
  const red = await eyes(page, 'red'), wrong = await eyes(page, 'cyan');
  expect(Math.min(red.left.count, red.right.count), 'no eye is black').toBeGreaterThan(100);
  expect(red.left.x - red.right.x, 'stereo').toBeGreaterThan(0.01);
  expect([wrong.left.count, wrong.right.count]).toEqual([0, 0]);
  expect(errors).toEqual([]);
});

test('a page that writes the matrices of its camera itself: the head turns the view', async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=composer&matrices=world');
  await page.evaluate(() => { (window.__tab2vr as { profile: unknown }).profile = { id: 'test', match: [], eyeFrames: true, eyeDelay: 0.01, handCamera: true, pixelRatio: 1 }; });
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  const flat = await eyes(page, 'red');
  await enterVr(page);
  await page.waitForTimeout(300);
  const red = await eyes(page, 'red');
  expect(red.left.x - red.right.x, 'stereo').toBeGreaterThan(0.01);
  await page.evaluate(() => window.__xrDevice.quaternion.set(0, 1, 0, 0));
  await expect.poll(() => both(page, 'yellow'), 'behind the player').toBeGreaterThan(100);
  await page.evaluate(() => { window.__xrDevice.quaternion.set(0, 0, 0, 1); window.__tab2vr.exit(); });
  await page.waitForTimeout(500);
  const back = await eyes(page, 'red');
  expect(Math.abs(back.left.count - flat.left.count), 'the page is as before').toBeLessThan(flat.left.count * 0.05);
});

for (const three of ['three', 'three-r150']) for (const every of [0, 250]) test(`${three}, every ${every} ms: a page that leaves out what is not in its view goes by where the head looks`, async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?three=${three}&mode=composer&cull=own&every=${every}`);
  await page.evaluate(() => { (window.__tab2vr as { profile: unknown }).profile = { id: 'test', match: [], eyeFrames: true, eyeDelay: 0.01, pixelRatio: 1 }; });
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  await enterVr(page);
  await page.waitForTimeout(1200);
  const red = await eyes(page, 'red');
  expect(Math.min(red.left.count, red.right.count), 'the page looks up, the head looks straight ahead').toBeGreaterThan(100);
});

for (const [three, mode] of [['three', 'raf'], ['three-r150', 'raf'], ['three-r128', 'raf'], ['three', 'composer'], ['three-r150', 'composer']] as const) test(`${three}, ${mode}: a frame that the page leaves out is drawn where the world would be by then`, async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?three=${three}&mode=${mode}&leaves=6&matrices=ahead`);
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  await enterVr(page);
  const drive = () => page.evaluate(() => new Promise<{ stood: number; repeated: number; movedOn: number }>((ok) => {
    const T = window.__tab2vr as unknown as { stats: { repeated: number; movedOn: number }; rig: { stood: { x: number } }; active: { renderer: { xr: { getSession(): XRSession } } } };
    const session = T.active.renderer.xr.getSession(), { repeated, movedOn } = T.stats;
    let n = 0, last = NaN, stood = 0;
    const look = () => {
      const { x } = T.rig.stood;
      if (x === last) stood++;
      last = x;
      if (++n < 90) session.requestAnimationFrame(look);
      else ok({ stood, repeated: T.stats.repeated - repeated, movedOn: T.stats.movedOn - movedOn });
    };
    session.requestAnimationFrame(look);
  }));
  await expect.poll(() => xrFrames(page)).toBeGreaterThan(40);
  const r = await drive();
  if (mode === 'raf') expect(r.repeated, 'the page leaves frames out').toBeGreaterThan(10); // with buffers the last picture is made again
  expect(r.movedOn, 'most of them are moved on').toBeGreaterThan(7);
  expect(r.stood, 'the world goes on in those').toBeLessThanOrEqual(Math.max(0, (mode === 'raf' ? r.repeated : 15) - r.movedOn) + 1);

  await page.evaluate(() => { (window.__fixture as unknown as { loading: boolean }).loading = true; });
  await page.waitForTimeout(300);
  const paused = await drive();
  expect(paused.movedOn, 'in a pause it stands still').toBe(0);
  expect(paused.stood).toBeGreaterThan(80);
});

for (const [three, mode] of [['three', 'raf'], ['three-r150', 'raf'], ['three-r128', 'raf'], ['three', 'composer'], ['three-r150', 'composer']] as const) for (const steps of [100, 0]) test(`${three}, ${mode}: a page that moves its world ${steps ? 'in steps of a hundredth of a second goes evenly' : 'with the clock is left alone'}`, async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?three=${three}&mode=${mode}&matrices=ahead&steps=${steps}`);
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  await enterVr(page);
  await expect.poll(() => xrFrames(page), { timeout: 20_000 }).toBeGreaterThan(120); // a busy computer draws 60 to 110 in the usual five seconds
  const r = await page.evaluate(() => new Promise<{ off: number; evened: number; page: number }>((ok) => {
    const T = window.__tab2vr as unknown as { stats: { evened: number }; rig: { stood: { x: number } }; active: { camera: { position: { x: number } }; renderer: { xr: { getSession(): XRSession } } } };
    const session = T.active.renderer.xr.getSession(), { evened } = T.stats, at: [number, number, number][] = [];
    const look = (time: number) => {
      at.push([time, T.rig.stood.x, T.active.camera.position.x]);
      if (at.length < 90) { session.requestAnimationFrame(look); return; }
      // How far from an even way, in steps of the page: 0.05 m/s in hundredths of a second.
      const off = (k: 1 | 2) => { const from = at.map((a) => a[k] - a[0] * 0.00005); return (Math.max(...from) - Math.min(...from)) / 0.0005; };
      ok({ off: off(1), evened: T.stats.evened - evened, page: off(2) });
    };
    session.requestAnimationFrame(look);
  }));
  if (!steps) { expect(r.evened).toBe(0); return; }
  expect(r.page, 'the page itself goes in steps').toBeGreaterThan(0.7);
  expect(r.evened).toBeGreaterThan(80);
  expect(r.off, 'in the headset it is even').toBeLessThan(0.35);
});

for (const [three, mode] of [['three', 'raf'], ['three-r150', 'raf'], ['three-r128', 'raf'], ['three', 'composer']] as const) for (const limit of [60, 0]) test(`${three}, ${mode}: ${limit ? 'a page that keeps to 60 pictures a second shows 60, and not every other frame' : 'a page without a limit gets every frame'} of a headset with 72`, async ({ page }) => {
  test.setTimeout(150_000);
  await screenWith72(page);
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?three=${three}&mode=${mode}&matrices=ahead&every=${limit ? 1000 / limit : 0}`);
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  await enterVr(page);
  await expect.poll(() => xrFrames(page), { timeout: 90_000 }).toBeGreaterThan(420);
  const r = await page.evaluate(() => new Promise<{ pictures: number; off: number; gone: number }>((ok) => {
    const T = window.__tab2vr as unknown as { rig: { stood: { x: number } }; active: { renderer: { xr: { getSession(): XRSession } } } };
    const F = window.__fixture as unknown as { frames: number }, session = T.active.renderer.xr.getSession(), at: [number, number][] = [], { frames } = F;
    const look = (time: number) => {
      at.push([time, T.rig.stood.x]);
      if (at.length <= 144) { session.requestAnimationFrame(look); return; }
      const from = at.map((a) => a[1] - a[0] * 0.00005); // 0.05 m/s, in frames of the headset
      ok({ pictures: F.frames - frames, off: (Math.max(...from) - Math.min(...from)) / (0.00005 * (1000 / 72)), gone: (at[144]![1] - at[0]![1]) / 0.05 });
    };
    session.requestAnimationFrame(look);
  }));
  expect(r.pictures, 'new pictures in two seconds').toBeGreaterThan(limit ? 115 : 140);
  expect(r.pictures).toBeLessThan(limit ? 123 : 147);
  expect(r.gone, 'the game goes no faster').toBeCloseTo(2, 1);
  expect(r.off, 'the world goes evenly').toBeLessThan(0.35);
});

for (const [three, mode] of [['three', 'raf'], ['three-r150', 'raf'], ['three-r150', 'composer'], ['three', 'hdr&own=plane']] as const) for (const steps of [120, 0]) test(`${three}, ${mode}: a page with 60 pictures a second ${steps ? 'that moves its world in shorter steps gets even ones' : 'that goes with the clock keeps the frames of the headset'}`, async ({ page }) => {
  test.setTimeout(150_000);
  await screenWith72(page);
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?three=${three}&mode=${mode}&matrices=ahead&due=${1000 / 60}&steps=${steps}`);
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  await enterVr(page);
  await expect.poll(() => xrFrames(page), { timeout: 90_000 }).toBeGreaterThan(420);
  const r = await page.evaluate(() => new Promise<{ pictures: number; off: number; gone: number; own: boolean }>((ok) => {
    const T = window.__tab2vr as unknown as { ownLimit: { active: boolean }; rig: { stood: { x: number } }; active: { renderer: { xr: { getSession(): XRSession } } } };
    const F = window.__fixture as unknown as { frames: number }, session = T.active.renderer.xr.getSession(), at: [number, number][] = [], { frames } = F;
    const look = (time: number) => {
      at.push([time, T.rig.stood.x]);
      if (at.length <= 144) { session.requestAnimationFrame(look); return; }
      const jump = at.slice(1).map((a, i) => Math.abs((a[1] - at[i]![1]) / 0.00005 - (a[0] - at[i]![0]))).sort((a, b) => a - b); // ms of the way
      ok({ own: T.ownLimit.active, pictures: F.frames - frames, off: jump[Math.floor(jump.length * 0.95)]!, gone: (at[144]![1] - at[0]![1]) / 0.05 });
    };
    session.requestAnimationFrame(look);
  }));
  expect(r.own).toBe(!!steps);
  expect(r.pictures, 'new pictures in two seconds').toBeGreaterThan(115);
  expect(r.pictures).toBeLessThan(123);
  expect(r.gone, 'the game goes no faster').toBeCloseTo(2, 1);
  expect(r.off, 'the world goes evenly, ms').toBeLessThan(2.5);
});

for (const three of ['three', 'three-r150']) for (const way of ['leaves=6', 'steps=100']) test(`${three}, ${way}: a plane in a scene of its own stays where the player sees it`, async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?three=${three}&mode=hdr&own=plane&matrices=ahead&pace=5&${way}`);
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  await enterVr(page);
  await expect.poll(() => xrFrames(page), { timeout: 20_000 }).toBeGreaterThan(120);
  const r = await page.evaluate(() => new Promise<{ off: number; moved: number; drawn: number }>((ok) => {
    const T = window.__tab2vr as unknown as { stats: { evened: number; movedOn: number }; active: { renderer: { xr: { getSession(): XRSession } } } };
    const { __gaps: gaps } = window as unknown as { __gaps: number[] }, session = T.active.renderer.xr.getSession(), was = { ...T.stats };
    let n = 0;
    gaps.length = 0;
    const look = () => {
      if (++n < 90) { session.requestAnimationFrame(look); return; }
      const left = gaps.filter((_, i) => i % 2 === 0), right = gaps.filter((_, i) => i % 2 === 1), wide = (l: number[]) => (l.length ? Math.max(...l) - Math.min(...l) : 0);
      ok({ drawn: gaps.length, off: Math.max(wide(left), wide(right)), moved: T.stats.evened + T.stats.movedOn - was.evened - was.movedOn });
    };
    session.requestAnimationFrame(look);
  }));
  expect(r.moved, 'the world is moved on').toBeGreaterThan(7);
  expect(r.drawn, 'the plane is drawn for both eyes, in all frames').toBeGreaterThan(170);
  expect(r.off, 'the plane goes with the camera').toBeLessThan(0.005); // one frame is 7 cm
});
