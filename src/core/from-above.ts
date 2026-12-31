// Pages that show their board or their hero from above. On the screen that is the middle of the picture; in the headset the horizon is level, and
// it would lie at the player's feet, with nothing before his eyes. The horizon stays level: it is the player who stands lower and further back,
// just as far from what the page looks at, where he sees it a little below straight ahead.
import type { Matrix4 } from 'three';
import { RoundWorld } from './round-world';
import { ballOf, cornersGone } from './shape-size';
import { movesElsewhere } from './unseen';
import type { Mesh, Object3D, Vector3, WebGLRenderer } from './three';

type V3 = [number, number, number];
const RAD = Math.PI / 180;
/** How far below the horizon it may be, best first. The next one is for when something stands in the way. */
export const STEPS = [30, 40, 45, 51].map((a) => a * RAD);
/** From lower down the pieces in front hide those behind them: a page that looks steeply at its board means them all to be seen. So does
 * somebody who sits at a real one: that is about 40 degrees. */
const LOWER = 20 * RAD;
const firstStep = (down: number): number => Math.min(STEPS[1]!, Math.max(STEPS[0]!, down - LOWER));
/** The page's picture is as high as the window, and that is about so much of what the player sees. With a narrow lens the page stands far
 * off and still fills the window; in the headset the same would be a toy in the distance: he stands closer. */
const LENS = Math.tan(25 * RAD), CLOSEST = 0.4;
export const reachOf = (lens: number): number => Math.max(CLOSEST, Math.min(1, lens / LENS));
/** Meters: what is nearer is not a view from above, somebody looks at the floor. Unless nobody walks there: that is a table on show. */
const NEAR = 4, TABLE = 1;
const CALM = 400; // ms
const TURN = 0.5 * RAD, HEIGHT = 0.02;
/** How much of the way to the middle has to be clear: the pieces on a board stand in front of it themselves. */
const CLEAR = 0.8;
/** Of a frame's time, so 1 ms at 72 frames a second. A page that is slow gets there as soon as a quick one: a fixed millisecond would take it minutes. */
const SHARE = 0.07, LEAST = 1;
const GLIDE = 1200; // ms: from where he stood to where he is to stand
const MANY = 20000, HEAVY = 6e6; // copies of a mesh, corners
/** Corners a ray goes through at one go, about a tenth of a millisecond: with our own search, and with three's. Copies it may pass by meanwhile. */
const BITE = 30000, SLOW_BITE = 6000, PASSED = 200;

interface Hit { distance: number; point: Vector3 }
interface Ball { center: Vector3; radius: number; clone(): Ball; applyMatrix4(m: Matrix4): Ball }
type Shape = Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean; isBatchedMesh?: boolean; count?: number; getMatrixAt?(i: number, to: Matrix4): void };
interface Caster { ray: { origin: Vector3; direction: Vector3 }; far: number }

/** The corners of a mesh as they lie in memory, where it is a plain one that three searches in its own way. Null: only its own `raycast` knows. */
function plain(mesh: Shape): { at: Float32Array; index: ArrayLike<number> | null; side: number } | null {
  const { geometry: shape, material } = mesh, { position } = shape.attributes, look = material as unknown as { side?: number };
  let owner = Object.getPrototypeOf(mesh);
  while (owner && !Object.hasOwn(owner, 'raycast')) owner = Object.getPrototypeOf(owner);
  if (!owner || !Object.hasOwn(owner, mesh.isInstancedMesh ? 'getMatrixAt' : 'getVertexPosition') || Array.isArray(material)) return null;
  if (shape.morphAttributes?.position?.length || !position || (position as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) return null;
  const at = position.array, index = shape.index;
  if (!(at instanceof Object) || at.constructor.name !== 'Float32Array' || position.itemSize !== 3 || at.length < position.count * 3 || (index && index.array.length < index.count)) return null;
  return { at: at as Float32Array, index: index && index.array, side: look.side ?? 0 };
}

/** How far along the ray `o` + t `d` it meets the triangles of these corners, nearer than `far`. three's own search makes objects of every corner,
 * and is twenty times as slow. `side`: 0 their front, 1 their back, 2 both. */
export function pierce(at: Float32Array, index: ArrayLike<number> | null, from: number, to: number, o: V3, d: V3, side: number, far: number): number | null {
  const [ox, oy, oz] = o, [dx, dy, dz] = d;
  let best = far, found = false;
  for (let i = from; i + 2 < to; i += 3) {
    const a = (index ? index[i]! : i) * 3, b = (index ? index[i + 1]! : i + 1) * 3, c = (index ? index[i + 2]! : i + 2) * 3;
    const ax = at[a]!, ay = at[a + 1]!, az = at[a + 2]!, bx = at[b]! - ax, by = at[b + 1]! - ay, bz = at[b + 2]! - az, cx = at[c]! - ax, cy = at[c + 1]! - ay, cz = at[c + 2]! - az;
    const px = dy * cz - dz * cy, py = dz * cx - dx * cz, pz = dx * cy - dy * cx, det = bx * px + by * py + bz * pz;
    if (det === 0 || (side === 0 && det < 0) || (side === 1 && det > 0)) continue;
    const sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) / det;
    if (!(u >= 0 && u <= 1)) continue;
    const qx = sy * bz - sz * by, qy = sz * bx - sx * bz, qz = sx * by - sy * bx, v = (dx * qx + dy * qy + dz * qz) / det;
    if (!(v >= 0 && u + v <= 1)) continue;
    const t = (cx * qx + cy * qy + cz * qz) / det;
    if (t >= 0 && t < best) { best = t; found = true; }
  }
  return found ? best : null;
}

