import { expect, test, type Page } from '@playwright/test';
import { button, enterVr, frames } from './helpers';

// Pages without a profile: everything that the page can do is on the controllers, and the player sees what is where.
interface Buttons { rows: string[]; ring: string[]; shown: string | null; aloft: boolean }
const buttons = (page: Page) => page.evaluate(() => (window.__tab2vr.report() as unknown as { buttons: Buttons }).buttons);
const HELP = [['WASD', 'Move'], ['Space', 'Jump'], ['Shift', 'Sprint'], ['R', 'Reload'], ['E', 'Use'], ['C', 'Crouch'], ['F', 'Flashlight'], ['G', 'Grenade'], ['V', 'Melee'], ['H', 'Heal'], ['M', 'Map'], ['X', 'Seal suit'], ['T', 'Pulse'], ['Q', 'Scan']];

async function open(page: Page, html = '', help = true): Promise<void> {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + `<script>window.help = ${JSON.stringify(HELP)}</script>${html}` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  if (help) await page.addInitScript(() => localStorage.setItem('tab2vr.settings', '{"buttonHelp":true}'));
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=shooter&pad=off');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>('body > div, body > div *')) el.style.pointerEvents = el.dataset['engine'] ? 'auto' : 'none';
    const w = window as unknown as { came: string[] };
    w.came = [];
    window.addEventListener('keydown', (e) => w.came.push(e.code), true);
    document.querySelector<HTMLElement>('canvas[data-engine]')!.requestPointerLock();
  });
}

test('the keys that a page lists in its scripts: each has a button or a place on the ring, and the pictures say so', async ({ page }) => {
  await open(page);
  await expect.poll(async () => (await buttons(page)).shown, 'when the game begins').toBe('front');
  await expect.poll(async () => (await buttons(page)).ring.length, { timeout: 15000 }).toBeGreaterThan(0);
  const { rows, ring } = await buttons(page), all = [...rows, ...ring].join('\n');
  for (const [, what] of HELP) expect(all, what).toContain(what);
  expect(rows.join()).toContain('press + tilt More');

  // Up on the ring is the first of them.
  const code = ring[0]!.split(' ')[0]!, stick = (x: number, y: number) => page.evaluate(([a, b]) => window.__xrDevice.controllers.right!.updateAxes('thumbstick', a!, b!), [x, y]);
  await button(page, 'thumbstick', 1);
  await stick(0, -1);
  await expect.poll(async () => (await buttons(page)).shown).toBe('ring');
  await page.waitForTimeout(1000);
  const came = () => page.evaluate(() => (window as unknown as { came: string[] }).came);
  expect(await came(), 'nothing before it is let go').not.toContain(code);
  await button(page, 'thumbstick', 0);
  await stick(0, 0);
  await expect.poll(came).toContain(code);
  expect(await page.evaluate(() => (window.__tab2vr as unknown as { panel: { settingsOpen: boolean } }).panel.settingsOpen), 'the settings stay closed').toBe(false);

  // Whoever holds it long enough for our settings, and only then tilts it, still gets the ring; without a tilt they stay.
  const settings = () => page.evaluate(() => (window.__tab2vr as unknown as { panel: { settingsOpen: boolean } }).panel.settingsOpen);
  await page.evaluate(() => { (window as unknown as { came: string[] }).came.length = 0; });
  await button(page, 'thumbstick', 1);
  await expect.poll(settings).toBe(true);
  await stick(0, -1);
  await expect.poll(settings, 'the ring takes their place').toBe(false);
  await expect.poll(async () => (await buttons(page)).shown).toBe('ring');
  await page.waitForTimeout(1000);
  await button(page, 'thumbstick', 0);
  await stick(0, 0);
  await expect.poll(came).toContain(code);
  expect(await settings()).toBe(false);
  await button(page, 'thumbstick', 1);
  await expect.poll(settings).toBe(true);
  await button(page, 'thumbstick', 0);
  await stick(0, -1); await page.waitForTimeout(300); await stick(0, 0);
  expect(await settings(), 'let go, the stick scrolls them').toBe(true);
  await button(page, 'thumbstick', 1);
  await expect.poll(settings).toBe(false);
  await button(page, 'thumbstick', 0);

  // A look at the controllers brings the pictures back.
  await expect.poll(async () => (await buttons(page)).shown, { timeout: 20000 }).toBeNull();
  await page.evaluate(() => {
    const d = window.__xrDevice;
    d.quaternion.set(-0.34, 0, 0, 0.94);
    for (const [h, x] of [['left', -0.12], ['right', 0.12]] as const) { d.controllers[h]!.position.set(x, 1.2, -0.42); d.controllers[h]!.quaternion.set(0.3, 0, 0, 0.95); }
  });
  await expect.poll(async () => (await buttons(page)).shown).toBe('hands');
});

