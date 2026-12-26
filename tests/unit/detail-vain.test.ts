import { describe, expect, it } from 'vitest';
import { Detail } from '../../src/core/detail';

const PERIOD = 1000 / 72;

/** `ms(t, size)`: what the timer of the card says. `late(t, size)`: is this frame missing. */
function play(ms: (t: number, size: number) => number, late: (i: number, t: number, size: number) => boolean, sec: number) {
  const notes: string[] = [], d = new Detail((n) => notes.push(n)), rows: { t: number; size: number }[] = [];
  let told = { ...d.told };
  for (let i = 0, t = 0; t < sec * 1000; i++) {
    const size = told.scale;
    if (i % (d.eager ? 3 : 8) === 0) { d.script = 5; d.card(ms(t, size)); }
    t += late(i, t, size) ? 2 * PERIOD : PERIOD;
    rows.push({ t, size });
    if (d.frame(size, 1, PERIOD, t)) told = { ...d.told };
  }
  const mean = (from: number) => { const l = rows.filter((r) => r.t > from * 1000); return l.reduce((a, r) => a + r.size, 0) / l.length; };
  const at = (s: number) => rows.find((r) => r.t >= s * 1000)!.size, changes = rows.filter((r, i) => i && r.size !== rows[i - 1]!.size).length;
  return { mean, at, changes, notes };
}

describe('a smaller picture that is no help', () => {
  it('goes back to what it was when the card takes as long for half the pixels', () => {
    const { mean, changes } = play((t) => 20.5 + Math.sin(t / 300), (i) => i % 5 === 0, 60);
    expect(mean(10)).toBeGreaterThan(0.95);
    expect(changes).toBeLessThanOrEqual(4);
  });
  it('is not tried again and again', () => {
    const { mean, changes } = play((t) => 40 + Math.sin(t / 300), (i) => i % 2 === 0, 600);
    expect(mean(10)).toBeGreaterThan(0.97);
    expect(changes).toBeLessThanOrEqual(12);
  });
  it('stays small where fewer pixels are less work', () => {
    const { at } = play((_, s) => 21 * s * s, (i, _, s) => 21 * s * s > PERIOD && i % 2 === 0, 60);
    expect(at(30)).toBeLessThan(0.85);
  });
  it('stays small where a part of the work is the same at any size', () => {
    const { at } = play((_, s) => 8 + 14 * s * s, (i, _, s) => 8 + 14 * s * s > PERIOD && i % 2 === 0, 60);
    expect(at(30)).toBeLessThan(0.85);
  });
  it('gets small again when a heavier place had only looked like that', () => {
    const load = (t: number, s: number) => (t < 4000 ? 20 : 38) * s * s;
    const { at } = play(load, (i, t, s) => load(t, s) > PERIOD && i % 2 === 0, 60);
    expect(at(40)).toBeLessThan(0.75);
  });
  it('stays small when the place has become much heavier meanwhile', () => {
    let small = 0;
    const load = (t: number, s: number) => { if (s < 0.9) small ||= t; return (small ? 60 : 20) * s * s; };
    const { notes, at } = play(load, (i, t, s) => load(t, s) > PERIOD && i % 2 === 0, 30);
    expect(notes.filter((n) => n.includes('as long as'))).toEqual([]);
    expect(at(20)).toBeLessThan(0.75);
  });
  it('gets smaller when the card takes much longer than when it was no help', () => {
    const load = (t: number, s: number) => (t < 30_000 ? 20 : 45 * s * s);
    const { at } = play(load, (i, t, s) => load(t, s) > PERIOD && i % 3 === 0, 60);
    expect(at(29)).toBeGreaterThan(0.95);
    expect(at(50)).toBeLessThan(0.75);
  });
});
