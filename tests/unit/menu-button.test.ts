import { expect, it } from 'vitest';
import { MenuButton, rank, ResumeButton, resumes } from '../../src/core/menu-button';

it('a button for the menu by its name, and none that leaves the game', () => {
  for (const name of ['Pause', '⏸', '⏸️', 'Pause game', 'Пауза']) expect(rank(name), name).toBe(2);
  for (const name of ['Menu', '☰', 'Open menu', 'Settings', ' Options ', 'Меню', '⚙']) expect(rank(name), name).toBe(1);
  for (const name of ['Main menu', 'Quit', 'Back to menu', 'Menu music', 'Taunt', 'Resume', '']) expect(rank(name), name).toBe(0);
});

const game = () => {
  class Event { constructor(readonly type: string) {} }
  const heard: string[] = [], win = { PointerEvent: Event, MouseEvent: Event } as never;
  const el = { isConnected: true, expanded: 'false', label: null as string | null, getBoundingClientRect: () => ({ x: 0, y: 0, width: 9, height: 9 }), dispatchEvent: (e: Event) => { heard.push(e.type); }, getAttribute: (n: string) => (n === 'aria-expanded' ? el.expanded : n === 'aria-label' ? el.label : null) };
  const clicks = () => heard.filter((t) => t === 'click').length;
  return { el, clicks, button: new MenuButton(win, () => el as never, () => true) };
};
const play = { menu: false, texts: 4 };
/** What it says from one time to another, every 50 ms. */
const run = (b: MenuButton, from: number, to: number, shows: (t: number) => typeof play = () => play, at: (t: number) => number = () => 0) => { const said: string[] = []; for (let t = from; t < to; t += 50) { const s = b.poll(t, shows(t), [at(t), 0, 0]); if (s) said.push(s); } return said; };

it('nothing comes of the key: the button is pressed, and by the next Y right away', () => {
  const { button, clicks } = game();
  run(button, 0, 1000);
  expect(button.press(), 'the key goes first').toBe(false);
  button.sent(1000, play);
  expect(button.press(), 'the same press of Y, as its key is sent').toBe(false);
  expect(run(button, 1000, 1850), 'the page gets its time').toEqual([]);
  expect(run(button, 1850, 2000)).toEqual(['pressed']);
  expect(run(button, 2000, 3000, () => ({ menu: true, texts: 12 }))).toEqual(['known']);
  expect(button.press()).toBe(true);
  expect(clicks()).toBe(2);
});
it('a button that is called a pause, and then says how to go on: the next Y presses it again', () => {
  for (const [was, now, known] of [['Pause', 'Play', true], ['⏸', '▶', true], ['Pause game', 'Resume', true], ['Пауза', 'Продолжить', true], ['Pause', 'Pause', false], ['Pause', 'Player list', false], ['Menu', 'Play', false]] as const) {
    const { button, clicks, el } = game();
    el.label = was;
    run(button, 0, 1000, () => play, (t) => t);
    button.sent(1000, play);
    expect(run(button, 1000, 2000, () => play, (t) => t)).toEqual(['pressed']);
    el.label = now;
    expect(run(button, 2000, 6000), was + ' ' + now).toEqual(known ? ['known'] : []);
    expect(button.press()).toBe(known);
    expect(clicks()).toBe(known ? 2 : 1);
  }
});
it('a menu that says it is open counts, however small it is', () => {
  const { button, el } = game();
  run(button, 0, 1000);
  button.sent(1000, play);
  run(button, 1000, 2000);
  el.expanded = 'true';
  expect(run(button, 2000, 2100)).toEqual(['known']);
});
it('it is left alone where the key has brought a menu, let go of the mouse, or stopped the game without a word', () => {
  for (const shown of [{ menu: true, texts: 4 }, { menu: false, texts: 9 }]) { const { button, clicks } = game(); run(button, 0, 1000); button.sent(1000, play); run(button, 1000, 5000, () => shown); expect(clicks()).toBe(0); }
  const caught = game();
  run(caught.button, 0, 1000);
  caught.button.sent(1000, { ...play, caught: true } as never);
  run(caught.button, 1000, 5000, () => ({ ...play, caught: false }));
  expect(caught.clicks()).toBe(0);
  const still = game(), goes = (t: number) => Math.min(t, 1050);
  run(still.button, 0, 1000, undefined, goes);
  still.button.sent(1000, play);
  run(still.button, 1000, 5000, undefined, goes);
  expect(still.clicks(), 'it went on until Y').toBe(0);
});
it('a button that brings nothing is pressed once and no more', () => {
  const { button, clicks } = game();
  run(button, 0, 1000);
  button.sent(1000, play); run(button, 1000, 6000);
  button.sent(6000, play); run(button, 6000, 11000);
  expect(clicks()).toBe(1);
  expect(button.known).toBe(null);
});