test('the list is found after dozens of other scripts, too: a game in one file', async ({ page }) => {
  const many = Array.from({ length: 40 }, (_, i) => `<script>window.n${i} = ${i}</script>`).join('');
  await open(page, many + '<script>window.pad = { gamepad: { jump: 0, melee: 1, reload: 2, swap: 3, aim: 6, fire: 7, crouch: 11 } }</script>');
  await expect.poll(() => page.evaluate(() => (window.__tab2vr.report() as unknown as { log: string[] }).log.filter((l) => l.includes('the scripts name')).join()), { timeout: 15000 }).toMatch(/7 buttons of a gamepad/);
});

test('what the page says of a key for a moment is on its button for that moment', async ({ page }) => {
  await open(page, '<div id="hint" style="position:fixed;bottom:9px"><b>SHIFT</b> <span>Sprint</span></div>');
  const grip = async () => (await buttons(page)).rows.find((r) => r.startsWith('left grip'));
  await expect.poll(grip, { timeout: 15000 }).toBe('left grip Sprint');
  await expect.poll(async () => (await buttons(page)).shown, { timeout: 20000 }).toBeNull();
  await page.evaluate(() => { document.querySelector('#hint')!.innerHTML = '<b>SHIFT</b> <span>Fly</span>'; });
  await expect.poll(grip).toBe('left grip Fly');
  expect((await buttons(page)).shown, 'this is news').toBe('front');
  await page.evaluate(() => { document.querySelector('#hint')!.innerHTML = '<b>SHIFT</b> <span>Sprint</span>'; });
  await expect.poll(grip).toBe('left grip Sprint');
});

test('who can fly takes off with the right stick alone: a jump, and then the key that the page offers in the air', async ({ page }) => {
  await open(page, `<div id="hint" style="position:fixed;bottom:9px"><p><b>SPACE</b> <span>Jump</span></p><p><b>SHIFT</b> <span>Sprint</span></p></div><script>window.texts = ['Fly / hover in air'];
    addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.repeat) setTimeout(() => { document.querySelector('#hint').innerHTML = '<p><b>SPACE</b> <span>Drop</span></p><p><b>SHIFT</b> <span>Fly</span></p>'; }, 100); });</script>`);
  await expect.poll(async () => (await buttons(page)).rows.join(), { timeout: 15000 }).toContain('right stick ↑ Take off');
  const stick = (y: number) => page.evaluate((v) => window.__xrDevice.controllers.right!.updateAxes('thumbstick', 0, v), y);
  await stick(-1);
  await expect.poll(async () => (await buttons(page)).aloft).toBe(true);
  expect((await page.evaluate(() => (window as unknown as { came: string[] }).came)).filter((k, i, all) => all[i - 1] !== k).slice(0, 2)).toEqual(['Space', 'ShiftLeft']);
  expect((await buttons(page)).rows.join()).toContain('right stick ↓ Fly down');
  await stick(0);
});

