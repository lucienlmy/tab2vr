// Some WebGL pages hide the canvas of three.js and show another one: they copy each picture there and finish it, mostly with WebGPU
// (colours, brightness, glow). three.js knows nothing about that, and the headset would get the raw picture, often a dark one.
// So while the page is still on the monitor, both canvases are compared, and in VR each eye's picture gets the same change of colours.
import { forgetState } from './three';
import type { WebGLRenderer, WebGLRenderTarget } from './three';

/** One colour of the raw picture, what it has become on the page (both 0..1, as on the screen), and how much of the picture it takes. */
export interface Swatch { raw: readonly number[]; seen: readonly number[]; count: number }
export interface Finish {
  /** for r, g and b: what comes out at each of `KNOTS` */
  curves: number[][];
  /** then: out[j] = Σ in[i] · mix[i][j] */
  mix: number[][];
  /**
   * What this misses, for each colour apart: a page may turn bright colours another way than the dark ones that fill its picture.
   * r, g, b to add, for `SIDE`³ raw colours, r first; the square roots of the raw ones are at even distances.
   */
  rest?: Float32Array;
  /** The light around bright places: for each of `WIDTHS`, how strong it is in r, g and b. */
  glow?: number[][];
}

const STEPS = 16;
/** Closer to each other where it is dark: there a small difference is easy to see. */
export const KNOTS = Array.from({ length: STEPS + 1 }, (_, i) => (i / STEPS) ** 2);
const RGB = [0, 1, 2] as const;
export const SIDE = 9;
/** How far the light of bright places reaches, in heights of the page's picture. */
export const WIDTHS = [1 / 144, 1 / 65, 1 / 28];
/** How bright a place is for the light around it: the cube leaves the dark ones out. */
const BRIGHT = 3;

const W = 480, H = 270; // pixels to compare, by threes
const EVERY = 1500, AGAIN = 100; // ms
const KEEP = 6; // pictures

/** A straight line between the knots around `x`: which one is the lower, and how far to the next. */
function between(x: number): [number, number] {
  const i = Math.min(STEPS - 1, Math.floor(Math.sqrt(Math.max(0, x)) * STEPS + 1e-9));
  return [i, Math.min(1, (x - KNOTS[i]!) / (KNOTS[i + 1]! - KNOTS[i]!))];
}

/** Solves m · x = y. */
function solve(m: number[][], y: number[]): number[] {
  const n = y.length, a = m.map((row, i) => [...row, y[i]!]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(a[k]![i]!) > Math.abs(a[p]![i]!)) p = k;
    [a[i], a[p]] = [a[p]!, a[i]!];
    for (let k = 0; k < n; k++) {
      const f = k === i ? 0 : a[k]![i]! / a[i]![i]!;
      if (f) for (let j = i; j <= n; j++) a[k]![j]! -= f * a[i]![j]!;
    }
  }
  return a.map((row, i) => row[n]! / row[i]!);
}

const grid = (n: number) => Array.from({ length: n }, () => new Array<number>(n).fill(0));

/** The eight colours of `rest` around a raw one: where they are, and how much each counts. */
function corners(raw: readonly number[]): [number, number][] {
  let list: [number, number][] = [[0, 1]];
  RGB.forEach((c) => {
    const at = Math.sqrt(Math.min(1, Math.max(0, raw[c]!))) * (SIDE - 1), i = Math.min(SIDE - 2, Math.floor(at)), t = at - i, step = SIDE ** c;
    list = list.flatMap(([n, a]) => [[n + i * step, a * (1 - t)], [n + (i + 1) * step, a * t]] as [number, number][]);
  });
  return list;
}

/**
 * What `finish` misses, spread over the colours in between: near the colours that were seen it is theirs, far from all of them it fades away.
 * Least squares, solved step by step (conjugate gradients), all three channels at once.
 */
