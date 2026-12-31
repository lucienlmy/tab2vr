import { Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, Scene, SphereGeometry, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FromAbove } from '../../src/core/from-above';
import { Rig } from '../../src/core/rig';
import { PlanetWatch } from '../../src/core/round-world';

const SETTINGS = { levelHorizon: true, up: 0, chase: false, chaseUp: 0, chaseBack: 0, forward: 0, drawDistance: 0 };
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), R = 680;
type V = [number, number, number];
const about = (axis: Vector3, a: number) => new Quaternion().setFromAxisAngle(axis, a);

/** A camera `down` radians below the horizon of a planet, gone `ahead` and `aside` over it from its top, where it looks to `yaw`. */
const over = (ahead: number, aside: number, down = 1.03, yaw = 0) => {
  const cam = new PerspectiveCamera(), at = about(X, -ahead).multiply(about(Z, -aside)).multiply(about(Y, yaw));
  cam.position.set(0, R, 0).applyQuaternion(at);
  cam.quaternion.copy(at).multiply(about(X, -down));
  cam.updateMatrixWorld(true);
  return cam;
};
const pose = (c: PerspectiveCamera) => { const e = c.matrixWorld.elements; return { pos: [e[12], e[13], e[14]] as V, dir: [-e[8]!, -e[9]!, -e[10]!] as V, up: [e[4], e[5], e[6]] as V }; };
/** Seconds until it is sure, or null. */
const tells = (at: (s: number) => PerspectiveCamera, seconds = 4): number | null => {
  const w = new PlanetWatch();
  for (let i = 0; i <= seconds * 72; i++) if (w.poll(pose(at(i / 72)), (i * 1000) / 72)) return i / 72;
  return null;
};

it('knows a planet that is seen from above, wherever the camera goes over it', () => {
  expect(tells((s) => over(0.3 + s * 0.2, 0.3))).toBeLessThan(1);
  expect(tells((s) => over(0.3, s * 0.2))).toBeLessThan(1.5);
  expect(tells((s) => over(0.3 - s * 0.2, 0.3, 0.84, 2))).toBeLessThan(1);
  expect(tells((s) => over(s * 0.2, 0))).toBeLessThan(2);
});

/** The same over hills: the camera goes up to `most` of its way to the middle higher and lower. */
const hilly = (cam: PerspectiveCamera, s: number, most: number) => { cam.position.multiplyScalar(1 + (most / 2) * Math.sin(s * 2.3) + (most / 4) * Math.sin(s * 5.1)); cam.updateMatrixWorld(true); return cam; };

it('knows it by its hills, too, and where its middle is', () => {
  for (const [ahead, aside, yaw] of [[0.2, 0, 0], [0, 0.2, 0], [0.15, 0.15, 2]] as const) for (const start of [0, 0.7, 1.9]) {
    const w = new PlanetWatch();
    let first: number | null = null;
    for (let i = 0; i <= 4 * 72; i++) {
      const s = i / 72, cam = hilly(over(0.3 + s * ahead, 0.3 + s * aside, 0.9, yaw), s + start, 0.05), middle = w.poll(pose(cam), s * 1000, 50);
      if (!middle) continue;
      first ??= s;
      expect(new Vector3(...middle).length(), `${ahead} ${aside} from ${start} at ${s}`).toBeLessThan(0.3 * cam.position.length());
    }
    expect(first, `${ahead} ${aside} from ${start}`).not.toBeNull();
    expect(first!).toBeLessThan(2.5);
  }
});

it('not a camera that stands, goes round its hero, flies on or falls', () => {
  const orbit = (yaw: number, down: number, off: number) => { const c = new PerspectiveCamera(), q = about(Y, yaw).multiply(about(X, -down)); c.quaternion.copy(q); c.position.set(0, off, 12).applyQuaternion(q); c.updateMatrixWorld(true); return c; };
  expect(tells(() => over(0.5, 0.5))).toBeNull();
  for (const off of [0, 1.5]) {
    expect(tells((s) => orbit(s, 0.9, off))).toBeNull();
    expect(tells((s) => orbit(0.4, 0.4 + s * 0.2, off))).toBeNull();
    expect(tells((s) => orbit(s * 0.7, 0.5 + s * 0.15, off))).toBeNull();
  }
  const goes = (by: V) => (s: number) => { const c = new PerspectiveCamera(); c.rotation.set(-1, 0.4, 0, 'YXZ'); c.position.set(by[0] * s, by[1] * s, by[2] * s); c.updateMatrixWorld(true); return c; };
  expect(tells(goes([0, 0, -9]))).toBeNull();
  expect(tells(goes([0, -9, 0]))).toBeNull();
});

let time = 0;
beforeEach(() => { time = 1000; vi.spyOn(performance, 'now').mockImplementation(() => time); });
afterEach(() => { vi.restoreAllMocks(); });
const ways = (rig: Rig) => { const e = rig.world.elements; return { up: new Vector3(e[4], e[5], e[6]), ahead: new Vector3(-e[8]!, -e[9]!, -e[10]!), pos: new Vector3(e[12], e[13], e[14]) }; };

