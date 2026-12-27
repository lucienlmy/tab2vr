import { describe, expect, it } from 'vitest';
import { Bone, BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Scene, Skeleton, SkinnedMesh, type Matrix4 } from 'three';
import { differ, standOf, Stands } from '../../src/core/stands';

const thing = () => new Mesh(new BoxGeometry(), new MeshBasicMaterial());
const world = (o: Object3D) => o.matrixWorld.elements.map((n) => +n.toFixed(6));
/** A frame with one draw of the scene after each of these. */
function frame(scene: Scene, ...steps: Array<() => void>) {
  const stood = steps.map((step) => { step(); const s = standOf(scene); scene.updateMatrixWorld(); return s; });
  let moved = 0;
  return { stood, stands: new Stands(stood, () => { moved++; }), get moved() { return moved; } };
}

describe('a world that the page changes between two draws of one frame', () => {
  it('a part that was moved away stands where it was, with all that hangs on it, and goes back', () => {
    const scene = new Scene(), a = new Group(), inner = new Group(), leaf = thing();
    a.scale.set(2, 1, 3); a.rotation.y = 0.7; inner.position.set(1, 2, 3); inner.rotation.x = 0.4; leaf.position.x = 5;
    scene.add(a.add(inner.add(leaf)));
    let then: number[][] = [];
    const f = frame(scene, () => { a.position.y = 3; }, () => { then = [a, inner, leaf].map(world); a.position.y = 1000; inner.position.x = 9; });
    const last = [a, inner, leaf].map(world), back = f.stands.set(f.stood[0]!);
    [a, inner, leaf].forEach((o, i) => world(o).forEach((n, k) => expect(n).toBeCloseTo(then[i]![k]!, 4)));
    expect([a.position.y, inner.position.x], 'the page never hears of it').toEqual([1000, 9]);
    back();
    f.stands.set(f.stood[1]!)();
    [a, inner, leaf].forEach((o, i) => world(o).forEach((n, k) => expect(n).toBeCloseTo(last[i]![k]!, 4)));
    f.stands.end();
    expect([a, inner, leaf].map(world)).toEqual(last);
  });
  it('one that is hidden and moved for the next draw, too', () => {
    const scene = new Scene(), a = new Group().add(thing());
    scene.add(a);
    const f = frame(scene, () => { a.position.y = 3; }, () => { a.visible = false; a.position.y = 1000; });
    f.stands.set(f.stood[0]!);
    expect(a.matrixWorld.elements[13]).toBeCloseTo(3, 6);
  });
  it('a part that was taken out is there again, and the page\'s own list comes back', () => {
    const scene = new Scene(), a = new Group(), b = new Group();
    const f = frame(scene, () => { scene.add(a); }, () => { scene.remove(a); scene.add(b); }), { children } = scene;
    const back = f.stands.set(f.stood[0]!);
    expect(scene.children).toEqual([a]);
    back();
    expect(scene.children).toBe(children);
    expect(children).toEqual([b]);
  });
  it('as many copies as there were', () => {
    const scene = new Scene(), many = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 10);
    scene.add(new Group().add(new Group().add(new Group().add(new Group().add(new Group().add(many))))));
    const f = frame(scene, () => { many.count = 7; }, () => { many.count = 0; }), back = f.stands.set(f.stood[0]!);
    expect(many.count).toBe(7);
    back();
    expect(many.count).toBe(0);
  });
  it('a body keeps the way back from its own place, and is worked out again', () => {
    const scene = new Scene(), a = new Group(), body = new SkinnedMesh(new BoxGeometry(), new MeshBasicMaterial()), bone = new Bone();
    body.add(bone); body.bind(new Skeleton([bone]));
    scene.add(a.add(body));
    const f = frame(scene, () => { a.position.x = 1; }, () => { a.position.x = 50; });
    f.stands.set(f.stood[0]!);
    expect((body.bindMatrixInverse as Matrix4).elements[12]).toBeCloseTo(-1, 6);
    expect(f.moved).toBe(1);
    f.stands.end();
    expect((body.bindMatrixInverse as Matrix4).elements[12]).toBeCloseTo(-50, 6);
    expect(f.moved).toBe(2);
  });
  it('nothing to do where nothing has changed', () => {
    const scene = new Scene(), a = new Group();
    scene.add(a.add(thing()));
    expect(differ(frame(scene, () => {}, () => {}).stood)).toBe(false);
    expect(differ(frame(scene, () => {}, () => { a.position.x = 1; }).stood)).toBe(true);
    expect(differ(frame(scene, () => {}, () => { a.add(new Group()); }).stood)).toBe(true);
    const other = new Scene();
    expect(differ([standOf(scene), standOf(other)]), 'two scenes').toBe(false);
  });
});
