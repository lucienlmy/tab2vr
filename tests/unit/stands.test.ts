import { describe, expect, it } from 'vitest';
import { Bone, BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Scene, Skeleton, SkinnedMesh, type Matrix4 } from 'three';
import { Stands, Watch } from '../../src/core/stands';

const thing = () => new Mesh(new BoxGeometry(), new MeshBasicMaterial());
const world = (o: Object3D) => o.matrixWorld.elements.map((n) => +n.toFixed(6));
/** A frame with one draw of the scene after each of these. */
function frame(scene: Scene, ...steps: Array<() => void>) { return frameOf(new Watch(), scene, ...steps); }
function frameOf(watch: Watch, scene: Scene, ...steps: Array<() => void>) {
  watch.begin();
  const stood = steps.map((step) => { step(); const many: InstancedMesh[] = []; scene.traverse((o) => { if (o instanceof InstancedMesh) many.push(o); }); const s = watch.stand(scene, many); scene.updateMatrixWorld(); return s; });
  let moved = 0;
  return { stood, differs: watch.differ(stood), stands: new Stands(stood, () => { moved++; }), get moved() { return moved; } };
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
    expect(frame(scene, () => {}, () => {}).differs).toBe(false);
    expect(frame(scene, () => {}, () => { a.position.x = 1; }).differs).toBe(true);
    expect(frame(scene, () => {}, () => { a.add(new Group()); }).differs).toBe(true);
    const watch = new Watch();
    watch.begin();
    expect(watch.differ([watch.stand(scene), watch.stand(new Scene())]), 'two scenes').toBe(false);
  });
  it('a large world is looked over piece by piece; what changes is found within a round, and is followed in every frame from then on', () => {
    const scene = new Scene(), parts = Array.from({ length: 400 }, () => new Group()), watch = new Watch(), late = new Group();
    scene.add(...parts);
    const idle = () => frameOf(watch, scene, () => {}, () => {}), a = parts[333]!;
    const moving = () => frameOf(watch, scene, () => { a.position.y = 0; }, () => { a.position.y = 1000; });
    expect(idle().stood[0]!.objects).toHaveLength(401);
    expect(idle().stood[0]!.objects.length).toBeLessThan(30);
    let found = 0;
    while (!moving().differs) found++;
    expect(found).toBeLessThan(16);
    for (let i = 0; i < 40; i++) expect(moving().differs, `${i}`).toBe(true);
    for (let i = 0; i < 40; i++) idle();
    expect(idle().stood[0]!.objects, 'and no longer').not.toContain(a);
    for (let i = 0; i < 20; i++) expect(frameOf(watch, scene, () => { scene.add(late); }, () => { scene.remove(late); }).differs, 'what comes and goes is seen at once').toBe(true);
  });
  it('a part is not looked at while it is out: its place is then that of the draw it was in', () => {
    const scene = new Scene(), a = new Group();
    const f = frame(scene, () => { scene.add(a); a.position.x = 4; }, () => { scene.remove(a); a.position.x = 90; });
    f.stands.set(f.stood[0]!);
    expect(a.matrixWorld.elements[12]).toBe(4);
  });
});
