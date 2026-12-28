import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { standOf } from '../../src/core/slant-world';

const slanted = (from: [number, number, number], at: [number, number, number], high = 10, shape = 16 / 9) => {
  const c = new OrthographicCamera((-high * shape) / 2, (high * shape) / 2, high / 2, -high / 2, 0.1, 500);
  c.position.set(...from); c.lookAt(...at); c.updateMatrixWorld();
  return c;
};

describe('standOf', () => {
  it('looks at the ground in the middle of the picture, where it is just as large', () => {
    const c = slanted([40, 30, 45], [10, 0, 15]), s = standOf(c, 16 / 9)!;
    s.middle.forEach((n, k) => expect(n).toBeCloseTo([10, 0, 15][k]!, 4));
    const p = new PerspectiveCamera(50, 16 / 9, 0.1, 1000), back = new Vector3(0, 0, 1).transformDirection(c.matrixWorld);
    p.quaternion.copy(c.quaternion); p.position.set(...s.middle).addScaledVector(back, s.away); p.updateMatrixWorld();
    for (const [x, y] of [[0, 0], [3, 2], [-7, -4]] as const) { // in the plane through that middle
      const v = new Vector3(...s.middle).addScaledVector(new Vector3(1, 0, 0).transformDirection(c.matrixWorld), x).addScaledVector(new Vector3(0, 1, 0).transformDirection(c.matrixWorld), y);
      const flat = v.clone().project(c), deep = v.clone().project(p);
      expect(deep.x).toBeCloseTo(flat.x, 4);
      expect(deep.y).toBeCloseTo(flat.y, 4);
    }
  });
  it('follows the zoom of the page', () => {
    const c = slanted([40, 30, 45], [10, 0, 15]), before = standOf(c, 16 / 9)!.away;
    c.zoom = 2; c.updateProjectionMatrix();
    expect(standOf(c, 16 / 9)!.away).toBeCloseTo(before / 2, 5);
  });
  it('is not for gauges, a map from above, a lamp, or a camera with perspective', () => {
    expect(standOf(slanted([0, 5, 20], [0, 5, 0]), 16 / 9)).toBeNull();
    expect(standOf(slanted([0, 50, 0.001], [0, 0, 0]), 16 / 9)).toBeNull();
    expect(standOf(slanted([40, 30, 45], [10, 0, 15], 10, 1), 16 / 9)).toBeNull();
    const p = new PerspectiveCamera(50, 16 / 9); p.position.set(4, 4, 4); p.lookAt(0, 0, 0); p.updateMatrixWorld();
    expect(standOf(p, 16 / 9)).toBeNull();
  });
});
