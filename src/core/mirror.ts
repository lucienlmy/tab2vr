// Still water and wet floors: the page draws its world from below them first, and that picture lies on them. Drawn from one eye only it would be
// flat for the two of them, like a sticker on the water. This works out where that camera is for the other eye, and what the water has to know then.
import type { Matrix4, Object3D } from 'three';
import type { Material, Mesh, PerspectiveCamera } from './three';
import { evenLens } from './eye-frames';
import { reflectsBelow } from './passes';

interface Uniform { value: unknown }
/** An eye, as far as a mirror has to know it. */
export type Seen = Pick<PerspectiveCamera, 'matrixWorld' | 'projectionMatrix'>;
/** What the page has drawn for the first eye. */
export interface Pose { world: Matrix4; lens: Matrix4; depth?: Depth }
/** The near plane is `z` times the third row of the lens and `w` times the fourth; what is far away gets the depth `far`. */
interface Depth { z: number; w: number; far: number }
const USUAL: Depth = { z: 1, w: 1, far: 1 }, FROM_ZERO: Depth = { z: 1, w: 0, far: 1 }, REVERSED: Depth = { z: -1, w: 1, far: 0 }, WEBGPU = 2001;
const depthOf = ({ coordinateSystem, reversedDepth }: { coordinateSystem?: number; reversedDepth?: boolean }): Depth => (reversedDepth ? REVERSED : coordinateSystem === WEBGPU ? FROM_ZERO : USUAL);

const poseOf = (c: PerspectiveCamera): Pose => ({ world: c.matrixWorld.clone(), lens: c.projectionMatrix.clone(), depth: depthOf(c) });
const close = (a: ArrayLike<number>, b: ArrayLike<number>, by: number): boolean => { for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > by * Math.max(1, Math.abs(b[i]!))) return false; return true; };
const viewOf = ({ world, lens }: Pose): Matrix4 => lens.clone().multiply(world.clone().invert());

/** The other side of the surface in the middle between the two cameras. */
function across(player: Matrix4, below: Matrix4): Matrix4 {
  const out = player.clone().identity();
  out.elements[5] = -1;
  out.elements[13] = player.elements[13]! + below.elements[13]!;
  return out;
}

/** What turns the mirrored player into the page's camera: a mirrored one has its left and right the wrong way round. */
const flipOf = (player: Matrix4, below: Matrix4): Matrix4 => across(player, below).multiply(player).invert().multiply(below);

/** The camera is upside down, as if one stood on his head below the water: no map is drawn like that. It also tells where he looks straight ahead. */
function isUpsideDown(player: Matrix4, below: Matrix4): boolean {
  if (player.elements[13]! - below.elements[13]! < 0.05) return false;
  const flip = flipOf(player, below), e = flip.elements;
  return close(e, flip.clone().identity().elements.map((v, i) => (i ? v : -1)), 0.005);
}

/**
 * From where did the page take it: where its own camera stands, or where the eye is that we have put there? It may have asked for the place of
 * the one and the look of the other. The one that this is a mirrored picture of tells where the surface is.
 */
function takenFrom(eye: Matrix4, page: Matrix4 | null, below: Matrix4): Matrix4 {
  if (!page || isUpsideDown(eye, below)) return eye;
  const placed = (turn: Matrix4, place: Matrix4): Matrix4 => { const m = turn.clone(); for (const i of [12, 13, 14]) m.elements[i] = place.elements[i]!; return m; };
  return [page, placed(eye, page), placed(page, eye)].find((m) => isUpsideDown(m, below)) ?? eye;
}

/** Is this camera the player's mirrored picture? Left and right have changed places in what it sees then, but not in its lens. */
export const isMirrored = (eye: Matrix4, page: Matrix4 | null, below: Matrix4): boolean => isUpsideDown(takenFrom(eye, page, below), below);

/** The lens of the page's camera for the other eye. Many pages cut off at the surface with it: that has to be the same surface from there. */
function lensFor(page: Pose, first: Matrix4, second: Matrix4, world: Matrix4): Matrix4 {
  const p = page.lens.elements, rest = [0, 1, 3, 4, 5, 7, 8, 9, 11, 12, 13, 15], has = (lens: Matrix4) => rest.every((i) => Math.abs(p[i]! - lens.elements[i]!) < 1e-5);
  if (!has(first)) {
    const even = evenLens(first.clone(), first); // what a mirror gets from us
    if (!has(even)) return page.lens.clone(); // a lens of its own
    first = even;
    second = evenLens(second.clone(), second);
  }
  const f = first.elements;
  const out = second.clone(), o = out.elements;
  if ([2, 6, 10, 14].every((i) => Math.abs(p[i]! - f[i]!) < 1e-5 * Math.max(1, Math.abs(f[i]!)))) return out;
  // The near plane, from the page's camera into the world, and from there to the new one.
  const { z, w, far } = page.depth ?? USUAL, plane = [0, 1, 2, 3].map((i) => z * p[2 + i * 4]! + w * p[3 + i * 4]!), by = page.world.clone().invert().multiply(world).elements;
  const cut = [0, 1, 2, 3].map((c) => plane.reduce((sum, v, r) => sum + v * by[c * 4 + r]!, 0));
  // As far as before in the far corner of the view.
  const corner = [(Math.sign(cut[0]!) + o[8]!) / o[0]!, (Math.sign(cut[1]!) + o[9]!) / o[5]!, -1, (far + f[10]!) / f[14]!], k = (z * far + w) / cut.reduce((sum, v, i) => sum + v * corner[i]!, 0);
  for (let i = 0; i < 4; i++) o[2 + i * 4] = (cut[i]! * k - w * o[3 + i * 4]!) / z;
  return out;
}

