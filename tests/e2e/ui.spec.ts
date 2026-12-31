import { expect, test, type Page } from '@playwright/test';
import { aim, aimAt, button, enterVr, eyes, frames, pull } from './helpers';

const screen = (page: Page) => page.evaluate(() => (window.__tab2vr.report() as { menuScreen: { state: string; texts: number; updateMs: number } }).menuScreen);
const cyan = async (page: Page) => (await eyes(page, 'cyan')).left.count;
const errors = (page: Page) => page.evaluate(() => window.__tab2vr.log.lines.filter((l) => /error|no menu/i.test(l) && !/GL error: 0/.test(l)));

/** A site that has a profile, which only says that its picture is found out: the test scene stands in for it. */
const PROFILED = 'https://old-london-bridge-1600.denis-shiryaev.chatgpt.site/';

async function open(page: Page, query: string, at = '/'): Promise<void> {
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto(at + '?' + query);
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
}

for (const three of ['three', 'three-r150']) {
  test(`${three}: the page's menu is on a screen in VR`, async ({ page }, info) => {
    await open(page, `three=${three}&ui=menu`);
    await enterVr(page);
    await expect.poll(() => cyan(page)).toBeGreaterThan(200);
    await info.attach('menu', { body: await page.screenshot(), contentType: 'image/png' });
    const { left, right } = await eyes(page, 'cyan');
    expect(right.count).toBeGreaterThan(200);
    expect(left.x, 'the screen has depth').toBeGreaterThan(right.x);
    expect((await eyes(page, 'red')).left.count, 'the world is still there').toBeGreaterThan(20);

    // Looking away and staying there brings the screen along.
    await page.evaluate(() => { window.__xrDevice.quaternion.set(0, Math.sin(0.9), 0, Math.cos(0.9)); });
    await expect.poll(async () => { const e = (await eyes(page, 'cyan')).left; return e.count > 200 && Math.abs(e.x - left.x) < 0.1; }).toBe(true);

    await page.keyboard.press('Alt+m');
    await expect.poll(() => cyan(page)).toBe(0);
    expect(await errors(page)).toEqual([]);
  });
}

for (const three of ['three', 'three-r128']) test(`${three}: a page that puts its own haze into every shader of three.js has its menu in VR as bright as on the page`, async ({ page }) => {
  await open(page, `three=${three}&ui=menu&haze`);
  await enterVr(page);
  await expect.poll(() => cyan(page)).toBeGreaterThan(200);
  expect(await errors(page)).toEqual([]);
});

test('HUD text shows up only when turned on', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tab2vr.settings', '{"hud":false}'));
  await open(page, 'ui=hud');
  await enterVr(page);
  // The click on "Enter VR" counts as mouse movement, which shows everything for a while. Until the page has been read there is nothing, either.
  await expect.poll(async () => (await screen(page)).updateMs).toBeGreaterThan(0);
  await expect.poll(() => screen(page), { timeout: 10_000 }).toMatchObject({ state: 'empty', texts: 0 });
  await expect.poll(() => cyan(page), { message: 'also when that was read before the first update', timeout: 10_000 }).toBe(0);
  await page.keyboard.press('Alt+u');
  await expect.poll(() => cyan(page)).toBeGreaterThan(200);
  expect(await screen(page)).toMatchObject({ state: 'hud', texts: 1 });
});

test('a number of the HUD keeps up with a page that is slow to read', async ({ page }, info) => {
  await page.addInitScript(() => {
    const seen = window as unknown as { shown: number }, { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (...a) { const n = /^(\d+) KM\/H$/.exec(a[0]); if (n) seen.shown = +n[1]!; return fillText.apply(this, a); };
  });
  await open(page, 'ui=hud');
  await page.evaluate(() => {
    const big = document.createElement('div'), speed = document.createElement('div');
    big.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden';
    big.innerHTML = '<p><b>a</b><i>b</i></p>'.repeat(1500);
    speed.style.cssText = 'position:fixed;right:20px;bottom:20px;font:24px sans-serif;color:#fff;text-transform:uppercase';
    document.body.append(speed, big);
    let n = 0;
    const next = () => { speed.textContent = `${++n} km/h`; };
    next(); setInterval(next, 50);
    const busy = () => { const t = performance.now(); while (performance.now() - t < 25); requestAnimationFrame(busy); };
    busy();
  });
  await enterVrByKey(page);
  await expect.poll(() => screen(page), { timeout: 15_000 }).toMatchObject({ state: 'hud' });
  const lag = () => page.evaluate(() => (parseInt(document.body.innerText.match(/(\d+) KM\/H/)![1]!) - (window as unknown as { shown: number }).shown) * 50);
  await page.waitForTimeout(2000);
  const lags: number[] = [];
  for (let i = 0; i < 25; i++) { lags.push(await lag()); await page.waitForTimeout(130); }
  lags.sort((a, b) => a - b);
  await info.attach('lag', { body: JSON.stringify(lags), contentType: 'application/json' });
  expect(lags[12], 'ms, half of the time').toBeLessThan(600);
  expect(await errors(page)).toEqual([]);
});

test('leaves out hidden, clipped and fading text', async ({ page }) => {
  await open(page, 'ui=menu');
  await page.keyboard.press('Alt+h');
  await enterVrByKey(page);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu', texts: 1 });
});

test('a text that is wider than its place ends there in VR, too: with dots where the page has them', async ({ page }, info) => {
  await page.addInitScript(() => {
    // Each line as it is drawn for VR, and how much of its colour is to the right of its place.
    const drawn: Record<string, [string, number]> = (window as unknown as { drawn: Record<string, [string, number]> }).drawn = {}, { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (...a) {
      fillText.apply(this, a);
      const name = /^(Dots|Plain|Whole)/.exec(a[0])?.[0], s = parseFloat(/([\d.]+)px/.exec(this.font)![1]!) / 24;
      if (!name) return;
      const at = this.getTransform().transformPoint({ x: a[1] + 203 * s, y: a[2] - 12 * s }), x = Math.round(at.x), w = Math.min(Math.round(90 * s), this.canvas.width - x);
      if (x < 0 || w < 60 * s || at.y < 0 || at.y + 24 * s > this.canvas.height) return; // another part of the screen
      const { data } = this.getImageData(x, Math.round(at.y), w, Math.round(24 * s));
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 1]! > 150 && data[i]! < 90) n++;
      drawn[name] = [a[0], n];
    };
  });
  await open(page, 'ui=hud');
  await page.evaluate(() => {
    const line = (top: number, text: string, css: string) => `<div style="position:fixed;left:300px;top:${top}px;width:200px;font:24px sans-serif;color:#0ff;white-space:nowrap;${css}">${text}</div>`;
    document.body.insertAdjacentHTML('beforeend', line(200, 'Dots after the words there is room for', 'overflow:hidden;text-overflow:ellipsis') + line(260, 'Plain words that end in the middle', 'overflow:hidden') + line(320, 'Whole words over the edge of it', ''));
  });
  await enterVr(page);
  const drawn = () => page.evaluate(() => (window as unknown as { drawn: Record<string, [string, number]> }).drawn);
  await expect.poll(async () => Object.keys(await drawn()).length).toBe(3);
  await info.attach('texts', { body: await page.screenshot(), contentType: 'image/png' });
  const { Dots, Plain, Whole } = await drawn();
  expect(Whole![1], 'the measure sees what goes over').toBeGreaterThan(20);
  expect(Dots![0]).toMatch(/^Dots after .*…$/);
  expect(Dots![0].length).toBeLessThan(24);
  expect(Dots![1]).toBe(0);
  expect(Plain).toEqual(['Plain words that end in the middle', 0]);
  // What lies under the words is as wide as they are.
  const wide = await page.evaluate(() => (window.__tab2vr as unknown as { ui: { last: { items: Array<{ text: string; w: number }> } } }).ui.last.items.filter((i) => /^(Dots|Plain)/.test(i.text)).map((i) => i.w));
  expect(wide).toEqual([200, 200]);
});

