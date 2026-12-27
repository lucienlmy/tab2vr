import { Bone, BoxGeometry, BufferAttribute, Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, ShaderChunk, ShaderLib, Skeleton, SkinnedMesh, TorusKnotGeometry, Uint16BufferAttribute, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FromAbove, liftsGround, meets } from '../../src/core/from-above';
import { Rig } from '../../src/core/rig';

const SETTINGS = { levelHorizon: true, up: 0, chase: false, chaseUp: 0, chaseBack: 0, forward: 0, drawDistance: 0 };
const stage = (down: number, height: number, ...more: Mesh[]) => lensed(50, down, height, ...more);
const lensed = (lens: number, down: number, height: number, ...more: Mesh[]) => {
  const scene = new Scene(), ground = new Mesh(new PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new MeshBasicMaterial());
  scene.add(ground, ...more); scene.updateMatrixWorld(true);
  const cam = new PerspectiveCamera(lens, 1.6, 0.1, 1000), rad = down * Math.PI / 180;
  cam.rotation.order = 'YXZ'; cam.position.set(0, height, height / Math.tan(rad)); cam.rotation.set(-rad, 0, 0); cam.updateMatrixWorld(true);
  const rig = new Rig(cam as never); let may = true, nobody = false, now = 0;
  const above = new FromAbove(() => scene as never, () => may, () => nobody);
  rig.above = (pos, d, ahead, meter, view) => above.place(pos, d, ahead, meter, view, now);
  const run = (ms = 2000) => { for (const end = now + ms; now < end; now += 14) rig.follow(cam as never, SETTINGS as never); const at = new Vector3().setFromMatrixPosition(rig.world as never), l = Math.hypot(at.x, at.y, at.z); return { at, far: l, down: Math.asin(at.y / l) * 180 / Math.PI }; };
  return { cam, rig, above, run, ground, scene, stop: () => { may = false; }, still: () => { nobody = true; } };
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial()); m.position.set(x, y, z); return m; };

