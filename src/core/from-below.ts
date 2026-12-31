// Pages that show a board or a thing with a camera that stands lower and looks up at it. On the screen that is the middle of the picture, with the page's
// buttons around it. In the headset the horizon is level: the thing would hang above the page, and the page's hints point at nothing.
//
// Nobody stands anywhere there: all there is of the world is in front of that camera, and there is no ground. So up and down mean nothing in it, and the
// player looks along with the page's camera, from where the thing is as large and in the same place as on the page's own window before him.
import { meets } from './from-above';
import { roomOf } from './shape-size';
import { movesElsewhere } from './unseen';
import type { Mesh, Object3D, PerspectiveCamera, Vector3 } from './three';

type V3 = [number, number, number];
type Numbers = ArrayLike<number>;
type Thing = Mesh & { isInstancedMesh?: boolean; count?: number; instanceMatrix?: { array: Numbers } };
type Look = { visible: boolean; opacity: number; transparent: boolean; isShadowMaterial?: boolean; vertexShader?: string };

const RAD = Math.PI / 180;
/** How steeply it has to look up, and what it may come down to afterwards. */
const LEAST = 10 * RAD, STILL_UP = 5 * RAD;
const CALM = 500, AGAIN = 1000, GLIDE = 1200; // ms: at rest before it is looked into, between two looks, on the way there
/** A camera that rests: it may sway a little. Of the way to what it looks at. */
const TURN = 3 * RAD, SWAY = 0.03;
/** More things than that are a world, not a thing on show. */
const MANY = 3000;
/** Of its width: so thin is a floor. */
const THIN = 0.1;
/** Of the way from the page's camera: a wide lens may put the player further back, a narrow one nearer. */
const NEAREST = 0.15, FURTHEST = 3;
/** Units: from here on both eyes see the same. Of the way to the page's window: the thing is behind that. */
const FLAT = 100, BEHIND = 1.25;
const SELDOM = 250; // ms
const BUDGET = 1; // ms of a frame

/** The page's window before the player: how wide it is by its distance (meters), and what of the canvas is straight ahead of him, in halves of the canvas from its middle, y up. */
export interface Pane { wide: number; far: number; /** height of the canvas by the width of the window */ tall: number; /** its width by that of the window */ across: number; x: number; y: number }
/** `by`: from the page's camera, as that camera sees it. `share`: how much of all this holds now, 0..1. */
export interface Along { by: V3; share: number; near: number }

/** All that is drawn, as boxes in the world: eight corners each. Null: too much of it. */
function* boxes(scene: Object3D, layers: number): Generator<V3[] | null> {
  const todo: Object3D[] = [scene];
  let left = MANY;
  for (let o = todo.pop(); o; o = todo.pop()) {
    if (!o.visible) continue;
    todo.push(...o.children);
    const mesh = o as Thing, shape = mesh.geometry;
    if (--left < 0) { yield null; return; }
    if (!mesh.isMesh || !(o.layers.mask & layers) || !shape?.attributes?.position) continue;
    const looks = ([] as unknown[]).concat(mesh.material) as Look[];
    // What nobody sees, and pictures laid right onto the screen, are nowhere in the world.
    if (!looks.some((m) => m?.visible && !m.isShadowMaterial && !(m.transparent && m.opacity === 0) && !(m.vertexShader && movesElsewhere(m.vertexShader)))) continue;
    const room = roomOf(shape);
    if (!room) continue;
    const { min, max } = room, n = mesh.isInstancedMesh ? mesh.count ?? 0 : 1, copies = mesh.isInstancedMesh ? mesh.instanceMatrix!.array : null;
    if (!(min.x <= max.x)) continue;
    if ((left -= n - 1) < 0) { yield null; return; }
    for (let i = 0; i < n; i++) {
      const corners: V3[] = [];
      for (let c = 0; c < 8; c++) {
        let p: V3 = [c & 1 ? max.x : min.x, c & 2 ? max.y : min.y, c & 4 ? max.z : min.z];
        if (copies) p = moved(copies, p, i * 16);
        corners.push(moved(mesh.matrixWorld.elements, p));
      }
      yield corners;
    }
  }
}
const moved = (m: Numbers, [x, y, z]: V3, at = 0): V3 => [0, 1, 2].map((i) => m[at + i]! * x + m[at + 4 + i]! * y + m[at + 8 + i]! * z + m[at + 12 + i]!) as V3;
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const less = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** How far away the middle of it all is, along `look`. Null: some of it is beside or behind who looks, or there is a floor below him. */
export function onShow(scene: Object3D, layers: number, from: V3, look: V3, up: V3): number | null {
  const job = shown(scene, layers, from, look, up);
  for (;;) { const step = job.next(); if (step.done) return step.value; }
}
/** The same, a thing at a time. */
function* shown(scene: Object3D, layers: number, from: V3, look: V3, up: V3): Generator<void, number | null> {
  let nearest = Infinity, furthest = 0;
  for (const box of boxes(scene, layers)) {
    if (!box) return null;
    const away = box.map((p) => dot(less(p, from), look)), high = box.map((p) => dot(less(p, from), up));
    if (Math.min(...away) <= 0) return null;
    const top = Math.max(...high), sides = [1, 2, 4].map((i) => Math.hypot(...less(box[i]!, box[0]!))).sort((a, b) => a - b);
    if (top < 0 && top - Math.min(...high) < THIN * sides[1]! && sides[1]! > Math.min(...away)) return null;
    nearest = Math.min(nearest, ...away); furthest = Math.max(furthest, ...away);
    yield;
  }
  return furthest ? (nearest + furthest) / 2 : null;
}