test('a page that loads its scene after the start of VR has its menu and the pictures of the controllers before that, too', async ({ page }) => {
  await open(page, 'ui=menu&loads');
  await page.keyboard.press('Alt+h'); // our own row would count as text of the menu
  await enterVrByKey(page);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu', texts: 1 });
  await page.evaluate(() => dispatchEvent(new Event('fixture:loaded')));
  await page.waitForTimeout(1000);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu', texts: 1 });
  const lines = await page.evaluate(() => window.__tab2vr.log.lines.filter((l) => /no menu screen|no pictures of the controllers|menu screen ready/.test(l)).map((l) => l.replace(/^.*?(no|menu) /, '$1 ').slice(0, 24)));
  expect(lines).toEqual(['menu screen ready']);
});

for (const three of ['three', 'three-r150', 'three-r128']) for (const loads of ['stars', 'nothing']) {
  test(`${three}: a title over a world without one mesh (${loads}) is in VR, and START can be pressed there`, async ({ page }, info) => {
    await open(page, `three=${three}&hud=off&loads=${loads}`);
    await enterVrByKey(page);
    await expect.poll(() => cyan(page)).toBeGreaterThan(200);
    expect((await eyes(page, 'cyan')).right.count, 'in both eyes').toBeGreaterThan(200);
    await page.evaluate(() => { document.getElementById('title')!.style.zIndex = '1000'; }); // above the emulator, whose own layer takes the clicks
    await aimAt(page, page.locator('#begin'));
    await info.attach('title', { body: await page.screenshot(), contentType: 'image/png' });
    await pull(page);
    await expect(page.locator('#title')).toHaveCount(0);
    await expect.poll(async () => (await eyes(page, 'red')).left.count, 'the world has come').toBeGreaterThan(20);
    expect((await eyes(page, 'red')).right.count).toBeGreaterThan(20);
    await expect.poll(() => cyan(page), 'the title is gone').toBe(0);
    expect(await errors(page)).toEqual([]);
  });
}

test('the name of the game over a single START is a menu, a button of the HUD that starts something is not', async ({ page }) => {
  await open(page, 'three=three&hud=off');
  const put = (html: string) => page.evaluate((h) => { document.getElementById('over')?.remove(); document.body.insertAdjacentHTML('beforeend', '<div id="over" style="position:fixed;inset:0;z-index:1000;color:#fff;font:20px monospace">' + h + '</div>'); }, html);
  const start = '<button style="position:absolute;left:500px;top:480px;width:280px;height:60px">START</button>';
  await enterVrByKey(page);
  await page.waitForTimeout(3500); // the mouse has just been used
  await put('<b style="position:absolute;left:520px;top:120px;font-size:20px">Lap 2 of 3</b><b style="position:absolute;left:560px;top:600px;font-size:60px">Boost</b>' + start);
  await page.waitForTimeout(1500);
  expect((await screen(page)).state).not.toBe('menu');
  await put('<b style="position:absolute;left:520px;top:120px;font-size:60px">STARS</b>' + start);
  await expect.poll(async () => (await screen(page)).state).toBe('menu');
  await page.evaluate(() => { document.getElementById('over')!.style.pointerEvents = 'none'; }); // the mouse gets to the game
  await expect.poll(async () => (await screen(page)).state).not.toBe('menu');
});

test('settings: open from the controller, apply, survive a reload', async ({ page }, info) => {
  await open(page, 'ui=menu');
  await enterVr(page);
  const stick = (v: number) => page.evaluate((x) => window.__xrDevice.controllers.right!.updateButtonValue('thumbstick', x), v);
  await stick(1);
  await expect(page.getByRole('button', { name: 'Restart VR' })).toBeVisible();
  await stick(0);
  await expect.poll(async () => (await screen(page)).texts).toBeGreaterThan(30);
  await expect.poll(() => cyan(page), 'the page is hidden behind the settings').toBe(0);
  await info.attach('settings', { body: await page.screenshot(), contentType: 'image/png' });

  await page.getByLabel('Resolution').fill('0.5');
  await page.getByRole('button', { name: '1 of 2' }).click();
  await page.getByLabel('Shadows', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Restart VR' }).click();
  await expect.poll(() => page.evaluate(() => window.__tab2vr.xrInfo!.scale)).toBe(0.5); // the emulator's buffer itself has a fixed size
  await expect.poll(() => page.evaluate(() => window.__tab2vr.presenting)).toBe(true);
  expect(await errors(page)).toEqual([]);

  await page.reload();
  const settings = () => page.evaluate(() => window.__tab2vr.settings);
  expect(await settings()).toMatchObject({ framebufferScale: 0.5, shadowEvery: 2, shadows: false });
  await page.keyboard.press('Alt+s');
  await page.getByRole('button', { name: 'Defaults' }).click();
  expect(await settings()).toMatchObject({ framebufferScale: 1, shadowEvery: 1, shadows: true });
});

test('a menu taller than the window is shrunk to fit it, only in VR', async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `<div id="tall" style="position:fixed;inset:0;overflow:auto;font-size:30px;z-index:1000">
      ${'<p style="margin:0;height:90px">Item</p>'.repeat(10)}<button id="last" aria-selected="true">Last</button></div>`); });
  });
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await page.evaluate(() => { (window.__tab2vr as unknown as { ui: { page: { fitMenus: string } } }).ui.page.fitMenus = '#tall'; });
  const tall = () => page.evaluate(() => { const e = document.querySelector<HTMLElement>('#tall')!; return { over: e.scrollHeight - e.clientHeight, zoom: e.style.zoom, last: document.querySelector('#last')!.getBoundingClientRect().bottom <= innerHeight }; });
  expect(await tall()).toMatchObject({ zoom: '', last: false });
  await enterVrByKey(page);
  await expect.poll(tall).toMatchObject({ last: true });
  const zoom = +(await tall()).zoom;
  expect(zoom).toBeGreaterThan(0.65);
  await page.evaluate(() => { for (const p of [...document.querySelectorAll('#tall p')].slice(4)) p.remove(); });
  await expect.poll(async () => (await tall()).zoom, 'full size again when there is less in it').toBe('');
  await page.keyboard.press('Alt+x');
  await expect.poll(async () => (await tall()).zoom).toBe('');
  expect(await errors(page)).toEqual([]);
});

test('a panel with settings at the side is a menu, a volume slider in the HUD is not', async ({ page }) => {
  await page.addInitScript(() => {
    const text = '<span style="font-size:24px;color:#fff">';
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `
      <div id="panel" hidden style="position:fixed;right:0;top:0;width:260px;z-index:1000">${text}Seat</span><br><input type="range"><br><button>Done</button></div>
      <div id="hud" style="position:fixed;left:0;bottom:0;width:260px;z-index:1000">${text}Speed 80</span><br><input type="range"><button>Mute</button></div>`); });
  });
  await open(page, '');
  await enterVrByKey(page);
  await expect.poll(() => screen(page), { timeout: 10_000 }).toMatchObject({ state: 'hud' });
  const show = (open: boolean) => page.evaluate((v) => { document.querySelector<HTMLElement>('#panel')!.hidden = !v; }, open);
  await show(true);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  await show(false);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud' });
  expect(await errors(page)).toEqual([]);
});

test('a page that says twice that it is ready gets one panel', async ({ page }) => {
  await page.addInitScript(() => addEventListener('DOMContentLoaded', (e) => { if (e.isTrusted) setTimeout(() => document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }))); }));
  await open(page, '');
  await expect(page.locator('tab2vr-panel')).toHaveCount(1);
  await enterVrByKey(page);
  expect(await errors(page)).toEqual([]);
});

