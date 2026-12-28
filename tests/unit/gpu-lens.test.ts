import { describe, expect, it } from 'vitest';
import { Matrix4 } from 'three';
import { growOf, LensNews, reachOf, straightAhead } from '../../src/core/gpu-lens';
import { partOf } from '../../src/core/gpu-canvas';

const eye = (m: number) => { const p = new Matrix4().makePerspective(-1, 1, 1, -1, 0.1, 100); p.elements[8] = m; p.elements[9] = -0.2; return { matrixWorld: new Matrix4(), projectionMatrix: p }; };
const bulge = { strength: 1.4, bend: { a: 0.7, x: 0.2, y: 0.1 } }, none = { strength: 0, bend: { a: 1, x: 0, y: 0 } };

describe('a page on WebGPU that bends its picture', () => {
  it('draws so much more of the world that its edges are not empty', () => {
    expect(reachOf(bulge.bend)).toBeCloseTo(0.8);
    expect(reachOf({ a: 1.1, x: 0.1, y: 0.1 })).toBe(1);
    expect(reachOf({ a: 1, x: -0.1, y: -0.2 })).toBeCloseTo(0.7);
  });

  it('what the eye sees is a part of a picture that looks straight ahead', () => {
    for (const m of [-0.25, 0.25]) {
      const e = eye(m), k = 0.8, wide = straightAhead(e, k), [left, top, w, h] = partOf(e.projectionMatrix);
      for (const [x, y] of [[0, 0], [1, -0.4], [-0.6, 0.7]] as const) { // tangents
        const own = [(x * e.projectionMatrix.elements[0]! - m + 1) / 2, (1 - (y * e.projectionMatrix.elements[5]! + 0.2)) / 2] as const;
        const shown = [left + own[0] * w, top + own[1] * h] as const, drawn = [(shown[0] * 2 - 1) * k, (1 - shown[1] * 2) * k] as const;
        expect(drawn[0]).toBeCloseTo(x * wide.projectionMatrix.elements[0]!);
        expect(drawn[1]).toBeCloseTo(y * wide.projectionMatrix.elements[5]!);
      }
      expect(wide.projectionMatrix.elements.slice(8, 10)).toEqual([0, 0]);
    }
    const [x, y] = growOf([eye(-0.25), eye(0.25)], 0.8, 2000, 2000);
    expect(x).toBeCloseTo(1.25 / 0.8);
    expect(y).toBeCloseTo(1.2 / 0.8);
    expect(growOf([eye(0.25)], 0.4, 4000, 4000)[0] * 4000).toBeLessThanOrEqual(8192);
  });

  it('is believed when two looks show the same, and a blow is not a lens', () => {
    const news = new LensNews();
    expect([news.due(), news.due(), news.due()]).toEqual([false, false, true]);
    news.sent();
    expect(news.due()).toBe(false);
    expect(news.take(bulge)).toBe(false);
    expect(news.take(none)).toBe(false); // gone again
    expect(news.bend).toBeNull();
    news.take(bulge);
    expect(news.take(bulge)).toBe(true);
    expect(news.bend).toEqual(bulge.bend);
    news.take(null); // a dark picture says nothing
    expect(news.bend).toEqual(bulge.bend);
    news.take(none);
    expect(news.take(none)).toBe(true);
    expect(news.bend).toBeNull();
  });

  it('is not looked for again and again where there is none', () => {
    const news = new LensNews(), looks = (frames: number, shown: typeof none | null) => { let n = 0; for (let i = 0; i < frames; i++) if (news.due()) { n++; news.sent(); news.take(shown); } return n; };
    expect(looks(10_000, none)).toBe(1);
    news.changed();
    expect(looks(10_000, none)).toBe(1);
    news.again(); // its menu has been open
    expect(looks(10_000, none)).toBe(1);
    news.again();
    expect(looks(100_000, null)).toBeLessThan(9);
    news.again();
    expect(looks(100, bulge)).toBe(3); // two to believe it, and one with the new lenses
    expect(looks(10_000, bulge)).toBeGreaterThan(3); // the page may set it otherwise
  });
});