/** A mesh bite by bite, for a ray: a big one takes many frames' worth of time in one go. Gives what the ray meets, null for only time to look at
 * the clock. `near`: whether the ray comes by there at all. */
function* bites(mesh: Shape, count: number, near: (ball: Ball) => boolean, caster: Caster): Generator<Hit[] | null> {
  const shape = mesh.geometry, all = (shape.index ?? shape.attributes.position!).count, { start, count: told } = shape.drawRange, end = Math.min(all, start + told);
  const asked = (m: Shape) => { const hits: Hit[] = []; m.raycast(caster as never, hits as never); return hits; };
  // Where the page has a search of its own for it, that is quick, and knows nothing of bites.
  if (count * all <= SLOW_BITE || mesh.isBatchedMesh || (shape as { boundsTree?: unknown }).boundsTree || Object.hasOwn(mesh, 'raycast')) { yield asked(mesh); return; }
  if (cornersGone(shape)) return;
  const ball = ballOf(shape) as Ball, at = mesh.matrixWorld.clone(), quick = plain(mesh), { origin, direction } = caster.ray, bite = quick ? BITE : SLOW_BITE;
  let passed = 0, gone = 0;
  for (let i = 0; i < count; i++) {
    if (mesh.isInstancedMesh) { mesh.getMatrixAt!(i, at); at.premultiply(mesh.matrixWorld); }
    if (!near(ball.clone().applyMatrix4(at))) { if (++passed % PASSED === 0) yield null; continue; }
    if (quick) { // the ray as the mesh sees it: a way along it stays as long as it is in the world
      const back = at.clone().invert(), o = origin.clone().applyMatrix4(back), d = origin.clone().add(direction).applyMatrix4(back).sub(o);
      for (let from = start; from < end; from += bite) {
        const till = Math.min(end, from + bite), t = pierce(quick.at, quick.index, from, till, [o.x, o.y, o.z], [d.x, d.y, d.z], quick.side, caster.far);
        if (t !== null) yield [{ distance: t, point: origin.clone().addScaledVector(direction, t) }];
        else if ((gone += till - from) >= bite) { gone = 0; yield null; }
      }
      continue;
    }
    // A bite is an object of ours that has all from the page's mesh but what it says itself; the page's own stays as it is.
    for (let from = start; from < end; from += bite) {
      const part = Object.create(shape, { drawRange: { value: { start: from, count: Math.min(bite, end - from) } } }) as Mesh['geometry'];
      yield asked(Object.create(mesh, { geometry: { value: part }, ...(mesh.isInstancedMesh && { count: { value: 1 }, getMatrixAt: { value: (_: number, to: Matrix4) => mesh.getMatrixAt!(i, to) } }) }) as Shape);
    }
  }
}

