import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FromBelow, onShow, type Pane } from '../../src/core/from-below';
import { Rig } from '../../src/core/rig';

const SETTINGS = { levelHorizon: true, up: 0, chase: false, chaseUp: 0, chaseBack: 0, forward: 0, drawDistance: 0 };
const PANE: Pane = { wide: 2.4, far: 1.6, tall: 720 / 1280, across: 1, x: 0, y: 0 };
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial()); m.position.set(x, y, z); return m; };
/** A board at the middle of the world, `far` away from a camera that looks up at it. */
const stage = (up: number, far: number, pane = PANE, ...more: Mesh[]) => {
  const scene = new Scene(), a = up * Math.PI / 180, cam = new PerspectiveCamera(20, 1.6, 0.1, 1e5), size = far / 3;
  scene.add(box(size, size, size / 50, 0, 0, 0), ...more); scene.updateMatrixWorld(true);
  cam.position.set(0, -far * Math.sin(a), far * Math.cos(a)); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
  const rig = new Rig(cam as never); let may = true, now = 0;
  const below = new FromBelow(() => scene as never, () => may, () => pane, Vector3 as never);
  rig.below = (c) => below.poll(c, [0, 1, 0], now);
  const run = (ms = 3000) => { for (const end = now + ms; now < end; now += 14) rig.follow(cam as never, SETTINGS as never); return rig.world as unknown as Matrix4; };
  /** The middle of the board as the player sees it. */
  const seen = (x = 0, y = 0, z = 0) => new Vector3(x, y, z).applyMatrix4(run().clone().invert());
  return { scene, cam, rig, below, run, seen, stop: () => { may = false; } };
};

describe('a page that looks up at a thing', () => {
  it('has it straight before the player, as large as in its window', () => {
    const s = stage(24, 1600), at = s.seen(), lens = Math.tan(10 * Math.PI / 180), window = 1.2 / 1.6 * PANE.tall;
    expect(Math.hypot(at.x, at.y)).toBeLessThan(1);
    expect(-at.z / 1600).toBeCloseTo(lens / window, 1);
    expect(s.below.found!.meter * 2).toBeCloseTo(s.below.found!.reach, 3);
  });

  it('keeps its own units where they may be meters', () => { const s = stage(24, 6); s.run(); expect(s.below.found!.meter).toBe(1); });

  it('is where the canvas is in the window', () => {
    const at = stage(24, 1600, { ...PANE, y: -0.2 }).seen();
    expect(at.y / 100).toBeCloseTo(0.2 * Math.tan(10 * Math.PI / 180) * 1600 / 100, 0);
  });

  it('lets the hand point at it', () => {
    const s = stage(24, 1600); s.run();
    const m = s.rig.world.elements, hand = [m[12]!, m[13]!, m[14]!] as const, way = s.below.wayTo(hand as never, [-m[8]!, -m[9]!, -m[10]!]);
    const to = new Vector3(...way!).add(s.cam.position as never);
    expect(to.length()).toBeLessThan(25);
  });

  it('takes the player there without a jump, and back when somebody looks about', () => {
    const s = stage(24, 1600), up = () => s.rig.world.elements[5]!;
    let was = 1, most = 0;
    for (let i = 0; i < 200; i++) { s.run(14); most = Math.max(most, Math.abs(up() - was)); was = up(); }
    expect(was).toBeCloseTo(Math.cos(24 * Math.PI / 180), 3);
    expect(most).toBeLessThan(0.01);
    s.stop(); s.run();
    expect(up()).toBeCloseTo(1, 5);
    expect(s.rig.world.elements[13]).toBeCloseTo(s.cam.position.y, 3);
  });

  it('is left as it was when the camera goes on moving', () => {
    const s = stage(24, 1600);
    for (let i = 0; i < 200; i++) { s.cam.position.x += 15; s.cam.updateMatrixWorld(true); s.run(14); }
    expect(s.below.found).toBe(null);
  });

  for (const [what, up, more] of [
    ['a level look', 4, []], ['a look down', -30, []],
    ['a floor below', 24, [box(5000, 1, 5000, 0, -900, 0)]],
    ['a sky around', 24, [new Mesh(new SphereGeometry(9000), new MeshBasicMaterial())]],
    ['a wall beside the player', 24, [box(10, 900, 4000, 700, 0, 0)]],
  ] as Array<[string, number, Mesh[]]>) it(`leaves the horizon level: ${what}`, () => {
    const s = stage(up, 1600, PANE, ...more), e = s.run().elements;
    expect(s.below.found).toBe(null);
    expect(e[5]).toBeCloseTo(1, 6);
    expect(e[13]).toBeCloseTo(s.cam.position.y, 3);
  });

  it('does not mind what is nowhere in the world, and knows copies', () => {
    const screen = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader: 'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }' })); screen.position.set(0, -600, 1500);
    const s = stage(24, 1600, PANE, screen); s.run();
    expect(s.below.found).not.toBe(null);
    const many = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 2), scene = new Scene();
    many.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, -10)); many.setMatrixAt(1, new Matrix4().makeTranslation(0, 0, -20)); scene.add(many);
    expect(onShow(scene as never, 1, [0, 0, 0], [0, 0, -1], [0, 1, 0])).toBeCloseTo(15, 5);
    many.setMatrixAt(1, new Matrix4().makeTranslation(0, 0, 20));
    expect(onShow(scene as never, 1, [0, 0, 0], [0, 0, -1], [0, 1, 0])).toBe(null);
  });
  it('looks a large thing over in many frames, not in one', () => {
    const { scene, cam } = stage(24, 1600), shape = new BoxGeometry(1, 1, 1), look = new MeshBasicMaterial();
    for (let i = 0; i < 2500; i++) { const m = new Mesh(shape, look); m.position.set(i % 50, Math.floor(i / 50), 0); scene.add(m); }
    scene.updateMatrixWorld(true);
    let ms = 0, longest = 0, frames = 0; // a clock that goes on by a hundredth with every look at it
    const below = new FromBelow(() => scene as never, () => true, () => PANE, Vector3 as never, () => (ms += 0.01));
    for (let now = 0; now < 4000; now += 14) { const before = ms; below.poll(cam as never, [0, 1, 0], now); longest = Math.max(longest, ms - before); if (ms > before) frames++; }
    expect(below.found).not.toBe(null);
    expect(frames).toBeGreaterThan(20);
    expect(longest).toBeLessThan(2.1);
  });
});
