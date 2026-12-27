import { describe, expect, it } from 'vitest';
import { shareOfPicture, WorldSettings } from '../../src/core/inset';
import type { WebGLRenderer } from '../../src/core/three';

function renderer() {
  const s = { view: [0, 0, 960, 540], cut: [0, 0, 960, 540], test: false, color: { r: 0, g: 0, b: 0 }, alpha: 0 };
  const four = (v: number[]) => ({ x: v[0], y: v[1], z: v[2], w: v[3] });
  const r = {
    getViewport: (to: { copy(v: unknown): void }) => to.copy(four(s.view)), setViewport: (...v: number[]) => { s.view = v; },
    getScissor: (to: { copy(v: unknown): void }) => to.copy(four(s.cut)), getScissorTest: () => s.test,
    getClearColor: (to: { copy(v: unknown): void }) => to.copy(s.color), getClearAlpha: () => s.alpha,
    setClearColor: ({ r: red, g, b }: { r: number; g: number; b: number }, a: number) => { s.color = { r: red, g, b }; s.alpha = a; },
  };
  return { s, r: r as unknown as WebGLRenderer };
}
const picture = { width: 960, height: 540 };

describe('shareOfPicture', () => {
  it('is whole for the window, and for a headset\'s buffer that is larger', () => {
    const { s, r } = renderer();
    expect(shareOfPicture(r, picture)).toBe(1);
    s.view = [0, 0, 3360, 1760];
    expect(shareOfPicture(r, picture)).toBe(1);
  });
  it('is small for a map, for a wide flat mirror, and for a part that is only cut out', () => {
    const { s, r } = renderer();
    s.view = [20, 20, 135, 135];
    expect(shareOfPicture(r, picture)).toBeCloseTo(0.19, 2);
    s.view = [0, 440, 960, 100];
    expect(shareOfPicture(r, picture)).toBeCloseTo(0.43, 2);
    s.view = [0, 0, 960, 540]; s.cut = [0, 0, 96, 96];
    expect(shareOfPicture(r, picture)).toBe(1);
    s.test = true;
    expect(shareOfPicture(r, picture)).toBeCloseTo(0.13, 2);
  });
  it('is largest for the large one of three views side by side', () => {
    const { s, r } = renderer();
    s.view = [0, 0, 480, 540];
    const large = shareOfPicture(r, picture);
    s.view = [480, 0, 480, 270];
    expect(shareOfPicture(r, picture)).toBeLessThan(large);
  });
});

describe('WorldSettings', () => {
  it('draws the world again as the page drew it, and leaves the renderer as it was', () => {
    const { s, r } = renderer(), w = new WorldSettings();
    w.note(r);
    s.view = [20, 20, 135, 135]; s.color = { r: 1, g: 0, b: 1 }; s.alpha = 1;
    const after = structuredClone(s);
    w.during(r, () => { expect(s).toMatchObject({ view: [0, 0, 960, 540], color: { r: 0, g: 0, b: 0 }, alpha: 0 }); });
    expect(s).toEqual(after);
    expect(() => w.during(r, () => { throw new Error('lost'); })).toThrow('lost');
    expect(s).toEqual(after);
  });
  it('changes nothing when it has not seen the world', () => {
    const { s, r } = renderer(), w = new WorldSettings();
    s.alpha = 0.5;
    w.during(r, () => { expect(s.alpha).toBe(0.5); });
  });
});
