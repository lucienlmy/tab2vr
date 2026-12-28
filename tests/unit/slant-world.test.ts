import { BoxGeometry, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { groundOf, SlantWorlds, standOf } from '../../src/core/slant-world';

const slanted = (from: [number, number, number], at: [number, number, number], high = 10, shape = 16 / 9) => {
  const c = new OrthographicCamera((-high * shape) / 2, (high * shape) / 2, high / 2, -high / 2, 0.1, 500);
  c.position.set(...from); c.lookAt(...at); c.updateMatrixWorld();
  return c;
};

describe('standOf', () => {
  it('looks at the ground in the middle of the picture, where it is just as large', () => {
    const c = slanted([40, 30, 45], [10, 0, 15]), s = standOf(c, [16 / 9])!;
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
    const c = slanted([40, 30, 45], [10, 0, 15]), before = standOf(c, [16 / 9])!.away;
    c.zoom = 2; c.updateProjectionMatrix();
    expect(standOf(c, [16 / 9])!.away).toBeCloseTo(before / 2, 5);
  });
  it('is still that world when the page gives its camera the shape of an eye, and no other shape', () => {
    const wide = slanted([40, 30, 45], [10, 0, 15]), eye = slanted([40, 30, 45], [10, 0, 15], 10, 0.9), shapes = [16 / 9, 0.9];
    expect(standOf(eye, [16 / 9])).toBeNull();
    for (const c of [wide, eye]) expect(standOf(c, shapes)!.away).toBeCloseTo(standOf(wide, [16 / 9])!.away, 5);
    expect(standOf(slanted([40, 30, 45], [10, 0, 15], 10, 1.2), shapes)).toBeNull();
  });
  it('is not for gauges, a map from above, a lamp, or a camera with perspective', () => {
    expect(standOf(slanted([0, 5, 20], [0, 5, 0]), [16 / 9])).toBeNull();
    expect(standOf(slanted([0, 50, 0.001], [0, 0, 0]), [16 / 9])).toBeNull();
    expect(standOf(slanted([40, 30, 45], [10, 0, 15], 10, 1), [16 / 9])).toBeNull();
    const p = new PerspectiveCamera(50, 16 / 9); p.position.set(4, 4, 4); p.lookAt(0, 0, 0); p.updateMatrixWorld();
    expect(standOf(p, [16 / 9])).toBeNull();
  });
});

describe('how high the things lie', () => {
  const block = (x: number, y: number, z: number, wide: number, high: number) => { const m = new Mesh(new BoxGeometry(wide, high, wide), new MeshBasicMaterial()); m.position.set(x, y, z); m.updateMatrixWorld(); return m; };
  /** The player's camera after so many frames of the page. */
  const world = (scene: Scene) => {
    let now = 0;
    const slants = new SlantWorlds({ xr: { getCamera: () => new (class extends PerspectiveCamera {})() } } as never, () => now);
    return (camera: OrthographicCamera, frames = 1) => { let own; for (let i = 0; i < frames; i++) { now += 16; own = slants.of(scene, camera, [16 / 9]); } return own!; };
  };
  const scene = (...all: Mesh[]) => { const s = new Scene(); s.add(...all, new Mesh(), new Mesh(), new Mesh()); return s; };

  it('stands over a floor that lies anywhere, also behind the camera of the page', () => {
    for (const level of [60, 0, -25]) {
      const c = slanted([10, 10, 10], [0, 0, 0]); c.near = -500; c.updateProjectionMatrix();
      const own = world(scene(block(0, level - 1, 0, 300, 2)))(c, 10);
      expect(own.position.y).toBeCloseTo(level + (5 / Math.tan((25 * Math.PI) / 180)) / Math.sqrt(3), 1);
    }
  });
  it('is further away than what stands up high', () => {
    const own = world(scene(block(0, -1, 0, 300, 2), block(12, 6, 12, 6, 12)))(slanted([40, 40, 40], [0, 0, 0]), 10);
    expect(own.position.y).toBeGreaterThan(15);
  });
  it('stays as high while the page looks round, and goes along to another place', () => {
    const all = scene(block(0, -1, 0, 300, 2), block(40, 1, 0, 14, 2)), see = world(all), c = slanted([40, 40, 40], [0, 0, 0]);
    const { y } = see(c, 10).position;
    c.position.x += 40; expect(see(c, 400).position.y).toBeCloseTo(y, 4);
    all.children[0]!.position.y = 30; all.children[0]!.updateMatrixWorld();
    expect(see(c, 400).position.y).toBeCloseTo(y + 31 - 0, -1);
  });
  it('points at a place where the page finds the same one, and sees it there', () => {
    let now = 0;
    const slants = new SlantWorlds({ xr: { getCamera: () => new (class extends PerspectiveCamera {})() } } as never, () => now), c = slanted([40, 30, 45], [10, 0, 15]), all = scene(block(0, -1, 0, 300, 2));
    let own!: PerspectiveCamera;
    for (let i = 0; i < 9; i++) { now += 16; own = slants.of(all, c, [16 / 9])!; }
    const place = new Vector3(13, 0, 11), hand = new Vector3(14, 6, 20), dir = place.clone().sub(hand).normalize(), page = place.clone().project(c);
    const way = slants.wayTo(own, hand.toArray(), dir.toArray())!, cursor = own.position.clone().add(new Vector3(...way)).project(own);
    expect(cursor.x).toBeCloseTo(page.x, 4); expect(cursor.y).toBeCloseTo(page.y, 4);
    const at = slants.seenAt(own, page.x, page.y)!, seen = place.clone().project(own);
    expect(at.x).toBeCloseTo(seen.x, 4); expect(at.y).toBeCloseTo(seen.y, 4);
    expect(at.far).toBeCloseTo(-place.clone().applyMatrix4(own.matrixWorldInverse).z, 4);
    expect(slants.wayTo(c, [0, 1, 0], [0, -1, 0])).toBeNull();
  });
  it('goes by most of what is seen', () => { expect(groundOf([0, 0, 0, 9, 0].map((height) => ({ height, higher: 0 })))).toEqual({ level: 0, top: 9 }); expect(groundOf([])).toBeNull(); });
});
