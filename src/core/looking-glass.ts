// A periscope, binoculars, the scope of a rifle: the page narrows its lens to bring near what is far away. An eye in the headset keeps its own lens,
// or the whole world would swing with each small turn of the head, and so nothing came nearer there: the player saw the same sea as before, with the
// black edge of the glass around it. Who looks through a glass sees one flat picture, far away. So while the page does that, its own picture hangs before
// the player, as it is on a monitor, where the page's words and gauges are as well.
import type { Matrix4 } from 'three';
import type { Hung } from './flat-world';
import type { Sight } from './far-marks';

type V3 = readonly [number, number, number];
const NEARER = 2.2, BACK = 1.6; // times as large as without the glass: more than any iron sight does, and when it is over
const NARROW = Math.tan((35 * Math.PI) / 360); // half of the height, at a distance of 1
const REST = Math.tan((50 * Math.PI) / 360); // an eye sees at least so much without the glass; a lens that starts out narrower is that of somebody who films
const QUICK = 1.27, SOON = 200, THEN = 500; // so much nearer in so many ms: a glass is put to the eye at once, and brings all the rest near right after that
const CUT = 0.1, JUMP = 3; // another lens and another place (meters) in the same frame: another view, no glass before the same eye
const SHIP = 12; // meters: so far the same player goes at once, from the bridge to the periscope below it; his eye sees as much as before
const FAR = 30; // meters: as far as the marks over things out in the world

/**
 * Tells a glass from a lens that is always narrow, from a cut to another camera, and from a camera that the page flies itself: that one follows
 * somebody or shows the winner, and comes closer slowly, over seconds.
 */
export class GlassWatch {
  on = false;
  private widest = 0;
  private last: { half: number; at: V3 } | null = null;
  /** The lens in the last moments, oldest first; the first one may be older than that. */
  private lately: Array<{ half: number; now: number }> = [];
  private raised = -Infinity;
  /** The lens before the glass came: with that the player looks past it again, also where it is narrower than on deck. */
  private before = Infinity;

  /** After each picture of the page. `half`: of the height that its lens sees, at a distance of 1; `meter`: in units of the page; `now`: ms. */
  see(half: number, at: V3, meter: number, now: number): boolean {
    if (!(half > 0) || !Number.isFinite(half)) return this.on;
    const { last, lately } = this, moved = last ? Math.hypot(at[0] - last.at[0], at[1] - last.at[1], at[2] - last.at[2]) : 0;
    if (last && moved > JUMP * meter && Math.abs(half / last.half - 1) > CUT) {
      if (moved > SHIP * meter) { this.widest = 0; this.on = false; }
      this.raised = -Infinity;
      lately.length = 0;
    }
    this.last = { half, at };
    this.widest = Math.max(this.widest, half);
    lately.push({ half, now });
    while (lately.length > 2 && lately[1]!.now <= now - THEN) lately.shift();
    // Where a picture took longer than that, it has to have come nearer in it by as much more.
    if (lately.some((l) => l.half >= half * QUICK ** Math.max(1, (now - l.now) / SOON))) this.raised = now;
    const nearer = this.widest / half;
    if (this.on) return this.on = nearer > BACK && half < this.before * 0.85;
    this.on = nearer >= NEARER && half <= NARROW && this.widest >= REST && now - this.raised <= THEN;
    if (this.on) this.before = Math.max(...lately.map((l) => l.half));
    return this.on;
  }
}

/** px of the picture: what the headset can show of it where it hangs. `eye`: how high its picture is, and the lens. */
export function glassSize(hung: Pick<Hung, 'width' | 'height' | 'distance'>, eye: { height: number; lens: ArrayLike<number> }): { w: number; h: number } {
  const h = ((hung.height / hung.distance) * eye.lens[5]! * eye.height) / 2;
  return { w: Math.max(2, Math.round((h * hung.width) / hung.height)), h: Math.max(2, Math.round(h)) };
}

/** Where it hangs, seen from the player just where the page's window does, but far away, as all is that one sees through a glass; and what brings the page's marks over it. */
export function hangGlass({ frame, width, height, distance, down }: Hung, meter: number, depth: { near: number; far: number }): { at: Matrix4; sight: Sight; far: number } {
  const far = Math.min(Math.max(FAR * meter, depth.near * 1.2), depth.far * 0.9), k = far / distance, world = frame.clone(), e = world.elements;
  for (const i of [0, 4, 8]) {
    const long = Math.hypot(e[i]!, e[i + 1]!, e[i + 2]!) || 1;
    for (let j = i; j < i + 3; j++) e[j]! /= long;
  }
  const at = world.clone(), a = at.elements;
  for (let j = 0; j < 3; j++) {
    a[12 + j]! += -e[4 + j]! * down * k - e[8 + j]! * far;
    a[j]! *= width * k;
    a[4 + j]! *= height * k;
  }
  const lens = new Array<number>(16).fill(0);
  lens[0] = (2 * distance) / width;
  lens[5] = (2 * distance) / height;
  lens[9] = (-down / distance) * lens[5];
  lens[10] = lens[11] = -1;
  return { at, sight: { world: e, lens, own: lens }, far };
}
