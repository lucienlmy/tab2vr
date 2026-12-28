import { describe, expect, it } from 'vitest';
import { addressOf, gradientOf, tileOf } from '../../src/core/css-paint';

const at = (image: string, w = 200, h = 100) => gradientOf(image, w, h)!.stops.map((s) => Math.round(s.at * 10) / 10);

describe('the background of an element', () => {
  it('has colours where CSS puts them', () => {
    expect(at('linear-gradient(rgb(0, 0, 0), rgb(1, 1, 1), rgb(2, 2, 2) 60%, rgb(3, 3, 3))')).toEqual([0, 30, 60, 100]);
    expect(at('linear-gradient(90deg, rgb(0, 0, 0) 10px 50px, rgb(1, 1, 1) 20px)')).toEqual([10, 50, 50]);
    expect(at('repeating-linear-gradient(90deg, rgb(0, 0, 0) 0px, rgb(1, 1, 1) 80px)')).toEqual([0, 80, 80, 160, 160, 240]);
    expect(at('conic-gradient(rgb(0, 0, 0) 90deg, rgb(1, 1, 1))')).toEqual([90, 360]);
  });

  it('goes the way CSS says', () => {
    const across = gradientOf('linear-gradient(to right, rgb(0, 0, 0), rgb(1, 1, 1))', 200, 100);
    expect(across).toMatchObject({ kind: 'linear', long: 200 });
    if (across?.kind === 'linear') { expect(across.from[0]).toBeCloseTo(0); expect(across.to[0]).toBeCloseTo(200); expect(across.to[1]).toBeCloseTo(50); }
    const round = gradientOf('radial-gradient(circle closest-side at 25% 50%, rgb(0, 0, 0), rgb(1, 1, 1))', 200, 100);
    expect(round).toMatchObject({ kind: 'radial', x: 50, y: 50, long: 50, flat: 1 });
    expect(gradientOf('radial-gradient(rgb(0, 0, 0), rgb(1, 1, 1))', 200, 100)).toMatchObject({ x: 100, y: 50, flat: 0.5 });
    expect(gradientOf('url("a.png")', 1, 1)).toBeNull();
  });

  it('lies in its box as CSS says', () => {
    const box = { w: 200, h: 100 }, own = { w: 50, h: 50 };
    expect(tileOf(box, own, 'cover', '50% 50%')).toEqual({ x: 0, y: -50, w: 200, h: 200 });
    expect(tileOf(box, own, 'contain', '100% 0%')).toEqual({ x: 100, y: 0, w: 100, h: 100 });
    expect(tileOf(box, own, 'auto', '10px 20px')).toEqual({ x: 10, y: 20, w: 50, h: 50 });
    expect(tileOf(box, own, '50%', '0% 0%')).toEqual({ x: 0, y: 0, w: 100, h: 100 });
    expect(tileOf(box, null, 'auto', '0% 0%')).toEqual({ x: 0, y: 0, w: 200, h: 100 });
    expect(addressOf('url("https://a.b/c d.png")')).toBe('https://a.b/c d.png');
    expect(addressOf('linear-gradient(red, blue)')).toBeNull();
  });
});
