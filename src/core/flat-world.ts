// Pages that show their world with a camera without perspective, and draw what lies deep under it with a second one that stands in the same place:
// a drop of water with a sea below. Such a world becomes a window in front of the player. What the page draws in the plane where both cameras see
// just as much is in the window; the rest stands out of it or lies behind it, and each eye looks through the same window from its own place.
import type { Matrix4, Mesh, Object3D, OrthographicCamera, PerspectiveCamera, Scene } from 'three';
import type { Eye } from './eye-pipeline';
import { boxOf } from './shape-size';

type Numbers = { elements: ArrayLike<number> };
/** In units of the page. `distance`: from its camera with perspective. */
export interface Opening { width: number; height: number; distance: number }
/** Where the page's own words and buttons hang, all of its window: `frame` puts meters into the world, the window is that far in front of its middle and `down` below it. */
export interface Hung { frame: Matrix4; width: number; height: number; distance: number; down: number }
/** Clip space of an eye: x, y, z, w of the upper left corner, the lower left, the upper right and the lower right. */
export type Corners = readonly number[];

const AWAY = 2.5; // meters from the player to the window
const NEAR = 0.05; // of the distance
const LEVEL = 0.95; // a camera that looks down shows a floor, not a window

const along = (m: ArrayLike<number>, axis: number, v: readonly number[]): number => m[axis * 4]! * v[0]! + m[axis * 4 + 1]! * v[1]! + m[axis * 4 + 2]! * v[2]!;
const between = (a: ArrayLike<number>, b: ArrayLike<number>): number[] => [12, 13, 14].map((k) => a[k]! - b[k]!);

/** Null: these two cameras do not show one world. Gauges have a flat camera too, but one that stays in the middle and sees another size than the world has. */
export function openingOf(flat: { matrixWorld: Numbers; projectionMatrix: Numbers }, deep: { matrixWorld: Numbers; projectionMatrix: Numbers }): Opening | null {
  const a = flat.matrixWorld.elements, b = deep.matrixWorld.elements, p = flat.projectionMatrix.elements, q = deep.projectionMatrix.elements;
  for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) if (!(Math.abs(a[k]! - b[k]!) < 1e-3)) return null;
  if (b[5]! < LEVEL || q[11] !== -1 || p[15] !== 1 || [p[12]!, p[13]!, q[8]!, q[9]!].some((n) => Math.abs(n) > 1e-3)) return null;
  const width = 2 / p[0]!, height = 2 / p[5]!, off = between(a, b), at = [b[12]!, b[13]!, b[14]!];
  if (!(width > 0 && height > 0) || Math.abs((width / height) * (q[0]! / q[5]!) - 1) > 0.01) return null;
  if (Math.hypot(along(b, 0, off), along(b, 1, off)) > height * 0.005) return null;
  const distance = (height * q[5]!) / 2;
  // A player who has not moved yet may stand in the very middle of the world: there both see just as much of the plane that the world is laid out on.
  if (Math.hypot(along(b, 0, at), along(b, 1, at)) < height * 1e-6 && Math.abs(along(b, 2, at) / distance - 1) > 0.01) return null;
  return { width, height, distance };
}

/** The plane in which a unit of the world is a px of the page's window. */
export function openingOfPage(camera: { projectionMatrix: Numbers }, page: { width: number; height: number }): Opening | null {
  const p = camera.projectionMatrix.elements;
  if (p[11] !== -1 || !(page.width > 0 && page.height > 0) || [p[8]!, p[9]!].some((n) => Math.abs(n) > 1e-3) || Math.abs((page.width / page.height) * (p[0]! / p[5]!) - 1) > 0.01) return null;
  return { ...page, distance: (page.height * p[5]!) / 2 };
}

/**
 * Pages that lay things of their world out by the px of their buttons and cards, to stand right behind them: the camera is just as far from a plane as
 * makes a unit there a px. Either it stands so before the middle of the world, or it carries that plane with it. Hundreds of units, to a thousandth: no chance.
 */
export function laidOnPage(camera: PerspectiveCamera, page: { width: number; height: number }): boolean {
  const opening = openingOfPage(camera, page);
  if (!opening) return false;
  const { distance } = opening, near = (n: number) => Math.abs(n) < distance * 1e-3, straight = (e: ArrayLike<number>) => e[0]! > 0.9999 && e[5]! > 0.9999 && e[10]! > 0.9999;
  if (camera.children.some((o) => near(o.position.z + distance) && Math.abs(o.quaternion.w) > 0.9999)) return true;
  const e = camera.matrixWorld.elements;
  return straight(e) && near(e[12]!) && near(e[13]!) && near(e[14]! - distance);
}

