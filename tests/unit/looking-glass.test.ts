import { Matrix4, PerspectiveCamera, WebGLRenderTarget } from 'three';
import { describe, expect, it } from 'vitest';
import { GlassWatch, glassSize, hangGlass } from '../../src/core/looking-glass';
import { placeFar } from '../../src/core/far-marks';
import { sizesPicture } from '../../src/core/own-look';

const half = (fov: number) => Math.tan((fov * Math.PI) / 360);

describe('a glass before the eye', () => {
  /** `fovs`: one every `ms`. When it began and ended, by their places. */
  const play = (fovs: readonly number[], ms: number, at = (_: number): [number, number, number] => [0, 0, 0], w = new GlassWatch()) => fovs.map((fov, i) => w.see(half(fov), at(i), 1, i * ms));
  const from = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

  it('is a lens that has become much narrower in one place, and is gone when it opens again', () => {
    expect(play([64, 64, 50, 38, 26, 10, 30, 64], 40)).toEqual([false, false, false, false, true, true, true, false]);
  });
  it('is no iron sight, no lens that was always narrow, and no cut to another camera', () => {
    expect(play([75, 75, 45, 45], 40)).not.toContain(true);
    expect(play(new Array(9).fill(20), 40, (i) => [i, 0, 0])).not.toContain(true);
    expect(play([60, 15, 15], 40, (i) => [i ? 80 : 0, 0, 0])).not.toContain(true);
  });
  it('is put to the eye at once, on a ship that sails as well, and stays there for as long as one looks', () => {
    const seen = play([...new Array(40).fill(64), ...from(64, 10, 12), ...new Array(400).fill(10), ...from(10, 64, 12)], 16, (i) => [i * 0.15, 5, 0]);
    expect(seen.indexOf(true)).toBeLessThan(52);
    expect(seen.slice(52, 452)).not.toContain(false);
    expect(seen.at(-1)).toBe(false);
  });
  it('comes in steps too: the gun first, some seconds later its scope', () => {
    const seen = play([...new Array(20).fill(64), ...from(64, 42, 10), ...new Array(200).fill(42), ...from(42, 26, 15), 26, 26, ...from(26, 42, 15)], 16);
    expect(seen.slice(0, 230)).not.toContain(true);
    expect(seen[246]).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });
  it('is also seen where a slow machine draws few pictures', () => {
    expect(play([64, 64, 12, 12, 12], 700)).toEqual([false, false, true, true, true]);
  });
  it('is known below deck as well, when the picture has stood still just as the player went there', () => {
    const fovs = [...new Array(20).fill(64), 50, ...from(48, 42, 5), ...new Array(200).fill(42), ...from(42, 26, 15), 26, 26];
    expect(play(fovs, 16, (i) => [0, i < 20 ? 5 : 9, 0]).at(-1)).toBe(true);
    expect(play([64, 64, 15, 15, 15], 16, (i) => [0, i < 2 ? 5 : 9, 0])).not.toContain(true);
  });
  it('is no camera of the page that follows somebody and comes closer over seconds, as Wreckchair shows a player who is out the others', () => {
    const chase = [...new Array(30).fill(68), ...from(60, 38, 60), ...from(38, 28, 240)];
    expect(play(chase, 20, (i) => [i * 0.2, 8 - i * 0.01, 20])).not.toContain(true);
  });
  it('is not the camera of the title of Wreckchair either, that opens wide and comes closer in a second and a half, also where a picture is late', () => {
    const film = [...new Array(30).fill(52), ...from(52, 46, 15), ...from(45, 26, 40), ...from(25, 17, 40), 17, 17];
    expect(play(film, 20)).not.toContain(true);
    for (let late = 2; late < 15; late++) for (let k = 0; k < late; k++) expect(play(film.filter((_, i) => i % late === k), 20 * late), `${late}`).not.toContain(true);
  });
  it('is no lens of a film that was narrow from the start, however fast that comes closer', () => {
    expect(play([...new Array(30).fill(40), ...from(40, 14, 10), 14, 14], 16)).not.toContain(true);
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
