// A page's camera behind a ship in space: the page may keep the ship where it is and move the world past it. Nothing goes up then, and yet the ship climbs.
import type { Vec } from './controls';

const TURN = 0.05; // radians from one place to the next: less says nothing
const PLACES = 8;
const WHILE = 6000; // ms: older places are of another swing
const FEWEST = 4; // of them: the first may be of the way there, from a map for instance
const WIDE = 0.15; // radians between the first and the furthest of them
const EXACT = 0.1; // of that angle, as long as the way to what it goes round
const STAYS = 0.04, HOLDS = 600; // of that way, ms: a plane that stalls stands still as well, but only for a moment
const BEFORE = 0.8; // cosine: that is in the middle of its picture, more or less
const RISES = 0.55; // how much of straight up it looks: a camera behind who walks would be under the ground there
const LOST = 1500; // ms without it in the picture: the page shows something else
const GONE = 4; // times as far as it was, or as near: a zoom is less

/** `inside`: where it is in the camera's picture: right, up, ahead. */
interface Found { middle: Vec; far: number; inside: Vec }
interface Spot { pos: Vec; dir: Vec; up: Vec; at: number }
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const each = (f: (k: 0 | 1 | 2) => number): Vec => [f(0), f(1), f(2)];
const angle = (a: Vec, b: Vec): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/**
 * The page's camera swings round something that stays before it, and looks up at it from far below. With a level horizon the player would lose
 * that out of sight. He looks up and down with the camera as long as it goes round that, and no longer: the next level may be a walk.
 */
export class SwingWatch {
  on = false;
  private spots: Spot[] = [];
  private middle: Vec | null = null;
  private far = 0;
  private guess: Found | null = null;
  private held = 0;
  private seen = 0;

  forget(): void { this.on = false; this.spots = []; this.middle = this.guess = null; }
  /** It may be on in a moment. */
  get guesses(): boolean { return !!this.guess; }

  /**
   * `least`: nearer than that it is the player's own head. `menu`: the page shows one. The camera may swing up behind it, and then rest: that is
   * remembered, but nothing changes until the menu is gone. Returns whether `on` has changed.
   */
  poll({ pos, dir, up }: { pos: Vec; dir: Vec; up: Vec }, now: number, least: number, menu = false): boolean {
    const { on, spots } = this, last = spots.at(-1);
    if (!last || angle(last.dir, dir) > TURN) {
      this.spots = [...spots.filter((s) => now - s.at < WHILE), { pos, dir, up, at: now }].slice(-PLACES);
      let found: Found | null = null;
      for (let from = 0; !found && this.spots.length - from >= FEWEST; from++) found = around(this.spots.slice(from), least);
      if (found) {
        if (!this.guess) this.held = now;
        this.guess = found;
      }
    }
    const { guess } = this;
    if (menu) this.seen = now;
    if (guess) {
      const { middle, far, inside } = guess, side = cross(dir, up), off = each((k) => pos[k] + side[k] * inside[0] + up[k] * inside[1] + dir[k] * inside[2] - middle[k]);
      if (Math.hypot(...off) > far * STAYS) this.guess = null;
      // Once it is on, a better guess may follow what drifts away slowly.
      else if (!menu && now - this.held > HOLDS && (on || dir[1] > RISES)) { this.middle = middle; this.far = far; this.seen = now; this.on = true; }
    }
    if (this.on && this.middle && !menu) {
      const to: Vec = [this.middle[0] - pos[0], this.middle[1] - pos[1], this.middle[2] - pos[2]], far = Math.hypot(...to);
      if (dot(to, dir) > far * BEFORE && far < this.far * GONE && far > this.far / GONE) this.seen = now;
      else if (now - this.seen > LOST) this.forget();
    }
    return on !== this.on;
  }
}

/** What stays where it is, and also where it is in the camera's picture, in all these places: pos + turn × inside = middle. */
function around(spots: readonly Spot[], least: number): Found | null {
  const n = spots.length, wide = Math.min(0.5, Math.max(...spots.map((s) => angle(s.dir, spots[0]!.dir))));
  if (wide < WIDE) return null;
  // Of each place the three sides of the camera: right, up, ahead.
  const sides = spots.map((s) => [cross(s.dir, s.up), s.up, s.dir] as const);
  const mean = ([0, 1, 2] as const).map((k) => each((i) => sides.reduce((sum, t) => sum + t[k][i], 0) / n)) as [Vec, Vec, Vec];
  const from = each((i) => spots.reduce((sum, s) => sum + s.pos[i], 0) / n);
  // The least squares of it. What lies along the axis of a plain swing is not known, and taken for nothing.
  const row = (k: 0 | 1 | 2): Vec => each((l) => (k === l ? 1 + 1e-5 : 0) - dot(mean[k], mean[l])), a = [row(0), row(1), row(2)] as const;
  const b = each((k) => -spots.reduce((sum, s, i) => sum + dot(sides[i]![k], [s.pos[0] - from[0], s.pos[1] - from[1], s.pos[2] - from[2]]), 0) / n);
  const c = cross(a[1], a[2]), whole = dot(a[0], c);
  if (Math.abs(whole) < 1e-12) return null;
  const inside: Vec = [dot(b, c) / whole, dot(a[0], cross(b, a[2])) / whole, dot(a[0], cross(a[1], b)) / whole], far = Math.hypot(...inside);
  if (!(far > least) || inside[2] < far * BEFORE) return null;
  const at = spots.map((s, i) => each((k) => s.pos[k] + sides[i]![0][k] * inside[0] + sides[i]![1][k] * inside[1] + sides[i]![2][k] * inside[2]));
  const middle = each((k) => at.reduce((sum, p) => sum + p[k], 0) / n);
  return at.every((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]) < far * wide * EXACT) ? { middle, far, inside } : null;
}