it('the player stands upright on it, all the way round, and nothing jumps', () => {
  const rig = new Rig(over(0.1, 0.2) as never);
  rig.follow(over(0.1, 0.2) as never, SETTINGS as never);
  let was = ways(rig);
  rig.round.begin([0, 0, 0]);
  for (let s = 0; s < 14; s += 1 / 72) {
    time += 1000 / 72;
    const cam = over(0.1 + s * 0.25, 0.2);
    rig.follow(cam as never, SETTINGS as never);
    const is = ways(rig), out = cam.position.clone().normalize();
    expect(is.up.angleTo(was.up), `at ${s}`).toBeLessThan(0.02);
    expect(is.ahead.angleTo(was.ahead), `at ${s}`).toBeLessThan(0.02);
    expect(is.pos.distanceTo(cam.position)).toBeLessThan(1e-3);
    if (s > 1.7) {
      expect(is.up.angleTo(out)).toBeLessThan(0.01);
      expect(is.ahead.angleTo(new Vector3(0, 0, -1).applyQuaternion(cam.quaternion).projectOnPlane(out))).toBeLessThan(0.01);
    }
    was = is;
  }
});

it('the page and the flat world it is rolled out on fit together', () => {
  const rig = new Rig(over(1, 0.3) as never);
  rig.round.begin([0, 0, 0]);
  for (let i = 0; i < 300; i++) { time += 14; rig.follow(over(1 + i * 0.002, 0.3) as never, SETTINGS as never); }
  const cam = over(1 + 299 * 0.002, 0.3), at = rig.placeWithin(pose(cam) as never), back = new Vector3(...rig.round.outer(at.pos));
  expect(back.distanceTo(cam.position)).toBeLessThan(1e-3);
  expect(at.dir[1]).toBeCloseTo(-Math.sin(1.03), 3);
  expect(at.roll).toBeCloseTo(0, 3);
  expect(new Vector3(...rig.down).angleTo(cam.position)).toBeCloseTo(Math.PI, 3);
  const e = rig.within(new Matrix4().copy(cam.matrixWorld)).elements;
  expect([e[12], e[13], e[14]].map((v, i) => Math.abs(v! - at.pos[i]!)).every((d) => d < 1e-3)).toBe(true);
});

it('back to the up of the world once the page shows something else', () => {
  const rig = new Rig(over(0.6, 0.3) as never), cam = new PerspectiveCamera();
  rig.round.begin([0, 0, 0]);
  for (let i = 0; i < 200; i++) { time += 14; rig.follow(over(0.6, 0.3) as never, SETTINGS as never); }
  cam.position.set(500, 20, 30); cam.rotation.set(0, 0.7, 0); cam.updateMatrixWorld(true);
  for (let i = 0; i < 400; i++) { time += 14; rig.follow(cam as never, SETTINGS as never); }
  expect(rig.round.on).toBe(false);
  expect(ways(rig).up.y).toBeCloseTo(1, 4);
  expect(ways(rig).ahead.angleTo(new Vector3(0, 0, -1).applyQuaternion(cam.quaternion))).toBeLessThan(0.01);
  expect(ways(rig).pos.distanceTo(cam.position)).toBeLessThan(1e-3);
});

it('on the side of a planet the player sees what the page shows from above as he does on flat ground', () => {
  const scene = new Scene(), ground = new Mesh(new SphereGeometry(600, 96, 64), new MeshBasicMaterial());
  scene.add(ground); scene.updateMatrixWorld(true);
  const cam = over(1.1, 0.4), rig = new Rig(cam as never), above = new FromAbove(() => scene as never, () => true, () => false, () => false, () => rig.round);
  rig.above = (pos, down, ahead, meter, view) => above.place(pos, down, ahead, meter, view, time);
  rig.round.begin([0, 0, 0]);
  for (let i = 0; i < 400; i++) { time += 14; rig.follow(cam as never, SETTINGS as never); }
  expect(above.found).not.toBeNull();
  const seen = new Vector3(...rig.round.outer(above.middle!)), to = seen.clone().sub(ways(rig).pos), out = cam.position.clone().normalize();
  expect(seen.length()).toBeGreaterThan(595); // it lies on the ground
  expect(seen.length()).toBeLessThan(602);
  expect(Math.asin(-to.normalize().dot(out))).toBeCloseTo(above.found!.angle, 1);
  expect(ways(rig).ahead.dot(to.projectOnPlane(ways(rig).up).normalize())).toBeCloseTo(1, 2);
  expect(ways(rig).pos.length()).toBeGreaterThan(602); // and he is not in it
});

it('not the deck of a ship that rolls and pitches in the swell while the player looks round', () => {
  for (const [roll, pitch, turns] of [[0.03, 0.015, 0], [0.06, 0.03, 0.05], [0.01, 0.04, 0], [0.02, 0.05, -0.1]] as const) for (const slow of [0.6, 1.1]) {
    const deck = (s: number) => {
      const cam = new PerspectiveCamera(), at = about(Y, 0.4 + turns * s).multiply(about(X, pitch * Math.sin(s * slow))).multiply(about(Z, roll * Math.sin(s * slow * 0.7 + 1)));
      cam.position.set(0, 7, -20).applyQuaternion(at).add(new Vector3(s * 3, 0.4 * Math.sin(s * slow), -s * 4));
      cam.quaternion.copy(at).multiply(about(X, 0.02));
      cam.updateMatrixWorld(true);
      return cam;
    };
    expect(tells(deck, 25), `${roll} ${pitch} ${turns} ${slow}`).toBeNull();
  }
});
