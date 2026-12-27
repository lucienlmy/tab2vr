import { expect, test, type Page } from '@playwright/test';
import { enterVr, expectReadyMenu, frames, noteShaders } from './helpers';

// A shader that is asked for in the middle of the game stops everything until the driver has made it.
for (const three of ['three', 'three-r150']) for (const mode of ['composer', 'hdr']) {
  test(`${three}, ${mode}: looking for a lens in the page's picture needs no shaders of its own`, async ({ page }) => {
    await page.addInitScript(() => {
      Error.stackTraceLimit = 80;
      const made: string[] = Object.assign(window, { __made: [] as string[] }).__made, { linkProgram } = WebGL2RenderingContext.prototype;
      WebGL2RenderingContext.prototype.linkProgram = function (p) { made.push(new Error().stack ?? ''); linkProgram.call(this, p); };
    });
    await page.addInitScript({ path: 'dist/test/emulator.js' });
    await page.addInitScript({ path: 'dist/tab2vr.user.js' });
    await page.goto(`/?three=${three}&mode=${mode}`);
    await expect.poll(() => frames(page)).toBeGreaterThan(5);
    await enterVr(page);
    const checked = () => page.evaluate(() => !!(window.__tab2vr as unknown as { eyeFrames?: { bend?: { target: unknown } } }).eyeFrames?.bend?.target);
    await expect.poll(checked, 'the check has been made').toBe(true);
    await page.waitForTimeout(300);
    const made = await page.evaluate(() => (window as unknown as { __made: string[] }).__made);
    expect(made.length, 'the page has some').toBeGreaterThan(0);
    expect(made.filter((s) => /LensCheck/.test(s))).toEqual([]);
  });
}

// The page's own first frame comes later than the headset's: its world is not drawn without its picture before the shaders for that are there.
for (const mode of ['composer', 'hdr']) test(`${mode}: the first frames in VR wait for no shader`, async ({ page }) => {
  await page.addInitScript(() => {
    Error.stackTraceLimit = 80;
    const waited: string[] = Object.assign(window, { __waited: [] as string[] }).__waited, { getProgramInfoLog } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.getProgramInfoLog = function (p) {
      const stack = new Error().stack ?? '';
      if (/drawXr/.test(stack) && this.getExtension('KHR_parallel_shader_compile') && !this.getProgramParameter(p, 0x91b1)) waited.push(stack);
      return getProgramInfoLog.call(this, p);
    };
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?mode=${mode}&every=400`);
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  await enterVr(page);
  await expect.poll(() => page.evaluate(() => (window.__tab2vr as unknown as { mainDrawn: boolean }).mainDrawn), 'there is a picture').toBe(true);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (window as unknown as { __waited: string[] }).__waited)).toEqual([]);
});

for (const three of ['three', 'three-r150']) test(`${three}: the first menu in VR needs no new shader`, async ({ page }) => {
  await noteShaders(page);
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?three=${three}`);
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  await expectReadyMenu(page);
});

/** The headset's picture in a buffer of its own, as with a real one: the emulator of the tests draws on the canvas. */
const headsetBuffer = (page: Page, samples = 0) => page.addInitScript((samples) => {
  const win = window as unknown as { XRWebGLLayer: typeof XRWebGLLayer }, make = win.XRWebGLLayer, { prototype } = make, made = new WeakMap<object, WebGLFramebuffer>(), contexts = new WeakMap<object, WebGL2RenderingContext>();
  win.XRWebGLLayer = new Proxy(make, { construct: (c, args, as) => { const layer = Reflect.construct(c, args, as) as object; contexts.set(layer, args[1] as WebGL2RenderingContext); return layer; } });
  Object.defineProperty(prototype, 'framebuffer', { configurable: true, get(this: XRWebGLLayer) {
    const gl = contexts.get(this);
    if (!gl) return null;
    if (!made.has(this)) {
      const held = gl.getParameter(gl.FRAMEBUFFER_BINDING), store = gl.getParameter(gl.RENDERBUFFER_BINDING), frame = gl.createFramebuffer()!, w = this.framebufferWidth, h = this.framebufferHeight;
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      for (const [format, at] of [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL_ATTACHMENT]] as const) {
        const pixels = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, pixels); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, pixels);
      }
      gl.bindRenderbuffer(gl.RENDERBUFFER, store); gl.bindFramebuffer(gl.FRAMEBUFFER, held);
      made.set(this, frame);
    }
    return made.get(this)!;
  } });
}, samples);

