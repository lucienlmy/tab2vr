import { describe, expect, it } from 'vitest';
import { filled, insetOn, shareOfPicture, watchClears, WorldSettings } from '../../src/core/inset';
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

describe('insetOn', () => {
  const hud = { w: 1920, h: 1080 };
  it('is as far from the edges as on the flat picture, and as large', () => {
    const { s, r } = renderer();
    s.view = [20, 20, 135, 135];
    expect(insetOn(r, [0, 0, 960, 540], hud)).toEqual({ view: [40, 40, 270, 270], cut: [40, 40, 270, 270] });
    s.view = [805, 385, 135, 135]; // 20 from the right and from the top
    expect(insetOn(r, [0, 0, 960, 540], hud)!.view).toEqual([1610, 770, 270, 270]);
  });
  it('keeps its shape and its corner where the HUD has another shape than the picture', () => {
    const { s, r } = renderer();
    s.view = [860, 440, 100, 100];
    expect(insetOn(r, [0, 0, 960, 540], { w: 540, h: 540 })!.view).toEqual([484, 484, 56, 56]);
  });
  it('is only what is cut out of a larger view', () => {
    const { s, r } = renderer();
    s.test = true; s.cut = [0, 0, 96, 54];
    expect(insetOn(r, [0, 0, 960, 540], hud)).toEqual({ view: [0, 0, 1920, 1080], cut: [0, 0, 192, 108] });
  });
  it('is nothing for the whole picture, for one of two halves, and outside of it', () => {
    const { s, r } = renderer();
    expect(insetOn(r, [0, 0, 960, 540], hud)).toBeNull();
    s.view = [480, 0, 480, 540];
    expect(insetOn(r, [0, 0, 960, 540], hud)).toBeNull();
    s.view = [-200, 0, 100, 100];
    expect(insetOn(r, [0, 0, 960, 540], hud)).toBeNull();
  });
});

describe('watchClears', () => {
  it('lets the HUD have what is wiped of a corner, once, and gives the page its own call back', () => {
    const { s, r } = renderer(), done: unknown[][] = [], own = (...a: unknown[]) => { done.push(a); };
    Object.assign(r, { clear: own });
    let takes = true, taken = 0;
    const stop = watchClears(r, (wipe) => { if (takes) { taken++; wipe(); } return takes; });
    r.clear(true, false, false);
    expect(taken).toBe(0);
    s.test = true;
    r.clear(true, true, false);
    takes = false;
    r.clear();
    expect(taken).toBe(1);
    expect(done).toEqual([[true, false, false], [true, true, false], []]);
    stop();
    expect(r.clear).toBe(own);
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

describe('filled', () => {
  const eye = { w: 1290, h: 1382 }, window = { w: 1280, h: 720 };
  it('is the size of the eye, or of the window that the page went by', () => {
    const { s, r } = renderer();
    s.view = [0, 0, 1290, 1382];
    expect(filled(r, eye, window)).toBe(eye);
    s.view = [0, 0, 4300, 2304]; // the headset's buffer
    expect(filled(r, eye, window)).toBe(eye);
    s.view = [0, 0, 1280, 720];
    expect(filled(r, eye, window)).toBe(window);
  });
  it('is not there for a strip or a corner', () => {
    const { s, r } = renderer();
    s.view = [0, 0, 1290, 691];
    expect(filled(r, eye, window)).toBeNull();
    s.view = [0, 0, 1280, 720];
    s.cut = [0, 0, 300, 300];
    s.test = true;
    expect(filled(r, eye, window)).toBeNull();
  });
});

describe('an inset over an element', () => {
  it('goes where the element is, with what the page cuts off', () => {
    const { s, r } = renderer();
    s.view = [831, 1185, 101, 101]; // counted from the lower edge of an eye
    s.cut = [831, 1185, 101, 50];
    s.test = true;
    expect(insetOn(r, [0, 0, 1280, 720], { w: 2560, h: 1440 }, [831, 523, 101, 101])).toEqual({ view: [1662, 1046, 202, 202], cut: [1662, 1046, 202, 100] });
  });
});
