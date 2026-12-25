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
  test('one that keeps to 30 came to 24, and gets its 30', () => {
    const r = play(72, early(30));
    expect(r.notes).toEqual([true]);
    expect(r.pictures).toBeGreaterThanOrEqual(29);
  });
  test('a headset with 60 or 120 gains nothing', () => {
    expect(play(60, early(60)).limit.active).toBe(false);
    expect(play(120, early(60.1), 12, 0).limit.active).toBe(false);
  });
  test('a page that stops in a menu keeps its frames, and is not made up for a halt', () => {
    const page = early(60), r = play(72, (t) => (t % 9000 > 7000 ? false : page(t)), 20);
    expect(r.notes).toEqual([true]);
    const { limit } = r;
    expect(limit.next(90_000)).toBe(90_000);
    expect(limit.next(90_013.9)).toBeNull();
    expect(limit.next(90_027.8)).toBeCloseTo(90_016.69, 1);
  });
});
