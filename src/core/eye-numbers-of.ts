// What a number of a shader becomes for the other eye. three.js works each of them out from the thing and the camera; but the two eyes stand
// still to each other, so most follow from the number of the first eye alone. Which of a few ways it is, the numbers themselves tell.
type Nums = ArrayLike<number> & { [i: number]: number };

export function times(out: Nums, a: ArrayLike<number>, b: ArrayLike<number>, at = 0): void {
  for (let c = 0; c < 4; c++) {
    const x = b[at + c * 4]!, y = b[at + c * 4 + 1]!, z = b[at + c * 4 + 2]!, w = b[at + c * 4 + 3]!;
    for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r]! * x + a[4 + r]! * y + a[8 + r]! * z + a[12 + r]! * w;
  }
}

export function inverse(m: ArrayLike<number>): number[] {
  const a = Array.from({ length: 4 }, (_, r) => Array.from({ length: 8 }, (_, c) => (c < 4 ? m[c * 4 + r]! : +(c - 4 === r))));
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(a[r]![i]!) > Math.abs(a[p]![i]!)) p = r;
    [a[i], a[p]] = [a[p]!, a[i]!];
    const k = a[i]![i]!;
    for (let c = 0; c < 8; c++) a[i]![c]! /= k;
    for (let r = 0; r < 4; r++) if (r !== i) { const f = a[r]![i]!; if (f) for (let c = 0; c < 8; c++) a[r]![c]! -= f * a[i]![c]!; }
  }
  return Array.from({ length: 16 }, (_, i) => a[i % 4]![4 + (i >> 2)]!);
}

/** From the numbers of one eye to those of the other. */
export class Between {
  /** from what the first eye sees to what the second one does */
  readonly view: number[];
  private readonly back: number[];
  private readonly clip: number[] = new Array(16).fill(0);
  private readonly unclip: number[] = new Array(16).fill(0);
  private readonly unlens: number[];
  private readonly place: readonly number[];

  /** `view…`: from the world to the eye; `lens…`: its projection. */
  constructor(viewA: ArrayLike<number>, private readonly lensA: ArrayLike<number>, readonly viewB: ArrayLike<number>, readonly lensB: ArrayLike<number>) {
    const worldA = inverse(viewA), worldB = inverse(viewB), some: number[] = new Array(16).fill(0);
    times(this.view = new Array(16).fill(0), viewB, worldA);
    times(this.back = new Array(16).fill(0), viewA, worldB);
    this.unlens = inverse(lensB);
    times(some, lensB, this.view); times(this.clip, some, inverse(lensA));
    times(some, lensA, this.back); times(this.unclip, some, this.unlens);
    this.place = [12, 13, 14].map((i) => worldB[i]!);
  }

  /** `way`: one of `waysFor` its length. The number at `v[at…]` of the first eye, written to `out[0…]`. */
  turn(way: number, out: Nums, v: ArrayLike<number>, at: number, size: number): void {
    const { view: d, back: b } = this, x = v[at]!, y = v[at + 1]!, z = v[at + 2]!;
    switch (way) {
      case Way.Same: for (let i = 0; i < size; i++) out[i] = v[at + i]!; return;
      case Way.Lens: for (let i = 0; i < 16; i++) out[i] = this.lensB[i]!; return;
      case Way.Unlens: for (let i = 0; i < 16; i++) out[i] = this.unlens[i]!; return;
      case Way.Seen: times(out, d, v, at); return;
      case Way.Around: for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = r < 3 ? d[r]! * v[at + c * 4]! + d[4 + r]! * v[at + c * 4 + 1]! + d[8 + r]! * v[at + c * 4 + 2]! : v[at + c * 4 + 3]!; return;
      case Way.OnScreen: times(out, this.clip, v, at); return;
      case Way.FromEye: this.right(out, v, at, b); return;
      case Way.FromScreen: this.right(out, v, at, this.unclip); return;
      case Way.Turned3: for (let c = 0; c < 3; c++) { const p = v[at + c * 3]!, q = v[at + c * 3 + 1]!, s = v[at + c * 3 + 2]!; for (let r = 0; r < 3; r++) out[c * 3 + r] = d[r]! * p + d[4 + r]! * q + d[8 + r]! * s; } return;
      case Way.Back3: for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[c * 3 + r] = v[at + r]! * b[c * 4]! + v[at + 3 + r]! * b[c * 4 + 1]! + v[at + 6 + r]! * b[c * 4 + 2]!; return;
      case Way.Place: for (let i = 0; i < 3; i++) out[i] = this.place[i]!; return;
      case Way.Point: for (let r = 0; r < 3; r++) out[r] = d[r]! * x + d[4 + r]! * y + d[8 + r]! * z + d[12 + r]!; return;
      case Way.Direction: for (let r = 0; r < 3; r++) out[r] = d[r]! * x + d[4 + r]! * y + d[8 + r]! * z; return;
      default: { // Way.Plane: a plane goes with the inverse, the other way round
        const w = v[at + 3]!;
        for (let c = 0; c < 4; c++) out[c] = b[c * 4]! * x + b[c * 4 + 1]! * y + b[c * 4 + 2]! * z + b[c * 4 + 3]! * w;
      }
    }
  }

  private right(out: Nums, v: ArrayLike<number>, at: number, m: readonly number[]): void {
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = v[at + r]! * m[c * 4]! + v[at + 4 + r]! * m[c * 4 + 1]! + v[at + 8 + r]! * m[c * 4 + 2]! + v[at + 12 + r]! * m[c * 4 + 3]!;
  }

  /** Which of `ways` (a bit for each) lead from `a` to `b`? */
  fits(ways: number, a: ArrayLike<number>, b: ArrayLike<number>, size: number): number {
    let left = 0, big = 0;
    for (let i = 0; i < a.length; i++) big = Math.max(big, Math.abs(a[i]!), Math.abs(b[i]!));
    const near = big * 4e-6 + 1e-9;
    for (let way = 0; way < COUNT; way++) {
      if (!(ways & (1 << way))) continue;
      let good = true;
      for (let at = 0; good && at < a.length; at += size) {
        this.turn(way, scratch, a, at, size);
        for (let i = 0; i < size; i++) if (!(Math.abs(scratch[i]! - b[at + i]!) <= near)) { good = false; break; }
      }
      if (good && way === Way.Lens) good = close(a, this.lensA);
      if (good) left |= 1 << way;
    }
    return left;
  }
}

/** In this order the first that fits is taken. */
export enum Way { Same, Lens, Unlens, Seen, /** it goes along with the eye, like the sky */ Around, OnScreen, FromEye, FromScreen, Turned3, Back3, Place, Point, Direction, Plane }
const COUNT = 14, scratch: number[] = new Array(16).fill(0);
const bits = (...ways: Way[]): number => ways.reduce((n, w) => n | (1 << w), 0);
const close = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => { for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i % 16]!) > 1e-5 * (1 + Math.abs(b[i % 16]!))) return false; return true; };

/** All ways there are for a number of this many parts. */
export function waysFor(size: number): number {
  if (size === 16) return bits(Way.Same, Way.Lens, Way.Unlens, Way.Seen, Way.Around, Way.OnScreen, Way.FromEye, Way.FromScreen);
  if (size === 9) return bits(Way.Same, Way.Turned3, Way.Back3);
  if (size === 3) return bits(Way.Same, Way.Place, Way.Point, Way.Direction);
  return size === 4 ? bits(Way.Same, Way.Plane) : bits(Way.Same);
}
export const firstWay = (ways: number): Way => 31 - Math.clz32(ways & -ways);
