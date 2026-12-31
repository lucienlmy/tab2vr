import { Matrix4, PerspectiveCamera, WebGLRenderTarget } from 'three';
import { describe, expect, it } from 'vitest';
import { GlassWatch, glassSize, hangGlass } from '../../src/core/looking-glass';
import { placeFar } from '../../src/core/far-marks';
import { sizesPicture } from '../../src/core/own-look';

const half = (fov: number) => Math.tan((fov * Math.PI) / 360);

describe('a glass before the eye', () => {
  it('is a lens that has become much narrower in one place, and is gone when it opens again', () => {
    const w = new GlassWatch();
    for (const fov of [64, 64, 50, 38]) expect(w.see(half(fov), [0, 0, 0], 1), `${fov}`).toBe(false);
    for (const fov of [26, 10, 30]) expect(w.see(half(fov), [0.1, 0, 0], 1), `${fov}`).toBe(true);
    expect(w.see(half(64), [0, 0, 0], 1)).toBe(false);
  });
  it('is no iron sight, no lens that was always narrow, and no cut to another camera', () => {
    const sight = new GlassWatch(), always = new GlassWatch(), cut = new GlassWatch();
    sight.see(half(75), [0, 0, 0], 1);
    expect(sight.see(half(45), [0, 0, 0], 1)).toBe(false);
    for (let i = 0; i < 9; i++) expect(always.see(half(20), [i, 0, 0], 1)).toBe(false);
    cut.see(half(60), [0, 0, 0], 1);
    expect(cut.see(half(15), [80, 0, 0], 1)).toBe(false);
    expect(cut.see(half(15), [80, 0, 0], 1)).toBe(false);
  });
  it('hangs far away in the direction of the window, and a mark lies on its place in the picture', () => {
    const frame = new Matrix4().makeRotationY(0.7).setPosition(5, 2, -3).multiply(new Matrix4().makeScale(2, 2, 2));
    const hung = { frame, width: 1.6, height: 0.9, distance: 1.2, down: 0.09 }, { at, sight, far } = hangGlass(hung, 2, { near: 0.1, far: 5000 });
    expect(far).toBe(60);
    const corner = new Matrix4().makeTranslation(-0.5, 0.5, 0).premultiply(at).elements, mark = placeFar([1, 0, 0, 1, 0, 0], { x: 0, y: 0, w: 1, h: 1 }, { w: 1600, h: 900 }, sight, far);
    for (const i of [12, 13, 14]) expect(mark[i]!).toBeCloseTo(corner[i]!, 4);
    const near = new Matrix4().makeTranslation(-0.8, 0.45 - 0.09, -1.2).premultiply(frame).elements, to = (e: ArrayLike<number>) => { const v = [e[12]! - 5, e[13]! - 2, e[14]! + 3], n = Math.hypot(...v); return v.map((x) => x / n); };
    to(near).forEach((v, i) => expect(to(corner)[i]!).toBeCloseTo(v, 4));
    expect(glassSize(hung, { height: 1000, lens: [1, 0, 0, 0, 0, 1] })).toEqual({ w: 667, h: 375 });
  });
});

describe('what a page has put off after a new size', () => {
  const renderer = () => ({ setSize() {}, setPixelRatio() {}, setViewport() {} }) as never, camera = new PerspectiveCamera(), target = new WebGLRenderTarget(4, 4);
  it('is about its picture if it sizes the renderer, a picture of it or a lens', () => {
    const r = renderer() as unknown as { setSize(): void };
    expect(sizesPicture(r as never, target, camera, () => { r.setSize(); })).toBe(true);
    expect(sizesPicture(r as never, target, camera, () => { new WebGLRenderTarget(2, 2).setSize(8, 8); })).toBe(true);
    expect(sizesPicture(r as never, target, camera, () => { new PerspectiveCamera().updateProjectionMatrix(); })).toBe(true);
  });
  it('is about its own look if it touches none of them, and everything is as before', () => {
    const own = Object.getOwnPropertyNames(camera).join(), r = renderer();
    expect(sizesPicture(r, target, camera, () => {})).toBe(false);
    expect(Object.getOwnPropertyNames(camera).join()).toBe(own);
    expect(() => sizesPicture(r, target, camera, () => { throw new Error('x'); })).toThrow('x');
    expect(Object.getOwnPropertyNames(camera).join()).toBe(own);
  });
});