test('a hero who hops from cover to cover with the D-pad does it with the left stick', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + '<script>window.pad = { fire: [7, 0], pause: [9], hopL: [14], hopR: [15], shove: [2], ads: [6], swapNext: [3], grenade: [5] }</script>' });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  await expect.poll(async () => (await buttons(page)).rows.join(), { timeout: 15000 }).toContain('left stick ←→ Hop');
  const push = (x: number, y: number) => page.evaluate(([a, b]) => window.__xrDevice.controllers.left!.updateAxes('thumbstick', a!, b!), [x, y]);
  const pad = () => page.evaluate(() => { const { pressed, axes } = (window as unknown as { __fixture: { pressed: number[]; axes: number[] } }).__fixture; return { pressed, axes: axes.slice(0, 2).map((v) => Math.round(v * 10) / 10 + 0) }; });
  await push(-1, 0);
  await expect.poll(pad).toEqual({ pressed: [14], axes: [0, 0] });
  await push(1, 0);
  await expect.poll(pad).toEqual({ pressed: [15], axes: [0, 0] });
  await push(0, 1);
  await expect.poll(pad).toEqual({ pressed: [], axes: [0, 1] });
});

test('a button that a headset lacks is on the ring while the page asks for it, and what is to be held is held', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + '<script>window.pad = { camera: [3], gearDown: [4], gearUp: [5], pause: [9], lights: [12], hide: [13], photo: [14] }</script><div style="position:fixed;top:40px;left:0"><div id="stuck" style="display:none"><span style="display:none"><kbd>R</kbd></span><span>Hold <kbd><svg width="9" height="9"></svg></kbd> View / Create</span>Back to the road <b>+10 s</b></div></div>' });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  const ring = async () => (await buttons(page)).ring;
  await expect.poll(async () => (await ring()).join(), { timeout: 15000 }).toContain('pad12 Lights');
  expect((await ring()).join()).not.toContain('pad8');
  await page.evaluate(() => { document.getElementById('stuck')!.style.display = ''; });
  await expect.poll(async () => (await ring())[0]).toBe('pad8 Back to the road');
  const longest = page.evaluate(() => new Promise<number>((done) => {
    let from = 0;
    const look = setInterval(() => {
      const on = (window as unknown as { __fixture: { pressed: number[] } }).__fixture.pressed.includes(8);
      if (on) from ||= performance.now(); else if (from) { clearInterval(look); done(performance.now() - from); }
    }, 20);
  }));
  const tilt = (y: number) => page.evaluate((v) => window.__xrDevice.controllers.right!.updateAxes('thumbstick', 0, v), y);
  await button(page, 'thumbstick', 1);
  await tilt(-1);
  await expect.poll(async () => (await buttons(page)).shown).toBe('ring');
  // The page has nothing more to ask: under his thumb nothing moves.
  await page.evaluate(() => { document.getElementById('stuck')!.style.display = 'none'; });
  await page.waitForTimeout(700);
  expect((await ring())[0]).toBe('pad8 Back to the road');
  await button(page, 'thumbstick', 0);
  await tilt(0);
  expect(await longest).toBeGreaterThan(1500);
  await expect.poll(async () => (await ring()).join()).not.toContain('pad8');
});

test("the page's own crosshair, two rings of CSS that it moves with the stick, stands out in the world and not on the HUD", async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + `<style>#aim{position:absolute;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;pointer-events:none}#aim::before,#aim::after{content:'';position:absolute;inset:0;border-radius:50%}
      #aim::before{border:2px solid #fff}#aim::after{inset:14px;background:#ff3b2f}</style><div style="position:fixed;inset:0;pointer-events:none"><div id="aim" style="transform:translate(640px,360px)"></div></div>
      <script>setInterval(() => { const p = navigator.getGamepads()[0]; window.at = [640 + 300 * (p ? p.axes[2] : 0), 360]; document.querySelector('#aim').style.transform = 'translate(' + window.at[0].toFixed(1) + 'px,360.0px)'; }, 16)</script>` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  const far = () => page.evaluate(() => { const [m, ...more] = (window.__tab2vr as unknown as { ui: { far: Array<{ el: Element; shapes: Array<Record<string, unknown>>; box: Record<string, number> }> } }).ui.far; return m ? { id: m.el.id, more: more.length, box: m.box, shapes: m.shapes.map(({ fill, line, w }) => ({ fill, line, w })) } : null; });
  await expect.poll(far, { timeout: 15000 }).toMatchObject({ id: 'aim', more: 0, shapes: [{ line: 'rgb(255, 255, 255)', w: 2 }, { fill: 'rgb(255, 59, 47)' }] });
  const { box } = (await far())!;
  expect(Math.abs(box['x']! + box['w']! / 2), 'around the place it is moved to').toBeLessThan(1.1);
  await page.evaluate(() => window.__xrDevice.controllers.right!.updateAxes('thumbstick', 0.8, 0));
  await expect.poll(() => page.evaluate(() => (window as unknown as { at: number[] }).at[0])).toBeGreaterThan(800);
  await page.waitForTimeout(500);
  expect(await far()).toMatchObject({ id: 'aim', more: 0 });
});