it('what goes on with a game by its name, and nothing that begins another one or leaves it', () => {
  for (const name of ['Resume', 'RESUME', ' Continue ', 'Carry on', 'Resume game', 'RESUME FLIGHT', 'Resume driving', 'RESUME ESC', 'Resume [P]', '▶ Resume', 'Back to game', 'Return to the race', 'Keep playing', 'Продолжить', 'Вернуться в игру', '继续游戏']) expect(resumes(name), name).toBe(true);
  for (const name of ['Play', 'Start', 'New game', 'Continue as guest', 'Continue to menu', 'Back', 'Back to menu', 'Keep', 'Restart', 'Leave match', 'Resume upload', 'Resume music', 'Resume from the last checkpoint', '']) expect(resumes(name), name).toBe(false);
});

const paused = { menu: true, texts: 25 };
const pauseMenu = () => {
  class Event { constructor(readonly type: string) {} }
  let clicks = 0, there = true;
  const el = { getBoundingClientRect: () => ({ x: 0, y: 0, width: 9, height: 9 }), dispatchEvent: (e: Event) => { if (e.type === 'click') clicks++; } };
  const b = new ResumeButton({ PointerEvent: Event, MouseEvent: Event } as never, () => (there ? el as never : null));
  const go = (from: number, to: number, shows: typeof play) => { let n = 0; for (let t = from; t < to; t += 50) if (b.poll(t, shows)) n++; return n; };
  return { b, go, clicks: () => clicks, hide: () => { there = false; }, show: () => { there = true; } };
};
it('a menu that Y has brought and its key does not close: its button to go on is pressed, and by the next Y right away', () => {
  const { b, go, clicks } = pauseMenu();
  b.sent(1000, play);
  expect(go(1000, 1300, play) + go(1300, 9000, paused), 'it stays as long as the player likes').toBe(0);
  expect(b.press(), 'the key goes first').toBe(false);
  b.sent(9000, paused);
  expect(go(9000, 9850, paused), 'the page gets its time').toBe(0);
  expect(go(9850, 10000, paused)).toBe(1);
  go(10000, 11000, play);
  b.sent(11000, play);
  go(11000, 11200, play); go(11200, 15000, paused);
  b.sent(15000, paused);
  expect(b.press()).toBe(true);
  expect(go(15000, 17000, paused), 'once is enough').toBe(0);
  expect(clicks()).toBe(2);
});
it('nothing is pressed where the key closes the menu or a page of it, in a menu that was there without Y, and where no such button is', () => {
  const closes = pauseMenu();
  closes.b.sent(0, play); closes.go(100, 3000, paused); closes.b.sent(3000, paused); closes.go(3000, 3400, paused); closes.go(3400, 6000, play);
  const page = pauseMenu();
  page.b.sent(0, play); page.go(100, 3000, paused); page.b.sent(3000, { menu: true, texts: 9 }); page.go(3000, 6000, paused);
  const first = pauseMenu();
  first.go(0, 3000, paused); first.b.sent(3000, paused); first.go(3000, 6000, paused);
  const later = pauseMenu();
  later.b.sent(0, play); later.go(0, 9000, play); later.go(9000, 10000, paused); later.b.sent(10000, paused); later.go(10000, 13000, paused);
  const none = pauseMenu();
  none.hide(); none.b.sent(0, play); none.go(100, 3000, paused); none.b.sent(3000, paused); none.go(3000, 6000, paused);
  for (const m of [closes, page, first, later, none]) { expect(m.clicks()).toBe(0); expect(m.b.press()).toBe(false); }
});
it('a menu that has closed since our last look: the next Y opens it, and it is not closed again by itself', () => {
  const { b, go, clicks, hide, show } = pauseMenu();
  b.sent(0, play); go(100, 3000, paused);
  b.sent(3000, paused); hide(); go(3000, 3300, paused); // its key has closed it, and we have not looked yet
  b.sent(3300, paused); expect(b.press()).toBe(false); show(); // the key of this Y opens it
  expect(go(3300, 9000, paused)).toBe(0);
  expect(clicks()).toBe(0);
  b.sent(9000, paused);
  expect(go(9000, 10000, paused), 'it is one that Y has brought').toBe(1);
});
it('a menu that was there without Y does not become one that Y has brought, though it has no such button at first', () => {
  const { b, go, clicks, hide, show } = pauseMenu();
  hide(); go(0, 3000, paused); b.sent(3000, paused); go(3000, 4000, paused);
  show(); b.sent(4000, paused); go(4000, 7000, paused);
  expect(clicks()).toBe(0);
});

