// A small planet that is seen from above: up is another way everywhere on it. Kept level with the up of the world, the player looks past the ground
// into the sky after a few steps. So he stands on it as somebody does who walks round it: the ground under him is always down. For the rest of the
// rig that is a flat world, which the planet is rolled out on. `inner` is in that flat world, `outer` in the page's, both with y up.
type Vec = [number, number, number];
type Quat = [number, number, number, number];
export interface Pose { pos: Vec; dir: Vec; up: Vec }

const dot = (a: Readonly<Vec>, b: Readonly<Vec>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Readonly<Vec>, b: Readonly<Vec>): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const less = (a: Readonly<Vec>, b: Readonly<Vec>): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: Readonly<Vec>): Vec => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const turned = ([x, y, z, w]: Readonly<Quat>, v: Readonly<Vec>): Vec => {
  const u: Vec = [x, y, z], t = cross(u, v), s = cross(u, t);
  return [v[0] + 2 * (w * t[0] + s[0]), v[1] + 2 * (w * t[1] + s[1]), v[2] + 2 * (w * t[2] + s[2])];
};
const back = ([x, y, z, w]: Readonly<Quat>): Quat => [-x, -y, -z, w];
/** The shortest turn from one way to another, after `q`. */
function rolled(q: Quat, from: Vec, to: Vec): Quat {
  const w = 1 + dot(from, to);
  if (w < 1e-6) return q; // right through the planet: any way round would do
  const [x, y, z] = cross(from, to), n = Math.hypot(x, y, z, w), [a, b, c, d] = [x / n, y / n, z / n, w / n], [e, f, g, h] = q;
  const r: Quat = [d * e + a * h + b * g - c * f, d * f - a * g + b * h + c * e, d * g + a * f - b * e + c * h, d * h - a * e - b * f - c * g], l = Math.hypot(...r);
  return [r[0] / l, r[1] / l, r[2] / l, r[3] / l];
}

const UP: Vec = [0, 1, 0];
const EASE_MS = 1500, EASE_STEP = 50; // from the up of the world to that of the planet, and so much of it at most in a frame
const SAME = 0.15; // of the way to the middle
const TILTS = 0.08, STRAIGHT = 0.02, GONE_MS = 1500; // sines: the page's camera is not level with the planet, but is with the world

export class RoundWorld {
  /** From the flat world into the page's: a turn and a shift. */
  turn: Quat = [0, 0, 0, 1];
  shift: Vec = [0, 0, 0];
  /** There is nothing to turn: both worlds are the same. */
  plain = true;
  /** Of the planet, in the page's world. */
  middle: Vec | null = null;
  private last: { inner: Vec; outer: Vec; high: number } | null = null;
  private eased = 0; // ms
  private at = 0;
  private odd: number | null = null;

  get on(): boolean { return !!this.middle; }
  begin(middle: Vec): void {
    const { middle: was, last } = this;
    // It is only known a little better: the ground does not sway for that.
    if (was && last && Math.hypot(...less(middle, was)) < SAME * last.high) return;
    this.eased = 0;
    this.middle = middle;
    this.odd = this.last = null;
  }
  /** It was no planet to stand on after all: back to the up of the world, bit by bit. */
  end(): void { if (this.middle) { this.middle = this.last = this.odd = null; this.eased = EASE_MS; } }
  /** Another world: it has nothing to do with this one. */
  forget(): void { this.middle = this.last = this.odd = null; this.turn = [0, 0, 0, 1]; this.shift = [0, 0, 0]; this.plain = true; }

  inner(p: Readonly<Vec>): Vec { return this.plain ? [...p] : turned(back(this.turn), less(p, this.shift)); }
  outer(p: Readonly<Vec>): Vec { const [x, y, z] = this.outward(p), s = this.shift; return [x + s[0], y + s[1], z + s[2]]; }
  /** The same for a way, which has no place. */
  inward(d: Readonly<Vec>): Vec { return this.plain ? [...d] : turned(back(this.turn), d); }
  outward(d: Readonly<Vec>): Vec { return this.plain ? [...d] : turned(this.turn, d); }

  /** The page's camera is at `pos` now, `right` is its right side. */
  follow(pos: Vec, right: Vec, now: number): void {
    const { middle, last } = this;
    if (!middle && this.plain) return;
    this.plain = false;
    const ms = Math.min(EASE_STEP, Math.max(0, now - this.at));
    this.at = now;
    const out = middle ? less(pos, middle) : UP, high = Math.hypot(...out), to = unit(out);
    this.eased = middle ? Math.min(EASE_MS, this.eased + ms) : Math.max(0, this.eased - ms);
    const stood = this.outward(UP), left = middle ? EASE_MS - this.eased : this.eased;
    // As much of what is left as this frame takes, and all of it in the end. What comes on top of that by going round is small.
    const part = left <= 0 ? 1 : smooth(ms, left), up = unit([stood[0] + (to[0] - stood[0]) * part, stood[1] + (to[1] - stood[1]) * part, stood[2] + (to[2] - stood[2]) * part]);
    const inner = last ? last.inner : this.inner(pos), was = this.turn;
    this.turn = rolled(was, stood, up);
    if (last) {
      const [x, , z] = this.inward(less(pos, last.outer));
      inner[0] += x; inner[2] += z; inner[1] += middle ? high - last.high : pos[1] - last.outer[1];
    }
    this.last = { inner, outer: pos, high };
    this.shift = less(pos, this.outward(inner));
    if (!middle) return;
    // The page shows something else by now, with its camera upright as in any other world.
    if (Math.abs(dot(right, to)) < TILTS || Math.abs(right[1]) > STRAIGHT) this.odd = null;
    else if (now - (this.odd ??= now) > GONE_MS) this.end();
  }
}
/** Slow at first and at the end: how much of what is left goes in `ms`, with `left` ms to go. */
function smooth(ms: number, left: number): number {
  const k = (t: number) => { const u = Math.min(1, Math.max(0, t / EASE_MS)); return u * u * (3 - 2 * u); }, rest = k(left + ms);
  return rest ? 1 - k(left) / rest : 1;
}

