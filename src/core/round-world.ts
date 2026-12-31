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
const SAME = 0.3; // of the way to the middle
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
const TURNS = 0.002; // radians in a bit
const STEEP = [Math.asin(0.5), Math.asin(0.97)] as const; // how far below the horizon it looks: less is a hero seen from behind, more is a camera right over what it goes round
const LEANS = 0.05; // sine: its right side is not level with the world
const LEVEL = 0.93; // cosine: its up is that of the world. Over a planet it looks down, and is so only for a moment, on one side of it
const OFF = 0.015; // of its way: so far from upright over the middle
const HILLS = 0.1; // of the way to the middle: so much higher and lower it goes
// Where it could be more than one place, it rather goes round the middle itself, and as high as before: how little that counts.
const ROUND = 0.003, EVEN = 0.03;
const TRIES = 8, EDGE = 0.01;
const BITS = 4, SURER = 8, FEWEST = 2; // bits; so many where its right side says nothing; so few for a guess

/**
 * The page's camera goes over a small planet that it sees from above, in any direction: it stands upright over one point far below that stays, higher
 * over the hills than over the sea, and always looks as far below the horizon. A camera that goes round its hero turns like that as well, but looks at
 * the point that it goes round, and is level with the world.
 */
export class PlanetWatch {
  private seen: Array<Pose & { at: number }> = [];
  /** It looks like one, and is not sure yet. */
  guesses = false;

  forget(): void { this.seen = []; this.guesses = false; }

  /** The middle of the planet once that is known, null before. `least`: how far away it has to be. A camera that hangs on a ship turns over with it
   * round a point as well, but that is close. */
  poll({ pos, dir, up }: Pose, now: number, least = 0): Vec | null {
    const { seen } = this, was = seen.at(-1);
    if (was && now - was.at < BIT_MS) return null;
    if (was && now - was.at < PAUSE_MS) {
      const turn = Math.hypot(...turnOf(was, dir, up)), long = Math.hypot(...less(pos, was.pos));
      // The page draws less often than the headset, or stands. Slower than that it says nothing, neither for a planet nor against it.
      if (long ? turn < TURNS : turn < 1e-6) return null;
      if (!long) seen.length = 0;
    } else seen.length = 0;
    seen.push({ pos, dir, up, at: now });
    if (seen.length > SURER + 1) seen.shift();
    const leans = seen.slice(-BITS - 1).some((p) => Math.abs(cross(p.dir, p.up)[1]) > LEANS), bits = leans ? BITS : SURER;
    // On the deck of a ship that rolls: it looks at the horizon, and turns over a little round a point far below.
    if (seen.every((p) => p.up[1] > LEVEL)) { this.guesses = false; return null; }
    const middle = seen.length > FEWEST ? middleOf(seen, least) ?? (seen.length > bits + 1 ? middleOf(seen.slice(-bits - 1), least) : null) : null;
    this.guesses = !!middle;
    return seen.length > bits ? middle : null;
  }
}

/** How the three sides of the camera have turned: the axis, as long as the sine of the angle. */
function turnOf(was: Pose, dir: Vec, up: Vec): Vec {
  const [a, b, c] = [cross(was.dir, dir), cross(was.up, up), cross(cross(was.dir, was.up), cross(dir, up))];
  return [(a[0] + b[0] + c[0]) / 2, (a[1] + b[1] + c[1]) / 2, (a[2] + b[2] + c[2]) / 2];
}

/** The point that it has stood upright over in all these places, or null where that is no planet below it. How far below the horizon it looks, nobody
 * knows: as far as fits best. */
function middleOf(seen: readonly Pose[], least: number): Vec | null {
  const from = seen[0]!, to = seen.at(-1)!, turn = turnOf(from, to.dir, to.up), sine = Math.hypot(...turn), half = seen.length >> 1, mid = seen[half]!.pos;
  if (sine < TURNS * (seen.length - 1)) return null;
  const long = seen.reduce((sum, { pos }, i) => sum + (i ? Math.hypot(...less(pos, seen[i - 1]!.pos)) : 0), 0), places = seen.map(({ pos }) => less(pos, mid));
  const fit = (down: number) => {
    const s = Math.sin(down), c = Math.cos(down), outs = seen.map(({ dir, up }): Vec => [up[0] * c - dir[0] * s, up[1] * c - dir[1] * s, up[2] * c - dir[2] * s]);
    const middle = meet(places, outs);
    if (!middle) return { cost: Infinity, off: Infinity, low: 0, high: 0, middle: mid };
    let off = 0, sum = 0, squares = 0, low = Infinity, high = -Infinity;
    places.forEach((p, i) => {
      const way = less(p, middle), up = dot(way, outs[i]!), aside = cross(way, outs[i]!);
      off += dot(aside, aside); sum += up; squares += up * up; low = Math.min(low, up); high = Math.max(high, up);
    });
    const n = seen.length, uneven = Math.max(0, squares / n - (sum / n) ** 2);
    return { cost: (off / n + EVEN * uneven) / long ** 2 + ROUND * (dot(outs[half]!, turn) / sine) ** 2, off: Math.sqrt(off / n) / long, low, high, middle };
  };
  const [flat, most] = STEEP;
  let step = (most - flat) / TRIES, down = flat, cost = Infinity;
  for (let i = 0; i <= TRIES; i++) { const c = fit(flat + i * step).cost; if (c < cost) { cost = c; down = flat + i * step; } }
  // Near there it is a bowl: its lowest place, and once more from closer by.
  for (let i = 0; i < 3; i++, step /= 4) {
    const a = fit(down - step).cost, b = fit(down).cost, c = fit(down + step).cost, bend = a - 2 * b + c;
    if (bend > 0) down += Math.max(-step, Math.min(step, (step * (a - c)) / (2 * bend)));
  }
  if (down < flat + EDGE || down > most - EDGE) return null; // it would rather be one of those
  const { off, low, high, middle } = fit(down);
  return off < OFF && low > least && high - low < HILLS * high ? [middle[0] + mid[0], middle[1] + mid[1], middle[2] + mid[2]] : null;
}

/** The point nearest to all lines through these places along these ways, or null: they are side by side. */
function meet(places: readonly Vec[], ways: readonly Vec[]): Vec | null {
  let [xx, xy, xz, yy, yz, zz, x, y, z] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  places.forEach((p, i) => {
    const o = ways[i]!, along = dot(p, o);
    xx += 1 - o[0] * o[0]; xy -= o[0] * o[1]; xz -= o[0] * o[2]; yy += 1 - o[1] * o[1]; yz -= o[1] * o[2]; zz += 1 - o[2] * o[2];
    x += p[0] - o[0] * along; y += p[1] - o[1] * along; z += p[2] - o[2] * along;
  });
  const a = yy * zz - yz * yz, b = xz * yz - xy * zz, c = xy * yz - xz * yy, all = xx * a + xy * b + xz * c;
  if (Math.abs(all) < 1e-9) return null;
  return [(a * x + b * y + c * z) / all, (b * x + (xx * zz - xz * xz) * y + (xy * xz - xx * yz) * z) / all, (c * x + (xy * xz - xx * yz) * y + (xx * yy - xy * xy) * z) / all];
}