/** The same before a window that hangs where the page's words do. From its middle the picture is just the page's, however near it hangs. */
export function placeBeforeHung(eye: Numbers, { frame, width, distance }: Hung, opening: Opening): [number, number, number] {
  const [x, y, z] = frame.clone().invert().multiply(frame.clone().setPosition(eye.elements[12]!, eye.elements[13]!, eye.elements[14]!)).elements.slice(12, 15) as [number, number, number], k = opening.width / width;
  return [x * k, y * k, Math.max(opening.distance * 0.2, opening.distance * (1 + z / distance))];
}

/** Where an eye is before the window, in units of the page: right, up, and how far from its plane. `meter`: units in a meter where `eye` was worked out. */
export function placeBefore(eye: Numbers, home: Numbers, meter: number, { distance }: Opening): [number, number, number] {
  const off = between(eye.elements, home.elements), k = distance / AWAY / meter, h = home.elements;
  return [along(h, 0, off) * k, along(h, 1, off) * k, Math.max(distance * 0.2, distance + along(h, 2, off) * k)];
}

/** A lens that sees just the window from there. Its depth is set by whoever draws with it. */
export function lensThrough(out: Matrix4, [x, y, z]: readonly [number, number, number], { width, height }: Opening): Matrix4 {
  const e = out.elements;
  for (let k = 0; k < 16; k++) e[k] = 0;
  e[0] = (2 * z) / width; e[5] = (2 * z) / height;
  e[8] = (-2 * x) / width; e[9] = (-2 * y) / height;
  e[10] = e[11] = -1;
  return out;
}

/** The same place on the screen for a thing that fills it, `behind` the window: along the way the eye looks at it, as large as it has to be there. */
export function spread(out: Matrix4, [x, y, z]: readonly [number, number, number], behind: number): Matrix4 {
  const k = (z + behind) / z, e = out.elements;
  for (let i = 0; i < 16; i++) e[i] = i % 5 ? 0 : i === 15 ? 1 : k;
  e[12] = x * (1 - k); e[13] = y * (1 - k); e[14] = z * (1 - k) + k * behind;
  return out;
}

/** Depth from 0 to 1, as WebGPU has it. */
export const depthOf = (near: number, far: number, reversed: boolean): [number, number] =>
  reversed ? [near / (far - near), (far * near) / (far - near)] : [far / (near - far), (far * near) / (near - far)];

export class FlatWorld {
  private opening: Opening | null = null;
  private home: Matrix4 | null = null;
  private places: Array<[number, number, number]> = [];
  private corners: Corners[] = [];

  private hung: Hung | null = null;

  /** `camera`: null when the page lays its world on its window, see `laidOnPage`. `page` tells of that window, and where it hangs if the world belongs there now. `meter`: units of the page in a meter, as the eyes are placed now. */
  constructor(readonly scene: Scene, readonly camera: OrthographicCamera | null, private readonly deep: PerspectiveCamera, private readonly meter: () => number, private readonly page?: { size(): { width: number; height: number }; hung(): Hung | null }) {}

  /** What the eyes see of the page's world. The way they really look is only needed for the window as a whole. */
  look(eyes: readonly Eye[]): readonly Eye[] {
    const { camera, deep, page } = this;
    if (camera && !camera.parent) camera.updateMatrixWorld();
    if (!deep.parent) deep.updateMatrixWorld();
    const opening = this.opening = (camera ? openingOf(camera, deep) : page ? openingOfPage(deep, page.size()) : null) ?? this.opening, hung = this.hung = page?.hung() ?? null;
    if (!opening) return eyes;
    const home = this.home = deep.matrixWorld.clone();
    this.places = eyes.map((e) => (hung ? placeBeforeHung(e.matrixWorld, hung, opening) : placeBefore(e.matrixWorld, home, this.meter(), opening)));
    this.corners = eyes.map((e, i) => this.cornersFor(e, this.places[i]!, opening));
    return eyes.map((e, i) => ({ matrixWorld: this.standing(this.places[i]!), projectionMatrix: lensThrough(e.projectionMatrix.clone(), this.places[i]!, opening) }));
  }

  cornersOf(i: number): Corners | null { return this.corners[i] ?? null; }

  /** How large the page's picture has to be to be as sharp as the eye's, in pixels. */
  sizeIn(width: number, height: number, eye: Numbers): [number, number] | null {
    const { opening, hung } = this;
    if (!opening) return null;
    const h = Math.min(height * 1.5, (height * eye.elements[5]! * (hung ? hung.height / hung.distance : opening.height / opening.distance)) / 2);
    const shrink = Math.min(1, (width * 2) / ((h * opening.width) / opening.height));
    return [Math.round(((h * opening.width) / opening.height) * shrink), Math.round(h * shrink)];
  }

