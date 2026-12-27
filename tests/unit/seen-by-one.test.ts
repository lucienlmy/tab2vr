import { BoxGeometry, Frustum, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Sphere, Sprite, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { forBoth } from '../../src/core/gl-tape';
import { keepSeen } from '../../src/core/seen-by-one';

/** The eyes of a headset: each sees further to its own side. */
const lens = (l: number, r: number): Matrix4 => new Matrix4().makePerspective(l * 0.2, r * 0.2, 0.2, -0.28, 0.2, 2000);
function eyes(): { camera: PerspectiveCamera; views: Array<{ matrixWorld: Matrix4; projectionMatrix: Matrix4 }> } {
  const views = [-0.0325, 0.0325].map((x, i) => ({ matrixWorld: new Matrix4().makeTranslation(x, 1.6, 0), projectionMatrix: i ? lens(-0.84, 1.38) : lens(-1.38, 0.84) }));
  const camera = new PerspectiveCamera(70, 1, 0.2, 2000);
  camera.position.set(-0.0325, 1.6, 0); camera.updateMatrixWorld(); camera.projectionMatrix.copy(views[0]!.projectionMatrix);
  return { camera, views };
}
const seenBy = (l: Matrix4, world: Matrix4): ((o: Mesh) => boolean) => { const f = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(l, world.clone().invert())); return (o) => !o.frustumCulled || f.intersectsObject(o); };

it('what only the second eye sees is drawn with the lens of the first one, and nothing else that this one does not see', () => {
  const { camera, views } = eyes(), both = forBoth(camera, views)!, scene = new Scene(), row = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2);
  scene.add(row); scene.updateMatrixWorld();
  const [a, b] = views.map((v) => seenBy(v.projectionMatrix, v.matrixWorld));
  const count = [0, 0, 0];
  for (let i = 0; i < 4000; i++) { // balls of all sizes all around
    const t = i * 2.399, far = 5 + (i % 97) * 5, size = i % 2 ? 0.7 + (i % 13) / 40 : 0.01;
    row.boundingSphere = new Sphere(new Vector3(Math.sin(t) * far, 0, Math.cos(t) * far), far * size);
    const [first, second] = [a!(row), b!(row)], back = keepSeen(scene, both.first, both.second);
    expect(a!(row)).toBe(first || second);
    count[first ? 0 : second ? 1 : 2]!++;
    back();
    expect(row.frustumCulled).toBe(true);
  }
  expect(Math.min(...count)).toBeGreaterThan(50);
});

it('so is a sprite at the edge', () => {
  const { camera, views } = eyes(), both = forBoth(camera, views)!, scene = new Scene(), sprite = new Sprite();
  sprite.position.set(12, 1.6, -10); scene.add(sprite); scene.updateMatrixWorld();
  const back = keepSeen(scene, both.first, both.second);
  expect(sprite.frustumCulled).toBe(false);
  back();
  expect(sprite.frustumCulled).toBe(true);
});

it('what is hidden, or what the page always draws, stays as it is', () => {
  const { camera, views } = eyes(), both = forBoth(camera, views)!, scene = new Scene(), group = new Group(), always = new Mesh(new BoxGeometry(), new MeshBasicMaterial()), hidden = always.clone();
  always.frustumCulled = false; group.visible = false; group.add(hidden); scene.add(always, group); scene.updateMatrixWorld();
  keepSeen(scene, both.first, both.second)();
  expect([always.frustumCulled, hidden.frustumCulled]).toEqual([false, true]);
});

it('a thing that is new, and that nobody has measured yet, is drawn at once: also a row that has a new house', () => {
  const { camera, views } = eyes(), both = forBoth(camera, views)!, [a, b] = views.map((v) => seenBy(v.projectionMatrix, v.matrixWorld));
  const fresh = new Mesh(new BoxGeometry(), new MeshBasicMaterial()), row = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 1), scene = new Scene();
  fresh.position.set(12, 1.6, -10); row.setMatrixAt(0, new Matrix4().makeTranslation(12, 1.6, -10));
  row.geometry.computeBoundingSphere(); // that of one house, not of the row
  scene.add(fresh, row); scene.updateMatrixWorld();
  for (const o of [fresh, row]) expect([a!(o), b!(o)]).toEqual([false, true]);
  fresh.geometry.boundingSphere = row.boundingSphere = null;
  const back = keepSeen(scene, both.first, both.second);
  expect([fresh.frustumCulled, row.frustumCulled]).toEqual([false, false]);
  back();
});
