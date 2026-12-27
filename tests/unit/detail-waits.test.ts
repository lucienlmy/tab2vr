import { afterEach, describe, expect, it, vi } from 'vitest';
import { Detail } from '../../src/core/detail';
import { GpuTimer } from '../../src/core/gpu-timer';

const PERIOD = 1000 / 72;

/** 60 s of a WebGL page: its script takes `script(t)` ms, the card `card(size)`, and what the clock of the card tells is the longer of them. */
function play(script: (s: number) => number, card: (size: number) => number, told = (js: number) => js) {
  const notes: string[] = [], d = new Detail((n) => notes.push(n));
  let sum = 0, n = 0, least = Infinity, owes = 0;
  for (let i = 0, t = 0; t < 60_000; i++) {
    const size = d.told.scale, js = script(t / 1000), ms = Math.max(js * 0.97, card(size));
    if (i % (d.eager || d.pressed ? 3 : 8) === 0) { d.script = js; d.card(ms, 0, told(js)); }
    owes += Math.max(js, ms);
    const took = owes > 25 ? 2 * PERIOD : PERIOD;
    owes = Math.max(0, owes - took);
    d.frame(size, 1, PERIOD, t += took);
    sum += size; n++; least = Math.min(least, size);
  }
  return { notes, mean: sum / n, least };
}

describe('a card that waits for the script', () => {
  it('is not given a smaller picture for that', () => {
    const slow = play((s) => (s % 12 < 5 ? 19 : 11), () => 6);
    expect(slow.least).toBe(1);
  });

  it('is, when it takes longer than the script by itself', () => {
    const { mean, notes } = play(() => 11, (size) => 20 * size * size);
    expect(mean).toBeLessThan(0.9);
    expect(notes.join()).not.toMatch(/waits|as long as/);
  });

  it('gets its picture back when the first moments of the page were heavy, and the script stays late', () => {
    const notes: string[] = [], d = new Detail((n) => notes.push(n));
    let at15 = 0;
    for (let i = 0, t = 0; t < 40_000; i++) {
      const start = t < 3000, js = start ? 15 : 16;
      if (i % (d.eager || d.pressed ? 3 : 8) === 0) { d.script = js; d.card(start ? 24 : 15.6, 0, js); }
      d.frame(d.told.scale, 1, PERIOD, t += i % (start ? 2 : 6) ? PERIOD : 2 * PERIOD);
      if (t < 15_000) at15 = d.told.scale;
    }
    expect(notes[0]).toMatch(/100 % → /);
    expect(at15).toBe(1);
    expect(d.told.scale).toBe(1);
  });
});

describe('the clock of the card', () => {
  afterEach(() => vi.restoreAllMocks());

  it('tells how long the script took to hand a frame over, without the time it stood still for the card', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const read = function () { now += 7; }, proto = { readPixels: read, finish: read, getBufferSubData: read };
    const gl = Object.assign(Object.create(proto), {
      getExtension: () => ({}), createQuery: () => ({}), deleteQuery: () => {}, beginQuery: () => {}, endQuery: () => {}, getParameter: () => false,
      getQuery: () => null, getQueryParameter: (_: unknown, what: number) => (what === 0x8867 ? true : 9e6),
    });
    const told: number[][] = [], timer = new GpuTimer(gl, (ms, _, after, handing) => told.push([ms, after, handing]));
    for (let i = 0; i < 3; i++) timer.begin(false, true);
    now += 5; gl.readPixels(); now += 1;
    timer.end();
    gl.readPixels(); // not in a frame that is measured
    timer.begin(false, true);
    expect(told).toEqual([[9, 20, 6]]);
    timer.dispose();
    expect(Object.hasOwn(gl, 'readPixels')).toBe(false);
    expect(gl.readPixels).toBe(read);
  });
});
