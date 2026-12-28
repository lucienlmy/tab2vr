// Paints the background of an element on a canvas as the browser does: its gradients and pictures, their size, place and repetition.
// A drawing with HTML in it would do all of that by itself, but not every browser lets a page read its pixels afterwards, and then the headset gets nothing.
import { layersOf, lengthOf } from './page-art';
import { plainColors } from './plain-colors';

export interface Fill { image: string; size: string; position: string; repeat: string }
/** `at`: px along the gradient. */
export interface Stop { at: number; color: readonly [number, number, number, number] }
export type Gradient = { stops: Stop[] } & ({ kind: 'linear'; from: [number, number]; to: [number, number]; long: number } | { kind: 'radial'; x: number; y: number; long: number; /** height for a width of 1 */ flat: number } | { kind: 'conic'; x: number; y: number; from: number; long: number });

const MOST = 600; // repetitions of a gradient's colours
const TILES = 4000;
const BETWEEN = 6; // colours between two that let through differently

/** Colours with places in px, `whole`: what 100 % are. As in CSS, those without one share the way between their neighbours. */
function stopsOf(parts: string[], whole: number, unit: RegExp): Stop[] {
  const out: Array<{ at: number | null; color: Stop['color'] }> = [];
  for (const part of parts) {
    const m = /rgba?\(([^)]+)\)/.exec(part);
    if (!m) continue; // only the middle of a blend
    const [r = 0, g = 0, b = 0, a = 1] = m[1]!.split(/[\s,/]+/).filter(Boolean).map((n) => n.endsWith('%') ? parseFloat(n) / 100 : +n), color = [r, g, b, a] as const;
    const at = part.replace(m[0], '').trim().split(/\s+/).filter(Boolean).map((p) => unit.test(p) ? (parseFloat(p) / 360) * whole : lengthOf(p, whole) ?? (parseFloat(p) || 0));
    if (at.length) for (const n of at) out.push({ at: n, color }); else out.push({ at: null, color });
  }
  if (!out.length) return [];
  out[0]!.at ??= 0;
  out.at(-1)!.at ??= whole;
  let most = -Infinity;
  for (const s of out) if (s.at !== null) most = s.at = Math.max(most, s.at);
  out.forEach((s, i) => {
    if (s.at !== null) return;
    const next = out.findIndex((o, k) => k > i && o.at !== null), from = out[i - 1]!.at!;
    s.at = from + (out[next]!.at! - from) / (next - i + 1);
  });
  return out as Stop[];
}

/** From 0 to `end`, however often the colours come again. */
function again(stops: Stop[], end: number): Stop[] {
  const first = stops[0]!.at, long = stops.at(-1)!.at - first;
  if (!(long > 0) || end / long > MOST) return stops;
  const out: Stop[] = [];
  for (let k = Math.floor(-first / long); first + k * long < end; k++) for (const s of stops) out.push({ ...s, at: s.at + k * long });
  return out;
}

const place = (at: string | undefined, w: number, h: number): [number, number] => {
  const [x, y] = (at ?? '50% 50%').trim().split(/\s+/);
  return [lengthOf(x, w) ?? w / 2, lengthOf(y, h) ?? h / 2];
};