function findRest(list: readonly Swatch[], finish: Finish): Float32Array {
  const size = SIDE ** 3, mean = list.reduce((s, { count }) => s + count, 0) / list.length, even = 0.01 * mean, none = 0.0005 * mean;
  const spots = list.map(({ raw }) => corners(raw)), where = Int32Array.from(spots.flat(), ([n]) => n * 3), share = Float32Array.from(spots.flat(), ([, a]) => a);
  const times = (x: Float32Array, y: Float32Array): void => {
    for (let i = 0; i < x.length; i++) y[i] = x[i]! * none;
    for (let c = 0, step = 1; c < 3; c++, step *= SIDE) for (let n = 0; n < size; n++) {
      if (Math.floor(n / step) % SIDE === SIDE - 1) continue;
      for (let i = n * 3; i < n * 3 + 3; i++) { const d = (x[i + step * 3]! - x[i]!) * even; y[i]! -= d; y[i + step * 3]! += d; }
    }
    for (let k = 0; k < list.length; k++) for (let i = 0; i < 3; i++) {
      let v = 0;
      for (let q = k * 8; q < k * 8 + 8; q++) v += share[q]! * x[where[q]! + i]!;
      v *= list[k]!.count;
      for (let q = k * 8; q < k * 8 + 8; q++) y[where[q]! + i]! += share[q]! * v;
    }
  };
  const dot = (a: Float32Array, b: Float32Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
  const x = new Float32Array(size * 3), left = new Float32Array(size * 3), y = new Float32Array(size * 3);
  list.forEach(({ raw, seen, count }, k) => {
    const c = applyFinish(finish, raw);
    for (const [n, a] of spots[k]!) for (const i of RGB) left[n * 3 + i]! += count * a * (seen[i]! - c[i]!);
  });
  const way = left.slice();
  let much = dot(left, left);
  const enough = much * 1e-5;
  for (let k = 0; k < 60 && much > enough; k++) {
    times(way, y);
    const far = much / dot(way, y);
    for (let i = 0; i < x.length; i++) { x[i]! += far * way[i]!; left[i]! -= far * y[i]!; }
    const now = dot(left, left), keep = now / much;
    for (let i = 0; i < x.length; i++) way[i] = left[i]! + keep * way[i]!;
    much = now;
  }
  return x;
}

export function applyFinish({ curves, mix, rest }: Finish, raw: readonly number[]): number[] {
  const c = RGB.map((i) => { const [k, t] = between(raw[i]!), v = curves[i]!; return v[k]! * (1 - t) + v[k + 1]! * t; });
  const near = rest && corners(raw);
  return RGB.map((j) => {
    const out = RGB.reduce<number>((s, i) => s + c[i]! * mix[i]![j]!, 0);
    return Math.min(1, Math.max(0, near ? near.reduce((s, [n, a]) => s + a * rest[n * 3 + j]!, Math.min(1, Math.max(0, out))) : out));
  });
}

/** How far the raw colours are from those on the page, on average; with a finish, how far they still are after it. */
export function distance(list: readonly Swatch[], f?: Finish): number {
  let sum = 0, all = 0;
  for (const { raw, seen, count } of list) {
    const c = f ? applyFinish(f, raw) : raw;
    sum += count * RGB.reduce<number>((s, i) => s + Math.abs(c[i]! - seen[i]!), 0) / 3;
    all += count;
  }
  return all ? sum / all : 0;
}

/** The change of colours that turns the raw picture into the page's. Null: there is none to speak of, or it is not only a matter of colours. */
export function findFinish(list: readonly Swatch[]): Finish | null {
  const found = findColours(list);
  return found && { ...found, rest: findRest(list, found) };
}

/** The same from whole pictures, with the light that the page puts around its lamps. */
export function findFinishOf(looks: readonly Look[]): Finish | null {
  const list = looks.flatMap((l) => l.list), plain = findFinish(list);
  if (!plain) return null;
  const lights = looks.map((l) => lightAround(l.bright, l.across, l.down)), spots: Spot[] = [];
  looks.forEach((l, n) => {
    const near = lights[n]!.at(-2)!;
    for (let i = 0; i < l.much.length; i++) if (l.much[i]! > 0.3 && Math.max(near[i * 3]!, near[i * 3 + 1]!, near[i * 3 + 2]!) > 0.004) spots.push({ look: l, light: lights[n]!, i });
  });
  if (spots.length < 60) return plain;
  const some = spots.filter((_, i) => i % Math.ceil(spots.length / 1000) === 0);
  // The light in each group of colours, as much as it counts there.
  const inside = looks.map((l, n) => {
    const sums = l.list.map(() => new Float64Array(WIDTHS.length * 3 + 1));
    for (let i = 0; i < l.much.length; i++) {
      const s = sums[l.group[i]!]!, m = l.much[i]!;
      s[WIDTHS.length * 3]! += m;
      lights[n]!.forEach((light, w) => { for (const c of RGB) s[w * 3 + c]! += m * light[i * 3 + c]!; });
    }
    return sums.map((s) => WIDTHS.map((_, w) => RGB.map((c) => s[w * 3 + c]! / s[WIDTHS.length * 3]!)));
  }).flat();
  let finish = plain, glow = WIDTHS.map(() => [0, 0, 0]);
  const lit = (light: (w: number, c: number) => number, c: number) => Math.min(0.9, glow.reduce((s, g, w) => s + g[c]! * light(w, c), 0));
  const off = (f: Finish): number => some.reduce((s, { look, light, i }) => {
    const out = applyFinish(f, [...look.raw.subarray(i * 3, i * 3 + 3)]);
    return s + RGB.reduce<number>((t, c) => { const g = lit((w) => light[w]![i * 3 + c]!, c); return t + Math.abs(look.seen[i * 3 + c]! - out[c]! - g * (1 - out[c]!)); }, 0);
  }, 0);
  const before = off(plain);
  // The colours near a lamp have its light in them, so both are found in turns.
  for (let turn = 0; turn < 2; turn++) {
    glow = findGlow(some, finish);
    const own = list.map((s, k) => ({ ...s, seen: s.seen.map((v, c) => { const g = lit((w) => inside[k]![w]![c]!, c); return Math.max(0, (v - g) / (1 - g)); }) }));
    const next = findColours(own, true)!;
    finish = { ...next, rest: findRest(own, next) };
  }
  return off(finish) < 0.9 * before ? { ...finish, glow } : plain;
}

interface Spot { look: Look; light: Float32Array[]; i: number }

/** How strong the light of each width must be, never less than nothing. A page is often darker near its edges: that is not a lack of light. */
function findGlow(spots: readonly Spot[], finish: Finish): number[][] {
  const glow = WIDTHS.map(() => [0, 0, 0]), n = WIDTHS.length + 1, rows = spots.map(({ look, light, i }) => {
    const out = applyFinish(finish, [...look.raw.subarray(i * 3, i * 3 + 3)]), x = (i % look.across + 0.5) / look.across - 0.5, y = (Math.floor(i / look.across) + 0.5) / look.down - 0.5;
    return RGB.map((c) => [...light.map((l) => l[i * 3 + c]! * (1 - out[c]!)), (x * x + y * y) * out[c]!, look.seen[i * 3 + c]! - out[c]!]);
  });
  for (const c of RGB) {
    const m = grid(n), y = new Array<number>(n).fill(0);
    for (const row of rows) for (let i = 0; i < n; i++) { y[i]! += row[c]![i]! * row[c]![n]!; for (let j = 0; j < n; j++) m[i]![j]! += row[c]![i]! * row[c]![j]!; }
    let use = Array.from({ length: n }, (_, i) => i);
    while (use.length > 1) {
      const found = solve(use.map((i) => use.map((j) => m[i]![j]! + (i === j ? 1e-6 * spots.length : 0))), use.map((i) => y[i]!)), least = Math.min(...found.slice(0, -1));
      if (least >= 0) { use.slice(0, -1).forEach((w, i) => { glow[w]![c] = Math.min(6, found[i]!); }); break; }
      use = use.filter((_, i) => found[i] !== least || i === use.length - 1);
    }
  }
  return glow;
}

/** The bright places, blurred as wide as each of `WIDTHS`. */
export function lightAround(bright: Float32Array, across: number, down: number): Float32Array[] {
  const half = new Float32Array(bright.length);
  return WIDTHS.map((width) => {
    const wide = width * down, reach = Math.ceil(wide * 2.7), share = Float32Array.from({ length: reach + 1 }, (_, i) => Math.exp(-((i / wide) ** 2) / 2));
    const all = share.reduce((s, v, i) => s + (i ? 2 : 1) * v, 0), out = new Float32Array(bright.length);
    for (let i = 0; i <= reach; i++) share[i]! /= all;
    // Rows, then columns: each is laid out with its ends repeated.
    const blur = (from: Float32Array, to: Float32Array, start: number, step: number, size: number, line: Float32Array): void => {
      for (let i = 0; i < line.length; i++) line[i] = from[start + Math.min(size - 1, Math.max(0, i - reach)) * step]!;
      for (let i = 0; i < size; i++) {
        const at = i + reach;
        let v = line[at]! * share[0]!;
        for (let k = 1; k <= reach; k++) v += share[k]! * (line[at - k]! + line[at + k]!);
        to[start + i * step] = v;
      }
    };
    const row = new Float32Array(across + 2 * reach), column = new Float32Array(down + 2 * reach);
    for (let y = 0; y < down; y++) for (const c of RGB) blur(bright, half, y * across * 3 + c, 3, across, row);
    for (let x = 0; x < across * 3; x++) blur(half, out, x, across * 3, down, column);
    return out;
  });
}

function findColours(list: readonly Swatch[], known = false): Finish | null {
  const before = distance(list);
  if (!known && (list.length < 8 || before < 0.012)) return null;
  // A rare colour counts for less than a common one, but for more than its share: it may be all over the next picture.
  const mean = list.reduce((s, { count }) => s + count, 0) / list.length;
  const curves = RGB.map((c) => {
    const m = grid(STEPS + 1), y = new Array<number>(STEPS + 1).fill(0);
    for (const { raw, seen, count } of list) {
      const [k, t] = between(raw[c]!), at = [[k, 1 - t], [k + 1, t]] as const;
      for (const [i, a] of at) { y[i]! += count * a * seen[c]!; for (const [j, b] of at) m[i]![j]! += count * a * b; }
    }
    // Where the picture has had no such colours, the curve goes on evenly, and white stays white.
    for (let i = 1; i < STEPS; i++) for (const [p, a] of [[i - 1, 1], [i, -2], [i + 1, 1]] as const) for (const [q, b] of [[i - 1, 1], [i, -2], [i + 1, 1]] as const) m[p]![q]! += 2.25 * mean * a * b;
    m[STEPS]![STEPS]! += mean;
    y[STEPS]! += mean;
    let top = 0;
    return solve(m, y).map((v) => (top = Math.max(top, Math.min(1, v))));
  });
  const one = RGB.map((i) => RGB.map((j) => +(i === j))), m = grid(3), y = grid(3), loose = 0.1 * mean;
  for (const { raw, seen, count } of list) {
    const c = applyFinish({ curves, mix: one }, raw);
    for (const i of RGB) for (const j of RGB) { m[i]![j]! += count * c[i]! * c[j]!; y[i]![j]! += count * c[i]! * seen[j]!; }
  }
  for (const i of RGB) { m[i]![i]! += loose; y[i]![i]! += loose; }
  const columns = RGB.map((j) => solve(m, y.map((row) => row[j]!)));
  const finish = { curves, mix: RGB.map((i) => RGB.map((j) => columns[j]![i]!)) };
  const after = distance(list, finish);
  return known || (after < 0.06 && after < before * 0.6) ? finish : null;
}

/**
 * Two pictures of the same size, RGBA bytes, in squares of 3 × 3 pixels: glow and sharpening change single ones most.
 * A square with an edge in it says little: a small lamp together with the dark around it is neither, and nobody would know what the page does with bright colours.
 */
export const swatches = (raw: ArrayLike<number>, seen: ArrayLike<number>, width: number, height: number): Swatch[] => lookAt(raw, seen, width, height).list;

/** The two pictures of one moment, square by square. */
export interface Look {
  list: Swatch[];
  across: number; down: number;
  /** r, g, b of each square, 0..1; `bright` is what the light around it comes from */
  raw: Float32Array; seen: Float32Array; bright: Float32Array;
  /** how much each square says, and which of `list` it belongs to */
  much: Float32Array; group: Uint16Array;
}

export function lookAt(raw: ArrayLike<number>, seen: ArrayLike<number>, width: number, height: number): Look {
  const across = Math.floor(width / 3), down = Math.floor(height / 3), n = across * down, groups = new Map<number, number>();
  const look = { across, down, raw: new Float32Array(n * 3), seen: new Float32Array(n * 3), bright: new Float32Array(n * 3), much: new Float32Array(n), group: new Uint16Array(n) };
  let cell = 0;
  const found = new Map<number, number[]>(), sum = [0, 0, 0, 0, 0, 0], low = [0, 0, 0], high = [0, 0, 0];
  for (let y = 0; y + 3 <= height; y += 3) for (let x = 0; x + 3 <= width; x += 3) {
    sum.fill(0); low.fill(255); high.fill(0);
    for (let v = y; v < y + 3; v++) for (let u = x; u < x + 3; u++) for (let i = 0, at = (v * width + u) * 4; i < 3; i++, at++) {
      const n = raw[at]!;
      sum[i]! += n;
      sum[i + 3]! += seen[at]!;
      look.bright[cell * 3 + i]! += CUBE[n]!;
      if (n < low[i]!) low[i] = n;
      if (n > high[i]!) high[i] = n;
    }
    let key = 0;
    for (const i of RGB) key = key * 12 + Math.min(11, Math.floor(Math.sqrt(sum[i]! / 2295) * 12)); // 9 pixels of 255
    const edge = Math.max(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!), much = 1 / (1 + (edge / 24) ** 2);
    let s = found.get(key);
    if (!s) { groups.set(key, found.size); found.set(key, s = [0, 0, 0, 0, 0, 0, 0]); }
    look.much[cell] = much;
    look.group[cell] = groups.get(key)!;
    for (const i of RGB) { look.raw[cell * 3 + i] = sum[i]! / 2295; look.seen[cell * 3 + i] = sum[i + 3]! / 2295; }
    cell++;
    for (let i = 0; i < 6; i++) s[i]! += much * sum[i]!;
    s[6]! += much;
  }
  const list = [...found.values()].map((s) => {
    const mean = s.map((n) => n / 2295 / s[6]!);
    return { raw: mean.slice(0, 3), seen: mean.slice(3, 6), count: Math.sqrt(s[6]!) };
  });
  return { ...look, list };
}
const CUBE = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** BRIGHT / 9);