test('a drawing whose colours are in the styles of the page has them in VR', async ({ page }) => {
  await open(page, 'ui=menu');
  await enterVrByKey(page);
  await expect.poll(() => cyan(page), 'the menu').toBeGreaterThan(200);
  await page.waitForTimeout(500);
  const before = await cyan(page);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<style>#wing { position: fixed; z-index: 1; left: 40px; top: 300px } #wing .in { fill: #0ff } #wing .out { opacity: 0 } @keyframes come { from { opacity: 0 } } #wing g { animation: come .5s }</style>
    <svg id="wing" width="200" height="200" viewBox="0 0 10 10"><defs><clipPath id="round"><circle cx="5" cy="5" r="5"/></clipPath><rect id="part" width="10" height="10"/></defs>
      <g class="in" clip-path="url(#round)"><use href="#part"/></g><rect class="out" width="10" height="10"/></svg>`));
  await expect.poll(() => cyan(page)).toBeGreaterThan(before + 200);
  await page.waitForTimeout(700);
  expect(await cyan(page), 'and keeps them').toBeGreaterThan(before + 200);
  expect(await errors(page)).toEqual([]);
});

test('a gauge cut into a shape is there in VR while it moves, and stands in the end where the page has it', async ({ page }) => {
  await open(page, 'ui=menu');
  await enterVrByKey(page);
  await expect.poll(() => cyan(page), 'the menu').toBeGreaterThan(200);
  await page.waitForTimeout(500);
  const before = await cyan(page);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `<svg id="revs" style="position:fixed;z-index:1;left:40px;top:300px" width="200" height="200" viewBox="0 0 10 10">
      <defs><clipPath id="teeth"><circle cx="5" cy="5" r="5"/></clipPath></defs><rect width="10" height="10" fill="#0ff" clip-path="url(#teeth)"/><path id="hand" d="M0 0V1" stroke="#fff"/></svg>`);
    let n = 0;
    const moving = setInterval(() => document.querySelector('#hand')!.setAttribute('d', `M${(++n % 1000) / 100} 0V1`), 16);
    Object.assign(window, { stopRevs: () => { clearInterval(moving); document.querySelector('#revs rect')!.setAttribute('fill', '#000'); } });
  });
  await expect.poll(() => cyan(page), 'while it moves').toBeGreaterThan(before + 200);
  await page.evaluate(() => (window as unknown as { stopRevs(): void }).stopRevs());
  await expect.poll(() => cyan(page), 'what it says last').toBeLessThan(before + 50);
  expect(await errors(page)).toEqual([]);
});

test('a map in a round button is not hidden by the colour of the button', async ({ page }) => {
  await open(page, 'ui=menu');
  await enterVrByKey(page);
  await expect.poll(() => cyan(page), 'the menu').toBeGreaterThan(200);
  await page.waitForTimeout(500);
  const before = await cyan(page);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<button id="city" style="position:fixed;z-index:1;left:40px;top:300px;width:200px;height:200px;padding:0;border:3px solid #fff;border-radius:50%;overflow:hidden;background:#dcd8cc"><canvas width="400" height="400" style="width:100%;height:100%;display:block"></canvas></button>');
    const g = document.querySelector<HTMLCanvasElement>('#city canvas')!.getContext('2d')!;
    setInterval(() => { g.fillStyle = '#0ff'; g.fillRect(0, 0, 400, 400); }, 66);
  });
  await expect.poll(() => cyan(page)).toBeGreaterThan(before + 200);
  expect(await errors(page)).toEqual([]);
});

test('an icon from the common set of the page is in VR, too', async ({ page }) => {
  await open(page, 'ui=menu');
  await enterVrByKey(page);
  await expect.poll(() => cyan(page), 'the menu').toBeGreaterThan(200);
  await page.waitForTimeout(500);
  const before = await cyan(page);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute"><defs><linearGradient id="paint"><stop stop-color="#0ff"/></linearGradient></defs><symbol id="wings" viewBox="0 0 10 10"><rect width="10" height="10" fill="url(#paint)"/></symbol></svg>
    <svg id="icon" width="200" height="200" style="position:fixed;z-index:1;left:40px;top:300px"><use href="#wings"/></svg>`));
  await expect.poll(() => cyan(page)).toBeGreaterThan(before + 200);
  expect(await errors(page)).toEqual([]);
});

for (const at of ['/', PROFILED]) test(`digits that a page draws itself, each from one outline used several times, are in VR while they change: ${at === PROFILED ? 'a profile that says nothing of the HUD' : 'no profile'}`, async ({ page, baseURL }) => {
  await page.route(PROFILED + '**', async (route) => route.fulfill({ response: await route.fetch({ url: baseURL + '/' + route.request().url().slice(PROFILED.length) }) }));
  await open(page, 'ui=menu', at);
  expect(await page.evaluate(() => (window.__tab2vr as unknown as { own: unknown }).own !== null)).toBe(at === PROFILED);
  await enterVrByKey(page);
  await expect.poll(() => cyan(page), 'the menu').toBeGreaterThan(200);
  await page.waitForTimeout(500);
  const before = await cyan(page);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<b id="speed" style="position:fixed;z-index:1;left:40px;top:300px"></b>');
    let n = 0;
    setInterval(() => {
      const id = `d${++n}`; // the outline is under what it is moved by, and its colour comes from where it is used
      document.getElementById('speed')!.innerHTML = `<svg width="200" height="200" viewBox="0 0 80 80" aria-hidden="true"><defs><path id="${id}" d="M-40 0H0V${60 + n % 20}H-40z" fill-rule="evenodd"/><linearGradient id="${id}face"><stop stop-color="#0ff"/></linearGradient></defs>
        <g stroke-linejoin="round"><use href="#${id}" x="60" y="3" fill="#200" stroke="#100" stroke-width="5"/><use href="#${id}" x="60" fill="url(#${id}face)"/></g></svg>`;
    }, 60);
  });
  await expect.poll(() => cyan(page)).toBeGreaterThan(before + 200);
  for (let i = 0; i < 8; i++) { await page.waitForTimeout(150); expect(await cyan(page), 'and they stay').toBeGreaterThan(before + 200); }
  expect(await errors(page)).toEqual([]);
});

test('digits that a page draws anew between two pieces of a reading are all in it, with all their shapes', async ({ page }) => {
  await open(page, 'ui=none');
  const read = await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="score" style="position:fixed;z-index:1;left:40px;top:300px"></div>');
    let n = 0;
    const draw = () => { n++; document.getElementById('score')!.innerHTML = [2, 2, 30, 2].map((shapes, k) => `<svg width="50" height="80" viewBox="0 0 50 80"><defs><path id="s${n}k${k}" d="M0 0H9V${50 + n % 20}H0z"/></defs>${`<use href="#s${n}k${k}" fill="#0ff"/>`.repeat(shapes)}</svg>`).join(''); };
    draw();
    const all = (window.__tab2vr as unknown as { ui: { drawings: { reading(): Generator<void, { drawings: Array<{ y: number; shapes: unknown[] }> }> } } }).ui.drawings.reading();
    for (;;) { const step = all.next(); if (step.done) return step.value.drawings.filter((d) => Math.abs(d.y - 300) < 5).map((d) => d.shapes.length); draw(); }
  });
  expect(read).toEqual([2, 2, 30, 2]);
  expect(await errors(page)).toEqual([]);
});