/** One camera of the page below its water, and what it has drawn last. */
export class Mirror {
  private page!: Pose;
  private player!: Pose;
  /** Its picture for the other eye, as numbers for the water: null, there is none yet. */
  private views: { first: Matrix4; second: Matrix4 } | null = null;
  /** The same for the first eye, in this frame: the page has drawn it from where its own camera stands. */
  private mine: Matrix4 | null = null;
  private drawn: Pose | null = null;

  constructor(readonly camera: PerspectiveCamera) {}

  /** The page is about to draw with it. */
  note(player: PerspectiveCamera, page: Matrix4 | null = null): void {
    this.page = poseOf(this.camera);
    this.player = { world: takenFrom(player.matrixWorld, page, this.page.world).clone(), lens: player.projectionMatrix.clone() };
    this.mine = this.drawn = null;
  }

  /** Where the camera is for that eye. The water is where it was, also when the other eye is higher than the first one. */
  private poseFor(player: Seen): Pose {
    const { page } = this, world = across(this.player.world, page.world).multiply(player.matrixWorld).multiply(flipOf(this.player.world, page.world));
    return { world, lens: lensFor(page, this.player.lens, player.projectionMatrix, world) };
  }

  /** `by` makes the picture for the other eye from that of the first one, which must be from this frame. False: it cannot. */
  moves(player: PerspectiveCamera, by: (from: Pose, to: Pose) => boolean): boolean {
    if (!this.drawn) return false;
    const to = this.poseFor(player);
    if (!by(this.drawn, to)) return false;
    this.views = { first: viewOf(this.page), second: viewOf(to) };
    return true;
  }

  /** `draw` runs with the camera where it is for the other eye: `player` is there already. */
  during(player: Seen, draw: () => void, first = false): void {
    const { camera: c, page } = this, still = c as unknown as Record<string, unknown>, { world, lens } = this.poseFor(player);
    const own = [c.matrix, c.matrixWorld, c.matrixWorldInverse, c.projectionMatrix, c.projectionMatrixInverse].map((m) => [m, m.clone()] as const), place = [c.position.clone(), c.quaternion.clone(), c.scale.clone()] as const;
    const asks = ['matrixAutoUpdate', 'matrixWorldAutoUpdate'].filter((k) => still[k] === true);
    for (const k of asks) still[k] = false;
    c.matrixWorld.copy(world);
    c.matrix.copy(world);
    if (c.parent) c.matrix.premultiply(c.parent.matrixWorld.clone().invert());
    c.matrix.decompose(c.position, c.quaternion, c.scale);
    c.matrixWorldInverse.copy(world).invert();
    c.projectionMatrix.copy(lens);
    c.projectionMatrixInverse.copy(lens).invert();
    try {
      draw();
      const view = viewOf({ world, lens });
      if (first) { this.mine = view; this.drawn = { world, lens }; } else this.views = { first: viewOf(page), second: view };
    } finally {
      for (const [m, was] of own) m.copy(was);
      c.position.copy(place[0]); c.quaternion.copy(place[1]); c.scale.copy(place[2]);
      for (const k of asks) still[k] = true;
    }
  }

  /** Which of the water's matrices say where a point of it is in the picture, and how to make them for the other eye. Null: nobody can tell. */
  numbersOf(all: Uniform[], water: Mesh): Array<{ uniform: Uniform; first: () => Matrix4 | null; second: () => Matrix4 | null }> | null {
    const view = viewOf(this.page), half = view.clone().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    const ways = [null, half].flatMap((before) => [null, water.matrixWorld].map((after) => (v: Matrix4) => { const m = before ? before.clone().multiply(v) : v.clone(); return after ? m.multiply(after) : m; }));
    const found = all.flatMap((uniform) => {
      const way = ways.find((w) => close((uniform.value as Matrix4).elements, w(view).elements, 1e-4));
      return way ? [{ uniform, first: () => this.mine && way(this.mine), second: () => this.views && way(this.views.second) }] : [];
    });
    return found.length || !all.length ? found : null;
  }
}

/** The cameras of a page that draw what its water shows. */
export class Mirrors {
  private readonly known = new WeakMap<object, Mirror>();

  /** The page draws its world with this camera, and `player` is where the first eye is. */
  of(camera: PerspectiveCamera, player: PerspectiveCamera, page: Matrix4 | null = null): Mirror | null {
    let own = this.known.get(camera);
    if (!own && (reflectsBelow(camera, player) || isUpsideDown(takenFrom(player.matrixWorld, page, camera.matrixWorld), camera.matrixWorld))) this.known.set(camera, (own = new Mirror(camera)));
    own?.note(player, page);
    return own ?? null;
  }
}

/** Where the page can tell its world that this draw is for the reflection alone. Bare numbers: anything else is the same object all the time. */
export function switchesIn(world: Object3D): Uniform[] {
  const found = new Set<Uniform>(), seen = new Set<Material>();
  world.traverse((o) => {
    const { material } = o as Mesh;
    for (const m of (material ? [material].flat() : []) as Array<Material & { uniforms?: Record<string, Uniform> }>) {
      if (seen.has(m)) continue;
      seen.add(m);
      for (const u of Object.values(m.uniforms ?? {})) if (u && (typeof u.value === 'number' || typeof u.value === 'boolean')) found.add(u);
    }
  });
  return [...found];
}