type Shown = HTMLElement & { checkVisibility?(o: object): boolean };
const isShown = (el: Shown): boolean => {
  if (!el.isConnected || el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return false;
  const { width, height } = el.getBoundingClientRect();
  return width > 0 && height > 0;
};

/** Compares the canvases of a page while it is not in VR. */
export class PageFinish {
  private readonly pictures: Look[] = [];
  private next = 0;
  private waiting = false;
  private contexts: CanvasRenderingContext2D[] | null = null;

  constructor(private readonly win: Window & typeof globalThis, private readonly canvas: HTMLCanvasElement) {}

  /** The page has drawn to its canvas. Whatever it does with that, it does before it returns to the browser. */
  drew(): void {
    const now = this.win.performance.now();
    if (this.waiting || now < this.next) return;
    this.next = now + EVERY;
    const other = this.other();
    if (!other) return;
    this.waiting = true;
    this.win.queueMicrotask(() => {
      this.waiting = false;
      try { if (!this.compare(other)) this.next = now + AGAIN; } catch { this.next = Infinity; } // the browser does not let us read it
    });
  }

  find(): Finish | null { return findFinishOf(this.pictures); }

  /** The canvas that the page shows instead of the renderer's. */
  private other(): HTMLCanvasElement | null {
    const { canvas, win } = this;
    if (!canvas.width || !canvas.height || (canvas instanceof win.HTMLElement && isShown(canvas))) return null;
    const ratio = canvas.width / canvas.height;
    for (const c of win.document.querySelectorAll('canvas')) {
      if (c === canvas || !c.height || Math.abs(c.width / c.height / ratio - 1) > 0.03 || !isShown(c)) continue;
      const { width, height } = c.getBoundingClientRect();
      if (width * height > (win.innerWidth * win.innerHeight) / 4 && !this.seeThrough.has(c)) return c;
    }
    return null;
  }

  /** Canvases with places where the page behind them shows: signs and numbers over the picture. */
  private readonly seeThrough = new WeakSet<HTMLCanvasElement>();

  private compare(other: HTMLCanvasElement): boolean {
    this.contexts ??= RGB.slice(0, 2).map(() => {
      const c = this.win.document.createElement('canvas');
      c.width = W;
      c.height = H;
      return c.getContext('2d', { willReadFrequently: true })!;
    });
    const [raw, seen] = [this.canvas, other].map((c, i) => {
      const x = this.contexts![i]!;
      x.imageSmoothingEnabled = false; // single pixels of both, from the same places
      x.clearRect(0, 0, W, H);
      x.drawImage(c, 0, 0, W, H);
      return x.getImageData(0, 0, W, H).data;
    }) as [Uint8ClampedArray, Uint8ClampedArray];
    let light = [0, 0], open = 0;
    for (let i = 0; i < seen.length; i += 4) {
      light = [light[0]! + raw[i]! + raw[i + 1]! + raw[i + 2]!, light[1]! + seen[i]! + seen[i + 1]! + seen[i + 2]!];
      if (seen[i + 3]! < 250) open++;
    }
    if (!light[0] || !light[1]) return false; // one of them is not drawn yet, or is gone already
    if (open) { this.seeThrough.add(other); return false; }
    this.pictures.push(lookAt(raw, seen, W, H));
    if (this.pictures.length > KEEP) this.pictures.shift();
    return true;
  }
}

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;
// Dark colours get much brighter, and the steps between them would show: a little noise, less than one step of the raw picture, hides them.
const FRAGMENT = (glow: boolean): string => `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D picture;
uniform vec3 curves[${STEPS + 1}];
uniform mat3 mixing;
uniform sampler3D rest;
${glow ? `uniform sampler2D light;
uniform vec4 place;` : ''}
out vec4 color;
float at(float x, int c) {
  int i = min(${STEPS - 1}, int(sqrt(x) * ${STEPS}.0));
  float a = float(i) / ${STEPS}.0, b = float(i + 1) / ${STEPS}.0;
  return mix(curves[i][c], curves[i + 1][c], clamp((x - a * a) / (b * b - a * a), 0.0, 1.0));
}
void main() {
  vec4 raw = texelFetch(picture, ivec2(gl_FragCoord.xy), 0);
  float noise = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) - 0.5;
  vec3 c = clamp(raw.rgb + noise / 255.0 * step(0.5 / 255.0, raw.rgb), 0.0, 1.0);
  vec3 more = texture(rest, (sqrt(c) * ${SIDE - 1}.0 + 0.5) / ${SIDE}.0).rgb;
  color = vec4(clamp(clamp(mixing * vec3(at(c.r, 0), at(c.g, 1), at(c.b, 2)), 0.0, 1.0) + more, 0.0, 1.0), raw.a);
${glow ? `  vec2 uv = (gl_FragCoord.xy - place.xy) / place.zw;
  vec3 lit = texture(light, uv).rgb;
  color.rgb += lit * (1.0 - color.rgb);
  color.rgb += noise / 255.0 * step(0.002, lit);` : ''}
}`;
/**
 * A quarter of the picture's size: only how bright its places are. No other eye gets in at the edge.
 * Every other pixel, like the black squares of a chessboard: a small lamp has as many of them wherever it is, or its light would flicker as the head turns.
 */
const BRIGHTER = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform ivec4 place;
out vec4 color;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * 4;
  vec3 sum = vec3(0.0);
  for (int y = 0; y < 4; y++) for (int x = y & 1; x < 4; x += 2) {
    vec3 c = clamp(texelFetch(picture, place.xy + min(at + ivec2(x, y), place.zw - 1), 0).rgb, 0.0, 1.0);
    sum += ${Array.from({ length: BRIGHT }, () => 'c').join(' * ')};
  }
  color = vec4(sum / 8.0, 1.0);
}`;
/** All of the light in one picture, as strong as it has to be: the large picture then needs one look at it for each of its pixels. */
const TOGETHER = `#version 300 es
precision highp float;
uniform sampler2D light[${WIDTHS.length}];
uniform vec3 strong[${WIDTHS.length}];
uniform vec2 size;
out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  color = vec4(min(${WIDTHS.map((_, i) => `texture(light[${i}], uv).rgb * strong[${i}]`).join(' + ')}, 0.9), 1.0);
}`;
const LOOKS = 3;
/** Blurs along `way`, one pixel of the source long. Each look between two pixels stands for both: how far it is, and how much it counts. None: it only makes the picture smaller. */
const BLUR = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform vec2 way;
uniform vec2 looks[${LOOKS}];
uniform float middle;
uniform vec2 size;
out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec3 sum = middle * texture(picture, uv).rgb;
  if (middle < 1.0) for (int i = 0; i < ${LOOKS}; i++)
    sum += looks[i].y * (texture(picture, uv + looks[i].x * way).rgb + texture(picture, uv - looks[i].x * way).rgb);
  color = vec4(sum, 1.0);
}`;