/** What a ray meets first. One mesh at a time: the page has many. What has a skeleton is left out: it goes about, so it is neither the ground nor
 * in the way for long, and three.js works out where every corner of it is anew for a ray. `solid`: only what hides the things behind it.
 * `any`: whatever it meets will do, the first one found. */
// Textures that three's own vertex shaders read: bones, targets of a morph, batches, and a height map, which three itself takes as it is on screen only.
const OF_THREE = /^(boneTexture|morphTargetsTexture|batchingTexture|batchingIdTexture|batchingColorTexture|displacementMap)$/;
/** Does this vertex shader move things in its own way, and read a texture of the page's own? Then the ground on screen is not where its corners lie in memory:
 * those are a flat net, and the hills come only on the card. */
export function liftsGround(shader: string): boolean {
  const text = shader.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
  return movesElsewhere(text) && [...text.matchAll(/\b(?:texture(?:2D)?(?:Lod(?:EXT)?)?|texelFetch)\s*\(\s*(\w+)/g)].some(([, name]) => !OF_THREE.test(name!));
}

export function* meets(scene: Object3D, from: V3, dir: V3, far: number, solid: boolean, layers: number, V: new (x: number, y: number, z: number) => Vector3, any = false,
  /** what it was, whenever something nearer is found */ met?: (mesh: Mesh) => void,
  /** what it goes through */ not: (o: Object3D) => boolean = () => false): Generator<void, V3 | null> {
  const origin = new V(...from), direction = new V(...dir), todo: Object3D[] = [scene];
  // Only what three's own meshes ask of a Raycaster.
  const intersectsSphere = (s: { center: Vector3; radius: number }) => { const to = s.center.clone().sub(origin); return to.addScaledVector(direction, -Math.max(0, to.dot(direction))).length() <= s.radius; };
  const caster = { ray: { origin, direction, intersectsSphere }, near: 0, far, camera: null, params: { Mesh: {}, Line: { threshold: 0 }, LOD: {}, Points: { threshold: 0 }, Sprite: {} } };
  let best: Hit | null = null;
  const near = (b: Ball) => b.center.distanceTo(origin) - b.radius < caster.far && intersectsSphere(b);
  for (let o = todo.pop(); o; o = todo.pop()) {
    if (!o.visible) continue;
    todo.push(...o.children);
    const mesh = o as Shape, count = (mesh as { count?: number }).count ?? 1;
    if (!mesh.isMesh || mesh.isSkinnedMesh || not(o) || !(o.layers.mask & layers) || !mesh.geometry?.attributes?.position) continue;
    if (count > MANY || count * (mesh.geometry.index ?? mesh.geometry.attributes.position).count > HEAVY && !mesh.isInstancedMesh) continue;
    const looks = ([] as Mesh['material'][]).concat(mesh.material).flat();
    if (!looks.some((m) => m?.visible && (!solid || (m.depthWrite && !(m.transparent && m.opacity < 0.9))))) continue;
    try {
      for (const hits of bites(mesh, mesh.isInstancedMesh ? count : 1, near, caster)) {
        for (const h of hits ?? []) if (h.distance < caster.far) { best = h; caster.far = h.distance; met?.(mesh); } // what is further off need not be looked at
        if (best && any) return [best.point.x, best.point.y, best.point.z];
        yield;
      }
    } catch { /* a mesh of its own kind */ }
  }
  return best && [best.point.x, best.point.y, best.point.z];
}

const lifting = new WeakMap<object, boolean>(); // by program
/** Whether the page's shader for this mesh lifts its corners. Not known before it has been drawn once: then no. */
export function liftedBy(renderer: WebGLRenderer, mesh: Mesh): boolean {
  const { properties } = renderer as unknown as { properties?: { get(m: object): { currentProgram?: { vertexShader?: WebGLShader } } } };
  return ([] as Mesh['material'][]).concat(mesh.material).flat().some((m) => {
    const program = m && properties?.get(m).currentProgram;
    if (!program?.vertexShader) return false;
    let is = lifting.get(program);
    if (is === undefined) lifting.set(program, is = liftsGround(renderer.getContext().getShaderSource(program.vertexShader) ?? ''));
    return is;
  });
}

export class FromAbove {
  /** What the page looks at: how far away it is, scene units, and how steeply the player sees it, radians. */
  found: { far: number; angle: number; /** how far the player stands from it */ reach: number } | null = null;
  private job: Generator<void, void> | null = null;
  private pitch = 0;
  private height = 0;
  private since = 0;
  /** When the last frame was, and how long it and this one took: one long frame alone does not count. */
  private last = 0;
  private took = 0;
  /** This view has been looked into. */
  private done = false;
  /** What the page looks at, scene units, while the player sees it from elsewhere than the page. */
  middle: V3 | null = null;
  /** That is of this view, not of the one before it. */
  get sure(): boolean { return this.done; }
  /** How far the page's camera is from that. */
  get far(): number { return this.found?.far ?? 0; }
  /** How far he stands from the page's camera; on his way to another place, where he has set out from and when. */
  private off: V3 = [0, 0, 0];
  private set: { from: V3; at: number } | null = null;
  private goal: FromAbove['found'] = null;

  constructor(private readonly scene: () => Object3D | null, private readonly may: () => boolean,
    /** The page has no hero who walks. */ private readonly still: () => boolean = () => false,
    /** This mesh is on screen elsewhere than its corners say. */ private readonly lifted: (mesh: Mesh) => boolean = () => false,
    /** On a planet: all this is in a flat world, and the page's meshes are not. */ private readonly round: () => RoundWorld | null = () => null,
    /** How far along a look from there the ground is, where only the card knows it. */ private readonly ground: (pos: V3, dir: V3) => number | null = () => null) {}
  /** The last look has met nothing that its corners tell of. */
  blind = false;
  /** Looks again: more is known by now. */
  again(): void { this.done = false; }

  /** Moves `pos` from the page's camera to where the player should be. `ahead`: its heading with a level horizon. */
  place(pos: Vector3, down: number, ahead: { x: number; z: number }, meter: number, view: { far: number; layers: number; /** the tangent of half the height of its picture */ lens?: number }, now: number): void {
    if (!this.may()) { this.job = null; this.done = false; this.found = null; }
    else this.watch(pos, down, ahead, meter, view, now);
    const { x, y, z } = pos, { found } = this, to = found && found.angle < down ? standing([x, y, z], down, ahead, found.far, found.angle, found.reach) : null, c = Math.cos(down);
    this.middle = to && [x + ahead.x * c * found!.far, y - Math.sin(down) * found!.far, z + ahead.z * c * found!.far];
    const goal = to && found; // null also when the page's camera itself has come down lower than that
    if (goal !== this.goal) { this.goal = goal; this.set = { from: this.off, at: now }; } // the world does not jump about him
    const k = this.set ? Math.min(1, (now - this.set.at) / GLIDE) : 1, s = k * k * (3 - 2 * k), from = this.set?.from;
    if (k === 1) this.set = null;
    this.off = [x, y, z].map((v, i) => { const all = to ? to[i]! - v : 0; return from ? from[i]! + (all - from[i]!) * s : all; }) as V3;
    pos.set(x + this.off[0], y + this.off[1], z + this.off[2]);
  }

  /** Looks into a view once it has come to rest. */
  private watch(pos: Vector3, down: number, ahead: { x: number; z: number }, meter: number, view: { far: number; layers: number; /** the tangent of half the height of its picture */ lens?: number }, now: number): void {
    if (Math.abs(down - this.pitch) > TURN || Math.abs(pos.y - this.height) > HEIGHT * (this.found?.far ?? Math.abs(pos.y))) {
      this.pitch = down; this.height = pos.y; this.since = now; this.job = null; this.done = false;
    }
    const took = now - this.last, budget = Math.max(LEAST, SHARE * Math.min(took, this.took));
    this.last = now; this.took = took;
    if (down <= STEPS[0]!) return;
    if (!this.done && now - this.since > CALM) {
      this.job ??= this.look([pos.x, pos.y, pos.z], down, ahead, meter, view, pos.constructor as never);
      for (const t = performance.now(); performance.now() - t < budget;) if (this.job.next().done) { this.job = null; this.done = true; break; }
    }
  }

  /** How far along a look from anywhere in the world the board is, or what the page shows from above. `at`: a camera's matrix. Null: it does not go down to it. */
  along(at: ArrayLike<number>): number | null {
    if (!this.found || !this.middle) return null;
    const far = (at[13]! - this.middle[1]) / at[9]!;
    return far > 0 && far < this.found.reach * 3 ? far : null;
  }

  /** The way from the page's camera to where a ray meets the board, scene units. Null: the player sees the world from where the page does, or the ray does not go down to it. */
  wayTo(hand: Readonly<V3>, dir: Readonly<V3>, camera: Readonly<V3>): V3 | null {
    const far = this.along([0, 0, 0, 0, 0, 0, 0, 0, -dir[0], -dir[1], -dir[2], 0, ...hand, 1]);
    return far === null ? null : hand.map((v, i) => v + dir[i]! * far - camera[i]!) as V3;
  }

  /** How far in front of the page's camera the ground is that it shows at a place of its picture, -1..1. Null: the player sees the world from where the page does. */
  depth(x: number, y: number, lens: ArrayLike<number>, world: ArrayLike<number>): number | null {
    if (!this.found || this.found.angle >= this.pitch) return null;
    const { far } = this.found, fall = world[9]! - (world[1]! * (x + lens[8]!)) / lens[0]! - (world[5]! * (y + lens[9]!)) / lens[5]!; // for a unit of the way ahead
    return Math.min(far * 2.5, Math.max(far * 0.3, fall > 0 ? (far * Math.sin(this.pitch)) / fall : Infinity));
  }

  private *look(pos: V3, down: number, ahead: { x: number; z: number }, meter: number, view: { far: number; layers: number; /** the tangent of half the height of its picture */ lens?: number }, V: new (x: number, y: number, z: number) => Vector3): Generator<void, void> {
    const scene = this.scene();
    if (!scene) return;
    // It takes many frames, and the planet is rolled on in each of them.
    const now = this.round(), on = now && !now.plain ? Object.assign(new RoundWorld(), { turn: now.turn, shift: now.shift, plain: false }) : new RoundWorld();
    const c = Math.cos(down), ray = (from: V3, dir: V3, far: number, solid = true, any = false) => meets(scene, on.outer(from), on.outward(dir), far, solid, view.layers, V, any);
    let first: Mesh | null = null;
    const look: V3 = [ahead.x * c, -Math.sin(down), ahead.z * c];
    const met = yield* meets(scene, on.outer(pos), on.outward(look), view.far, false, view.layers, V, false, (m) => { first = m; }), hidden = !!first && this.lifted(first);
    this.blind = !met || hidden;
    const known = this.blind && !on.plain ? this.ground(on.outer(pos), on.outward(look)) : null;
    if (hidden && !known) { this.found = null; return; } // nobody knows how far away it is: he would be put under the hills
    const middle = known ? pos.map((v, i) => v + look[i]! * known) as V3 : met && on.inner(met), far = middle && Math.hypot(middle[0] - pos[0], middle[1] - pos[1], middle[2] - pos[2]);
    if (!far || far < (this.still() ? TABLE : NEAR) * meter) { this.found = null; return; }
    const reach = far * reachOf(view.lens ?? Infinity), lowest = firstStep(down), room = far < NEAR * meter ? reach / 4 : meter;
    for (const angle of [lowest, ...STEPS.filter((s) => s > lowest)]) {
      if (angle >= down) break;
      const at = standing(pos, down, ahead, far, angle, reach);
      const above = yield* ray([at[0], pos[1], at[2]], [0, -1, 0], pos[1] - at[1] + room, true, true); // not in the ground, nor in a tree
      let clear = !above;
      for (const side of [0, -0.15, 0.15]) {
        if (!clear) break;
        const d: V3 = [middle[0] - ahead.z * side * far - at[0], middle[1] - at[1], middle[2] + ahead.x * side * far - at[2]], l = Math.hypot(...d);
        clear = !(yield* ray(at, [d[0] / l, d[1] / l, d[2] / l], l * CLEAR, true, true));
      }
      if (clear) { this.found = { far, angle, reach }; return; }
    }
    this.found = null;
  }
}

/** From where the middle of the page's picture, `far` from its camera, is `reach` away and seen at `angle` below the horizon. */
export function standing(pos: V3, down: number, ahead: { x: number; z: number }, far: number, angle: number, reach = far): V3 {
  const back = far * Math.cos(down) - reach * Math.cos(angle);
  return [pos[0] + ahead.x * back, pos[1] - far * Math.sin(down) + reach * Math.sin(angle), pos[2] + ahead.z * back];
}