const BIT_MS = 150, PAUSE_MS = 1500;
const TURNS = 0.002, SLIDES = 0.15; // radians in a bit; of its way along the axis that it turns about
const FAR = 0.1; // of the way to the middle: so little that moves
const STEEP = [0.5, 0.97] as const; // how much of straight down it looks: less is a hero seen from behind, more is a camera right over what it goes round
const LEVEL = 0.05, LEANS = 0.05; // sines: its right side is level with the planet, and is not with the world
const ALONG = 0.3; // cosine: its right side is not across the axis
const BITS = 4, SURER = 8; // bits; so many where its right side says nothing

/**
 * The page's camera goes over a small planet that it sees from above, in any direction: it turns round one point far below that stays, and is
 * level with the ground there. A camera that goes round its hero turns like that as well, but looks at the point that it goes round, and is
 * level with the world.
 */
export class PlanetWatch {
  private was: (Pose & { at: number }) | null = null;
  private middle: Vec | null = null;
  private bits = 0;
  private leans = false;

  forget(): void { this.was = this.middle = null; this.bits = 0; this.leans = false; }

  /** It looks like one, and is not sure yet. */
  get guesses(): boolean { return this.bits > 0; }

  /** The middle of the planet once that is known, null before. `least`: how far away it has to be. A camera that hangs on a ship turns over with it
   * round a point as well, but that is close. */
  poll({ pos, dir, up }: Pose, now: number, least = 0): Vec | null {
    const { was } = this;
    if (was && now - was.at < BIT_MS) return null;
    const way = was && less(pos, was.pos), long = way ? Math.hypot(...way) : 0, turn = was ? turnOf(was, dir, up) : null;
    if (was && turn && now - was.at < PAUSE_MS && !long && Math.hypot(...turn) < 1e-6) return null; // the page draws less often than the headset, or stands
    this.was = { pos, dir, up, at: now };
    // Slower than that it says nothing, neither for a planet nor against it.
    if (was && turn && long && Math.hypot(...turn) < TURNS && now - was.at < PAUSE_MS) { this.was = was; return null; }
    const middle = turn && now - was!.at < PAUSE_MS ? middleOf(way!, long, turn, pos, dir, up) : null, first = this.middle, far = middle && Math.hypot(...less(pos, middle));
    if (!middle || far! < least) { this.middle = null; this.bits = 0; return null; }
    if (!first || Math.hypot(...less(middle, first)) > FAR * far!) { this.middle = middle; this.bits = 1; this.leans = false; }
    else { this.bits++; this.middle = [0, 1, 2].map((i) => first[i]! + (middle[i]! - first[i]!) / this.bits) as Vec; }
    this.leans ||= Math.abs(cross(dir, up)[1]) > LEANS;
    return this.bits >= (this.leans ? BITS : SURER) ? this.middle : null;
  }
}

/** How the three sides of the camera have turned: the axis, as long as the sine of the angle. */
function turnOf(was: Pose, dir: Vec, up: Vec): Vec {
  const [a, b, c] = [cross(was.dir, dir), cross(was.up, up), cross(cross(was.dir, was.up), cross(dir, up))];
  return [(a[0] + b[0] + c[0]) / 2, (a[1] + b[1] + c[1]) / 2, (a[2] + b[2] + c[2]) / 2];
}

/** The point that it has gone round, or null where that is no planet below it. */
function middleOf(way: Vec, long: number, w: Vec, pos: Vec, dir: Vec, up: Vec): Vec | null {
  const sine = Math.hypot(...w);
  if (!long || sine < TURNS || Math.abs(dot(way, w)) > SLIDES * long * sine) return null;
  const far = 1 / (2 * Math.tan(Math.asin(Math.min(1, sine)) / 2) * sine), to = cross(w, way);
  const near: Vec = [pos[0] - way[0] / 2 + to[0] * far, pos[1] - way[1] / 2 + to[1] * far, pos[2] - way[2] / 2 + to[2] * far], right = cross(dir, up), along = dot(right, w) / sine;
  // The axis is known by now. Where on it the middle is, the right side of the camera says: it is level with the ground.
  const by = Math.abs(along) > ALONG ? dot(right, less(pos, near)) / along / sine : 0;
  const middle: Vec = [near[0] + w[0] * by, near[1] + w[1] * by, near[2] + w[2] * by], out = unit(less(pos, middle)), down = -dot(dir, out);
  return down > STEEP[0] && down < STEEP[1] && dot(up, out) > 0 && Math.abs(dot(right, out)) < LEVEL ? middle : null;
}