/** The looks of a blur `wide` pixels wide, and how much the pixel in the middle counts. */
export function looksOf(wide: number): { looks: number[]; middle: number } {
  const share = (i: number): number => Math.exp(-((i / wide) ** 2) / 2), pairs = Array.from({ length: LOOKS }, (_, i) => [share(2 * i + 1), share(2 * i + 2)] as const);
  const all = 1 + 2 * pairs.reduce((s, [a, b]) => s + a + b, 0);
  return { looks: pairs.flatMap(([a, b], i) => [2 * i + 1 + (a + b ? b / (a + b) : 0), (a + b) / all]), middle: 1 / all };
}

interface Pane { texture: WebGLTexture; frame: WebGLFramebuffer; width: number; height: number }

/** The light around the bright places of one eye's picture, blurred on small copies of it. */
class Light {
  private readonly brighter: WebGLProgram;
  private readonly blur: WebGLProgram;
  private readonly together: WebGLProgram;
  private readonly whole: WebGLUniformLocation | null;
  private readonly at: Record<'way' | 'looks' | 'middle' | 'size', WebGLUniformLocation | null>;
  private readonly place: WebGLUniformLocation | null;
  private panes = new Map<string, Pane>();
  private size = '';

  constructor(private readonly gl: WebGL2RenderingContext, glow: number[][]) {
    this.brighter = build(gl, BRIGHTER);
    this.blur = build(gl, BLUR);
    this.together = build(gl, TOGETHER);
    gl.useProgram(this.together);
    gl.uniform1iv(gl.getUniformLocation(this.together, 'light'), WIDTHS.map((_, i) => i + 2));
    gl.uniform3fv(gl.getUniformLocation(this.together, 'strong'), glow.flat());
    this.whole = gl.getUniformLocation(this.together, 'size');
    this.place = gl.getUniformLocation(this.brighter, 'place');
    this.at = { way: gl.getUniformLocation(this.blur, 'way'), looks: gl.getUniformLocation(this.blur, 'looks'), middle: gl.getUniformLocation(this.blur, 'middle'), size: gl.getUniformLocation(this.blur, 'size') };
  }

