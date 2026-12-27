import { expect, it } from 'vitest';
import { LoopWatch } from '../../src/core/aloft';

const FRAME = 14;
let at = 1000;

/** The camera pitched up by `a` radians, as a plane goes through a loop; `bank`: rolled to the side instead. */
const pitched = (w: LoopWatch, from: number, to: number, step = 0.03) => {
  let seen = 0;
  for (let a = from; Math.sign(to - from) * (to - a) > 0; a += Math.sign(to - from) * step) if (w.poll([0, Math.sin(a), -Math.cos(a)], Math.cos(a) < 0 ? Math.PI : 0, (at += FRAME)) === 'loop') seen++;
  return seen;
};

it('over the top of a loop, upwards or downwards: said once', () => {
  expect(pitched(new LoopWatch(), 0, 3)).toBe(1);
  expect(pitched(new LoopWatch(), 0, -3)).toBe(1);
});

it('steep, but not over it; a roll to the side; a cut to a view that hangs upside down', () => {
  const steep = new LoopWatch();
  expect(pitched(steep, 0, 1.5) + pitched(steep, 1.5, -1.5)).toBe(0);
  const mouse = new LoopWatch(); // held at the very top, a hair to this side and to that
  let past = pitched(mouse, 0, 1.55);
  for (let i = 0; i < 50; i++) if (mouse.poll([0, 1, 1e-9], i % 2 ? Math.PI : 0, (at += FRAME))) past++;
  expect(past).toBe(0);
  const rolls = new LoopWatch();
  let seen = 0;
  for (let r = 0; r < 6; r += 0.05) if (rolls.poll([0, 0, -1], Math.atan2(Math.sin(r), Math.cos(r)), (at += FRAME))) seen++;
  expect(seen).toBe(0);
  const cut = new LoopWatch();
  pitched(cut, 0, 1.4);
  expect(pitched(cut, 2.4, 3)).toBe(0);
});

/** One look: `a` radians up, over the top upside down. */
const look = (w: LoopWatch, a: number, ms = FRAME) => w.poll([0, Math.sin(a), -Math.cos(a)], Math.cos(a) < 0 ? Math.PI : 0, (at += ms));

it('a loop is said at its top at once, and again when it was no jolt', () => {
  const w = new LoopWatch(), said: unknown[] = [];
  for (let a = 1; a < 3; a += 0.03) said.push(look(w, a));
  expect(said.filter(Boolean)).toEqual(['over', 'loop']);
  expect(w.open).toBe(false);
});

it('a camera held steeply up, thrown over the top by a jolt for a frame or two: no loop, and the next one counts again', () => {
  const w = new LoopWatch();
  for (let i = 0; i < 3; i++) {
    for (let k = 0; k < 5; k++) expect(look(w, 1.47)).toBe(null);
    expect(look(w, 1.75)).toBe('over');
    expect(w.open).toBe(true);
    expect(look(w, 1.72)).toBe(null);
    expect(look(w, 1.47)).toBe('jolt');
  }
  expect(pitched(w, 1.4, 3)).toBe(1);
});

it('a quick loop, upright again on the other side within the time of a jolt', () => {
  expect(pitched(new LoopWatch(), 0, 6.2, 0.3)).toBe(1);
});

it('the menu, or the headset taken off, just as it was over the top: it is not known, and no loop', () => {
  const w = new LoopWatch();
  look(w, 1.44); look(w, 1.47);
  expect(look(w, 1.75)).toBe('over');
  expect(look(w, 0, 5000)).toBe('jolt');
});