  /** `draw` draws the flat scene: its camera is in the eye, with perspective, and what fills the page's picture fills the window. */
  through(i: number, draw: () => void): void {
    const { camera, scene, deep, opening, home } = this, place = this.places[i];
    if (!camera || !opening || !home || !place) return draw();
    const [x, y, z] = place, h = home.elements;
    if (!camera.parent) camera.updateMatrixWorld();
    if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
    const back = along(h, 2, between(camera.matrixWorld.elements, h)), { distance } = opening;
    const lens = lensThrough(camera.projectionMatrix.clone(), place, opening), far = Math.max(distance * 2, camera.far - back) + Math.abs(z - distance);
    [lens.elements[10], lens.elements[14]] = depthOf(distance * NEAR, far, !!(deep as { reversedDepth?: boolean }).reversedDepth);
    // The window's own axes, with the middle of it in the middle.
    const axes = home.clone();
    for (let k = 0; k < 3; k++) axes.elements[12 + k]! -= h[8 + k]! * distance;
    const inverse = axes.clone().invert();
    const moved = this.fills(camera).map((o) => {
      const own = o.matrixWorld.clone(), at = inverse.clone().multiply(own).elements;
      o.matrixWorld.premultiply(inverse).premultiply(spread(own.clone(), [x, y, z], -at[14]!)).premultiply(axes);
      return () => { o.matrixWorld.copy(own); };
    });
    const all = [camera.matrixWorld, camera.matrixWorldInverse, camera.projectionMatrix, camera.projectionMatrixInverse], saved = all.map((m) => m.clone());
    const auto = [scene.matrixWorldAutoUpdate, camera.matrixWorldAutoUpdate];
    scene.matrixWorldAutoUpdate = camera.matrixWorldAutoUpdate = false;
    const eye = this.standing(place);
    camera.matrixWorld.copy(eye);
    camera.matrixWorldInverse.copy(eye).invert();
    camera.projectionMatrix.copy(lens);
    camera.projectionMatrixInverse.copy(lens).invert();
    try { draw(); } finally {
      [scene.matrixWorldAutoUpdate, camera.matrixWorldAutoUpdate] = auto as [boolean, boolean];
      all.forEach((m, k) => m.copy(saved[k]!));
      for (const f of moved) f();
    }
  }

  private standing([x, y, z]: readonly [number, number, number]): Matrix4 {
    const m = this.home!.clone(), e = m.elements, off = [x, y, z - this.opening!.distance];
    for (let k = 0; k < 3; k++) e[12 + k]! += e[k]! * off[0]! + e[4 + k]! * off[1]! + e[8 + k]! * off[2]!;
    return m;
  }

  private cornersFor(eye: Eye, place: readonly [number, number, number], { width, height, distance }: Opening): Corners {
    const { hung } = this, at = this.standing(place), { elements: e } = eye.matrixWorld, p = eye.projectionMatrix.elements, h = this.home!.elements, out: number[] = [];
    for (const x of [-0.5, 0.5]) for (const y of [0.5, -0.5]) {
      const f = hung?.frame.elements;
      const off = [0, 1, 2].map((k) => (f ? f[12 + k]! + f[k]! * x * hung!.width + f[4 + k]! * (y * hung!.height - hung!.down) - f[8 + k]! * hung!.distance - e[12 + k]!
        : h[12 + k]! + h[k]! * x * width + h[4 + k]! * y * height - h[8 + k]! * distance - at.elements[12 + k]!));
      const v = [0, 1, 2].map((axis) => along(e, axis, off)), w = -v[2]!;
      out.push(p[0]! * v[0]! + p[8]! * v[2]!, p[5]! * v[1]! + p[9]! * v[2]!, w / 2, w);
    }
    return out;
  }

  /** Flat things that cover the whole of the page's picture: water, a sky, dark corners. */
  private fills(camera: OrthographicCamera): Object3D[] {
    const { scene } = this, found: Object3D[] = [];
    scene.traverseVisible((o) => {
      const { isMesh, isInstancedMesh, geometry } = o as Mesh & { isInstancedMesh?: boolean };
      if (!isMesh || isInstancedMesh || !geometry?.attributes['position']) return;
      const box = boxOf(geometry);
      if (!box) return;
      const { min, max } = box;
      if (max.z - min.z > 1e-6) return;
      const m = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).multiply(o.matrixWorld).elements;
      const xs: number[] = [], ys: number[] = [];
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) { xs.push(m[0]! * x + m[4]! * y + m[8]! * min.z + m[12]!); ys.push(m[1]! * x + m[5]! * y + m[9]! * min.z + m[13]!); }
      if (Math.min(...xs) <= -0.999 && Math.max(...xs) >= 0.999 && Math.min(...ys) <= -0.999 && Math.max(...ys) >= 0.999) found.push(o);
    });
    return found;
  }
}
