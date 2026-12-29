import { describe, expect, it } from 'vitest';
import { LoopWatch, ThrownOver } from '../../src/core/aloft';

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

describe('a car that is thrown up and turns over on the way', () => {
  /** `up`, `ahead`: meters a second; `rolls`: radians a second, from `after` ms on. */
  const go = (w: ThrownOver, { up = 0, ahead = 50, rolls = 0, after = 0, ms = 1000, pitch = 0 }) => {
    let y = 0, z = 0, first = 0;
    for (let t = 0; t < ms; t += FRAME) {
      y += (up * FRAME) / 1000; z -= (ahead * FRAME) / 1000;
      const r = Math.max(0, t - after) * rolls / 1000;
      w.poll({ pos: [0, y, z], dir: [0, Math.sin(pitch), -Math.cos(pitch)], roll: Math.atan2(Math.sin(r), Math.cos(r)) }, (at += FRAME));
      if (w.on) first ||= Math.abs(r);
    }
    return first;
  };

  it('is seen early on the way, also where it goes up first and turns at the top', () => {
    const early = go(new ThrownOver(), { up: 40, rolls: 3 });
    expect(early).toBeGreaterThan(0.3);
    expect(early).toBeLessThan(1);
    const w = new ThrownOver();
    go(w, { up: 40, ms: 400 });
    expect(go(w, { up: -2, rolls: 3 })).toBeGreaterThan(0.3);
  });

  it('is over once the view is upright again', () => {
    const w = new ThrownOver();
    go(w, { up: 40, rolls: 3 });
    expect(w.on).toBe(true);
    go(w, { ms: 60 });
    expect(w.on).toBe(true);
    go(w, { ms: 100 });
    expect(w.on).toBe(false);
  });

  it('not a jump, not a plane that climbs and leans, not one who falls down', () => {
    expect(go(new ThrownOver(), { up: 40 })).toBe(0);
    expect(go(new ThrownOver(), { up: 25, ahead: 43, pitch: Math.PI / 6, rolls: 2 })).toBe(0);
    expect(go(new ThrownOver(), { up: -2, ahead: 0, rolls: 2, ms: 700 })).toBe(0);
  });
});
