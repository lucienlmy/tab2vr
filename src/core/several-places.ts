// A page may make one picture of several worlds and have a single camera for all of them: it puts that camera into one, draws, and puts it into
// the next, like a town that hangs upside down over the road. The player is in one of those worlds. In the others he has to stand just as the page's
// camera there does to the one here, or his head would move him in one of them only, and what hangs above would lie at his feet.
import type { Matrix4 } from 'three';

const TURN = 0.8, AWAY = 20; // radians, meters: further than that from where it was, the camera is in another world
const SAME = 1e-5;
const SOON = 0.25; // of that: so far it gets in a frame

/** How far apart two places are; from 1 on they have nothing to do with each other. */
export function apartBy(a: Matrix4, b: Matrix4, meter = 1): number {
  const [p, q] = [a.elements, b.elements];
  let trace = 0;
  for (const i of [0, 4, 8]) {
    const long = Math.hypot(p[i]!, p[i + 1]!, p[i + 2]!) * Math.hypot(q[i]!, q[i + 1]!, q[i + 2]!) || 1;
    trace += (p[i]! * q[i]! + p[i + 1]! * q[i + 1]! + p[i + 2]! * q[i + 2]!) / long;
  }
  return Math.max(Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) / TURN, Math.hypot(p[12]! - q[12]!, p[13]! - q[13]!, p[14]! - q[14]!) / (AWAY * meter));
}

export class SeveralPlaces {
  /** This page does that. */
  on = false;
  private now: Matrix4[] = [];
  private then: Matrix4[] = [];
  /** Which of `then` is the world that the player is in. */
  private home = 0;

  /**
   * The page has put its camera there and is about to draw. Null: that is the world that the player is in. Otherwise where the camera is in that
   * one, which the page may only say later in this frame, and the way from there to here.
   */
  meet(page: Matrix4, meter = 1): { home: Matrix4; way: Matrix4 } | null {
    const { then, now } = this, known = now.findIndex((m) => apartBy(m, page, meter) < 1);
    if (known >= 0) now.splice(known, 1); // where it draws last counts
    now.push(page.clone());
    const was = then[this.home];
    if (!this.on || !was) return null;
    const near = this.nearest(page, meter), here = then[near]!;
    if (near === this.home && apartBy(here, page, meter) < 1) return null;
    const from = now.find((m) => apartBy(m, was, meter) < 1);
    if (from) return { home: from.clone(), way: page.clone().multiply(from.clone().invert()) };
    // Not seen before: it has come into the picture just now, or the page is somewhere else altogether and says so with the next frame.
    if (apartBy(here, page, meter) >= 1) return { home: was.clone(), way: page.clone().multiply(was.clone().invert()) };
    const way = here.clone().multiply(was.clone().invert());
    return { home: way.clone().invert().multiply(page), way };
  }

  /** Was one of the worlds there in the last frame? */
  expects(page: Matrix4, meter = 1): boolean { return this.on && this.then.some((m) => apartBy(m, page, meter) < SOON); }

  /** The page has drawn its frame. The world that it draws last lies over the others, and the player is in that one, unless the camera stands still there: so it does around a thing that is only shown. */
  end(meter = 1): void {
    const { now, then } = this, was = then[this.home];
    if (!now.length) return;
    this.on ||= now.length > 1;
    const moves = now.map((m) => !then.some((o) => m.elements.every((v, i) => Math.abs(v - o.elements[i]!) < SAME)));
    let home = moves.lastIndexOf(true);
    if (home < 0) home = was ? now.reduce((best, m, i) => (apartBy(m, was, meter) < apartBy(now[best]!, was, meter) ? i : best), 0) : now.length - 1;
    this.home = home;
    this.then = now;
    this.now = [];
  }

  private nearest(page: Matrix4, meter: number): number {
    const { then } = this;
    return then.reduce((best, m, i) => (apartBy(m, page, meter) < apartBy(then[best]!, page, meter) ? i : best), 0);
  }
}
