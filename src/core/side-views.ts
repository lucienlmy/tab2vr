// The picture of a game may be put together from several worlds, each with a camera of its own: the landscape, a cockpit whose driver
// sits near its zero point, what the player holds. The eyes stand around each of these cameras as they stand around the first one.
import type { Matrix4 } from 'three';
import type { Mesh, Object3D, PerspectiveCamera, Scene } from './three';
import { boxOf } from './shape-size';

/** Two numbers of a projection: where something is in the picture is `scale` times its tangent, minus `middle`. */
interface Axis { scale: number; middle: number }
const AXES = [[0, 8], [5, 9]] as const;
const axes = (p: { elements: ArrayLike<number> }): Axis[] => AXES.map(([s, m]) => ({ scale: p.elements[s]!, middle: p.elements[m]! }));
const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-4;
const ASIDE = 0.03; // of half a picture: less is not a part of it, but a shake that smooths the edges

/** A lens with another angle of view looks straight ahead, or keeps the middle that it had. */
const cutFrom = (own: readonly Axis[], base: readonly Axis[]): boolean =>
  own.every((a, i) => a.scale > base[i]!.scale) && own.some((a, i) => Math.abs(a.middle) > ASIDE && Math.abs(a.middle - base[i]!.middle) > ASIDE);

/**
 * The page has made a copy of its camera see more, by the same factor each way, and left the rest of the lens as it was: that picture is
 * looked up by direction, through a window or a wall of glass, and only these two numbers are known there. So it has to be as wide as the
 * page wants it, with its middle straight ahead. `seen`: the lenses that the page may have copied.
 */
export function openedFrom(own: Matrix4, seen: readonly Matrix4[]): boolean {
  const [x, y] = axes(own) as [Axis, Axis];
  return seen.some((lens) => {
    const [u, v] = axes(lens) as [Axis, Axis], k = x.scale / u.scale;
    return k > 0 && k < 0.98 && Math.abs(y.scale / v.scale - k) < 1e-3 && same(x.middle, u.middle) && same(y.middle, v.middle) && Math.max(Math.abs(u.middle), Math.abs(v.middle)) > ASIDE;
  });
}

/**
 * The page has drawn with the lens `own`, and its first camera with `page`: the lens for this eye. A camera that shows a part of the
 * first one's picture shows the same part of the eye's; one with another angle of view sees as wide as the eye does. The depth stays.
 * `base`: what the page has found in this camera, and may have cut a small part out of, away from the middle.
 */
export function lensFor(out: Matrix4, own: Matrix4, pages: readonly Matrix4[], eye: Matrix4, base: Matrix4 | null = null): Matrix4 {
  const a = axes(own), e = axes(eye);
  const within = (page: Matrix4) => axes(page).map((p, i) => { const scale = a[i]!.scale / p.scale; return { scale, shift: scale * p.middle - a[i]!.middle }; });
  let part = base && cutFrom(a, axes(base)) ? within(base) : a.map(() => ({ scale: 1, shift: 0 }));
  for (const page of pages) {
    const parts = within(page);
    // Along one side of the picture at least it is the whole of it.
    if (!parts.some((p) => same(p.scale, 1) && same(p.shift, 0))) continue;
    part = parts;
    break;
  }
  out.copy(own);
  AXES.forEach(([s, m], i) => {
    out.elements[s] = part[i]!.scale * e[i]!.scale;
    out.elements[m] = part[i]!.scale * e[i]!.middle - part[i]!.shift;
  });
  return out;
}

/** `to` becomes `from`. Not with `copy`: that is watched, and what comes from a camera of the page is later changed to what an eye sees. */
export function put(to: Matrix4, from: Matrix4): Matrix4 { for (let i = 0; i < 16; i++) to.elements[i] = from.elements[i]!; return to; }

export const SIDE = 0.4, WIDE = 1.2, BEHIND = 0.15; // meters

type Spot = { x: number; y: number; z: number };
type Room = { left: number; right: number; behind: number; /** in any direction */ far: number };