test('a frame without a word around a thing, which the page moves by its margin, stands around that thing in the world', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + `<style>#lock{position:absolute;box-sizing:border-box;width:36px;height:36px;margin:-18px 0 0 -18px;border:2px solid #f33}#lock::before{content:'';position:absolute;box-sizing:border-box;left:-6px;top:-6px;width:10px;height:10px;border-top:2px solid #ff0;border-left:2px solid #ff0}</style><script>const wait = setInterval(() => {
      const all = document.querySelector('.tags'); if (!all?.firstElementChild.style.transform) return; clearInterval(wait);
      const tag = all.firstElementChild, lock = document.createElement('div'); lock.id = 'lock'; all.append(lock);
      const put = () => { const [, x, y] = /translate\\((-?[\\d.]+)px, (-?[\\d.]+)px\\)/.exec(tag.style.transform); window.at = [+x, +y];
        lock.style.left = '0px'; lock.style.top = '0px'; lock.style.marginLeft = x - 18 + 'px'; lock.style.marginTop = y - 18 + 'px'; };
      put(); new MutationObserver(put).observe(tag, { attributes: true, attributeFilter: ['style'] }); }, 20)</script>` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=game&tags');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  // In the very middle it could be a crosshair.
  await page.evaluate(() => { (window.__fixture as unknown as { red: { position: { x: number } } }).red.position.x = 0.15; });
  const lock = () => page.evaluate(() => {
    const { ui } = window.__tab2vr as unknown as { ui: { far: Array<{ el: HTMLElement; root: number[]; mid?: number[]; shapes: Array<Record<string, unknown>>; box: Record<string, number> }>; last: { boxes: Array<Record<string, unknown>> } | null } };
    const m = ui.far.find((f) => f.el.id === 'lock'), style = document.querySelector<HTMLElement>('#lock')?.style, at = (window as unknown as { at: number[] }).at;
    return m?.mid && style ? { line: m.shapes.map((s) => s['line'] ?? s['fill']), corner: [m.box['x']! + m.box['w']! - m.mid[0]!, m.box['y']! + m.box['h']! - m.mid[1]!], off: [m.root[4]! + parseFloat(style.marginLeft) + m.mid[0]! - at[0]!, m.root[5]! + parseFloat(style.marginTop) + m.mid[1]! - at[1]!].map(Math.round), onHud: (ui.last?.boxes ?? []).filter((b) => b['w'] === 36).length } : null;
  });
  await expect.poll(lock, { timeout: 15000 }).toEqual({ line: ['rgb(255, 255, 0)', 'rgb(255, 255, 0)', 'rgb(255, 51, 51)'], corner: [19, 19], off: [0, 0], onHud: 0 });
});

test('a crosshair in the middle, two lines of CSS on an empty element, is on the HUD of a page that is played with a gamepad', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + `<style>#cross{position:fixed;left:50%;top:50%;width:26px;height:26px;margin:-13px 0 0 -13px;pointer-events:none}#cross::before,#cross::after{content:'';position:absolute;background:#fff}
      #cross::before{left:12px;top:2px;width:2px;height:22px}#cross::after{top:12px;left:2px;height:2px;width:22px}</style><div id="cross"></div>` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  const lines = () => page.evaluate(() => ((window.__tab2vr as unknown as { ui: { last: { boxes: Array<Record<string, unknown>> } | null } }).ui.last?.boxes ?? []).filter((b) => b['color'] === 'rgb(255, 255, 255)').map((b) => [b['w'], b['h']]));
  await expect.poll(lines, { timeout: 15000 }).toEqual([[2, 22], [22, 2]]);
});