  /** `tall`: the height of the page's picture, in pixels of this one. */
  draw(picture: WebGLTexture | null, x: number, y: number, w: number, h: number, tall: number): WebGLTexture {
    const { gl } = this, size = w + 'x' + h;
    if (this.size !== size) { this.dispose(false); this.size = size; }
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(this.brighter);
    gl.uniform4i(this.place, x, y, w, h);
    let from = this.pane('0', w, h, 4), level = 4;
    gl.bindTexture(gl.TEXTURE_2D, picture); // a new pane has taken its place
    this.fill(from);
    gl.useProgram(this.blur);
    let finest = 0;
    const lights = WIDTHS.map((width, i) => {
      while (width * tall / level > 2.5 && from.width > 8 && from.height > 8) from = this.step(from, this.pane('s' + (level *= 2), w, h, level), 0, 0, 0);
      finest ||= level;
      const wide = Math.max(0.3, Math.min(2.5, width * tall / level));
      return this.step(this.step(from, this.pane('h' + i, w, h, level), wide, 1, 0), this.pane('v' + i, w, h, level), wide, 0, 1).texture;
    });
    const all = this.pane('all', w, h, finest); // nothing in it is finer than its narrowest light
    lights.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.bindSampler(2 + i, null);
    });
    gl.useProgram(this.together);
    gl.uniform2f(this.whole, all.width, all.height);
    this.fill(all);
    return all.texture;
  }

  dispose(all = true): void {
    const { gl } = this;
    for (const p of this.panes.values()) { gl.deleteTexture(p.texture); gl.deleteFramebuffer(p.frame); }
    this.panes.clear();
    if (all) { gl.deleteProgram(this.brighter); gl.deleteProgram(this.blur); gl.deleteProgram(this.together); }
  }

  private step(from: Pane, to: Pane, wide: number, x: number, y: number): Pane {
    const { gl, at } = this;
    gl.bindTexture(gl.TEXTURE_2D, from.texture);
    gl.uniform2f(at.way, x / from.width, y / from.height);
    const { looks, middle } = wide ? looksOf(wide) : { looks: null, middle: 1 };
    if (looks) gl.uniform2fv(at.looks, looks);
    gl.uniform1f(at.middle, middle);
    gl.uniform2f(at.size, to.width, to.height);
    this.fill(to);
    return to;
  }

  private fill(to: Pane): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame);
    gl.viewport(0, 0, to.width, to.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private pane(name: string, w: number, h: number, level: number): Pane {
    const { gl } = this, width = Math.ceil(w / level), height = Math.ceil(h / level), key = name + ' ' + level;
    let p = this.panes.get(key);
    if (p) return p;
    this.panes.set(key, p = { texture: gl.createTexture()!, frame: gl.createFramebuffer()!, width, height });
    gl.bindTexture(gl.TEXTURE_2D, p.texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB10_A2, width, height);
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
    for (const f of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, f, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, p.frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.texture, 0);
    return p;
  }
}