test('a gauge that a page fills with a gradient says in VR how full it is: a bar, a ring, a button that loads, a bar over nothing', async ({ page }) => {
  await open(page, 'ui=none');
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<style>#gauges>*{position:fixed;z-index:1;border:0;background:var(--g)}</style><div id="gauges" style="--k:.25">
    <div style="left:100px;top:300px;width:200px;height:20px;--g:linear-gradient(90deg,#fa0 calc(var(--k)*100%),#024 0)"></div>
    <div style="left:100px;top:360px;width:80px;height:80px;border-radius:50%;--g:conic-gradient(#f0a calc(var(--k)*360deg),#042 0)"></div>
    <button aria-label="Dash" style="left:220px;top:360px;width:80px;height:80px;border-radius:50%;--g:conic-gradient(#a0f calc(var(--k)*360deg),#420 0)"></button>
    <div style="left:100px;top:470px;width:200px;height:20px;--g:linear-gradient(to right,#af0 calc(var(--k)*100%),transparent 0)"></div><b style="left:100px;top:500px">SPEED 88</b></div>`));
  await enterVrByKey(page);
  /** How much of each is full. The last one has nothing where it is empty: it is measured by the first, which is as large. */
  const full = () => page.evaluate(() => {
    const n = [0, 0, 0, 0, 0, 0, 0], colors = [[255, 170, 0], [0, 34, 68], [255, 0, 170], [0, 68, 34], [170, 0, 255], [68, 34, 0], [170, 255, 0]];
    for (const { ctx } of (window.__tab2vr as unknown as { ui: { screen: { tiles: Array<{ ctx: CanvasRenderingContext2D }> } } }).ui.screen.tiles) {
      const { data } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
      for (let i = 0; i < data.length; i += 4) { if (data[i + 3]! < 250) continue; const c = colors.findIndex((o) => o.every((v, k) => Math.abs(v - data[i + k]!) < 4)); if (c >= 0) n[c]!++; }
    }
    return [n[0]! / (n[0]! + n[1]!), n[2]! / (n[2]! + n[3]!), n[4]! / (n[4]! + n[5]!), n[6]! / (n[0]! + n[1]!)].map((v) => Math.round(v * 20) / 20);
  });
  for (const k of [0.25, 0.75]) {
    await page.evaluate((k) => document.getElementById('gauges')!.style.setProperty('--k', `${k}`), k);
    await expect.poll(full, { timeout: 15_000 }).toEqual([k, k, k, k]);
  }
  expect(await errors(page)).toEqual([]);
});

test('the buttons and cards of a page look in VR as they do on it: an edge around words over the game, colours that go over into each other', async ({ page }) => {
  await open(page, 'ui=none');
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<style>#look>*{position:fixed;z-index:1;border:0;width:200px;height:60px;font-size:16px;color:#fff}</style><div id="look">
    <button style="left:100px;top:300px;background:none;border:2px solid #0f8">CONTINUE</button>
    <button style="left:100px;top:370px;background:linear-gradient(90deg,#f00,#00f)">NEW GAME<b style="position:absolute;left:8px;top:8px;width:20px;height:20px;background:#0ff"></b></button>
    <div style="left:100px;top:440px;background:radial-gradient(circle closest-side,#ff0,#060)">HANGAR</div></div>`));
  await enterVrByKey(page);
  /** Pixels of the edge; of both ends of the button; of the card between its middle and its rim, and of the rim; of the badge on the button. */
  const seen = () => page.evaluate(() => {
    const n = [0, 0, 0, 0, 0, 0], colors = [[0, 255, 136], [240, 0, 15], [15, 0, 240], [128, 178, 0], [0, 102, 0], [0, 255, 255]];
    for (const { ctx } of (window.__tab2vr as unknown as { ui: { screen: { tiles: Array<{ ctx: CanvasRenderingContext2D }> } } }).ui.screen.tiles) {
      const { data } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
      for (let i = 0; i < data.length; i += 4) { if (data[i + 3]! < 200) continue; colors.forEach((o, c) => { if (o.every((v, k) => Math.abs(v - data[i + k]!) < 12)) n[c]!++; }); }
    }
    return n.map((v) => v > 40);
  });
  await expect.poll(seen, { timeout: 15_000 }).toEqual([true, true, true, true, true, true]);
  expect(await errors(page)).toEqual([]);
});

test('a choice at the side is a menu, a switch of two is not', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (names: string[]) => page.evaluate((names) => {
    document.getElementById('choice')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="choice" style="position:fixed;left:10px;top:200px;pointer-events:none">${names.map((n) => `<label style="display:block;pointer-events:auto"><input type="radio" name="side" style="opacity:0;position:absolute">${n}</label>`).join('')}</div>`);
  }, names);
  await show(['Slow', 'Fast']);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud', texts: 2 });
  await show(['White', 'Black', 'Neither']);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  expect(await errors(page)).toEqual([]);
});

test('a menu at the side is a menu, buttons of the HUD are not', async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `
      <div style="position:fixed;left:0;top:0;z-index:1000;font-size:24px;color:#fff"><button id="go" hidden>Start the raid</button><br><button>Camera</button><button>Lights</button><button>Horn</button><p>Speed 80</p></div>`); });
  });
  await open(page, '');
  await enterVrByKey(page);
  await expect.poll(() => screen(page), { timeout: 10_000 }).toMatchObject({ state: 'hud' });
  await page.evaluate(() => { document.querySelector<HTMLElement>('#go')!.hidden = false; });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  expect(await errors(page)).toEqual([]);
});

test('buttons far apart at one edge are a HUD, the same ones close together are a menu', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (tops: number[]) => page.evaluate((tops) => {
    document.getElementById('news')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="news">${['A call for help', 'Fly 3 rings', 'Explorer, shield 100%'].map((n, i) => `<button style="position:fixed;z-index:1000;left:40px;top:${tops[i]}%;width:20%;height:14%;padding:0">${n}</button>`).join('')}</div>`);
  }, tops);
  await show([12, 28, 78]);
  await page.waitForTimeout(600);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud' });
  await show([12, 28, 44]);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  expect(await errors(page)).toEqual([]);
});

test('a list of large buttons at the side is a menu while the keys choose from it, small tools are not', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (height: number, focus: boolean) => page.evaluate(([height, focus]) => {
    document.getElementById('list')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="list" style="position:fixed;left:10px;top:120px">${['Route', 'Missions', 'Weather', 'Garage', 'Records', 'Sound'].map((n) => `<button style="display:block;height:${height}px;padding:0">${n}</button>`).join('')}</div>`);
    if (focus) document.querySelector<HTMLElement>('#list button')!.focus();
  }, [height, focus] as const);
  await show(24, true);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud' });
  await show(50, false);
  await page.waitForTimeout(600);
  expect(await screen(page)).toMatchObject({ state: 'hud' });
  await show(50, true);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  expect(await errors(page)).toEqual([]);
});

test('a result right on the picture is a menu when the page puts the keys on "Ride again", a row of tools that was clicked is not', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (words: string[]) => page.evaluate((words) => {
    document.getElementById('row')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="row" style="position:fixed;left:40px;bottom:60px;z-index:1000">${words.map((n) => `<button style="height:30px">${n}</button>`).join('')}</div>`);
  }, words);
  await show(['Restart', 'Camera', 'Sound']);
  await page.locator('#row button').first().click();
  await page.waitForTimeout(3600); // for 3 s after the mouse has moved everything is shown, as in a menu
  expect(await screen(page)).toMatchObject({ state: 'hud' });
  await show(['Ride again', 'Records', 'Menu']);
  await page.waitForTimeout(600);
  expect(await screen(page)).toMatchObject({ state: 'hud' });
  await page.keyboard.press('Shift');
  await page.evaluate(() => document.querySelector<HTMLElement>('#row button')!.focus());
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  expect(await errors(page)).toEqual([]);
});

test('a large heading over the button that has the keys is a menu, small words over it or a button elsewhere are not', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (title: string, size: number, left = 0) => page.evaluate(([title, size, left]) => {
    document.getElementById('row')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="row" style="position:fixed;left:60px;bottom:120px;z-index:1000;color:#fff"><h2 style="margin:0 0 20px;font-size:${size}px;line-height:1">${title}</h2><button style="height:44px;margin-left:${left}px">Go on</button></div>`);
    document.querySelector<HTMLElement>('#row button')!.focus();
  }, [title, size, left] as const);
  for (const [title, size, left] of [['Lap 2', 14, 0], ['Paused', 50, 400]] as const) {
    await show(title, size, left);
    await page.waitForTimeout(600);
    expect(await screen(page)).toMatchObject({ state: 'hud' });
  }
  await show('Paused', 50);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  await page.evaluate(() => document.querySelector<HTMLElement>('#row button')!.blur());
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud' });
  expect(await errors(page)).toEqual([]);
});

test('how far he came, large, and "Run again" under it is a menu for the ray, a "Restart" at the edge during play is not', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (top: number, says: string, size: number, button: string) => page.evaluate(([top, says, size, button]) => {
    document.getElementById('end')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="end" style="position:fixed;left:0;right:0;top:${top}px;z-index:1000;color:#fff;text-align:center;pointer-events:none"><p style="margin:0 0 20px;font-size:${size}px;line-height:1">${says}</p><button style="width:160px;height:36px;pointer-events:auto">${button}</button></div>`);
  }, [top, says, size, button] as const);
  for (const [top, says, size, button] of [[600, '212', 50, 'Restart'], [250, 'Lap 2', 14, 'Restart'], [250, '22 m', 50, 'Horn']] as const) {
    await show(top, says, size, button);
    await page.waitForTimeout(600);
    expect(await screen(page), `${says} ${button}`).toMatchObject({ state: 'hud' });
  }
  await show(250, '22 m', 50, 'Run again');
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  // The page has drawn all its letters, and says in the labels what they are (Wrong Way Chicken).
  const draw = (tall: number) => page.evaluate((tall) => {
    document.getElementById('end')?.remove();
    const plate = (w: number, h: number) => `<svg viewBox="0 0 ${w} ${h}" style="display:block;width:${w}px;height:${h}px"><rect width="${w}" height="${h}" fill="#fff"/></svg>`;
    document.body.insertAdjacentHTML('beforeend', `<div id="end" style="position:fixed;inset:0;z-index:1000;pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding-top:90px"><span role="img" aria-label="22 metres">${plate(120, tall)}</span><button aria-label="Run again" style="pointer-events:auto;padding:0;border:0;background:none">${plate(230, 44)}</button></div>`);
  }, tall);
  await draw(14);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud' });
  await draw(60);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  expect(await errors(page)).toEqual([]);
});

