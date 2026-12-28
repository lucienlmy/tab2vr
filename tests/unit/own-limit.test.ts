import { describe, expect, test } from 'vitest';
import { OwnLimit } from '../../src/core/own-limit';

/** Seconds of a headset with `hz`, before a page that draws when `draws` says so. The pictures and the time that the page counts, both in the last two seconds. */
function play(hz: number, draws: (time: number) => boolean, seconds = 12, wobble = 0.1): { pictures: number; counted: number; limit: OwnLimit; notes: boolean[] } {
  const notes: boolean[] = [], limit = new OwnLimit((own) => { notes.push(own); });
  let pictures = 0, counted = 0, was = NaN;
  for (let i = 0; i < hz * seconds; i++) {
    const time = 5000 + (i * 1000) / hz + (i % 3) * wobble, late = i >= hz * (seconds - 2), told = limit.next(time);
    const drew = told !== null && draws(told);
    if (told !== null) { if (late) counted += told - was; was = told; }
    if (drew && late) pictures++;
    limit.done(time, told !== null, drew);
  }
  return { pictures: pictures / 2, counted: counted / 2, limit, notes };
}
const early = (fps: number) => { let last = -Infinity; return (t: number) => { if (t - last < 1000 / fps) return false; last = t; return true; }; };
const exact = (fps: number) => { let last = 0; return (t: number) => { const gone = t - last, step = 1000 / fps; if (gone < step) return false; last = t - (gone % step); return true; }; };

describe('a page with a limit of its own', () => {
  for (const hz of [72, 80, 90]) test(`${hz}: one that lets a sixtieth go by draws 60, and its time goes as fast as before`, () => {
    const r = play(hz, early(60));
    expect(r.notes).toEqual([true]);
    expect(r.pictures).toBeGreaterThanOrEqual(59);
    expect(Math.abs(r.counted - 1000)).toBeLessThan(15);
  });
  test('one that comes to 60 by itself, to all frames, or keeps to 40 is left as it is', () => {
    for (const page of [exact(60), () => true, early(40)]) {
      const r = play(72, page);
      expect(r.notes).toEqual([]);
      expect(r.limit.active).toBe(false);
    }
  });
  test('one that draws 30 until the start and all frames from then on has no limit, whenever it starts', () => {
    for (let start = 5500; start < 12_000; start += 250) {
      const grid = early(30), r = play(72, (t) => t > start || grid(t), 20);
      expect(r.pictures, `${start}`).toBeGreaterThanOrEqual(71);
      expect(r.limit.active, `${start}`).toBe(false);
    }
  });
  test('one that keeps to 30 came to 24, and gets its 30', () => {
    const r = play(72, early(30));
    expect(r.notes).toEqual([true]);
    expect(r.pictures).toBeGreaterThanOrEqual(29);
  });
  test('a headset with 60 or 120 gains nothing', () => {
    expect(play(60, early(60)).limit.active).toBe(false);
    expect(play(120, early(60.1), 12, 0).limit.active).toBe(false);
  });
  test('what a title came to says nothing about the game that another renderer draws after it, whenever that is', () => {
    const wrong = (forgets: boolean): number => {
      let n = 0;
      for (let frames = 30; frames < 500; frames += 10) {
        const title = early(60), notes: boolean[] = [], limit = new OwnLimit((own) => { notes.push(own); });
        let time = 5000, left = 0;
        for (let i = 0; i < frames; i++, time += 1000 / 72) { const told = limit.next(time); limit.done(time, told !== null, told !== null && title(told)); }
        time += 1300; // the shaders of the game
        if (forgets) limit.forget();
        const before = notes.length;
        for (let i = 0; i < 600; i++, time += 1000 / 72) { const told = limit.next(time); if (told === null) left++; limit.done(time, told !== null, told !== null); }
        if (left || notes.length > before) n++;
      }
      return n;
    };
    expect(wrong(false)).toBeGreaterThan(0);
    expect(wrong(true)).toBe(0);
  });
  test('a page that stops in a menu keeps its frames, and is not made up for a halt', () => {
    const page = early(60), r = play(72, (t) => (t % 9000 > 7000 ? false : page(t)), 20);
    expect(r.notes).toEqual([true]);
    const { limit } = r;
    expect(limit.next(90_000)).toBe(90_000);
    expect(limit.next(90_013.9)).toBeNull();
    expect(limit.next(90_027.8)).toBeCloseTo(90_016.69, 1);
  });

  /** A flight in steps of `rate` a second (0: with the clock), by a page with a limit of 60. The ways between two pictures in the last two seconds. */
  function fly(hz: number, rate: number, speed = (_: number) => 0.057, seconds = 14, halts = (_: number) => false): { notes: boolean[]; ways: Set<string> } {
    const notes: boolean[] = [], ways = new Set<string>(), limit = new OwnLimit((own) => { notes.push(own); }), m = new Float64Array(16);
    let next = 0, last = 5000, left = 0;
    for (let i = 0; i < hz * seconds; i++) {
      const time = 5000 + (i * 1000) / hz, told = limit.next(time);
      let drew = false;
      if (told !== null && !halts(time) && told + 0.88 >= next) { // as Flyby does
        next = next < told - 1000 / 60 ? told + 1000 / 60 : next + 1000 / 60;
        left += told - last; last = told; drew = true;
        const n = rate ? Math.floor(left / (1000 / rate)) : 0, way = (rate ? (n * 1000) / rate : left) * speed(time);
        left = rate ? left - (n * 1000) / rate : 0;
        m[14] = m[14]! - way;
        if (i >= hz * (seconds - 2)) ways.add(way.toFixed(2));
      }
      limit.done(time, told !== null, drew, m);
    }
    return { notes, ways };
  }
  test('one that comes to 60 but moves in short steps gets even ones', () => {
    for (const hz of [72, 80]) {
      const r = fly(hz, 120);
      expect(r.notes, `${hz}`).toEqual([true]);
      expect(r.ways.size, `${hz}`).toBeLessThanOrEqual(2); // two steps each time, and three once in seven seconds
    }
  });
  test('a flight that halts again and again at first gets even steps later on', () => {
    const r = fly(72, 120, undefined, 70, (t) => t < 30_000 && t % 700 < 250);
    expect(r.notes).toEqual([true]);
    expect(r.ways.size).toBeLessThanOrEqual(2);
  });
  test('one that goes with the clock, stands still or whose speed is wild keeps the frames of the headset', () => {
    let seed = 1;
    const wild = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    expect(fly(72, 0).notes).toEqual([]);
    expect(fly(72, 120, () => 0).notes).toEqual([]);
    expect(fly(72, 0, wild).notes).toEqual([]);
  });
});