/** How far all of it reaches from the camera, scene units. */
function reachOf(scenes: readonly Scene[], camera: PerspectiveCamera, place: Matrix4): Room {
  const back = place.clone().invert(), { mask } = camera.layers, room: Room = { left: 0, right: 0, behind: 0, far: 0 };
  const add = (min: Spot, max: Spot): void => {
    if (!Number.isFinite(min.x + max.x + max.z)) return;
    room.left = Math.max(room.left, -min.x);
    room.right = Math.max(room.right, max.x);
    room.behind = Math.max(room.behind, max.z);
    room.far = Math.max(room.far, -min.x, max.x, -min.y, max.y, -min.z, max.z);
  };
  for (const scene of scenes) scene.traverseVisible((o) => {
    const { geometry, isMesh, skeleton } = o as Mesh & { skeleton?: { bones: Object3D[] } };
    if (!isMesh || !geometry?.attributes['position'] || !(o.layers.mask & mask)) return;
    if (skeleton) { // its own shape is that of a model at rest, which may be anywhere
      const at = o.position.clone();
      for (const b of skeleton.bones) if (b) {
        at.setFromMatrixPosition(b.matrixWorld).applyMatrix4(back);
        add(at, at);
      }
      return;
    }
    const own = boxOf(geometry);
    if (!own) return;
    const { min, max } = own.clone().applyMatrix4(o.matrixWorld).applyMatrix4(back);
    add(min, max);
  });
  return room;
}

/** Is the player inside of it, as in a cockpit? What is held is in front only. `meter`: scene units. */
export function surrounds(scene: Scene, camera: PerspectiveCamera, place: Matrix4, meter = 1): boolean {
  const { left, right, behind } = reachOf([scene], camera, place);
  return left > SIDE * meter && right > SIDE * meter && right + left > WIDE * meter && behind > BEHIND * meter;
}

const AT_HAND = 0.4, ARM = 0.9; // meters: hands are never this close to the eyes with all they hold; what they hold reaches about that far

/**
 * The player has no hands there, but is a small animal that sees its own beak and feathers, or the page has made all of it small and put it close.
 * Moved as far as a weapon in the hands, the eye would be behind its head. How large it is next to such a weapon; 1: as large, or nobody can tell.
 */
export function sizeAtEyes(scenes: readonly Scene[], camera: PerspectiveCamera, place: Matrix4, meter = 1): number {
  const { far } = reachOf(scenes, camera, place);
  return far > 0 && far < AT_HAND * meter ? far / (ARM * meter) : 1;
}

/** Such a camera. While the page runs, it calculates with what the first eye sees, as it does with its first camera. */
export class SideView {
  /** Where the page has put it, world. */
  readonly page: Matrix4;
  /** The page's own lens. */
  readonly lens: Matrix4;
  around = false;
  /** `sizeAtEyes` */
  small = 1;
  private checked = -Infinity;
  /** What the camera had to hold for the eye: unless the page has written something else since. */
  private readonly given: Matrix4;
  private readonly glass: Matrix4;
  private seeing: ((view: SideView) => { place: Matrix4; projection: Matrix4 } | null) | null = null;
  private readonly undo: () => void;

  /** `scenes`: all that the page draws with it. `light`: there is little in them, next to the world. */
  constructor(public scenes: readonly Scene[], readonly camera: PerspectiveCamera, public light = false) {
    this.page = put(camera.matrixWorld.clone().identity(), camera.matrixWorld);
    this.lens = put(camera.projectionMatrix.clone().identity(), camera.projectionMatrix);
    this.given = put(camera.matrixWorld.clone().identity(), camera.matrixWorld);
    this.glass = put(camera.projectionMatrix.clone().identity(), camera.projectionMatrix);
    const own = (['updateMatrixWorld', 'updateProjectionMatrix'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(camera, k)] as const);
    const { updateMatrixWorld, updateProjectionMatrix } = camera, self = this;
    camera.updateMatrixWorld = function (this: PerspectiveCamera, force?: boolean) {
      updateMatrixWorld.call(this, force);
      if (!self.seeing || this !== camera) return;
      put(self.page, this.matrixWorld);
      self.place();
    };
    camera.updateProjectionMatrix = function (this: PerspectiveCamera) {
      updateProjectionMatrix.call(this);
      if (this !== camera) return;
      put(self.lens, this.projectionMatrix);
      if (self.seeing) self.focus();
    };
    this.undo = () => { for (const [k, d] of own) if (d) Object.defineProperty(camera, k, d); else delete (camera as Partial<PerspectiveCamera>)[k]; };
  }