test('a slanted button whose colour the page lays under the words with ::after has it in VR, too', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + `<style>.big{position:relative;z-index:0;width:260px;height:68px;border:0;background:none;color:#141919;font-size:24px}.big::before,.big::after{content:'';position:absolute;inset:-4px;background:#141919;transform:skew(-12deg);z-index:-2}
      .big::after{inset:0;background:linear-gradient(165deg,#ffed64,#ffed64);z-index:-1}</style><div style="position:fixed;left:200px;top:200px"><button class="big">Play again</button><p class="big" style="margin:20px 0">Not a button</p></div>` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  const yellow = () => page.evaluate(() => ((window.__tab2vr as unknown as { ui: { last: { boxes: Array<Record<string, unknown>> } | null } }).ui.last?.boxes ?? []).filter((b) => b['w'] === 260 && b['h'] === 68).map((b) => [b['kind'], b['color']]));
  await expect.poll(yellow, { timeout: 15000 }).toEqual([['button', 'rgba(255, 237, 100, 1)'], ['plate', 'rgba(255, 237, 100, 1)']]);
});

test('a button that lights up with a layer over its own colour is lit in VR, too, or its dark words are not seen', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + `<style>.lamp{display:block;position:relative;width:260px;height:68px;margin:12px 0;border:0;background:#13233b;color:#fff6e6;font-size:24px}.lamp::before{content:'';position:absolute;inset:0;background:linear-gradient(#ffca7d,#ffca7d);opacity:0}
      .lamp span{position:relative}.lit{color:#2a1605}.lit::before{opacity:1}.sheen::before{opacity:.3}.under{z-index:auto}.under::before{opacity:1;z-index:-1}.own{background:linear-gradient(#001122,#223344)}</style><div style="position:fixed;left:200px;top:150px"><button class="lamp lit"><span>Play</span></button><button class="lamp"><span>Settings</span></button><button class="lamp sheen"><span>Controls</span></button><button class="lamp under"><span>Credits</span></button><button class="lamp lit own"><span>Quit</span></button></div>` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  const colours = () => page.evaluate(() => ((window.__tab2vr as unknown as { ui: { last: { boxes: Array<Record<string, unknown>> } | null } }).ui.last?.boxes ?? []).filter((b) => b['kind'] === 'button' && b['w'] === 260 && b['h'] === 68).sort((a, b) => +(a['y'] as number) - +(b['y'] as number)).map((b) => (b['fade'] ? 'its own fade' : b['color'])));
  await expect.poll(colours, { timeout: 15000 }).toEqual(['rgba(255, 202, 125, 1)', 'rgb(19, 35, 59)', 'rgb(19, 35, 59)', 'rgb(19, 35, 59)', 'rgba(255, 202, 125, 1)']);
  await page.evaluate(() => document.querySelectorAll('.lamp')[1]!.classList.add('lit'));
  await expect.poll(async () => (await colours())[1], { timeout: 15000 }).toBe('rgba(255, 202, 125, 1)');
});