function build(gl: WebGL2RenderingContext, fragment: string): WebGLProgram {
  const program = gl.createProgram()!;
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(program, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('page finish: ' + gl.getProgramInfoLog(program));
  return program;
}

/** Changes the colours of a finished picture in its place. */
export class FinishPass {
  private readonly gl: WebGL2RenderingContext;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private rest: WebGLTexture | null = null;
  private frame: WebGLFramebuffer | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private size = '';
  private light: Light | null = null;
  private place: WebGLUniformLocation | null = null;
  /** Why it does not work here. */
  trouble: string | null = null;

  constructor(private readonly renderer: WebGLRenderer, private readonly finish: Finish) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    if (!this.gl.blitFramebuffer || !renderer.resetState) this.trouble = 'WebGL is too old';
  }

  /** `share`: how much of this picture's height the page's own picture is, in angles. */
  draw(target: WebGLRenderTarget, { x, y, z: w, w: h }: { x: number; y: number; z: number; w: number }, share = 1): void {
    if (this.trouble) return;
    const { gl, renderer: r } = this, before = r.getRenderTarget();
    r.setRenderTarget(target);
    const to = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    try {
      const first = !this.program;
      if (first) { while (gl.getError()); this.prepare(); }
      gl.disable(gl.SCISSOR_TEST);
      this.fit(target.width, target.height);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, to);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.frame);
      gl.blitFramebuffer(x, y, x + w, y + h, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      const error = first ? gl.getError() : 0;
      if (error) { this.trouble = 'GL error ' + error; return; }
      for (const what of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.RASTERIZER_DISCARD]) gl.disable(what);
      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      gl.bindVertexArray(this.vao);
      gl.bindSampler(0, null);
      const light = this.light?.draw(this.texture, x, y, w, h, h * share);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to);
      gl.viewport(x, y, w, h);
      gl.useProgram(this.program);
      if (light) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, light);
        gl.uniform4f(this.place, x, y, w, h);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.rest);
      gl.bindSampler(1, null);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_3D, null);
    } finally {
      forgetState(r);
      r.setRenderTarget(before);
    }
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.texture);
    gl.deleteTexture(this.rest);
    gl.deleteFramebuffer(this.frame);
    gl.deleteVertexArray(this.vao);
    this.light?.dispose();
    this.light = null;
    this.program = this.texture = this.rest = this.frame = this.vao = null;
    this.size = '';
  }

  private prepare(): void {
    const { gl, finish: { curves, mix, rest, glow } } = this, program = build(gl, FRAGMENT(!!glow));
    this.program = program;
    this.vao = gl.createVertexArray();
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, 'picture'), 0);
    gl.uniform3fv(gl.getUniformLocation(program, 'curves'), KNOTS.flatMap((_, k) => curves.map((c) => c[k]!)));
    gl.uniformMatrix3fv(gl.getUniformLocation(program, 'mixing'), false, mix.flat());
    gl.uniform1i(gl.getUniformLocation(program, 'rest'), 1);
    if (glow) {
      this.light = new Light(gl, glow);
      this.place = gl.getUniformLocation(program, 'place');
      gl.useProgram(program);
      gl.uniform1i(gl.getUniformLocation(program, 'light'), 2);
    }
    // The page's own ways to read pixels must not reach this picture, and are left as they were.
    const own = [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, gl.UNPACK_ROW_LENGTH, gl.UNPACK_IMAGE_HEIGHT, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_IMAGES]
      .map((what) => [what, gl.getParameter(what) as number | boolean] as const);
    const buffer = gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING) as WebGLBuffer | null, colours = new Float32Array(SIDE ** 3 * 4);
    if (rest) for (let i = 0; i < rest.length; i++) colours[Math.floor(i / 3) * 4 + i % 3] = rest[i]!;
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    for (const [what] of own) gl.pixelStorei(what, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.rest = gl.createTexture());
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, SIDE, SIDE, SIDE);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, SIDE, SIDE, SIDE, gl.RGBA, gl.FLOAT, colours);
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, f, gl.LINEAR);
    for (const f of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, f, gl.CLAMP_TO_EDGE);
    for (const [what, value] of own) gl.pixelStorei(what, value);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffer);
  }

  /** As large as the whole picture of the headset: a smoothed one can only be copied to the same place. */
  private fit(width: number, height: number): void {
    const { gl } = this, size = width + 'x' + height;
    if (this.size === size) return;
    const solid = !gl.getParameter(gl.ALPHA_BITS); // an old three.js asks for a picture without alpha, and a smoothed one is only copied to its own kind
    this.size = size;
    gl.deleteTexture(this.texture);
    gl.deleteFramebuffer(this.frame);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture = gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, solid ? gl.RGB8 : gl.RGBA8, width, height);
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame = gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
  }
}
