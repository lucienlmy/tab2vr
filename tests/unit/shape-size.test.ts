import { BoxGeometry, BufferAttribute, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { onShow } from '../../src/core/from-below';
import { heldBy } from '../../src/core/held';
import { covers } from '../../src/core/overlays';
import { ballOf, boxOf, roomOf } from '../../src/core/shape-size';
import { surrounds } from '../../src/core/side-views';

/** As the manual of three.js has it: once on the card, the corners go. */
const freed = (ball: boolean, size = 2) => {
  const shape = new BoxGeometry(size, size, size);
  if (ball) shape.computeBoundingSphere();
  for (const a of [...Object.values(shape.attributes), shape.index!]) (a as BufferAttribute).array = null as never;
  return shape;
};

describe('a shape whose corners the page has let go', () => {
  it('has no size, and three.js is not asked for one', () => {
    const shape = freed(false);
    expect(boxOf(shape)).toBeNull();
    expect(ballOf(shape)).toBeNull();
    expect(roomOf(shape)).toBeNull();
    expect(shape.boundingBox).toBeNull(); // three.js would leave an empty one
    expect(shape.boundingSphere).toBeNull();
  });
  it('is as big as its ball, where the page has worked that out before', () => {
    const { min, max } = roomOf(freed(true))!;
    expect(max.x).toBeCloseTo(Math.sqrt(3));
    expect(min.y).toBeCloseTo(-Math.sqrt(3));
  });
  it('one that still has them is measured as ever', () => {
    const shape = new BoxGeometry(2, 4, 6);
    expect(boxOf(shape)!.max).toEqual(new Vector3(1, 2, 3));
    expect(roomOf(shape)).toBe(shape.boundingBox);
  });
  it('breaks none of the looks at the scene', () => {
    const scene = new Scene(), camera = new PerspectiveCamera(70, 1.6, 0.1, 100), look = new MeshBasicMaterial();
    camera.add(new Mesh(freed(true, 0.1), look));
    scene.add(camera, new Mesh(freed(true), look), new Mesh(freed(false), look));
    scene.updateMatrixWorld(true);
    expect(() => surrounds(scene, camera, camera.matrixWorld)).not.toThrow();
    expect(() => heldBy(camera, 70, 1.6)).not.toThrow();
    expect(covers(new Mesh(freed(false), look), camera)).toBe(false);
    expect(onShow(scene, 1, [0, 0, 10], [0, 0, -1], [0, 1, 0])).toBeCloseTo(10, 0);
  });
});