export class FromBelow {
  /** Scene units: how far what the page looks at is from its camera, and from the player; and how many of them are a meter. */
  found: { far: number; reach: number; meter: number } | null = null;
  /** What the page looks at, in its world, while the player looks along with its camera. */
  middle: V3 | null = null;
  private on = false;
  /** The way there, 0..1. */
  private way = 0;
  private last = 0;
  private rest: { pos: V3; look: V3; since: number } | null = null;
  private looked = -Infinity;
  private weighs: Generator<void, number | null> | null = null;
  private job: Generator<void, V3 | null> | null = null;
  private look: V3 = [0, 0, -1];
  private place: V3 = [0, 0, 0];

  constructor(private readonly scene: () => Object3D | null, /** Nobody walks, flies or looks about there. */ private readonly may: () => boolean, private readonly window: () => Pane | null,
    private readonly V: new (x: number, y: number, z: number) => Vector3, private readonly clock: () => number = () => performance.now()) {}

  get share(): number { return this.way * this.way * (3 - 2 * this.way); }

  /** `up`: which way is up in the page's world. Null: the player stands where he always does. */
  poll(cam: PerspectiveCamera, up: V3, now: number): Along | null {
    const m = cam.matrixWorld.elements, l = Math.hypot(m[8]!, m[9]!, m[10]!) || 1, look: V3 = [-m[8]! / l, -m[9]! / l, -m[10]! / l], pos: V3 = [m[12]!, m[13]!, m[14]!];
    this.look = look; this.place = pos;
    const rises = Math.asin(Math.max(-1, Math.min(1, dot(look, up)))), took = Math.min(100, Math.max(0, now - this.last));
    this.last = now;
    if (!this.may() || rises < (this.on ? STILL_UP : LEAST) || rises > 80 * RAD) { this.on = false; this.rest = null; this.job = this.weighs = null; } else this.watch(cam, pos, look, up, now);
    this.way = Math.max(0, Math.min(1, this.way + (this.on ? took : -took) / GLIDE));
    const { found } = this;
    if (!found || !this.way) { this.middle = null; if (!this.on) this.found = null; return null; }
    const { share } = this, by = this.aside(cam, found.far);
    this.middle = moved(m, [by[0], by[1], -found.far]);
    return { by: [by[0], by[1], found.reach - found.far], share, near: 1 + (Math.min(1, found.reach / found.far) / 2 - 1) * share };
  }

