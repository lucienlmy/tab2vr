import { Frustum, Matrix4, Sphere, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { cross, matricesOf, normalize, readCamera, type PageCamera, type Vec } from '../../src/core/gpu-camera';
import { sightInstead, watchSight, wholeOf } from '../../src/core/gpu-sight';

function camera(at: Vec, forward: Vec, more: Partial<PageCamera> = {}): PageCamera {
  const f = normalize(forward), right = normalize(cross(f, [0, 1, 0]));
  return { at, forward: f, right, up: cross(right, f), sx: 1, ox: 0, sy: 1.6, oy: 0, a: 1.001, b: -0.1, ...more };
}
const matrix = (c: PageCamera) => new Matrix4().fromArray(matricesOf(c).viewProjection);
const eyes = (forward: Vec) => [camera([-0.03, 3, 0], forward, { sx: 0.9, ox: -0.2, sy: 0.9 }), camera([0.03, 3, 0], forward, { sx: 0.9, ox: 0.2, sy: 0.9 })];
const last = camera([0, 3, 0], [0, 0, -1]);
const win = () => ({ THREE: { Frustum: class extends Frustum {} } });
const has = (f: Frustum, ...at: Vec) => f.intersectsSphere(new Sphere(new Vector3(...at), 0.1));
/** What a page has in its picture, from the camera of its next frame, for a player who looks that way. */
function seen(m: Matrix4, forward: Vec | null, before: Matrix4[] = []): Frustum {
  const w = win(), stop = watchSight(w as unknown as Window, () => forward && { last, whole: wholeOf(eyes(forward)), frame: 1 });
  for (const b of before) new w.THREE.Frustum().setFromProjectionMatrix(b);
  const f = new w.THREE.Frustum().setFromProjectionMatrix(m);
  stop();
  expect(w.THREE.Frustum.prototype.setFromProjectionMatrix).toBe(Frustum.prototype.setFromProjectionMatrix);
  return f;
}
const next = camera([1, 3, -20], [0.02, 0, -1]);

it('what the player turns to is in the picture, wherever the page looks', () => {
  const own = seen(matrix(next), null), left = seen(matrix(next), [-1, 0, 0]);
  expect([has(own, 1, 3, -60), has(own, -40, 3, -20)]).toEqual([true, false]);
  expect([has(left, 1, 3, -60), has(left, -40, 3, -20), has(left, 40, 3, -20)]).toEqual([false, true, false]);
});

it('both uneven eyes see all of theirs', () => {
  const f = seen(matrix(next), [0, 0, -1]);
  for (const e of eyes([0, 0, -1])) for (const x of [-0.98, 0.98]) expect(has(f, 1 + 20 * (x - e.ox) / e.sx, 3, -40)).toBe(true);
});

it('a mirror shows what the player turns to', () => {
  const upsideDown = matrix(next).multiply(new Matrix4().makeScale(1, -1, 1)), wide = new Matrix4().makeScale(0.76, 0.76, 1).multiply(upsideDown);
  const left = seen(wide, [-1, 0, 0], [matrix(next)]);
  // Its world hangs upside down below the water.
  expect([has(left, -40, -3, -20), has(left, 40, -3, -20)]).toEqual([true, false]);
  expect(readCamera(wide.elements)).not.toBeNull();
});

it('lamps, maps and other views stay as they are', () => {
  for (const c of [camera([0, 30, 0], [0.1, -1, 0]), camera([0, 3, 0], [1, 0, 0], { sx: 1, sy: 1 }), camera([0, 3, 0], [0, 0, -1], { sx: 4, sy: 6.4 })]) {
    expect(sightInstead(matrix(c).elements, last, wholeOf(eyes([-1, 0, 0])), null)).toBeNull();
  }
  expect(sightInstead(new Matrix4().makeOrthographic(-1, 1, 1, -1, 0, 10).elements, last, last, null)).toBeNull();
});

it('a page without three.js for all its scripts is left alone', () => { expect(() => watchSight({} as Window, () => null)()).not.toThrow(); });