test('a menu with slanted and cut out buttons has them so in VR, and its words lean only where they do on the page', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + `<style>.m button,.m .sheet{position:absolute;left:0;width:260px;height:60px;border:0;padding:0;font:700 24px sans-serif;color:#fff}</style><div class="m" style="position:fixed;left:200px;top:160px;width:300px;height:360px">
      <button style="top:0;background:rgb(200,0,10);transform:skewX(-20deg)"><span style="display:inline-block;transform:skewX(20deg)">Race</span></button>
      <button style="top:90px;background:rgb(0,120,10);clip-path:polygon(0 0,100% 0,100% 60%,90% 100%,0 100%)">Garage</button>
      <div class="sheet" style="top:180px;background:rgb(0,10,200);transform:skewX(-20deg)">Leaning</div>
      <button style="top:270px;background:rgb(90,90,90)">Plain</button></div>` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  // Two points of each on the picture of the menu: in a corner that is not on the page, and inside.
  const look = () => page.evaluate(() => {
    const { ui } = window.__tab2vr as unknown as { ui: { last: { boxes: Array<{ x: number; y: number; w: number; h: number; color?: string }>; items: Array<{ text: string; slant?: number }> } | null; screen: { pixels: { width: number; height: number }; tiles: Array<{ ctx: CanvasRenderingContext2D; part: { x: number; y: number } }> } | null } };
    if (!ui.last || !ui.screen) return null;
    const o = document.createElement('canvas'), { width, height } = ui.screen.pixels;
    Object.assign(o, { width, height });
    const c = o.getContext('2d', { willReadFrequently: true })!;
    for (const t of ui.screen.tiles) c.drawImage(t.ctx.canvas, t.part.x, t.part.y);
    const { data } = c.getImageData(0, 0, width, height), out: Record<string, unknown> = {};
    for (const [name, r, g, b] of [['race', 200, 0, 10], ['garage', 0, 120, 10], ['leaning', 0, 10, 200], ['plain', 90, 90, 90]] as const) {
      const is = (x: number, y: number) => { const i = (y * width + x) * 4; return Math.abs(data[i]! - r) + Math.abs(data[i + 1]! - g) + Math.abs(data[i + 2]! - b) < 12 && data[i + 3]! > 240; };
      let [x0, y0, x1, y1] = [1e9, 1e9, -1, -1];
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (is(x, y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const at = (x: number, y: number) => x1 > 0 && is(Math.round(x0 + (x1 - x0) * x), Math.round(y0 + (y1 - y0) * y));
      out[name] = [[0.03, 0.12], [0.97, 0.12], [0.97, 0.88], [0.03, 0.88]].map(([x, y]) => (at(x!, y!) ? 1 : 0)).join('');
    }
    for (const i of ui.last.items) if (/^(?:race|garage|leaning|plain)$/i.test(i.text)) out[i.text] = i.slant ?? 0;
    return out;
  });
  await expect.poll(look, { timeout: 15000 }).toEqual({ race: '0101', garage: '1101', leaning: '0101', plain: '1111', Race: 0, Garage: 0, Leaning: -0.364, Plain: 0 });
});

for (const seen of [true, false]) test(`shapes are read for a menu only, and it has them from its first picture on${seen ? '' : ', also when nobody saw it coming'}`, async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + '<style>#result button{transform:skewX(-20deg)}</style><div style="position:fixed;left:20px;top:200px;width:120px;height:40px;background:rgb(200,0,10);color:#fff;transform:skewX(-20deg)">Ammo 30</div>' });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=composer&ui=result');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  await page.waitForTimeout(4000); // the mouse has just been used
  // What each reading came to: its state, and whether anything leans in it.
  await page.evaluate((seen) => {
    type Read = { state: string; items: Array<{ slant?: number }>; boxes: Array<{ outline?: number[] }> } | null;
    const { ui } = window.__tab2vr as unknown as { ui: { last: Read; covers: () => boolean } }, w = window as unknown as { reads: string[] };
    let last = ui.last;
    w.reads = [];
    if (!seen) ui.covers = () => false;
    Object.defineProperty(ui, 'last', { get: () => last, set: (v: Read) => { last = v; if (v) w.reads.push(`${v.state} ${v.items.some((i) => i.slant) || v.boxes.some((b) => b.outline) ? 'leans' : 'straight'}`); } });
  }, seen);
  const reads = () => page.evaluate(() => [...new Set((window as unknown as { reads: string[] }).reads)]);
  await expect.poll(reads).toEqual(['hud straight']);
  await page.evaluate(() => { document.getElementById('result')!.hidden = false; });
  await expect.poll(reads).toEqual(['hud straight', 'menu leans']);
});