  private watch(cam: PerspectiveCamera, pos: V3, look: V3, up: V3, now: number): void {
    const { rest } = this, far = this.found?.far ?? 0;
    if (!rest || Math.acos(Math.min(1, dot(look, rest.look))) > TURN || Math.hypot(...less(pos, rest.pos)) > SWAY * (far || Math.hypot(...pos) || 1)) {
      this.rest = { pos, look, since: now }; this.on = false; this.job = this.weighs = null; this.looked = -Infinity;
      return;
    }
    if (now - rest.since < CALM) return;
    if (this.job) return this.go(cam, now);
    const scene = this.scene();
    if (!this.weighs) {
      if (now - this.looked < AGAIN) return;
      this.looked = now;
      if (scene) this.weighs = shown(scene, cam.layers.mask, pos, look, up);
    }
    let about: number | null = null;
    for (const t = this.clock(); this.weighs;) {
      const step = this.weighs.next();
      if (step.done) { about = step.value; this.weighs = null; } else if (this.clock() - t >= BUDGET) return;
    }
    if (!about || !scene) { this.on = false; return; }
    if (this.on) return;
    this.about = about;
    const e = this.aside(cam, 1), dir = less(moved(cam.matrixWorld.elements, [e[0], e[1], -1]), pos), l = Math.hypot(...dir);
    this.job = meets(scene, pos, dir.map((n) => n / l) as V3, cam.far, false, cam.layers.mask, this.V);
    this.go(cam, now);
  }
  private about = 0;

  private go(cam: PerspectiveCamera, now: number): void {
    for (const t = this.clock(); this.clock() - t < BUDGET;) {
      const step = this.job!.next();
      if (!step.done) continue;
      this.job = null; this.looked = now;
      const far = step.value ? dot(less(step.value, this.place), this.look) : this.about, w = this.pane();
      if (!w || !(far > 0)) return;
      const lens = Math.abs(1 / cam.projectionMatrix.elements[5]!), reach = far * Math.max(NEAREST, Math.min(FURTHEST, (lens * w.far) / ((w.wide / 2) * w.tall)));
      // It is made in any units, and it stands behind the page's window: a button does not lie over what is nearer than itself.
      this.found = { far, reach, meter: reach > FLAT || reach < w.far * 1.1 ? reach / (w.far * BEHIND) : 1 };
      this.on = true;
      return;
    }
  }

  /** Asked now and then only: the browser may have to lay the page out for it. */
  private pane(): Pane | null {
    if (this.last - this.asked >= SELDOM) { this.asked = this.last; this.seen = this.window(); }
    return this.seen;
  }
  private seen: Pane | null = null;
  private asked = -Infinity;

  /** Where what is straight ahead of the player is, that far from the page's camera and as that sees it: the canvas may be in a part of the window only. */
  private aside(cam: PerspectiveCamera, far: number): [number, number] {
    const p = cam.projectionMatrix.elements, w = this.pane();
    return [(((w?.x ?? 0) + p[8]!) / p[0]!) * far, (((w?.y ?? 0) + p[9]!) / p[5]!) * far];
  }

  /** What the page has behind its canvas belongs to its window, as the thing does: how many times as wide and high as through the page's `lens` it is, and where its middle is, a meter away. */
  fit([wide, high]: readonly [number, number]): [number, number, number, number] {
    const w = this.pane(), { share } = this;
    if (!w) return [1, 1, 0, 0];
    const x = (w.wide * w.across) / 2 / w.far, y = (w.wide * w.tall) / 2 / w.far;
    return [(x / wide) ** share, (y / high) ** share, -w.x * x * share, -w.y * y * share];
  }

  /** How far along a look from anywhere in the world the thing is: on a plane through its middle that faces the page's camera. */
  along(at: Numbers): number | null {
    if (!this.middle) return null;
    const fall = -(at[8]! * this.look[0] + at[9]! * this.look[1] + at[10]! * this.look[2]), far = dot(less(this.middle, [at[12]!, at[13]!, at[14]!]), this.look) / fall;
    return fall > 0.1 && far > 0 ? far : null;
  }

  /** The way from the page's camera to where a ray meets that plane. */
  wayTo(hand: Readonly<V3>, dir: Readonly<V3>): V3 | null {
    const far = this.along([0, 0, 0, 0, 0, 0, 0, 0, -dir[0], -dir[1], -dir[2], 0, ...hand, 1]);
    return far === null ? null : less(hand.map((v, i) => v + dir[i]! * far) as V3, this.place);
  }
}