/** A CSS gradient in a box of this size. Null: none that is known here. */
export function gradientOf(image: string, w: number, h: number): Gradient | null {
  const m = /^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/s.exec(plainColors(image).trim());
  if (!m) return null;
  const parts = layersOf(m[3]!), how = /rgba?\(/.test(parts[0]!) ? '' : parts.shift()!.replace(/\bin\s+[\w-]+(\s+(shorter|longer|increasing|decreasing)\s+hue)?/, '').trim(), all = (stops: Stop[], end: number) => (m[1] && stops.length ? again(stops, end) : stops);
  if (m[2] === 'linear') {
    const to = /^to\s+(.*)$/.exec(how)?.[1], corner = Math.atan2(h, w), up = !!to?.includes('top'), down = !!to?.includes('bottom'), left = !!to?.includes('left'), right = !!to?.includes('right');
    const turn = !to ? (how ? (parseFloat(how) * Math.PI) / 180 : Math.PI) : up && right ? corner : down && right ? Math.PI - corner : down && left ? Math.PI + corner : up && left ? -corner : up ? 0 : right ? Math.PI / 2 : left ? -Math.PI / 2 : Math.PI;
    const [s, c] = [Math.sin(turn), Math.cos(turn)], long = Math.abs(w * s) + Math.abs(h * c), stops = all(stopsOf(parts, long, /^$/), long);
    return stops.length ? { kind: 'linear', long, stops, from: [w / 2 - (s * long) / 2, h / 2 + (c * long) / 2], to: [w / 2 + (s * long) / 2, h / 2 - (c * long) / 2] } : null;
  }
  const [shape, at] = how.split(/(?:^|\s)at\s/), [x, y] = place(at, w, h);
  if (m[2] === 'conic') {
    const stops = all(stopsOf(parts, 360, /deg$/), 360);
    return stops.length ? { kind: 'conic', x, y, from: ((parseFloat(/from\s+(-?[\d.]+)deg/.exec(shape ?? '')?.[1] ?? '0') - 90) * Math.PI) / 180, long: 360, stops } : null;
  }
  const near = [Math.min(Math.abs(x), Math.abs(w - x)), Math.min(Math.abs(y), Math.abs(h - y))] as const, far = [Math.max(Math.abs(x), Math.abs(w - x)), Math.max(Math.abs(y), Math.abs(h - y))] as const;
  const closest = !!shape?.includes('closest'), sides = !!shape?.includes('side'), of = closest ? near : far, given = (shape ?? '').split(/\s+/).filter((p) => /^[\d.]+(px|%)$/.test(p));
  let rx: number, ry: number;
  if (given.length) { rx = lengthOf(given[0], w)!; ry = given[1] ? lengthOf(given[1], h)! : rx; }
  else if (shape?.includes('circle')) rx = ry = sides ? Math[closest ? 'min' : 'max'](...of) : Math.hypot(...of);
  else [rx, ry] = sides ? of : [of[0] * Math.SQRT2, of[1] * Math.SQRT2];
  const long = Math.max(rx, 0.01), flat = Math.max(ry, 0.01) / long, stops = all(stopsOf(parts, long, /^$/), Math.hypot(far[0], far[1] / flat));
  return stops.length ? { kind: 'radial', x, y, long, flat, stops } : null;
}

const rgba = ([r, g, b, a]: readonly number[]): string => `rgba(${Math.round(r!)}, ${Math.round(g!)}, ${Math.round(b!)}, ${a})`;

function paintGradient(ctx: CanvasRenderingContext2D, g: Gradient, w: number, h: number): void {
  const { stops } = g, from = Math.min(0, stops[0]!.at), to = Math.max(g.long, stops.at(-1)!.at), low = g.kind === 'linear' ? from : 0, whole = to - low || 1;
  const along = (n: number) => { const k = n / g.long, { from: a, to: b } = g as { from: [number, number]; to: [number, number] }; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k] as const; };
  const fill = g.kind === 'linear' ? ctx.createLinearGradient(...along(low), ...along(to)) : g.kind === 'radial' ? ctx.createRadialGradient(0, 0, 0, 0, 0, to) : ctx.createConicGradient(g.from, g.x, g.y);
  const add = (at: number, color: readonly number[]) => { const k = (at - low) / (g.kind === 'conic' ? g.long : whole); if (k >= 0 && k <= 1) fill.addColorStop(k, rgba(color)); };
  stops.forEach((s, i) => {
    const before = stops[i - 1], [r, g_, b, a] = s.color;
    // What lets everything through has no colour of its own in CSS: on a canvas its black would darken the way there.
    if (before && before.color[3] !== a) for (let k = 0; k <= BETWEEN; k++) {
      const t = k / BETWEEN, mixed = before.color[3] * (1 - t) + a * t, part = (c: number, d: number) => (c * before.color[3] * (1 - t) + d * a * t) / (mixed || 1);
      if (mixed) add(before.at + (s.at - before.at) * t, [part(before.color[0], r), part(before.color[1], g_), part(before.color[2], b), mixed]);
      else add(before.at + (s.at - before.at) * t, [...(k ? before.color : s.color).slice(0, 3), 0]);
    } else add(s.at, s.color);
  });
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.fillStyle = fill;
  if (g.kind === 'radial') { ctx.translate(g.x, g.y); ctx.scale(1, g.flat); ctx.fillRect(-g.x, -g.y / g.flat, w, h / g.flat); } else ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** Where one layer of a background lies in its box, px. `own`: the size of a picture; null: it has none. */
export function tileOf(box: { w: number; h: number }, own: { w: number; h: number } | null, size: string, position: string): { x: number; y: number; w: number; h: number } {
  let { w, h } = own ?? box;
  if (size === 'cover' || size === 'contain') {
    const k = own ? Math[size === 'cover' ? 'max' : 'min'](box.w / w, box.h / h) : 1;
    w *= k; h *= k;
  } else {
    const [a, b] = size.trim().split(/\s+/), sw = lengthOf(a, box.w), sh = lengthOf(b, box.h), k = own ? h / w : 0;
    [w, h] = [sw ?? (sh !== null && k ? sh / k : w), sh ?? (sw !== null && k ? sw * k : h)];
  }
  const [px, py] = position.trim().split(/\s+/);
  return { x: lengthOf(px, box.w - w) ?? 0, y: lengthOf(py, box.h - h) ?? 0, w, h };
}

/** `ctx` is where the box begins, a px of the page is 1. `pictures`: those that are loaded, by their address. */
export function paintBackground(ctx: CanvasRenderingContext2D, box: { w: number; h: number }, { image, size, position, repeat }: Fill, pictures: ReadonlyMap<string, HTMLImageElement>): void {
  const of = (list: string, i: number) => { const all = layersOf(list); return all[i % all.length]!; }, layers = layersOf(image);
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i]!, src = addressOf(layer), picture = src === null ? null : pictures.get(src);
    if (src !== null && !picture) continue;
    const own = picture ? { w: picture.naturalWidth || box.w, h: picture.naturalHeight || box.h } : null, t = tileOf(box, own, of(size, i), of(position, i)), gradient = picture ? null : gradientOf(layer, t.w, t.h);
    if (!(t.w > 0 && t.h > 0) || (!picture && !gradient)) continue;
    const ways = of(repeat, i).replace('repeat-x', 'repeat no-repeat').replace('repeat-y', 'no-repeat repeat').split(' '), goes = [ways[0] !== 'no-repeat', (ways[1] ?? ways[0]) !== 'no-repeat'] as const;
    const from = [goes[0] ? -Math.ceil(t.x / t.w) : 0, goes[1] ? -Math.ceil(t.y / t.h) : 0] as const, to = [goes[0] ? Math.ceil((box.w - t.x) / t.w) : 1, goes[1] ? Math.ceil((box.h - t.y) / t.h) : 1] as const;
    if ((to[0] - from[0]) * (to[1] - from[1]) > TILES) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, box.w, box.h);
    ctx.clip();
    for (let y = from[1]; y < to[1]; y++) for (let x = from[0]; x < to[0]; x++) {
      ctx.save();
      ctx.translate(t.x + x * t.w, t.y + y * t.h);
      if (picture) ctx.drawImage(picture, 0, 0, t.w, t.h); else paintGradient(ctx, gradient!, t.w, t.h);
      ctx.restore();
    }
    ctx.restore();
  }
}

/** The address of a picture in a CSS list; null: it is something else. */
export const addressOf = (layer: string): string | null => /^url\("(.*)"\)$/s.exec(layer.trim())?.[1] ?? null;