  /** The lens that the page finds in this camera now. */
  get found(): Matrix4 { return this.seeing ? this.glass : this.lens; }

  /** Until `rest`, the page finds in this camera what the eye sees. */
  see(eye: NonNullable<SideView['seeing']>): void {
    put(this.page, this.camera.matrixWorld);
    put(this.lens, this.camera.projectionMatrix);
    this.seeing = eye;
    this.place();
    this.focus();
  }

  rest(): void {
    if (!this.seeing) return;
    this.seeing = null;
    const { camera: c } = this;
    if (c.matrixWorld.equals(this.given)) { c.matrixWorld.copy(this.page); c.matrixWorldInverse.copy(this.page).invert(); }
    if (c.projectionMatrix.equals(this.glass)) { c.projectionMatrix.copy(this.lens); c.projectionMatrixInverse.copy(this.lens).invert(); }
  }

  /** Its own matrices are left alone while `run` puts the camera somewhere else. */
  quiet(run: () => void): void {
    const { camera: c, seeing } = this, world = put(c.matrixWorld.clone(), c.matrixWorld), lens = put(c.projectionMatrix.clone(), c.projectionMatrix);
    this.seeing = null;
    try { run(); } finally {
      this.seeing = seeing;
      c.matrixWorld.copy(world);
      c.matrixWorldInverse.copy(world).invert();
      c.projectionMatrix.copy(lens);
      c.projectionMatrixInverse.copy(lens).invert();
    }
  }

  /** The page draws with it: a page that writes its matrices itself has not asked for anything. */
  settle(): void {
    const { camera: c } = this;
    if (!c.matrixWorld.equals(this.given)) put(this.page, c.matrixWorld);
    if (c.matrixWorldAutoUpdate !== false && !c.parent && c.matrixAutoUpdate) this.page.compose(c.position, c.quaternion, c.scale);
    put(this.given, c.matrixWorld); // a camera that is a copy of another one has got what the eye sees with it
  }

  /** The page draws something else with it as well: how the hands of the driver move, for their blur. */
  show(scenes: readonly Scene[], light: boolean): void {
    if (scenes.some((s) => !this.scenes.includes(s))) this.checked = -Infinity;
    this.scenes = scenes;
    this.light = light;
  }

  /** `now`: ms. A cockpit may come later than its camera. */
  look(now: number, meter: number): void {
    if (this.around || now - this.checked < 2000) return;
    this.checked = now;
    this.around = this.scenes.some((s) => surrounds(s, this.camera, this.page, meter));
    this.small = this.around ? 1 : sizeAtEyes(this.scenes, this.camera, this.page, meter);
  }

  /** The page has both in one place: they show the same world. */
  standsWith(o: SideView): boolean { return this.page.elements.every((n, i) => Math.abs(n - o.page.elements[i]!) < 1e-3); }

  dispose(): void { this.rest(); this.undo(); }

  private place(): void {
    const view = this.seeing?.(this), { camera: c } = this;
    if (view) { c.matrixWorld.copy(view.place); c.matrixWorldInverse.copy(view.place).invert(); }
    put(this.given, c.matrixWorld);
  }

  private focus(): void {
    const view = this.seeing?.(this), { camera: c } = this;
    if (view) { lensFor(c.projectionMatrix, this.lens, [], view.projection); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); }
    put(this.glass, c.projectionMatrix);
  }
}
