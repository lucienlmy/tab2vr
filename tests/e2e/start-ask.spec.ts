import { expect, test, type Page } from '@playwright/test';
import { aim, enterVr, frames, pull } from './helpers';

// Start screens without a button, over a game that reads a gamepad: it hears no mouse from us while it is played.
const SHEET = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.6);color:#fff;font-size:40px;text-align:center';

async function open(page: Page, html: string, script: string): Promise<void> {
  await page.addInitScript(([html, script]) => {
    const w = window as unknown as { began: string[]; heard: string[] };
    w.began = []; w.heard = [];
    for (const type of ['mousedown', 'click', 'keydown']) addEventListener(type, (e) => w.heard.push(type === 'keydown' ? (e as KeyboardEvent).code : `${type} ${(e.target as Element).localName}`), true);
    addEventListener('DOMContentLoaded', () => {
      document.body.insertAdjacentHTML('beforeend', html!);
      new Function('o', 'start', script!)(document.getElementById('o'), (how: string) => { w.began.push(how); document.getElementById('o')?.remove(); });
    });
  }, [html, script]);
  await page.addInitScript({ path: 'dist/test/emulator.js' });
  await page.addInitScript({ path: 'dist/tab2vr.user.js' });
  await page.goto('/?mode=game');
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  await enterVr(page);
  // For three seconds after a real click the page is shown to the mouse, menu or not: what is seen before says nothing.
  await expect.poll(() => page.evaluate(() => (window.__tab2vr as unknown as { ui: { mouseActive(): boolean } }).ui.mouseActive()), { timeout: 15000 }).toBe(false);
  await page.waitForTimeout(1200);
  await page.evaluate(() => { (window as unknown as { heard: string[] }).heard.length = 0; }); // the click that has started VR
}
const list = (page: Page, what: 'began' | 'heard') => page.evaluate((what) => (window as unknown as Record<string, string[]>)[what]!, what);
const state = (page: Page) => page.evaluate(() => (window.__tab2vr.report() as unknown as { menuScreen: { state: string } }).menuScreen.state);
async function trigger(page: Page, x: number, y: number): Promise<void> {
  await aim(page, x, y);
  await pull(page);
  await page.waitForTimeout(700);
}

for (const [name, says, script, how] of [
  ['a click anywhere', '<p>Click anywhere to start</p>', `document.addEventListener('click', () => start('click'))`, 'click'],
  ['a click on the picture behind the words', '<p>Click to play</p>', `o.style.pointerEvents = 'none'; o.style.background = 'none'; document.addEventListener('click', (e) => { if (e.target.localName === 'canvas') start('canvas'); })`, 'canvas'],
  ['a key with a name', '<p>Press <kbd>SPACE</kbd> to start</p>', `addEventListener('keydown', (e) => start(e.code))`, 'Space'],
  ['any key', '<p>PRESS ANY KEY</p>', `addEventListener('keydown', (e) => start(e.code))`, 'Enter'],
  ['a word that is no button', '<div id="b" style="margin:120px auto;width:300px;height:80px;background:#a40">PLAY</div>', `document.getElementById('b').addEventListener('click', () => start('word'))`, 'word'],
] as const) {
  test(`the trigger starts a page that begins with ${name}`, async ({ page }) => {
    await open(page, `<section id="o" style="${SHEET}"><h1>NEON DRIFT</h1>${says}</section>`, script);
    const at = await page.locator(name === 'a word that is no button' ? '#b' : '#o p').boundingBox();
    await trigger(page, at!.x + at!.width / 2, at!.y + at!.height / 2);
    expect(await list(page, 'began')).toEqual([how]);
    // Now it is played: the trigger is the game's alone.
    await expect.poll(() => state(page)).not.toBe('menu');
    const before = (await list(page, 'heard')).length;
    for (let i = 0; i < 3; i++) await trigger(page, 640, 300 + i * 60);
    expect((await list(page, 'heard')).slice(before)).toEqual([]);
  });
}

test('a start screen that fades away has heard the click: it gets no key after it', async ({ page }) => {
  await open(page, `<section id="o" style="${SHEET};transition:opacity 1.5s"><p>Click to start or press SPACE to start</p></section>`,
    `o.addEventListener('click', () => { began.push('click'); o.style.opacity = 0; setTimeout(() => o.style.pointerEvents = 'none', 1500); })`);
  await trigger(page, 640, 300);
  await page.waitForTimeout(1500);
  expect(await list(page, 'began')).toEqual(['click']);
  expect((await list(page, 'heard')).filter((x) => x === 'Space')).toEqual([]);
  // The words are still on the page, only not to be seen. A pause has a sheet of its own: a trigger beside its buttons presses nothing.
  await page.evaluate((style) => document.body.insertAdjacentHTML('beforeend', `<section style="${style}"><h1>PAUSED</h1><button>Resume</button></section>`), SHEET);
  await expect.poll(() => state(page)).toBe('menu');
  const before = (await list(page, 'heard')).length;
  await trigger(page, 640, 600);
  expect((await list(page, 'heard')).slice(before)).toEqual([]);
});

test('a hint in the middle of a game is no start screen', async ({ page }) => {
  await open(page, `<p id="o" style="position:fixed;z-index:100000;left:30%;width:40%;top:60%;text-align:center;color:#fff;pointer-events:none">Press SPACE to start the engine</p>`, '');
  expect(await state(page)).not.toBe('menu');
  for (let i = 0; i < 3; i++) await trigger(page, 640, 300 + i * 60);
  expect(await list(page, 'heard')).toEqual([]);
});

test('the same words at the edge ask only when a sheet covers the game', async ({ page }) => {
  const line = '<p style="position:fixed;left:0;width:100%;top:10px;margin:0;text-align:center;color:#fff;font-size:20px">Click to start</p>';
  await open(page, `<div id="o" style="position:fixed;inset:0;z-index:100000;pointer-events:none">${line}</div>`, '');
  await expect.poll(() => state(page)).toBe('hud');
  await page.evaluate((style) => document.getElementById('o')!.setAttribute('style', style), SHEET);
  await expect.poll(() => state(page)).toBe('menu');
  await trigger(page, 640, 400);
  expect(await list(page, 'heard')).toEqual(['mousedown div', 'click div']);
});

for (const [name, size, menu] of [['the name of the game in large letters over a button is a title', 80, true], ['a small name in the corner is a part of the HUD', 20, false]] as const) {
  test(name, async ({ page }) => {
    await open(page, `<div id="o" style="position:fixed;inset:0;z-index:100000;pointer-events:none"><div style="pointer-events:auto;position:absolute;left:100px;bottom:80px;width:400px;color:#fff"><h1 style="font-size:${size}px;margin:0">Deadlatch</h1>
      <p>Three men in the hall.</p><button style="height:44px;padding:0 20px">Walk in</button></div></div>`, `document.title = 'Deadlatch | a game'; o.querySelector('button').addEventListener('click', () => start('walk'))`);
    if (!menu) return void expect(await state(page)).not.toBe('menu');
    await expect.poll(() => state(page)).toBe('menu');
    const at = (await page.locator('#o button').boundingBox())!;
    await trigger(page, at.x + at.width / 2, at.y + at.height / 2);
    expect({ began: await list(page, 'began'), heard: await list(page, 'heard') }).toMatchObject({ began: ['walk'] });
  });
}