it('a button for the pause that has faded away with its strip: the mouse stirs, and it is pressed once it is back, by each Y', () => {
  class Event { constructor(readonly type: string) {} }
  let now = 0, shownUntil = -1, clicks = 0, stirs = 0, label = 'Pause';
  const el = { isConnected: true, getBoundingClientRect: () => ({ x: 0, y: 0, width: 9, height: 9 }), dispatchEvent: (e: Event) => { if (e.type === 'click') { clicks++; label = label === 'Pause' ? 'Play' : 'Pause'; } }, getAttribute: (n: string) => (n === 'aria-label' ? label : null) } as never;
  const there = () => now >= shownUntil - 2000 && now < shownUntil;
  const b = new MenuButton({ PointerEvent: Event, MouseEvent: Event, performance: { now: () => now } } as never, () => (there() && label === 'Pause' ? el : null), there, () => (there() ? null : el), () => { stirs++; shownUntil = now + 2200; }, () => !there());
  const go = (ms: number) => { const said: string[] = []; for (const end = now + ms; now < end; now += 50) { const s = b.poll(now, { menu: false, texts: there() ? 19 : 1 }, [now, 0, 0]); if (s) said.push(s); } return said; };
  go(5000);
  b.sent(now, { menu: false, texts: 1 });
  expect(go(4000)).toEqual(['pressed', 'known']);
  expect([clicks, stirs, label]).toEqual([1, 1, 'Play']);
  for (const [n, is] of [[2, 'Pause'], [3, 'Play']] as const) {
    go(4000);
    expect(b.press(), 'no key is needed').toBe(true);
    go(2000);
    expect([clicks, stirs, label]).toEqual([n, n, is]);
  }
});
it.each([1300, 2000, 3500])('the same where a look at the page takes %i ms, and the strip has faded away again by then', (look) => {
  class Event { constructor(readonly type: string) {} }
  let now = 0, shownUntil = -1, clicks = 0, stirs = 0, label = 'Pause';
  const el = { isConnected: true, getBoundingClientRect: () => ({ x: 0, y: 0, width: 9, height: 9 }), dispatchEvent: (e: Event) => { if (e.type === 'click') { clicks++; label = label === 'Pause' ? 'Play' : 'Pause'; } }, getAttribute: (n: string) => (n === 'aria-label' ? label : null) } as never;
  const there = () => now >= shownUntil - 2000 && now < shownUntil;
  const b = new MenuButton({ PointerEvent: Event, MouseEvent: Event, performance: { now: () => now } } as never, () => (there() && label === 'Pause' ? el : null), there, () => (there() ? null : el), () => { stirs++; shownUntil = now + 2200; }, () => !there());
  const go = (ms: number) => { const said: string[] = []; for (const end = now + ms; now < end; now += 50) { const s = b.poll(now, { menu: false, texts: there() ? 19 : 1, looks: Math.floor(now / look) }, [now, 0, 0]); if (s) said.push(s); } return said; };
  go(5000);
  b.sent(now, { menu: false, texts: 1, looks: Math.floor(now / look) });
  expect(go(9000)).toEqual(['pressed', 'known']);
  expect([clicks, label]).toEqual([1, 'Play']);
  go(4000);
  expect(b.press(), 'no key is needed').toBe(true);
  go(2000);
  expect([clicks, label]).toEqual([2, 'Pause']);
});