describe('a page that looks from above', () => {
  it('has its middle before the player, as far away as it was, with a level horizon', () => {
    const s = stage(60, 23), far = 23 / Math.sin(Math.PI / 3), r = s.run();
    expect(r.down).toBeCloseTo(40, 1);
    expect(r.far).toBeCloseTo(far, 1);
    expect(s.rig.world.elements[5]).toBeCloseTo(1, 6); // up is up
  });

  it('is seen from a little lower than the page sees it, and never from too low', () => {
    expect(stage(35, 23).run().down).toBeCloseTo(30, 1);
    expect(stage(55, 23).run().down).toBeCloseTo(35, 1);
  });

  it('comes closer where the page has a narrow lens, and stays on its middle', () => {
    const s = lensed(32, 59, 37), far = 37 / Math.sin(59 * Math.PI / 180), r = s.run();
    expect(r.far).toBeCloseTo(far * Math.tan(16 * Math.PI / 180) / Math.tan(25 * Math.PI / 180), 1);
    expect(r.down).toBeCloseTo(39, 1);
    expect(lensed(8, 59, 37).run().far, 'not into it').toBeCloseTo(far * 0.4, 1);
  });

  it('takes him there in one smooth way', () => {
    const s = stage(60, 23); let was: number | null = null, most = 0;
    for (let i = 0; i < 300; i++) { const y = s.run(14).at.y; if (was !== null) most = Math.max(most, Math.abs(y - was)); was = y; }
    expect(s.above.middle!.map((v) => Math.round(v))).toEqual([0, 0, 0].map((v) => expect.closeTo(v, 5)));
    const eye = (x: number) => s.cam.matrixWorld.clone().makeRotationX(x).setPosition(0, 5, 0).elements;
    expect(s.above.along(eye(-Math.PI / 2)), 'straight down on the board').toBeCloseTo(5, 1);
    expect(s.above.along(eye(-Math.PI / 6))).toBeCloseTo(10, 1);
    expect(s.above.along(eye(0.2)), 'over it').toBeNull();
    expect(most).toBeGreaterThan(0); expect(most).toBeLessThan(0.3);
  });

  it('a hand that points at a place on the board is told to the page as its own camera sees that place', () => {
    const s = stage(60, 23); s.run();
    const eye = s.cam.position, hand = [1, 4, 12] as const;
    for (const [x, z] of [[0, 0], [6, -5], [-8, 3]] as const) {
      const to = new Vector3(x - hand[0], -hand[1], z - hand[2]).normalize(), way = new Vector3(...s.above.wayTo(hand, [to.x, to.y, to.z], [eye.x, eye.y, eye.z])!).normalize();
      expect(way.angleTo(new Vector3(x, 0, z).sub(eye)), `${x} ${z}`).toBeLessThan(0.01);
      expect(way.angleTo(to), 'and not the way of the hand').toBeGreaterThan(0.1);
    }
    expect(s.above.wayTo(hand, [0, 0.1, -1], [0, 0, 0]), 'over the board').toBeNull();
    const low = stage(20, 23); low.run();
    expect(low.above.wayTo(hand, [0, -1, 0], [0, 0, 0]), 'he sees it from where the page does').toBeNull();
  });

  it('goes back as smoothly when the page brings its camera down to the board', () => {
    const s = lensed(32, 60, 23); let was = s.run().at.clone(), most = 0;
    for (let d = 60; d > 20; d -= 0.25) {
      const rad = d * Math.PI / 180, far = 23 / Math.sin(Math.PI / 3);
      s.cam.position.set(0, far * Math.sin(rad), far * Math.cos(rad)); s.cam.rotation.set(-rad, 0, 0); s.cam.updateMatrixWorld(true);
      const at = s.run(14).at; most = Math.max(most, at.distanceTo(was)); was = at.clone();
    }
    expect(most).toBeLessThan(0.6);
    expect(s.run().at.distanceTo(s.cam.position)).toBeLessThan(0.01);
  });

  it('goes along with a hero that walks', () => {
    const s = stage(60, 23), was = s.run().at;
    s.cam.position.x += 10; s.cam.position.z -= 5; s.cam.updateMatrixWorld(true);
    const at = s.run(14).at;
    expect(at.x - was.x).toBeCloseTo(10, 3); expect(at.z - was.z).toBeCloseTo(-5, 3);
  });

  it('looks over what stands in the way', () => {
    expect(stage(60, 23, box(40, 10, 1, 0, 5, 14)).run().down).toBeGreaterThan(36);
    const trees = new InstancedMesh(new BoxGeometry(2, 14, 2), new MeshBasicMaterial(), 21);
    for (let i = 0; i < 21; i++) trees.setMatrixAt(i, new Matrix4().makeTranslation((i - 10) * 2, 7, 18));
    expect(stage(60, 23, trees).run().down).toBeGreaterThan(36);
  });

  it('asks nothing of what has a skeleton: that goes about, and a ray at it costs a whole frame', () => {
    const shape = new BoxGeometry(200, 12.5, 1), corners = shape.attributes.position!.count, bone = new Bone(), beast = new SkinnedMesh(shape, new MeshBasicMaterial());
    shape.setAttribute('skinIndex', new Uint16BufferAttribute(new Array(corners * 4).fill(0), 4)); shape.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: corners * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
    beast.add(bone); beast.bind(new Skeleton([bone])); beast.position.set(0, 6.25, 8);
    let asked = 0; beast.raycast = () => { asked++; };
    expect(stage(60, 23, beast).run().down).toBeCloseTo(40, 1);
    expect(asked).toBe(0);
  });

  it('goes through a big mesh, and many big copies, bit by bit, and finds the same as in one go', () => {
    const fine = () => { // corners that only three's own search reads
      const g = new PlaneGeometry(400, 400, 300, 300).rotateX(-Math.PI / 2); return g.setAttribute('position', new BufferAttribute(new Float64Array(g.attributes.position!.array), 3)); }, bits = (m: Mesh) => { let most = 0, asked = 0; const was = Object.getPrototypeOf(m).raycast; // what one frame may cost: corners in one go
      const own = m.geometry.index!.count; m.constructor.prototype.raycast = function (this: Mesh, ...a: unknown[]) { if (this.geometry && (this === m || Object.getPrototypeOf(this) === m)) { asked++; most = Math.max(most, Math.min(own, this.geometry.drawRange.count) * ((this as unknown as InstancedMesh).count ?? 1)); } return was.apply(this, a); };
      return () => { m.constructor.prototype.raycast = was; return { most, asked }; }; };
    const ground = new Mesh(fine(), new MeshBasicMaterial()), s = stage(60, 23, ground), done = bits(ground); s.scene.remove(s.ground);
    const range = ground.geometry.drawRange, r = s.run(6000), seen = done();
    expect(r.down).toBeCloseTo(40, 1); expect(seen.asked).toBeGreaterThan(10); expect(seen.most).toBeLessThanOrEqual(6000);
    expect(ground.geometry.drawRange).toBe(range); expect(range).toEqual({ start: 0, count: Infinity });
    const tiles = new InstancedMesh(fine(), new MeshBasicMaterial(), 9), t = stage(60, 23, tiles); t.scene.remove(t.ground);
    for (let i = 0; i < 9; i++) tiles.setMatrixAt(i, new Matrix4().makeTranslation((i - 4) * 400, 0, 0));
    const over = bits(tiles), u = t.run(6000), told = over();
    expect(u.down).toBeCloseTo(40, 1); expect(told.most).toBeLessThanOrEqual(6000);
    expect(tiles.count).toBe(9); expect(Object.hasOwn(tiles, 'getMatrixAt')).toBe(false);
  });

  it('meets the same as three does, with its own search', () => {
    let seed = 7; const any = (n = 1) => ((seed = seed * 16807 % 2147483647) / 2147483647 * 2 - 1) * n;
    const knot = new TorusKnotGeometry(3, 1, 200, 24), loose = knot.toNonIndexed();
    for (const shape of [knot, loose]) for (const side of [0, 1, 2] as const) for (const copies of [0, 5]) {
      const look = new MeshBasicMaterial({ side }), mesh = copies ? new InstancedMesh(shape, look, copies) : new Mesh(shape, look), scene = new Scene();
      for (let i = 0; i < copies; i++) (mesh as InstancedMesh).setMatrixAt(i, new Matrix4().makeRotationX(i).scale(new Vector3(1 + i / 3, 0.7, 1.2)).setPosition(any(9), any(9), any(9)));
      mesh.position.set(1, 2, 3); mesh.rotation.set(0.4, 1, 0.2); mesh.scale.set(2, 0.5, 1.3); scene.add(mesh); scene.updateMatrixWorld(true);
      let met = 0;
      for (let i = 0; i < 40; i++) {
        const from = new Vector3(any(20), any(20), any(20)), dir = new Vector3(any(6), any(6), any(6)).sub(from).normalize(), all = new Raycaster(from, dir, 0, 60).intersectObject(scene);
        const go = meets(scene as never, from.toArray(), dir.toArray(), 60, true, 1, Vector3 as never); let r = go.next(); while (!r.done) r = go.next();
        if (!all[0]) { expect(r.value).toBeNull(); continue; }
        met++; expect(new Vector3(...r.value!).distanceTo(all[0].point)).toBeLessThan(1e-3);
      }
      expect(met).toBeGreaterThan(5);
    }
  });

  it('takes a slow page there in as many seconds as a quick one, and pays no more for one long frame', () => {
    const clock = performance.now, frames = (every: number, odd = every) => {
      const ground = new Mesh(new PlaneGeometry(400, 400, 300, 300).rotateX(-Math.PI / 2), new MeshBasicMaterial()), s = stage(60, 23, ground); s.scene.remove(s.ground);
      let ms = 0, now = 0, most = 0; performance.now = () => (ms += 0.1);
      const above = new FromAbove(() => s.scene as never, () => true), rad = Math.PI / 3;
      try { for (let i = 0; !above.found && now < 60000; i++) { now += i === 60 ? odd : every; const was = ms; above.place(s.cam.position.clone() as never, rad, { x: 0, z: -1 }, 1, { far: 1000, layers: 1 }, now); most = Math.max(most, ms - was); } } finally { performance.now = clock; }
      return { now, most };
    };
    const quick = frames(14), slow = frames(500), odd = frames(14, 400);
    expect(quick.now).toBeLessThan(5000); expect(slow.now).toBeLessThan(quick.now + 2000);
    expect(quick.most).toBeLessThan(1.5); expect(odd.most).toBeLessThan(1.5);
  });

  it('stays where the page put it when nothing is clear', () => {
    expect(stage(60, 23, box(200, 12.5, 1, 0, 6.25, 8)).run().down).toBeCloseTo(60, 1);
  });

  it('leaves the player where the page is when the card alone knows where the ground is', () => {
    const s = stage(36, 72), lifted = new FromAbove(() => s.scene as never, () => true, () => false, (m) => (m as never) === s.ground);
    s.rig.above = (() => { let now = 0; return (pos: never, d: number, ahead: never, meter: number, view: never) => lifted.place(pos, d, ahead, meter, view, now += 14); })() as never;
    const { at } = s.run();
    expect(lifted.found).toBeNull();
    expect(at.y).toBeCloseTo(72, 3);
  });

  it('tells a ground that is lifted by a height map of the page from what three moves itself', () => {
    const whole = (text: string): string => text.replace(/^[ \t]*#include +<([\w./]+)>/gm, (_, name) => whole((ShaderChunk as Record<string, string>)[name]!));
    const own = whole(ShaderLib.standard.vertexShader);
    expect(own).toMatch(/displacementMap/);
    expect(liftsGround(own)).toBe(false);
    expect(liftsGround(own + '\nvShade = texture2D( noise, uv ).r;')).toBe(false); // only its color
    expect(liftsGround(own + '\n// texture2D( heights, uv )')).toBe(false);
    expect(liftsGround(own + '\ntransformed.y += textureLod( heights, uv, 0.0 ).r * 80.0;')).toBe(true);
  });

  it('leaves alone a usual view, somebody who looks at the floor, and a page whose view the mouse turns', () => {
    expect(stage(25, 10).run().down).toBeCloseTo(25, 1);
    expect(stage(60, 1.7).run().down).toBeCloseTo(60, 1);
    const s = stage(60, 23); s.stop(); expect(s.run().down).toBeCloseTo(60, 1);
  });

  it('takes him to a small table where nobody walks, and to none where somebody may look at the floor', () => {
    const table = () => box(1.6, 0.7, 4.8, 0, 0.35, 0), s = stage(40, 2, table());
    s.still(); expect(s.run().down).toBeLessThan(35);
    expect(stage(40, 2, table()).run().down).toBeCloseTo(40, 1);
  });

  it('waits until the page has flown its camera to its place', () => {
    const s = stage(60, 23);
    for (let i = 0; i < 100; i++) { s.cam.position.y += 1; s.cam.updateMatrixWorld(true); s.run(14); expect(s.above.found).toBeNull(); }
    s.run(); expect(s.above.found).not.toBeNull();
    expect(s.above.sure).toBe(true);
    s.cam.rotation.x += 0.4; s.cam.updateMatrixWorld(true); s.run(14);
    expect(s.above.sure, 'what was found is of the view before').toBe(false);
  });

  it('knows how far away the ground is under the cursor of the page', () => {
    const s = stage(60, 23); s.run();
    for (const [x, y] of [[0, 0], [0.7, -0.8], [-0.5, 0.6]] as const) {
      const p = new Vector3(x, y, 0.5).unproject(s.cam), dir = p.sub(s.cam.position), hit = s.cam.position.clone().addScaledVector(dir, 23 / -dir.y).applyMatrix4(s.cam.matrixWorldInverse);
      expect(s.above.depth(x, y, s.cam.projectionMatrix.elements, s.cam.matrixWorld.elements)).toBeCloseTo(-hit.z, 2);
    }
  });
});