test('a screen with the page\'s keys and a way back under them is a menu that the ray can leave, the same keys during play are not', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (size: number, button: string) => page.evaluate(([size, button]) => {
    document.getElementById('keys')?.remove();
    const rows = [['A', 'left'], ['D', 'right'], ['W', 'pump for speed'], ['C', 'camera'], ['R', 'start over'], ['M', 'sound']].map(([key, says]) => `<dt style="float:left;clear:left"><kbd>${key}</kbd></dt><dd style="margin:0 0 14px 60px">${says}</dd>`).join('');
    document.body.insertAdjacentHTML('beforeend', `<div id="keys" style="position:fixed;inset:0;z-index:1000;color:#fff;pointer-events:none;padding:40px 60px;font-size:17px"><h2 style="margin:0 0 30px;font-size:${size}px;line-height:1">controls</h2><dl>${rows}</dl>${button}</div>`);
    document.querySelector('#keys button')?.addEventListener('click', () => { document.getElementById('keys')!.remove(); });
  }, [size, button] as const);
  const back = (says: string, height: number) => `<button style="pointer-events:auto;height:${height}px;width:160px;padding:0;border:0;font-size:12px">${says}</button>`;
  for (const [size, button] of [[60, ''], [14, back('back', 44)], [60, back('back', 16)], [60, back('horn', 44)]] as const) {
    await show(size, button);
    await page.waitForTimeout(700);
    expect(await screen(page), `${size} ${button}`).toMatchObject({ state: 'hud' });
  }
  await show(60, back('back', 44));
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  await aimAt(page, page.locator('#keys button'));
  await pull(page);
  await expect.poll(() => page.evaluate(() => !document.getElementById('keys')), 'back has been pressed').toBe(true);
  await expect.poll(async () => (await screen(page))!.state, 'no menu is left').not.toBe('menu');
  expect(await errors(page)).toEqual([]);
});

test('a button that starts the game says so also with its key in it, and without it the same buttons are no menu', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (go: string) => page.evaluate((go) => {
    document.getElementById('dock')?.remove();
    const button = (says: string) => `<button style="pointer-events:auto;height:34px;padding:0 16px;border:0;border-radius:99px">${says}</button>`;
    document.body.insertAdjacentHTML('beforeend', `<div id="dock" style="position:fixed;inset:0;z-index:1000;pointer-events:none"><div style="position:absolute;left:60px;bottom:90px;display:flex;gap:8px">${['Island', 'Ocean', 'Easy', 'Hard', go].map(button).join('')}</div></div>`);
    [...document.querySelectorAll('#dock button')].at(-1)!.addEventListener('click', () => { document.getElementById('dock')!.remove(); });
  }, go);
  await show('Horn<kbd>Space</kbd>');
  await page.waitForTimeout(700);
  expect(await screen(page)).toMatchObject({ state: 'hud' });
  await show('Start<kbd>Space</kbd>');
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  await aimAt(page, page.locator('#dock button').last());
  await pull(page);
  await expect.poll(() => page.evaluate(() => !document.getElementById('dock')), 'the game has begun').toBe(true);
  await expect.poll(async () => (await screen(page))!.state, 'no menu is left').not.toBe('menu');
  expect(await errors(page)).toEqual([]);
});

test('the menu goes as soon as the game has caught the mouse, not after a reading of the page, and the HUD comes after it without the menu', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `<p id="score" style="position:fixed;left:20px;top:20px;color:#fff">Score 7</p><div id="pause" style="position:fixed;inset:0;z-index:1000;background:#000c;color:#fff;font-size:8px">${Array.from({ length: 500 }, (_, i) => `<span style="display:inline-block;width:40px">w${i}</span>`).join('')}<button style="width:300px;height:60px">Resume</button></div>`);
  });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  const caught = await page.evaluate(async () => {
    const { ui } = (globalThis as any).__tab2vr, before = [ui.state, !!ui.visible, ui.menu];
    const change = new Promise((r) => document.addEventListener('pointerlockchange', () => { document.getElementById('pause')!.remove(); r([ui.state, !!ui.visible, ui.menu]); }, { once: true }));
    await document.querySelector<HTMLElement>('canvas[data-engine]')!.requestPointerLock();
    return [before, await change];
  });
  expect(caught).toEqual([['menu', true, true], ['empty', false, false]]);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud', texts: 1 });
  expect(await errors(page)).toEqual([]);
});

test('a menu that is closed with the real mouse goes with it, and does not come back while the mouse has just been used', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;left:20px;top:20px;color:#fff">Score 7</p><div id="pause" style="position:fixed;inset:0;z-index:1000;background:#000c;color:#fff"><h1>Paused</h1><button id="on" style="font-size:40px">Resume</button><button style="font-size:40px">Settings</button></div>');
    document.getElementById('on')!.addEventListener('click', () => { document.getElementById('pause')!.remove(); void document.querySelector<HTMLElement>('canvas[data-engine]')!.requestPointerLock(); });
  });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  await page.evaluate(() => {
    const { ui } = (globalThis as any).__tab2vr, seen: string[] = (globalThis as any).seen = [];
    document.addEventListener('pointerlockchange', () => setInterval(() => { if (seen.at(-1) !== ui.state) seen.push(ui.state); }, 5), { once: true });
  });
  await page.locator('#on').click();
  await expect.poll(() => page.evaluate(() => (globalThis as any).seen.at(-1)), { timeout: 10000 }).toBe('hud');
  expect(await page.evaluate(() => (globalThis as any).seen)).not.toContain('menu');
  expect(await errors(page)).toEqual([]);
});

test('a press on a button of the menu goes through, also when the game catches the mouse for it and gives it back at once', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="pause" style="position:fixed;inset:0;z-index:1000;background:#000c;color:#fff"><h1>Paused</h1><button id="on" style="font-size:40px">Go on</button><button style="font-size:40px">Settings</button></div>');
    const seen: string[] = (globalThis as any).seen = [], canvas = document.querySelector<HTMLElement>('canvas[data-engine]')!, pause = document.getElementById('pause')!;
    document.addEventListener('mousedown', () => { if (!document.pointerLockElement) void canvas.requestPointerLock(); });
    document.addEventListener('pointerlockchange', () => { seen.push(document.pointerLockElement ? 'caught' : 'free'); if (document.pointerLockElement && pause.isConnected) document.exitPointerLock(); });
    document.getElementById('on')!.addEventListener('click', () => { seen.push('click'); pause.remove(); });
  });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  await aimAt(page, page.locator('#on'));
  await button(page, 'trigger', 1);
  await expect.poll(() => page.evaluate(() => (globalThis as any).seen)).toEqual(['caught', 'free']);
  await page.waitForTimeout(300);
  await button(page, 'trigger', 0);
  await expect.poll(() => page.evaluate(() => (globalThis as any).seen)).toEqual(['caught', 'free', 'click']);
  expect(await errors(page)).toEqual([]);
});