test('a stripe that a page lays over the picture of the chosen card, under its name, is there in VR', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: await r.text() + `<style>.card{position:fixed;left:240px;top:240px;width:200px;height:200px;border:0;padding:0;background:rgb(20,40,60)}.card img{position:absolute;inset:0;width:100%;height:100%}
      .card::after{content:'';position:absolute;inset:0;background:linear-gradient(0deg,rgb(255,112,40) 0 22%,transparent 22%)}.card::before{content:'';position:absolute;z-index:3;left:0;top:0;width:40px;height:40px;background:rgb(0,200,90);clip-path:polygon(0 0,100% 0,0 100%)}
      .card strong{position:absolute;z-index:2;left:60px;bottom:12px}</style><div style="position:fixed;inset:0;z-index:1000;background:#000c"><button class="card"><img src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#1040c0"/></svg>')}"><strong>Runner</strong></button><h1 style="position:fixed;left:560px;top:200px;color:#fff">Choose a runner</h1>${['Start', 'Back', 'Settings'].map((t, i) => `<button style="position:fixed;left:560px;top:${300 + i * 80}px;width:300px;height:60px">${t}</button>`).join('')}</div>` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  const shares = () => page.evaluate(() => {
    const { ui } = window.__tab2vr as unknown as { ui: { screen: { pixels: { width: number; height: number }; tiles: Array<{ ctx: CanvasRenderingContext2D; part: { x: number; y: number } }> } | null } };
    if (!ui.screen?.pixels.width) return null; // it is there a moment before its first picture
    const o = document.createElement('canvas'), { width, height } = ui.screen.pixels, n = [0, 0, 0];
    Object.assign(o, { width, height });
    const c = o.getContext('2d', { willReadFrequently: true })!;
    for (const t of ui.screen.tiles) c.drawImage(t.ctx.canvas, t.part.x, t.part.y);
    const { data } = c.getImageData(0, 0, width, height);
    for (let i = 0; i < data.length; i += 4) [[255, 112, 40], [0, 200, 90], [16, 64, 192]].forEach(([r, g, b], k) => { if (Math.abs(data[i]! - r!) + Math.abs(data[i + 1]! - g!) + Math.abs(data[i + 2]! - b!) < 12) n[k]!++; });
    const all = n[0]! + n[1]! + n[2]!;
    return all > 1000 ? { stripe: n[0]! / all > 0.15 && n[0]! / all < 0.25, corner: n[1]! / all > 0.01 && n[1]! / all < 0.03, picture: n[2]! / all > 0.7 } : null;
  });
  await expect.poll(shares, { timeout: 15000 }).toEqual({ stripe: true, corner: true, picture: true });
});

test('the pictures of the controllers are there only for who has switched them on; the ring of the right stick is for everybody', async ({ page }) => {
  await open(page, undefined, false);
  await expect.poll(async () => (await buttons(page)).ring.length, { timeout: 15000 }).toBeGreaterThan(0);
  const seen = await page.evaluate(async () => { const all = new Set<string>(); for (let i = 0; i < 40; i++) { all.add(String((window.__tab2vr.report() as unknown as { buttons: { shown: string | null } }).buttons.shown)); await new Promise((r) => setTimeout(r, 50)); } return [...all]; });
  expect(seen).toEqual(['null']);
  await page.evaluate(() => {
    const d = window.__xrDevice;
    d.quaternion.set(-0.34, 0, 0, 0.94);
    for (const [h, x] of [['left', -0.12], ['right', 0.12]] as const) { d.controllers[h]!.position.set(x, 1.2, -0.42); d.controllers[h]!.quaternion.set(0.3, 0, 0, 0.95); }
  });
  await page.waitForTimeout(1500);
  expect((await buttons(page)).shown, 'nor when he looks at a controller').toBeNull();
  await button(page, 'thumbstick', 1);
  await page.evaluate(() => window.__xrDevice.controllers.right!.updateAxes('thumbstick', 0, -1));
  await expect.poll(async () => (await buttons(page)).shown).toBe('ring');
  await page.evaluate(() => window.__xrDevice.controllers.right!.updateAxes('thumbstick', 0, 0));
  await button(page, 'thumbstick', 0);
  const settings = () => page.evaluate(() => (window.__tab2vr as unknown as { panel: { toggleSettings(): void } }).panel.toggleSettings());
  await settings();
  await expect.poll(async () => (await buttons(page)).shown, 'while our settings are open he can look it up').toBe('hands');
  await settings();
  await expect.poll(async () => (await buttons(page)).shown, 'and then it is gone').toBeNull();
  await page.evaluate(() => (window.__tab2vr as unknown as { change(s: object): void }).change({ buttonHelp: true }));
  await expect.poll(async () => (await buttons(page)).shown).toBe('hands');
});

