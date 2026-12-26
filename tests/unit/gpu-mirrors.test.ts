import { Matrix4, PerspectiveCamera, Plane, Vector3, Vector4 } from 'three';
import { expect, test } from 'vitest';
import { GpuMirrors, isMirrored } from '../../src/core/gpu-mirrors';

/** As three.js r186 does it for a mirror that lies at `at` and looks along `normal`. */
function mirrored(camera: PerspectiveCamera, at: Vector3, normal: Vector3): PerspectiveCamera {
  const seen = camera.clone(), from = new Vector3().setFromMatrixPosition(camera.matrixWorld), turn = new Matrix4().extractRotation(camera.matrixWorld);
  seen.position.copy(at).sub(from).reflect(normal).negate().add(at);
  const ahead = new Vector3(0, 0, -1).applyMatrix4(turn).add(from);
  const target = new Vector3().subVectors(at, ahead).reflect(normal).negate().add(at);
  seen.up.set(0, 1, 0).applyMatrix4(turn).reflect(normal);
  seen.lookAt(target);
  seen.updateMatrixWorld();
  seen.projectionMatrix.copy(camera.projectionMatrix);
  const plane = new Plane().setFromNormalAndCoplanarPoint(normal, at).applyMatrix4(seen.matrixWorldInverse), clip = new Vector4(...plane.normal.toArray(), plane.constant), p = seen.projectionMatrix.elements;
  const q = new Vector4((Math.sign(clip.x) + p[8]!) / p[0]!, (Math.sign(clip.y) + p[9]!) / p[5]!, -1, (1 + p[10]!) / p[14]!);
  clip.multiplyScalar(1 / clip.dot(q));
  [p[2], p[6], p[10], p[14]] = clip.toArray();
  return seen;
}
function eye(): PerspectiveCamera {
  const c = new PerspectiveCamera(90, 1, 0.1, 100);
  c.position.set(0.3, 2, 1);
  c.rotation.set(-0.3, 0.4, 0.1);
  c.updateMatrixWorld();
  c.projectionMatrix.elements[8] = -0.24;
  return c;
}
const xOf = (c: PerspectiveCamera, p: Vector3): number => p.clone().applyMatrix4(new Matrix4().copy(c.matrixWorld).invert()).applyMatrix4(c.projectionMatrix).x;
const water = new Vector3(), up = new Vector3(0, 1, 0);

test('what a mirror shows is where it would be seen through the lens of this eye', () => {
  const camera = eye(), seen = mirrored(camera, water, up), mirrors = new GpuMirrors(), far = new Vector3(-3, 5, -9), before = seen.projectionMatrix.clone();
  const behind = far.clone().setY(-5); // the same thing below the water, for the eye
  let at = NaN;
  expect(Math.abs(-xOf(seen, far) - xOf(camera, behind)), 'the mistake').toBeCloseTo(0.48, 5);
  mirrors.draw(camera, () => mirrors.draw(seen, () => { at = -xOf(seen, far); }));
  expect(at).toBeCloseTo(xOf(camera, behind), 5);
  expect(seen.projectionMatrix.equals(before)).toBe(true);
});

test('the lens of a mirror reaches as far as if three.js had turned it before it cut away what is behind the mirror', () => {
  const camera = eye(), mirrors = new GpuMirrors(), seen = mirrored(camera, water, up), other = camera.clone();
  other.projectionMatrix.copy(camera.projectionMatrix).elements[8] = 0.24;
  const wanted = mirrored(other, water, up).projectionMatrix.elements;
  mirrors.draw(camera, () => mirrors.draw(seen, () => seen.projectionMatrix.elements.forEach((x, i) => expect(x, String(i)).toBeCloseTo(wanted[i]!, 6))));
  expect(seen.projectionMatrix.elements[8]).toBe(-0.24);
});

test('a mirror seen in a mirror is turned once more', () => {
  const camera = eye(), mirrors = new GpuMirrors(), wall = new Vector3(0, 0, -12), out = new Vector3(0, 0, 1), sides: number[] = [];
  mirrors.draw(camera, () => { const a = mirrored(camera, water, up); mirrors.draw(a, () => { const b = mirrored(a, wall, out); sides.push(a.projectionMatrix.elements[8]!); mirrors.draw(b, () => sides.push(b.projectionMatrix.elements[8]!)); }); });
  expect(sides).toEqual([0.24, -0.24]);
});

test('left as they are: a lens that is turned already, a mirror drawn before the world, other views, the camera itself', () => {
  const camera = eye(), mirrors = new GpuMirrors(), side = (outer: PerspectiveCamera | null, c: PerspectiveCamera): number => {
    let x = NaN;
    const inner = () => mirrors.draw(c, () => { x = c.projectionMatrix.elements[8]!; });
    if (outer) mirrors.draw(outer, inner); else inner();
    return x;
  };
  const turned = mirrored(camera, water, up);
  turned.projectionMatrix.elements[8] = 0.24;
  expect(side(camera, turned)).toBe(0.24);
  expect(side(null, mirrored(camera, water, up))).toBe(-0.24);
  const portal = eye(); portal.position.y = 7; portal.updateMatrixWorld();
  expect(side(camera, portal)).toBe(-0.24);
  expect(side(camera, camera)).toBe(-0.24);
  expect(isMirrored(camera.matrixWorld, mirrored(camera, water, up).matrixWorld)).toBe(true);
});