test('a mark on a thing of the world is no menu, also when it is picked and straight ahead; one that is picked in a list is', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (layer: string, x: number, y: number) => page.evaluate(([layer, x, y]) => {
    document.getElementById('marks')?.remove();
    const mark = (name: string, x: number, y: number, picked = '') => `<button class="${picked}" style="position:absolute;left:0;top:0;width:34px;height:34px;pointer-events:auto;cursor:pointer;transform:translate(${x}px,${y}px)"><span style="position:absolute;top:40px;left:0">${name}</span></button>`;
    document.body.insertAdjacentHTML('beforeend', `<div id="marks" style="position:fixed;left:0;top:0;z-index:1000;color:#fff;${layer}">${mark('Moon', 200, 90)}${mark('Harbour', x, y, 'selected')}${mark('Wreck', 1010, 240)}</div>`);
  }, [layer, x, y] as const);
  const { width, height } = page.viewportSize()!, places = [[width * 0.6, height * 0.4], [width / 2 - 17, height / 2 - 17]] as const;
  for (const layer of ['right:0;bottom:0;pointer-events:none', '']) for (const [x, y] of places) {
    await show(layer, x, y);
    await expect.poll(async () => (await screen(page)).texts).toBeGreaterThan(2);
    await page.waitForTimeout(600);
    expect(await screen(page)).toMatchObject({ state: 'hud' });
  }
  // What hangs on it as well: it says what can be done there, and one of that is picked. A panel that the page has moved has a list in it.
  const hang = (size: number) => page.evaluate(([size, x, y]) => {
    document.getElementById('marks')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="marks" style="position:fixed;inset:0;z-index:1000;color:#fff;pointer-events:none"><div style="position:absolute;left:0;top:0;width:${size}px;height:${size}px;transform:translate(${x}px,${y}px)"><button class="selected" style="position:absolute;left:10px;top:10px;pointer-events:auto;cursor:pointer">Dock</button></div></div>`);
  }, [size, ...places[0]] as const);
  await hang(34);
  await expect.poll(async () => (await screen(page)).texts).toBe(1);
  await page.waitForTimeout(600);
  expect(await screen(page)).toMatchObject({ state: 'hud' });
  await hang(height * 0.3);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  await page.evaluate(() => document.getElementById('marks')!.remove());
  await show('right:0;bottom:0', ...places[0]);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  expect(await errors(page)).toEqual([]);
});

test('a picked mark with many words beside it is no menu near the middle; the same words that are no mark are one', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (name: string, place: (x: number, y: number) => string) => page.evaluate(([name, at]) => {
    document.getElementById('marks')?.remove();
    const line = (html: string) => `<div style="white-space:nowrap">${html}</div>`;
    const words = `<em>Harbour</em>${line('3.68 km')}${line('<kbd>F</kbd> <span>Auto-dock</span>')}${line('<kbd>Enter</kbd> <span>Manual dock</span>')}${line('<span>Trade</span> <span>Repair</span>')}`;
    document.body.insertAdjacentHTML('beforeend', `<div id="marks" style="position:fixed;inset:0;z-index:1000;color:#fff;pointer-events:none"><button class="${name}" style="position:absolute;width:34px;height:34px;padding:0;pointer-events:auto;${at}"><div style="position:absolute;left:17px;top:17px;width:177px;transform:translate(-50%,-50%) translate(20px,-78px)">${words}</div></button></div>`);
  }, [name, place(page.viewportSize()!.width * 0.6, page.viewportSize()!.height * 0.5)] as const);
  await show('selected', (x, y) => `left:0;top:0;transform:translate(${x}px,${y}px)`);
  await expect.poll(async () => (await screen(page)).texts).toBeGreaterThan(5);
  await page.waitForTimeout(600);
  expect(await screen(page)).toMatchObject({ state: 'hud' });
  await show('', (x, y) => `left:${x}px;top:${y}px`);
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  expect(await errors(page)).toEqual([]);
});

test('a button that starts the game is known behind the key that is drawn on it', async ({ page }) => {
  await open(page, 'ui=none');
  await enterVrByKey(page);
  const show = (first: string) => page.evaluate((first) => {
    document.getElementById('row')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="row" style="position:fixed;left:40px;bottom:60px;z-index:1000">${[first, 'Taipei', 'Hong Kong'].map((n) => `<button style="height:30px">${n}</button>`).join('')}</div>`);
  }, first);
  await show('<kbd>A</kbd>Horn');
  await page.waitForTimeout(600);
  expect(await screen(page)).toMatchObject({ state: 'hud' });
  await show('<kbd><i>A</i></kbd>Start from here');
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  expect(await errors(page)).toEqual([]);
});

test('two large buttons at the side are a menu if one of them starts the game', async ({ page }) => {
  await page.addInitScript(() => {
    const button = 'style="display:block;width:410px;height:70px"';
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `
      <div style="position:fixed;left:40px;top:300px;z-index:1000;font-size:24px;color:#fff"><button id="first" ${button}>Lights</button><button ${button}>Watch a demo</button><p>Speed 80</p></div>`); });
  });
  await open(page, '');
  await enterVrByKey(page);
  await expect.poll(() => screen(page), { timeout: 10_000 }).toMatchObject({ state: 'hud' });
  await page.evaluate(() => { document.querySelector('#first')!.textContent = 'Играть'; });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  await page.evaluate(() => { document.querySelector<HTMLElement>('#first')!.style.cssText = 'display:block;width:60px;height:30px'; });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud' });
  expect(await errors(page)).toEqual([]);
});

test('a title at the side with two buttons in a row is a menu if one of them starts the game', async ({ page }) => {
  await page.addInitScript(() => {
    const button = 'style="width:180px;height:56px"';
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `
      <div id="title" style="position:fixed;left:77px;top:250px;width:550px;height:410px;z-index:1000;font-size:24px;color:#fff"><h1>Rally</h1><div style="display:flex;gap:12px"><button id="first" ${button}>Lights</button><button ${button}>Watch a demo</button></div></div>`); });
  });
  await open(page, '');
  await enterVrByKey(page);
  await expect.poll(() => screen(page), { timeout: 10_000 }).toMatchObject({ state: 'hud' });
  await page.evaluate(() => { document.querySelector('#first')!.textContent = 'Start the stage'; });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  // As small as a row of tools, or a part of the HUD that lets the mouse through to the game.
  await page.evaluate(() => { document.querySelector<HTMLElement>('#title')!.style.height = '120px'; });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud' });
  await page.evaluate(() => { document.querySelector<HTMLElement>('#title')!.style.cssText += ';height:410px;pointer-events:none'; for (const b of document.querySelectorAll<HTMLElement>('#title button')) b.style.pointerEvents = 'auto'; });
  await page.waitForTimeout(800);
  expect(await screen(page)).toMatchObject({ state: 'hud' });
  expect(await errors(page)).toEqual([]);
});

test('arrows to choose with and a button that takes the choice are a menu, arrows alone are not', async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `
      <div style="position:fixed;left:10px;bottom:10px;z-index:1000;font-size:24px;color:#fff"><button aria-label="Previous car">❮</button><button id="next" aria-label="Next car">❯</button><button id="take">Lights</button><p>Speed 80</p></div>`); });
  });
  await open(page, '');
  await enterVrByKey(page);
  await expect.poll(() => screen(page), { timeout: 10_000 }).toMatchObject({ state: 'hud' });
  await page.evaluate(() => { document.querySelector('#take')!.textContent = 'RACE ❯'; });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'menu' });
  await page.evaluate(() => { document.querySelector<HTMLElement>('#next')!.hidden = true; });
  await expect.poll(() => screen(page)).toMatchObject({ state: 'hud' });
  expect(await errors(page)).toEqual([]);
});

async function enterVrByKey(page: Page): Promise<void> {
  await page.keyboard.press('Alt+v');
  await expect.poll(() => page.evaluate(() => window.__tab2vr.frameStats.frames)).toBeGreaterThan(10);
}

