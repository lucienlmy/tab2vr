import { Euler, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { turnTo } from '../../src/core/held-picture';

const eye = (yaw: number, pitch: number, lens: [number, number, number, number], scale = 1) => ({
  matrixWorld: new Matrix4().makeRotationFromEuler(new Euler(pitch, yaw, 0.1, 'YXZ')).scale(new Vector3(scale, scale, scale)).setPosition(3, 1, 2),
  projectionMatrix: new Matrix4().makePerspective(...lens, 0.1, 100),
});
const show = (m: number[], x: number, y: number) => { const [a, b, w] = [0, 1, 2].map((k) => m[k]! * x + m[k + 3]! * y + m[k + 6]!) as [number, number, number]; return [a / w, b / w, w] as const; };

test('the same eye sees the same picture', () => {
  const e = eye(0.4, -0.2, [-0.12, 0.09, 0.1, -0.11]);
  for (const [x, y] of [[0, 0], [0.7, -0.4], [-1, 1]] as const) { const [a, b] = show(turnTo(e, e), x, y); expect(a).toBeCloseTo(x, 6); expect(b).toBeCloseTo(y, 6); }
});

test('what is far away stays where it is, with uneven lenses and another scale of the world', () => {
  const then = eye(0.4, -0.2, [-0.12, 0.09, 0.1, -0.11]), now = eye(0.7, 0.05, [-0.09, 0.12, 0.1, -0.12], 2.5);
  const see = (e: typeof then, far: Vector3) => { const c = new PerspectiveCamera(); c.matrixWorldInverse.copy(e.matrixWorld).invert(); c.projectionMatrix.copy(e.projectionMatrix); return far.clone().applyMatrix4(c.matrixWorldInverse).applyMatrix4(c.projectionMatrix); };
  const far = new Vector3(0.2, -0.1, -1).applyEuler(new Euler(-0.05, 0.6, 0, 'YXZ')).multiplyScalar(1e7), a = see(then, far), b = see(now, far), [x, y, w] = show(turnTo(then, now), b.x, b.y);
  expect(w).toBeGreaterThan(0);
  expect(x).toBeCloseTo(a.x, 4);
  expect(y).toBeCloseTo(a.y, 4);
});

test('what is behind the picture is not in it', () => { const lens = [-0.1, 0.1, 0.1, -0.1] as [number, number, number, number]; expect(show(turnTo(eye(0, 0, lens), eye(Math.PI, 0, lens)), 0, 0)[2]).toBeLessThan(0); });
