// Some pages find out where a thing is on the screen by their own arithmetic: they multiply the matrices of the camera themselves, and nobody hears
// of it (see `MarkPlaces`). Then a name tells by itself whose it is: wherever it goes, it stays on the vertical line through one and the same
// thing of the world. That thing also tells how far away it belongs.
import type { Matrix4, Object3D, PerspectiveCamera } from 'three';
import { movedLabel, type Sight, type Size } from './far-marks';

/** A place on the screen, -1..1, and its depth, as `Vector3.project` gives it. */
export type Place = [number, number, number];

const EVERY = 200; // ms between two looks at those that are still unknown
const NEAR = 1.5; // px: pages round
const LOOSE = 6; // px: a page may smooth a little
const SURE = 5; // times in a row above the same thing
const TRAVEL = 60; // px it has to have gone meanwhile: what hardly moves is above many things
const STEP = 4; // px between two of these times
const BELOW = 0.02; // of the window's height
const ABOVE = 0.45; // … a thing close by is large
const MOST = 40; // names
const THINGS = 6000;
const GONE = 40; // looks without its thing
const TRIES = 30; // searches: what is over nothing by then moves for another reason

interface Followed { at: readonly [number, number] | null; /** px */ way: number; times: number; things: Object3D[] | null; thing: Object3D | null; lost: number; searches: number; /** where it was last */ place: Place | null }

export class FollowedThings {
  private readonly names = new Map<HTMLElement, Followed>();
  private next = 0;
  private view: Matrix4 | null = null;
  private lens: Matrix4 | null = null;

  constructor(private readonly win: Window & typeof globalThis) {}

  /**
   * After each frame of the page, with what it has seen its world through: the places of the things whose names it has moved. `size`: the px it goes by.
   */
  places(scene: Object3D, camera: PerspectiveCamera, { world, lens }: Sight, size: Size): Place[] {
    if (lens[11] !== -1) return []; // no perspective
    const now = this.win.performance.now(), look = now >= this.next;
    if (look) { this.next = now + EVERY; this.gather(); }
    if (!this.names.size) return [];
    const m = (this.view ??= camera.matrixWorld.clone()).fromArray(world as number[]).invert(), v = (this.lens ??= camera.matrixWorld.clone()).fromArray(lens as number[]).multiply(m).elements, { up } = camera;
    const found: Place[] = [];
    let all: Object3D[] | null = null, searched = false;
    for (const [el, name] of this.names) {
      const by = movedLabel(el, this.win);
      if (!by) continue;
      const x = (by[4] / size.w) * 2 - 1, y = 1 - (by[5] / size.h) * 2;
      if (Math.abs(x) > 1 || Math.abs(y) > 1) continue;
      const over = (o: Object3D, near: number) => above(v, o.matrixWorld.elements, up, x, y, size, near);
      if (name.thing) {
        let z = over(name.thing, LOOSE);
        if (z === null) for (const { thing } of this.names.values()) if (thing && thing !== name.thing && (z = over(thing, NEAR)) !== null) { name.thing = thing; break; } // one element, now for another thing
        if (z !== null) { name.lost = 0; found.push(name.place = [x, y, z]); }
        else if (look && ++name.lost > GONE) this.names.delete(el); // looked for anew
        continue;
      }
      const z = this.beside(el, x, y, over);
      if (z !== null) { found.push([x, y, z]); continue; }
      if (!look || (name.at && Math.hypot(by[4] - name.at[0], by[5] - name.at[1]) < STEP)) continue;
      if (!name.things) {
        if (searched || name.searches >= TRIES) continue; // one of them at a time
        searched = true;
        name.searches++;
        all ??= things(scene);
      }
      const still = (name.things ?? all!).filter((o) => over(o, NEAR) !== null);
      if (name.at && name.things) name.way += Math.hypot(by[4] - name.at[0], by[5] - name.at[1]);
      name.at = [by[4], by[5]];
      if (!still.length) { Object.assign(name, { way: 0, times: 0, things: null }); continue; }
      name.things = still;
      if (++name.times >= SURE && name.way >= TRAVEL) { name.thing = still[0]!; name.things = null; }
    }
    return found;
  }

  /**
   * What comes up for a moment among names that are known by now ("+12") would be gone before it is known itself. It is as far away as the thing it is over,
   * or else as the one whose name is nearest.
   */
  private beside(el: HTMLElement, x: number, y: number, over: (o: Object3D, near: number) => number | null): number | null {
    let best: number | null = null, nearest = Infinity;
    for (const [other, { thing, place }] of this.names) {
      if (!thing || other.parentElement !== el.parentElement) continue;
      const z = over(thing, LOOSE);
      if (z !== null) return z;
      const d = place ? Math.hypot(place[0] - x, place[1] - y) : Infinity;
      if (d < nearest) { nearest = d; best = place![2]; }
    }
    return best;
  }

  /** It has found whose some of them are. */
  get sure(): boolean { return [...this.names.values()].some((n) => n.thing); }

  private gather(): void {
    for (const el of this.names.keys()) if (!el.isConnected) this.names.delete(el);
    for (const el of this.win.document.querySelectorAll<HTMLElement>('[style*="translate"]')) {
      if (this.names.size >= MOST) break;
      if (this.names.has(el) || !(el instanceof this.win.HTMLElement)) continue;
      const by = movedLabel(el, this.win);
      if (by && (by[4] || by[5])) this.names.set(el, { at: null, way: 0, times: 0, things: null, thing: null, lost: 0, searches: 0, place: null });
    }
  }
}

/** What stands somewhere of its own: one for each place, the outermost first. */
function things(scene: Object3D): Object3D[] {
  const out: Object3D[] = [], seen = new Set<number>(), mm = (v: number) => Math.round(v * 1000);
  scene.traverseVisible((o) => {
    if (out.length >= THINGS) return;
    const m = o.matrixWorld.elements, key = mm(m[12]!) * 1.000003 + mm(m[13]!) * 7919.37 + mm(m[14]!) * 104729.71;
    if ((!m[12] && !m[13] && !m[14]) || seen.has(key)) return;
    seen.add(key);
    out.push(o);
  });
  return out;
}

/** The depth (-1..1) of the place at x, y if that is on the vertical line through a thing, not far over it. `v`: from the world to the screen. */
function above(v: ArrayLike<number>, m: ArrayLike<number>, up: { x: number; y: number; z: number }, x: number, y: number, size: Size, near: number): number | null {
  const row = (i: number) => v[i]! * m[12]! + v[4 + i]! * m[13]! + v[8 + i]! * m[14]! + v[12 + i]!, rise = (i: number) => v[i]! * up.x + v[4 + i]! * up.y + v[8 + i]! * up.z;
  const w = row(3), wUp = rise(3), yAt = row(1), yUp = rise(1);
  if (w <= 0) return null;
  const by = yUp - y * wUp;
  if (Math.abs(by) < 1e-6) return null; // it is seen from right above
  const k = (y * w - yAt) / by, far = w + k * wUp, higher = (y - yAt / w) / 2;
  if (far <= 0 || higher < -BELOW || higher > ABOVE) return null;
  return (Math.abs((row(0) + k * rise(0)) / far - x) / 2) * size.w <= near ? (row(2) + k * rise(2)) / far : null;
}