// A game keeps the last seconds for a replay: it copies its canvas into a small buffer after each of its frames. In a headset the canvas stays
// empty, the picture is in the headset's own buffer; the emulator of the tests draws on the canvas, so one is made for it here.
for (const mode of ['composer', 'raf']) for (const samples of [0, 4]) test(`${mode}: a page that copies its screen gets its picture in VR, too, from a headset's buffer with ${samples || 'no'} samples for each pixel`, async ({ page }) => {
  await page.addInitScript(() => { // a canvas with several samples for each pixel can't be copied smaller in one step: such games ask for one without
    const { getContext } = HTMLCanvasElement.prototype as unknown as { getContext: (...args: unknown[]) => unknown };
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, set?: object) { return getContext.call(this, kind, kind === 'webgl2' ? { ...set, antialias: false } : set); } as never;
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await headsetBuffer(page, samples);
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?mode=${mode}`);
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  /** How much of the small picture is red, how far across the middle of that is, and how many of its lines and columns it takes. */
  const taken = () => page.evaluate(() => new Promise<{ red: number; x: number; shape: number }>((done) => {
    let n = 0;
    const take = () => {
      if (++n < 5) return void requestAnimationFrame(take);
      const gl = document.querySelector('canvas')!.getContext('webgl2')!, W = 160, H = 90, store = gl.createRenderbuffer(), small = gl.createFramebuffer(), scissor = gl.isEnabled(gl.SCISSOR_TEST);
      const held = gl.getParameter(gl.RENDERBUFFER_BINDING), { width: w, height: h } = gl.canvas, px = new Uint8Array(W * H * 4), cw = Math.min(w, (h * 16) / 9), ch = (cw * 9) / 16, [x, y] = [(w - cw) / 2, (h - ch) / 2].map(Math.round) as [number, number];
      gl.disable(gl.SCISSOR_TEST);
      gl.bindRenderbuffer(gl.RENDERBUFFER, store); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, W, H); gl.bindRenderbuffer(gl.RENDERBUFFER, held);
      gl.bindFramebuffer(gl.FRAMEBUFFER, small); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, store);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.blitFramebuffer(x, y, x + Math.round(cw), y + Math.round(ch), 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, small); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); // the screen, as a page knows it
      if (scissor) gl.enable(gl.SCISSOR_TEST);
      const xs: number[] = [], ys: number[] = [];
      for (let i = 0; i < W * H; i++) if (px[i * 4]! > 110 && px[i * 4 + 1]! < 60 && px[i * 4 + 2]! < 60) { xs.push(i % W); ys.push((i / W) | 0); }
      const wide = (a: number[]) => Math.max(...a) - Math.min(...a) + 1;
      done({ red: xs.length, x: xs.reduce((a, b) => a + b, 0) / xs.length / W, shape: wide(xs) / wide(ys) });
    };
    requestAnimationFrame(take);
  }));
  await expect.poll(async () => (await taken()).red, { timeout: 20000 }).toBeGreaterThan(20); // the first frames may come before its shaders
  const flat = await taken();
  await enterVr(page);
  const vr = await taken();
  expect(vr.red, 'not a black picture').toBeGreaterThan(20);
  expect(Math.abs(vr.x - flat.x), 'one eye, with the same thing in the middle').toBeLessThan(0.12);
  expect(Math.abs(vr.shape / flat.shape - 1), 'neither stretched nor squeezed').toBeLessThan(0.25);
  const before = await page.evaluate(() => window.__tab2vr.frameStats.frames);
  await expect.poll(() => page.evaluate(() => window.__tab2vr.frameStats.frames)).toBeGreaterThan(before + 5);
});

// A game's own camera: it draws its canvas on a small one and saves it, both within its frame.
test('a photo that a page takes of its screen has its picture in VR, the right way up', async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await headsetBuffer(page);
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf&cap');
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  /** Where the red box and the blue one on it are in what was drawn and in what was saved: 0..1 across, and from the top. */
  const photo = () => page.evaluate(() => new Promise<Array<{ red: number; blue: number; x: number; redY: number; blueY: number }>>((done) => {
    const look = (from: CanvasImageSource) => {
      const W = 320, H = 180, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), to = c.getContext('2d')!, w = (from as HTMLCanvasElement).width, h = (from as HTMLCanvasElement).height, cw = Math.min(w, (h * 16) / 9), ch = (cw * 9) / 16;
      to.drawImage(from, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, W, H);
      const { data } = to.getImageData(0, 0, W, H);
      let red = 0, blue = 0, x = 0, redY = 0, blueY = 0;
      for (let i = 0; i < W * H; i++) {
        const [r, g, b] = data.subarray(i * 4, i * 4 + 3) as unknown as [number, number, number], y = (i / W) | 0;
        if (r > 110 && g < 60 && b < 60) { red++; x += i % W; redY += y; }
        if (b > 110 && r < 60 && g < 60) { blue++; blueY += y; }
      }
      return { red, blue, x: x / red / W, redY: redY / red / H, blueY: blueY / blue / H };
    };
    let n = 0;
    const take = () => {
      if (++n < 5) return void requestAnimationFrame(take);
      const canvas = document.querySelector('canvas')!, drawn = look(canvas), saved = new Image();
      saved.onload = () => done([drawn, look(saved)]);
      saved.src = canvas.toDataURL();
    };
    requestAnimationFrame(take);
  }));
  await expect.poll(async () => (await photo())[0]!.red, { timeout: 20000 }).toBeGreaterThan(80);
  const [flat] = await photo();
  await enterVr(page);
  expect(flat!.redY - flat!.blueY, 'the page alone').toBeGreaterThan(0.1);
  for (const vr of await photo()) {
    expect(vr.red, 'not a black picture').toBeGreaterThan(80);
    expect(Math.abs(vr.x - flat!.x)).toBeLessThan(0.12);
    expect(vr.blue, 'the box on it').toBeGreaterThan(40);
    expect(vr.redY - vr.blueY, 'the right way up').toBeGreaterThan(0.1);
  }
});

// The portraits on the buttons of a game: each is drawn in a corner of its canvas, and copied before the world is drawn.
for (const three of ['three', 'three-r150', 'three-r128']) test(`${three}: a small picture that a page draws on its canvas and copies is the same in VR`, async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await headsetBuffer(page);
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(`/?three=${three}&mode=raf&face`);
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  const look = () => page.evaluate(() => new Promise<{ red: number; blue: number; x: number; y: number; up: number }>((done) => { const face = (window as unknown as { __face: { copy: CanvasRenderingContext2D; drawn?: () => void } }).__face; face.drawn = () => {
    const { data } = face.copy.getImageData(0, 0, 200, 200);
    let red = 0, blue = 0, x = 0, y = 0, blueY = 0;
    for (let i = 0; i < 40000; i++) {
      const [r, g, b] = data.subarray(i * 4, i * 4 + 3) as unknown as [number, number, number];
      if (r > 200 && g < 40 && b < 40) { red++; x += i % 200; y += (i / 200) | 0; }
      if (b > 200 && r < 40 && g < 40) { blue++; blueY += (i / 200) | 0; }
    }
    done({ red, blue, x: x / red, y: y / red, up: y / red - blueY / blue });
  }; }));
  await expect.poll(async () => (await look()).red, { timeout: 20000 }).toBeGreaterThan(1000);
  const flat = await look();
  await enterVr(page);
  const vr = await look();
  expect(Math.abs(vr.red / flat.red - 1), `as much red: ${JSON.stringify([flat, vr])}`).toBeLessThan(0.05);
  expect(Math.abs(vr.blue / flat.blue - 1), 'as much blue').toBeLessThan(0.1);
  for (const k of ['x', 'y', 'up'] as const) expect(Math.abs(vr[k] - flat[k]), 'in the same place: ' + k).toBeLessThan(2);
  const world = await page.evaluate(() => window.__tab2vr.log.lines.filter((l) => /small picture/.test(l)));
  expect(world).toEqual([]);
});

// A card with the result: a button makes the canvas as large as the card, draws the world once more, and copies it. No frame of the page is running then.
test('a card that a page draws between two of its frames has its picture in VR, in the size of the card', async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await headsetBuffer(page);
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf&cap');
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  const card = () => page.evaluate(() => new Promise<{ red: number; blue: number; x: number; up: number; shape: number; size: number[]; after: number[] }>((done) => setTimeout(() => {
    const { renderer, camera, selector: { main: scene } } = (window.__tab2vr as unknown as { views: Array<{ renderer: import('three').WebGLRenderer; camera: import('three').PerspectiveCamera; selector: { main: import('three').Scene } }> }).views[0]!;
    const canvas = renderer.domElement, W = 400, H = 200, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), to = c.getContext('2d')!, { aspect } = camera, ratio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    to.drawImage(canvas, 0, 0);
    const size = [canvas.width, canvas.height];
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    const { data } = to.getImageData(0, 0, W, H), xs: number[] = [], ys: number[] = [];
    let blue = 0, blueY = 0;
    for (let i = 0; i < W * H; i++) {
      const [r, g, b] = data.subarray(i * 4, i * 4 + 3) as unknown as [number, number, number], y = (i / W) | 0;
      if (r > 110 && g < 60 && b < 60) { xs.push(i % W); ys.push(y); }
      if (b > 110 && r < 60 && g < 60) { blue++; blueY += y; }
    }
    const mean = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length, wide = (a: number[]) => Math.max(...a) - Math.min(...a) + 1;
    requestAnimationFrame(() => requestAnimationFrame(() => done({ red: xs.length, blue, x: mean(xs) / W, up: (mean(ys) - blueY / blue) / H, shape: wide(xs) / wide(ys), size, after: [canvas.width, canvas.height] })));
  }, 5)));
  await expect.poll(async () => (await card()).red, { timeout: 20000 }).toBeGreaterThan(80);
  const flat = await card();
  await enterVr(page);
  const own = await page.evaluate(() => { const c = document.querySelector('canvas')!; return [c.width, c.height]; });
  for (let i = 0; i < 2; i++) {
    const vr = await card();
    expect(vr.size).toEqual([400, 200]);
    expect(vr.red, 'not a black picture').toBeGreaterThan(80);
    expect(vr.blue, 'the box on it').toBeGreaterThan(40);
    expect(Math.abs(vr.x - flat.x), 'the same place').toBeLessThan(0.15);
    expect(vr.up, 'the right way up').toBeGreaterThan(0.05);
    expect(Math.abs(vr.shape / flat.shape - 1), 'neither stretched nor squeezed').toBeLessThan(0.25);
    expect(vr.after, 'the canvas is as before').toEqual(own);
  }
});

// A photo mode: the page draws its world into a buffer of its own, between two frames, and reads that. Its camera has the shape of an eye by then.
test('a photo in a buffer of the page\'s own is no picture for the eyes, and is not stretched', async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await headsetBuffer(page);
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=composer&cap&photo');
  await expect.poll(() => frames(page)).toBeGreaterThan(3);
  const photo = () => page.evaluate(() => new Promise<{ red: number; blue: number; shape: number }>((done) => setTimeout(() => {
    const { renderer, camera, selector: { main: scene } } = (window.__tab2vr as unknown as { views: Array<{ renderer: import('three').WebGLRenderer; camera: import('three').PerspectiveCamera; selector: { main: import('three').Scene } }> }).views[0]!;
    const into = (window as unknown as { __photo: import('three').WebGLRenderTarget }).__photo, { domElement: canvas } = renderer, before = renderer.getRenderTarget(), W = 320, H = Math.round((W * canvas.height) / canvas.width), px = new Uint8Array(W * H * 4);
    into.setSize(W, H);
    renderer.setRenderTarget(into);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(into, 0, 0, W, H, px);
    renderer.setRenderTarget(before);
    const xs: number[] = [], ys: number[] = [];
    let blue = 0;
    for (let i = 0; i < W * H; i++) {
      const [r, g, b] = px.subarray(i * 4, i * 4 + 3) as unknown as [number, number, number];
      if (r > 40 && r > 3 * g && r > 3 * b) { xs.push(i % W); ys.push((i / W) | 0); }
      if (b > 40 && b > 3 * r && b > 3 * g) blue++;
    }
    const wide = (a: number[]) => Math.max(...a) - Math.min(...a) + 1;
    done({ red: xs.length, blue, shape: wide(xs) / wide(ys) });
  }, 5)));
  await expect.poll(async () => (await photo()).red, { timeout: 20000 }).toBeGreaterThan(80);
  const flat = await photo();
  await enterVr(page);
  const eye = () => page.evaluate(() => (window.__tab2vr as unknown as { views: Array<{ camera: { aspect: number } }> }).views[0]!.camera.aspect), own = await eye();
  for (let i = 0; i < 2; i++) {
    const vr = await photo();
    expect(vr.red, 'not a black picture').toBeGreaterThan(80);
    expect(vr.blue, 'the box on it').toBeGreaterThan(20);
    expect(Math.abs(vr.shape / flat.shape - 1), 'neither stretched nor squeezed').toBeLessThan(0.15);
  }
  await expect.poll(eye, 'the camera is as before').toBe(own);
});

// Chrome up to 160 fetches what the card has found out only after all that it was given before: in the middle of a frame that is the frame itself.
test('what we ask the graphics card is fetched before anything of a frame is on its way to it', async ({ page }) => {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=composer');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await page.evaluate(() => {
    const seen = Object.assign(window, { __seen: { early: 0, late: [] as string[] } }).__seen, P = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    let drawn = false;
    for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'clear', 'blitFramebuffer']) { const own = P[k]!; P[k] = function (...a) { drawn = true; return own.apply(this, a); }; }
    const fetch = P['getBufferSubData']!;
    P['getBufferSubData'] = function (...a) { if (drawn) seen.late.push(new Error().stack ?? ''); else seen.early++; return fetch.apply(this, a); };
    const stats = Object.getPrototypeOf((window.__tab2vr as unknown as { frameStats: object }).frameStats) as { begin(...a: unknown[]): unknown }, { begin } = stats;
    stats.begin = function (...a) { drawn = false; return begin.apply(this, a); };
  });
  await enterVr(page);
  const seen = () => page.evaluate(() => (window as unknown as { __seen: { early: number; late: string[] } }).__seen);
  await expect.poll(async () => { const { early, late } = await seen(); return early + late.length; }, 'something has been fetched').toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect((await seen()).late).toEqual([]);
});