test('a key that hangs on a button is seen, and has the name of what presses it while the page has the mouse', async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `<style>.cap[data-key]::before{content:attr(data-key);display:inline-block;min-width:18px;margin-right:9px;padding:1px 7px;border:1px solid #fff;border-radius:4px;background:#333;font:700 12px/18px sans-serif}
      .icon::before{content:"\\e001"}.far::after{content:"New";position:absolute;right:0}</style><div id="told" style="position:fixed;left:0;right:0;top:300px;text-align:center;color:#fff;font:24px sans-serif">
      <button class="cap" data-key="Space">Respawn</button><button aria-keyshortcuts="Space Enter"><small>SPACE</small> <span>Skip</span></button><p class="icon">Map</p><p class="far">Shop</p></div>`); });
  });
  await open(page, 'ui=none');
  await page.evaluate(() => {
    const { ui } = window.__tab2vr as unknown as { ui: { hints: { constructor: new (p: object) => unknown }; setControls: () => void } };
    ui.setControls = () => {};
    ui.hints = new ui.hints.constructor({ keys: { x: 'Space' } }) as typeof ui.hints;
  });
  await enterVr(page);
  const drawn = () => page.evaluate(() => {
    const { ui } = window.__tab2vr as unknown as { ui: { drawn: string } };
    return ui.drawn ? (JSON.parse(ui.drawn) as [0, 0, 0, 0, { items: Array<{ text: string; x: number; w: number; own: boolean }>; boxes: Array<{ kind: string; x: number; w: number }> }])[4] : { items: [], boxes: [] };
  });
  const words = async () => (await drawn()).items.filter((i) => !i.own).map((i) => i.text).sort().join(' ');
  await expect.poll(words, 'the ray presses it').toBe('Map Respawn SPACE Shop Skip Space');
  const { items, boxes } = await drawn(), key = items.find((i) => i.text === 'Space')!, name = items.find((i) => i.text === 'Respawn')!, button = boxes.find((b) => b.kind === 'button' && b.x <= key.x && b.x + b.w >= name.x + name.w);
  expect(name.x - key.x - key.w, 'in front of the word: its padding, edge and margin').toBeGreaterThan(12);
  expect(name.x - key.x - key.w).toBeLessThan(22);
  expect(button, 'both are on the button').toBeTruthy();
  await page.evaluate(() => { Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.body }); document.querySelector('#told p')!.textContent = 'Maps'; });
  await expect.poll(words, 'nothing but the button of the controller does').toBe('Maps Respawn Shop Skip X X');
  expect(await errors(page)).toEqual([]);
});

test('buttons of a HUD: the key under the name becomes the button of the controller, and the ring around it still shows what loads (Arrakeen)', async ({ page }, info) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `<style>
      #hud button { position:absolute; bottom:20px; width:92px; height:92px; border:0; border-radius:50%; color:#fff; font:16px sans-serif }
      #hud button::before { content:""; position:absolute; inset:5px; border-radius:50%; background:rgba(26,18,12,.82) }
      #hud button span { position:relative } #hud small { display:block; font-size:12px }</style>
      <div id="hud" style="position:fixed;inset:0;pointer-events:none">
      <button style="right:120px;background:conic-gradient(rgb(255,154,69) 360deg, rgba(13,10,8,.6) 0deg)"><span>Dive<small>S</small></span></button>
      <button style="right:20px;background:conic-gradient(rgb(255,154,69) 180deg, rgba(13,10,8,.6) 0deg)"><span>Surge<small>Space</small></span></button>
      <p style="position:absolute;left:20px;bottom:20px;color:#fff;font:20px sans-serif"><b>High</b><i> view</i></p></div>`); });
  });
  await open(page, 'ui=none');
  await page.evaluate(() => {
    const { ui } = window.__tab2vr as unknown as { ui: { hints: { constructor: new (p: object) => unknown }; setControls: () => void } };
    ui.setControls = () => {};
    ui.hints = new ui.hints.constructor({ keys: { 'left-stick-down': 'KeyS', 'right-grip': 'Space' } }) as typeof ui.hints;
  });
  const before = await page.locator('#hud').innerHTML();
  await enterVr(page);
  type Drawn = [0, 0, 0, 0, { items: Array<{ text: string; x: number; w: number; own: boolean }>; boxes: Array<{ kind: string; own: boolean; x: number; w: number; gauge?: { stops: unknown[] }; face?: { x: number; w: number } }> }];
  const drawn = () => page.evaluate(() => { const { ui } = window.__tab2vr as unknown as { ui: { drawn: string } }; return ui.drawn ? (JSON.parse(ui.drawn) as unknown[])[4] : { items: [], boxes: [] }; }) as Promise<Drawn[4]>;
  await expect.poll(async () => (await drawn()).items.filter((i) => !i.own).map((i) => i.text).join(' ')).toBe('Dive Left stick ↓ Surge Right grip High view');
  const { items, boxes } = await drawn(), rings = boxes.filter((b) => !b.own && b.kind === 'button');
  expect(rings.map((b) => [Math.round(b.face!.x), Math.round(b.face!.w), !!b.gauge])).toEqual([[5, 82, true], [5, 82, true]]);
  const key = items.find((i) => i.text === 'Left stick ↓')!;
  expect(Math.abs(key.x + key.w / 2 - rings[0]!.x - rings[0]!.w / 2), 'in the middle of its button').toBeLessThan(2);
  expect(key.w).toBeLessThanOrEqual(rings[0]!.w);
  const [high, view] = ['High', 'view'].map((t) => items.find((i) => i.text === t)!);
  expect(view!.x, 'the space between two words').toBeGreaterThan(high!.x + high!.w + 2);
  await info.attach('hud', { body: await page.screenshot(), contentType: 'image/png' });
  expect(await page.locator('#hud').innerHTML()).toBe(before);
  expect(await errors(page)).toEqual([]);
});

test('hints of the page name the buttons of the controllers, on the screen in VR only', async ({ page }, info) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `<div id="hints" style="position:fixed;left:0;right:0;top:300px;text-align:center;color:#fff;font:24px sans-serif">
      <p aria-selected="true"><span class="hud-key">LMB</span> <span id="what">Shoot</span></p><p id="line">Space to climb</p><p>East <span>E</span></p>
      <p style="width:150px;margin:auto">Hold E at the bus for 4 seconds to fit it</p><button>Start <kbd>E</kbd></button></div>`); });
  });
  await open(page, 'ui=none');
  await page.evaluate(() => {
    const { ui } = window.__tab2vr as unknown as { ui: { hints: { constructor: new (p: object) => unknown }; setControls: () => void } };
    ui.setControls = () => {}; // the page has no profile: what is found out about it must not replace these
    ui.hints = new ui.hints.constructor({ keys: { a: 'KeyE', 'right-trigger': 'Mouse0', 'right-stick-up': 'Space' } }) as typeof ui.hints;
  });
  const before = await page.locator('#hints').innerHTML();
  await enterVr(page);
  const texts = () => page.evaluate(() => {
    const { ui } = window.__tab2vr as unknown as { ui: { drawn: string } };
    return ui.drawn ? (JSON.parse(ui.drawn) as [0, 0, 0, 0, { items: Array<{ text: string; x: number; w: number; own: boolean }> }])[4].items.filter((i) => !i.own) : [];
  });
  await expect.poll(async () => (await texts()).map((i) => i.text).join(' ')).toBe('Right trigger Shoot Right stick ↑ to climb East E Hold A at the bus for 4 seconds to fit it Start E');
  const [name, what] = await texts();
  expect(what!.x, 'room for the longer name').toBeGreaterThanOrEqual(name!.x + name!.w);
  await info.attach('hints', { body: await page.screenshot(), contentType: 'image/png' });
  expect(await page.locator('#hints').innerHTML()).toBe(before);
  expect(await errors(page)).toEqual([]);
});

test('a counter that changes while the page is read, or a list written anew, does not take the rest of the page away', async ({ page }) => {
  await open(page, 'ui=menu');
  await page.evaluate(() => {
    const row = (i: number) => `<div><span>row ${i} </span><b>${Math.random().toFixed(3)}</b></div>`;
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;top:0;width:300px;font:8px/9px sans-serif;color:#fff';
    box.innerHTML = '<section id="list"></section><p id="count">0</p><p>the last words</p>';
    document.body.append(box);
    const write = () => { document.querySelector('#list')!.innerHTML = Array.from({ length: 60 }, (_, i) => row(i)).join(''); document.querySelector('#count')!.textContent = String(performance.now()); };
    const { port1, port2 } = new MessageChannel(); // more often than any piece of the reading
    port1.onmessage = () => { write(); setTimeout(() => port2.postMessage(0), 1); };
    write(); port2.postMessage(0);
  });
  await enterVr(page);
  const read = () => page.evaluate(() => {
    const { ui } = window.__tab2vr as unknown as { ui: { looks: number; last: { items: Array<{ text: string }> } | null } }, texts = ui.last?.items.map((i) => i.text) ?? [];
    return { looks: ui.looks, last: texts.filter((t) => t === 'the last words').length, rows: texts.filter((t) => /^row 59/.test(t)).length };
  });
  await expect.poll(async () => (await read()).last, { timeout: 15_000 }).toBe(1);
  const seen = new Map<number, string>();
  while (seen.size < 8) { const { looks, last, rows } = await read(); seen.set(looks, `${last} ${rows}`); await page.waitForTimeout(20); }
  expect([...new Set(seen.values())], 'every look finds each of them once').toEqual(['1 1']);
  expect(await errors(page)).toEqual([]);
});

