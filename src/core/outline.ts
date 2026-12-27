/** The outline of an element that is no upright rectangle: slanted with `skew`, or cut out with `clip-path: polygon()`. */

type Point = readonly [number, number];
interface Place { left: number; top: number; width: number; height: number }

/** What the transforms of the page do to directions, a b c d. */
export type Linear = readonly [number, number, number, number];
export const STRAIGHT: Linear = [1, 0, 0, 1];
const LITTLE = 0.02, STEEP = 2;

/** `outer`: of what the element stands in. */
export function linearOf(outer: Linear, transform: string): Linear {
  const m = transform === 'none' ? null : /^matrix\(([^)]+)\)/.exec(transform)?.[1]?.split(',').map(Number) as [number, number, number, number] | undefined;
  if (!m) return outer;
  const [a, b, c, d] = outer;
  return [a * m[0] + c * m[1], b * m[0] + d * m[1], a * m[2] + c * m[3], b * m[2] + d * m[3]];
}

/** How far to the right it leans for each px down; 0 if it stands straight, is turned round or lies on its side. */
export function slantOf([a, b, c, d]: Linear): number {
  if (Math.abs(c) <= LITTLE || Math.abs(b) > LITTLE || a <= 0 || d <= 0) return 0;
  const k = Math.round((c / d) * 1000) / 1000;
  return Math.abs(k) <= STEEP ? k : 0;
}

/** The points of a `polygon()`, px of a box of this size. */
export function polygonOf(clipPath: string, w: number, h: number): Point[] | null {
  const inner = /^polygon\((?:(?:nonzero|evenodd)\s*,\s*)?(.*)\)$/.exec(clipPath)?.[1];
  if (!inner || !w || !h) return null;
  const px = (v: string, whole: number) => [...v.replace(/^calc\(|\)$/g, '').matchAll(/([+-]?)\s*(-?[\d.]+)(px|%)?/g)].reduce((n, [, sign, x, unit]) => n + (sign === '-' ? -1 : 1) * (unit === '%' ? (+x! / 100) * whole : +x!), 0);
  return inner.split(/,\s*/).map((p) => p.match(/calc\([^)]*\)|[^\s]+/g) ?? []).map(([x = '0', y = '0']) => [px(x, w), px(y, h)] as const);
}

/** The part of it that is in the box. */
function within(points: readonly Point[], { left, top, width, height }: Place): Point[] {
  let all = [...points];
  for (const [axis, edge, sign] of [[0, left, 1], [0, left + width, -1], [1, top, 1], [1, top + height, -1]] as const) {
    const depth = (p: Point) => (p[axis] - edge) * sign, next: Point[] = [];
    all.forEach((p, i) => {
      const q = all[(i + 1) % all.length]!, [a, b] = [depth(p), depth(q)];
      if (a >= 0) next.push(p);
      if (a >= 0 !== b >= 0) { const t = a / (a - b); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    });
    all = next;
  }
  return all;
}

/**
 * `size`: of the element before any transform, `place`: the space it takes on the page, `box`: what of that is shown. `points`: px of the element, when it is not all of it.
 * Comes back as fractions of `box`, x y x y…: a box that is moved or stretched later takes them along. Null: it is the box.
 */
export function outlineOf(size: { w: number; h: number }, place: Place, slant: number, points: readonly Point[] | null, box: Place = place): number[] | null {
  const { w, h } = size;
  if ((!slant && !points) || !(w > 0 && h > 0 && box.width > 0 && box.height > 0)) return null;
  const across = place.width - Math.abs(slant) * place.height;
  if (across < 1) return null; // it is not only slanted
  const [cx, cy, kx, ky] = [place.left + place.width / 2, place.top + place.height / 2, across / w, place.height / h];
  const on = (points ?? [[0, 0], [w, 0], [w, h], [0, h]]).map(([x, y]): Point => { const down = (y - h / 2) * ky; return [cx + (x - w / 2) * kx + down * slant, cy + down]; });
  const cut = place !== box && (box.left > place.left + 1 || box.top > place.top + 1 || box.left + box.width < place.left + place.width - 1 || box.top + box.height < place.top + place.height - 1);
  const seen = cut ? within(on, box) : on;
  return seen.length < 3 ? null : seen.flatMap(([x, y]) => [(x - box.left) / box.width, (y - box.top) / box.height].map((v) => Math.round(v * 1e4) / 1e4));
}

/** `r`: how round its corners are. */
export function traceOutline(ctx: Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'arcTo' | 'closePath'>, outline: readonly number[], x: number, y: number, w: number, h: number, r: number): void {
  const n = outline.length / 2, at = (i: number): Point => [x + outline[(i % n) * 2]! * w, y + outline[(i % n) * 2 + 1]! * h];
  const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  ctx.beginPath();
  if (r > 0) {
    ctx.moveTo(...middle(at(n - 1), at(0)));
    for (let i = 0; i < n; i++) {
      const [p, q, z] = [at(i + n - 1), at(i), at(i + 1)], room = Math.min(Math.hypot(p[0] - q[0], p[1] - q[1]), Math.hypot(z[0] - q[0], z[1] - q[1])) / 4;
      ctx.arcTo(...q, ...middle(q, z), Math.min(r, room));
    }
  } else for (let i = 0; i < n; i++) { if (i) ctx.lineTo(...at(i)); else ctx.moveTo(...at(i)); }
  ctx.closePath();
}