test('a page that draws what the buttons of the gamepad do: the letter of a button stays in the words beside it', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch(), row = [['RT', 'GAS'], ['LT', 'BRAKE'], ['RB', 'FIRE'], ['A', 'HANDBRAKE'], ['Y', 'GET OUT']].map(([k, does]) => `<span style="margin:0 12px"><b>${k}</b>${does}</span>`).join('');
    await route.fulfill({ response: r, body: await r.text() + `<div style="position:fixed;left:200px;bottom:60px;z-index:1000;color:#fff;font:20px sans-serif">${row}</div><script>setInterval(() => navigator.getGamepads(), 8)</script>` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  await expect.poll(async () => (await buttons(page)).rows.join().toUpperCase(), { timeout: 15000 }).toContain('RIGHT LOWER HANDBRAKE');
});

test('hints of a car do not stay on the buttons once the hero has got out of it, and come back with him', async ({ page }) => {
  await page.route(/\/\?/, async (route) => {
    const r = await route.fetch(), row = (...h: string[][]) => h.map(([k, does]) => `<span style="margin:0 12px"><b>${k}</b>${does}</span>`).join('');
    const car = row(['RT', 'GAS'], ['LT', 'BRAKE'], ['RB', 'FIRE'], ['A', 'HANDBRAKE'], ['Y', 'GET OUT']), foot = row(['RT', 'PUNCH'], ['RB', 'FIRE'], ['A', 'JUMP'], ['B', 'PUT AWAY'], ['X', 'RELOAD'], ['Y', 'GET IN']);
    await route.fulfill({ response: r, body: await r.text() + `<div><div style="position:fixed;left:200px;bottom:120px;z-index:1000;color:#fff"><span><b>B</b>Feedback</span></div><div id="row" style="position:fixed;left:200px;bottom:60px;z-index:1000;color:#fff;font:20px sans-serif">${car}</div></div><script>window.pad = { gamepad: { jump: 0, melee: 1, reload: 2, swap: 3, aim: 6, fire: 7, crouch: 11 } };
      window.sit = (yes) => { const row = document.querySelector('#row'); row.innerHTML = yes ? '${car}' : '${foot}'; row.style.opacity = 1; setTimeout(() => { row.style.opacity = 0; }, 1500); }; setInterval(() => navigator.getGamepads(), 8)</script>` });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=raf');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  const rows = async () => (await buttons(page)).rows.join().toUpperCase(), sit = (yes: boolean) => page.evaluate((y) => (window as unknown as { sit(y: boolean): void }).sit(y), yes);
  await expect.poll(rows, { timeout: 15000 }).toContain('LEFT TRIGGER BRAKE');
  await sit(false);
  await expect.poll(rows, { timeout: 15000 }).toContain('LEFT TRIGGER AIM');
  // The hints fade away after a moment, and BRAKE does not come back with that.
  await page.waitForTimeout(4000);
  expect(await rows()).toContain('LEFT TRIGGER AIM');
  expect(await rows()).toContain('GET IN');
  expect(await rows()).toContain('RIGHT UPPER PUT AWAY');
  expect(await rows()).not.toContain('BRAKE');
  await sit(true);
  await expect.poll(rows, { timeout: 15000 }).toContain('LEFT TRIGGER BRAKE');
  // Nothing is on B at the wheel, and the key of the same letter is still not it.
  expect(await rows()).not.toContain('FEEDBACK');
});
