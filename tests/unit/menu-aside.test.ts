import { describe, expect, it } from 'vitest';
import { asideOf, MenuAside } from '../../src/core/menu-aside';

const lens = (shift = 0) => { const m = new Array<number>(16).fill(0); m[0] = 1.8; m[5] = 3.2; m[8] = shift; m[11] = -1; return m; };
const menu = { width: 2.4, distance: 1.6 }, box = (left: number, width: number) => ({ left, width, height: 720 });

describe('a world beside the menu', () => {
  it('is straight ahead when the canvas fills the window, also with a scrollbar or a picture shaken for its edges', () => {
    expect(asideOf(box(0, 1280), 1280, lens(), menu)).toBe(0);
    expect(asideOf(box(0, 1265), 1280, lens(0.001), menu)).toBe(0);
  });
  it('is on the left with the player turned to the right, and the other way round', () => {
    const left = asideOf(box(0, 640), 1280, lens(), menu);
    expect(left).toBeCloseTo(-Math.atan((0.25 * 2.4) / 1.6), 6);
    expect(asideOf(box(640, 640), 1280, lens(), menu)).toBeCloseTo(-left, 6);
  });
  it('is beside the menu too when only the lens is shifted', () => {
    expect(asideOf(box(0, 1280), 1280, lens(0.5), menu)).toBeCloseTo(-Math.atan((0.25 * 2.4) / 1.6), 6);
  });
  it('is left alone when the canvas is hidden, small or out of the window', () => {
    for (const b of [{ left: 0, width: 0, height: 0 }, box(0, 60), box(-900, 700)]) expect(asideOf(b, 1280, lens(), menu)).toBe(0);
  });
  it('turns at once the first time, and later only when it stays so', () => {
    const a = new MenuAside();
    expect(a.poll(0, 0)).toBe(false);
    expect(a.poll(-0.3, 200)).toBe(true);
    expect(a.poll(0, 400)).toBe(false);
    expect(a.poll(-0.3, 600)).toBe(false);
    expect(a.now).toBe(-0.3);
    expect(a.poll(0, 800)).toBe(false);
    expect(a.poll(0, 1300)).toBe(true);
    expect(a.now).toBe(0);
  });
});