test('a light that shines in over the edge of the HUD ends softly in the headset, a plate at that edge does not', async ({ page }) => {
  await open(page, 'ui=hud');
  await page.evaluate(() => {
    const c = document.createElement('canvas'), g = c.getContext('2d')!;
    Object.assign(c, { width: innerWidth, height: innerHeight });
    c.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:5';
    document.body.append(c);
    const draw = () => {
      g.clearRect(0, 0, c.width, c.height);
      const light = g.createRadialGradient(0, 300, 0, 0, 300, 260);
      light.addColorStop(0, 'rgba(200,30,10,.7)'); light.addColorStop(1, 'rgba(200,30,10,0)');
      g.fillStyle = light; g.fillRect(0, 0, 300, 600);
      g.fillStyle = '#0a0'; g.fillRect(0, 620, 160, 60);
      g.fillStyle = '#fff'; g.font = '30px sans-serif'; g.fillText('+80', 30, 660);
      requestAnimationFrame(draw);
    };
    draw();
  });
  await enterVr(page);
  // A game that has caught the mouse is played: what is over it is its HUD.
  await page.evaluate(() => void document.querySelector<HTMLElement>('canvas[data-engine]')!.requestPointerLock());
  await expect.poll(() => screen(page), { timeout: 15_000 }).toMatchObject({ state: 'hud' });
  // How strong the strongest pixel is in the first columns of what hangs at the left edge, and further in: of the light, and of the plate.
  const seen = () => page.evaluate(() => {
    type Piece = { canvas: HTMLCanvasElement; from?: { x: number; y: number; w: number; h: number }; x: number };
    const pieces = ((window.__tab2vr as unknown as { ui: { last?: { pictures?: Piece[] } } }).ui.last?.pictures ?? []).filter((p) => p.from && p.x < 20);
    const out = { light: [0, 0], plate: [0, 0] };
    for (const { canvas, from } of pieces) {
      const k = document.createElement('canvas'), w = k.width = Math.floor(from!.w), h = k.height = Math.floor(from!.h), t = k.getContext('2d')!;
      t.drawImage(canvas, from!.x, from!.y, w, h, 0, 0, w, h);
      const { data } = t.getImageData(0, 0, w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, a = data[o + 3]!, into = data[o]! > 100 && data[o + 1]! < 90 ? out.light : data[o + 1]! > 100 && data[o]! < 60 ? out.plate : null;
        if (into) { const at = x < 3 ? 0 : 1; into[at] = Math.max(into[at]!, a); }
      }
    }
    return out;
  });
  await expect.poll(async () => { const { light, plate } = await seen(); return Math.min(light[1]!, plate[1]!); }, { timeout: 15_000 }).toBeGreaterThan(90);
  const { light, plate } = await seen();
  expect(light[0], 'the light ends little by little').toBeLessThan(40);
  expect(plate[0], 'the plate is all there').toBeGreaterThan(200);
  expect(await errors(page)).toEqual([]);
});

test('a slider and a row of cards that hold the pointer follow the ray, and hold it no longer than the press', async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', `
      <div style="position:fixed;inset:0;z-index:1000;background:#123;color:#fff;font-size:24px"><h1>Settings</h1><button>Play</button>
      <div id="volume" style="position:absolute;left:300px;top:200px;width:400px;height:40px;background:#456;cursor:ew-resize"></div>
      <div id="cards" style="position:absolute;left:300px;top:400px;width:400px;height:120px;background:#456"><button id="card" style="width:200px;height:120px">Desert</button></div></div>`);
      const said: string[] = [], volume = document.getElementById('volume')!, cards = document.getElementById('cards')!;
      Object.assign(window, { said });
      const set = (e: PointerEvent) => { volume.dataset.value = String(Math.round((e.clientX - 300) / 4)); };
      volume.onpointerdown = (e) => { volume.setPointerCapture(e.pointerId); set(e); };
      volume.onpointermove = (e) => { if (volume.hasPointerCapture(e.pointerId)) set(e); };
      cards.onpointerdown = (e) => cards.setPointerCapture(e.pointerId);
      cards.onpointerup = (e) => { if (cards.hasPointerCapture(e.pointerId)) said.push('chosen'); };
      for (const type of ['gotpointercapture', 'lostpointercapture', 'click']) cards.addEventListener(type, (e) => said.push(type + ' ' + (e.target as Element).id));
    });
  });
  await open(page, '');
  const native = await page.evaluate(() => String(Object.getOwnPropertyDescriptor(Element.prototype, 'hasPointerCapture')!.value));
  await enterVrByKey(page);
  await expect.poll(() => screen(page), { timeout: 10_000 }).toMatchObject({ state: 'menu' });
  const value = () => page.evaluate(() => Number(document.getElementById('volume')!.dataset.value));
  await aim(page, 380, 220);
  await button(page, 'trigger', 1);
  await expect.poll(value).toBeGreaterThan(15);
  expect(await value()).toBeLessThan(25);
  await aim(page, 620, 300); // past its edge
  expect(await value()).toBeGreaterThan(74);
  expect(await value()).toBeLessThan(86);
  await button(page, 'trigger', 0);
  await aim(page, 380, 220);
  expect(await value()).toBeGreaterThan(74);
  await aim(page, 400, 460);
  await button(page, 'trigger', 1);
  await page.waitForTimeout(150);
  await button(page, 'trigger', 0);
  // The order and the target of the click are those of a real mouse.
  await expect.poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(['gotpointercapture cards', 'chosen', 'lostpointercapture cards', 'click cards']);
  expect(await page.evaluate(() => String(Object.getOwnPropertyDescriptor(Element.prototype, 'hasPointerCapture')!.value))).toBe(native);
  expect(await errors(page)).toEqual([]);
});

test('a menu on a gradient of colours of today has its panel and the tint of its cards', async ({ page }) => {
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => document.body.insertAdjacentHTML('beforeend', `<section style="position:fixed;inset:0;z-index:1000;text-align:center;
    background:linear-gradient(in oklab, color-mix(in oklab, #101828 90%, transparent), oklch(0.2 0.04 265 / 0.9))"><button style="margin-top:300px;width:300px;height:60px;border:0;
    background:linear-gradient(to right in oklab, oklch(0.627955 0.257683 29.2339), color-mix(in srgb, red 100%, blue 0%))">Play</button></section>`)));
  await open(page, 'mode=game');
  await enterVr(page);
  const plates = () => page.evaluate(() => (window.__tab2vr as unknown as { ui: { last: { boxes: Array<{ own: boolean; w: number; h: number; color?: string }> } | null } }).ui.last?.boxes.filter((b) => !b.own).map((b) => [b.w, b.h, b.color]) ?? []);
  await expect.poll(async () => (await plates()).some(([w, h, c]) => w === 300 && h === 60 && /^rgba?\(25[45], 0, 0/.test(String(c)))).toBe(true);
  // What covers the window lies under everything else, in a list of its own.
  const sheet = await page.evaluate(() => (window.__tab2vr as unknown as { ui: { last: { wide?: Array<{ w: number; h: number; color?: string }> } } }).ui.last.wide?.filter((b) => b.w > 1000 && b.h > 500).map((b) => b.color));
  expect(sheet, 'the sheet').toEqual([expect.stringMatching(/^rgba\(1\d, 2\d, 4\d, 0\.9\)$/)]);
});
