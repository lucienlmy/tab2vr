// Gauges that a page fills with a gradient: "gold up to 40 %, then grey" for a tank, a ring around a button that loads. The gradient has a hard edge, and where
// that stands is what the gauge says. One colour for all of it would be the same for a full tank and an empty one.
import { alphaOf } from './page-ui';
import { layersOf } from './page-art';
import { plainColors } from './plain-colors';
import { withAlpha } from './page-drawings';

/** `x`, `y`, `w`, `h`: px, its box, from the corner of the plate. */
export interface Gauge {
  x: number; y: number; w: number; h: number;
  /** linear: where it goes, degrees, 0 is up. ring: where it begins, and its middle, 0–1 of the box */
  turn: number; middle?: [number, number];
  /** 0–1, never back */
  stops: Array<{ at: number; color: string }>;
  /** ring: px, free around the middle */
  hole?: number;
  /** a light spot instead: how far it goes from its middle, 0–1 of the box, across and down */
  spot?: [number, number];
}

/** Colours that go over into each other all over a box, the lowest first. `under`: the colour behind them. */
export interface Fade { under?: string; layers: Gauge[] }

const MOST_STOPS = 16; // more is a pattern
const TURNS: Record<string, number> = { deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 };
const SIDES: Record<string, number> = { top: 0, right: 90, bottom: 180, left: 270 };

/** px of "40%", "12px", "calc(40% - 12px)". Null: something else. */
function lengthIn(text: string, whole: number): number | null {
  const inner = text.replace(/^calc\((.*)\)$/, '$1').trim();
  if (!/^-?[\d.]+(?:px|%)?(?:\s*[+-]\s*[\d.]+(?:px|%))?$/.test(inner)) return null;
  return [...inner.matchAll(/([+-]\s)?\s*(-?[\d.]+)(px|%)?/g)].reduce((sum, [, sign, n, unit]) => sum + (sign?.[0] === '-' ? -1 : 1) * (unit === '%' ? (+n! / 100) * whole : +n!), 0);
}

/** 0–1 of a full turn. */
function turnIn(text: string): number | null {
  const m = /^(-?[\d.]+(?:e-?\d+)?)(deg|turn|rad|grad|%)?$/.exec(text);
  return !m ? null : m[2] === '%' ? +m[1]! / 100 : m[2] ? (+m[1]! * TURNS[m[2]]!) / 360 : +m[1]! ? null : 0;
}

/** The words of a stop: brackets hold together. */
const wordsOf = (part: string): string[] => part.match(/(?:[^\s(]+\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|[^\s]+)/g) ?? [];

function stopsIn(parts: string[], place: (text: string) => number | null): Gauge['stops'] | null {
  const out: Array<{ at: number | null; color: string }> = [];
  for (const part of parts) {
    const words = wordsOf(part), color = words[0];
    if (!color || words.length > 3 || place(color) !== null) return null;
    const at = words.slice(1).map(place);
    if (at.includes(null)) return null;
    if (at.length) for (const n of at) out.push({ at: n, color });
    else out.push({ at: null, color });
  }
  if (out.length < 2 || out.length > MOST_STOPS) return null;
  out[0]!.at ??= 0;
  out.at(-1)!.at ??= 1;
  let last = -Infinity;
  for (const s of out) if (s.at !== null) last = s.at = Math.max(last, s.at);
  for (let i = 1; i < out.length; i++) {
    if (out[i]!.at !== null) continue;
    const n = out.findIndex((s, k) => k > i && s.at !== null), from = out[i - 1]!.at!;
    out[i]!.at = from + (out[n]!.at! - from) / (n - i + 1);
  }
  return out as Gauge['stops'];
}

/** The gradient of these styles in a box of `w` by `h` px, if it has a hard edge between two colours. */
export function gaugeIn(cs: Pick<CSSStyleDeclaration, 'backgroundImage' | 'backgroundSize' | 'maskImage'>, w: number, h: number): Omit<Gauge, 'x' | 'y'> | null {
  const image = cs.backgroundImage;
  if (!image || !/^(?:linear|conic)-gradient\(/.test(image) || !(w > 0 && h > 0)) return null;
  if (!/^(?:auto|cover|100%)(?: (?:auto|100%))?$/.test((cs.backgroundSize || 'auto').split(',')[0]!.trim())) return null;
  const layer = layersOf(image)[0]!, ring = layer.startsWith('conic'), parts = layersOf(layer.slice(layer.indexOf('(') + 1, -1));
  let turn = ring ? 0 : 180, middle: [number, number] = [0.5, 0.5];
  const head = parts[0]!;
  if (ring && /^(?:from|at)\s/.test(head)) {
    const m = /^(?:from (\S+))?\s*(?:at (\S+|calc\(.*?\)) (\S+|calc\(.*?\)))?$/.exec(head), from = m && (m[1] ? turnIn(m[1]) : 0);
    const at = m && [m[2] ? lengthIn(m[2], w) : w / 2, m[3] ? lengthIn(m[3], h) : h / 2];
    if (typeof from !== 'number' || !at || at[0] === null || at[1] === null) return null;
    [turn, middle] = [from * 360, [at[0]! / w, at[1]! / h]];
    parts.shift();
  } else if (!ring && /^(?:to\s|-?[\d.]+(?:deg|turn|rad|grad)$)/.test(head)) {
    const side = /^to (\w+)$/.exec(head)?.[1], to = side ? SIDES[side] : (turnIn(head) ?? NaN) * 360;
    if (to === undefined || Number.isNaN(to)) return null; // to a corner
    turn = to;
    parts.shift();
  }
  const rad = (turn * Math.PI) / 180, long = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
  const stops = stopsIn(parts, ring ? turnIn : (text) => { const n = lengthIn(text, long); return n === null ? null : n / long; });
  if (!stops?.some((s, i) => i > 0 && s.at === stops[i - 1]!.at && s.color !== stops[i - 1]!.color)) return null;
  const hole = ring ? holeIn(cs.maskImage, w, h) : 0;
  return { w, h, turn, ...(ring && { middle }), stops, ...(hole && { hole }) };
}

/** A mask that lets nothing be seen around the middle makes a ring of it: how far that goes, px. */
function holeIn(mask: string | undefined, w: number, h: number): number {
  const inner = /^radial-gradient\((.*)\)$/.exec(mask ?? '')?.[1];
  if (!inner || layersOf(mask!).length > 1) return 0;
  const parts = layersOf(inner), shape = /^(?:rgb|#|transparent|black)/.test(parts[0]!) ? '' : parts.shift()!;
  if (/\bat\b/.test(shape) && !/at (?:center|50% 50%)/.test(shape)) return 0;
  const far = shape.includes('closest-side') ? Math.min(w, h) / 2 : shape.includes('farthest-side') ? Math.max(w, h) / 2 : Math.hypot(w, h) / 2;
  const stops = stopsIn(parts, (text) => lengthIn(text, far));
  if (!stops || alphaOf(stops[0]!.color) > 0.1) return 0;
  const seen = stops.findIndex((s) => alphaOf(s.color) > 0.5);
  // An end without a place is at 1 here, and that is all the way.
  return seen < 1 ? 0 : Math.max(0, parts[seen] && wordsOf(parts[seen]!).length > 1 ? stops[seen]!.at : far);
}

const ALL_OVER = /^(?:auto|cover|100%)(?: (?:auto|100%))?$/;

/** The gradients of these styles in a box of `w` by `h` px, the lowest first. Null: there are none, or something among them that can't be painted like that. */
export function fadesIn(cs: Pick<CSSStyleDeclaration, 'backgroundImage' | 'backgroundSize'> & { backgroundBlendMode?: string }, w: number, h: number): Array<Omit<Gauge, 'x' | 'y'>> | null {
  const image = cs.backgroundImage;
  if (!image || !image.includes('gradient(') || !(w > 0 && h > 0) || /[^,\s]/.test((cs.backgroundBlendMode ?? '').replace(/normal/g, ''))) return null;
  if (!layersOf(cs.backgroundSize || 'auto').every((size) => ALL_OVER.test(size))) return null;
  const out: Array<Omit<Gauge, 'x' | 'y'>> = [];
  for (const layer of layersOf(plainColors(image))) {
    const kind = /^(linear|radial|conic)-gradient\(/.exec(layer)?.[1], one = kind && fadeIn(kind, layersOf(layer.slice(layer.indexOf('(') + 1, -1)), w, h);
    if (!one) return null;
    out.unshift(one);
  }
  return out.some(({ stops }) => stops.some((s) => s.color !== stops[0]!.color)) ? out : null;
}

function fadeIn(kind: string, parts: string[], w: number, h: number): Omit<Gauge, 'x' | 'y'> | null {
  const head = parts[0]!.replace(/\s*\bin [a-z][\w-]*(?: (?:shorter|longer|increasing|decreasing) hue)?/, '').trim();
  if (head !== parts[0]) { if (head) parts[0] = head; else parts.shift(); }
  let turn = kind === 'linear' ? 180 : 0, middle: [number, number] | undefined, spot: [number, number] | undefined;
  if (kind === 'linear') {
    const corner = /^to (?:(top|bottom) (left|right)|(left|right) (top|bottom))$/.exec(head), side = /^to (\w+)$/.exec(head)?.[1];
    if (corner) { // the middle colour goes through the two other corners
      const down = (corner[1] ?? corner[4]) === 'bottom', left = (corner[2] ?? corner[3]) === 'left', lean = (Math.atan2(h, w) * 180) / Math.PI;
      turn = down ? (left ? 180 + lean : 180 - lean) : left ? 360 - lean : lean;
    } else if (side) turn = SIDES[side] ?? NaN;
    else if (/^-?[\d.]+(?:deg|turn|rad|grad)$/.test(head)) turn = (turnIn(head) ?? NaN) * 360;
    if (Number.isNaN(turn)) return null;
    if (corner || side || turnIn(head) !== null) parts.shift();
  } else {
    const shape = /^(?:rgb|#|transparent)/.test(head) ? '' : head, at = /(?:^|\s)at (\S+|calc\(.*?\)) (\S+|calc\(.*?\))$/.exec(shape);
    if (shape) parts.shift();
    const [x, y] = at ? [lengthIn(at[1]!, w), lengthIn(at[2]!, h)] : [w / 2, h / 2], rest = shape.replace(/(?:^|\s)at .*$/, '').trim();
    if (x === null || y === null) return null;
    middle = [x / w, y / h];
    if (kind === 'conic') {
      const from = rest ? turnIn(/^from (\S+)$/.exec(rest)?.[1] ?? '-') : 0;
      if (from === null) return null;
      turn = from * 360;
    } else {
      const far = reachOf(rest, x, y, w, h);
      if (!far || !(far[0] > 0 && far[1] > 0)) return null;
      spot = [far[0] / w, far[1] / h];
    }
  }
  const rad = (turn * Math.PI) / 180, long = spot ? spot[0] * w : Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
  const stops = stopsIn(parts, kind === 'conic' ? turnIn : (text) => { const n = lengthIn(text, long); return n === null ? null : n / long; });
  return stops && { w, h, turn, ...(middle && { middle }), ...(spot && { spot }), stops: thinOut(stops) };
}

/** How far a radial gradient goes from its middle, px across and down. */
function reachOf(shape: string, x: number, y: number, w: number, h: number): [number, number] | null {
  const round = /\bcircle\b/.test(shape), rest = shape.replace(/\b(?:circle|ellipse)\b/, '').trim(), near = rest.startsWith('closest');
  if (rest && !/^(?:closest|farthest)-(?:side|corner)$/.test(rest)) {
    const [a, b, more] = wordsOf(rest), across = a ? lengthIn(a, w) : null, down = b ? lengthIn(b, h) : across;
    return across === null || down === null || more ? null : [across, down];
  }
  const pick = near ? Math.min : Math.max, dx = pick(Math.abs(x), Math.abs(w - x)), dy = pick(Math.abs(y), Math.abs(h - y));
  if (rest.endsWith('side')) return round ? [pick(dx, dy), pick(dx, dy)] : [dx, dy];
  return round ? [Math.hypot(dx, dy), Math.hypot(dx, dy)] : [dx * Math.SQRT2, dy * Math.SQRT2]; // to a corner, as pages have it when they say nothing
}

/** A page's colour fades to nothing as itself, a canvas takes it through black on the way: "nothing" gets the colour of its neighbour. */
function thinOut(stops: Gauge['stops']): Gauge['stops'] {
  return stops.flatMap((s, i) => {
    if (alphaOf(s.color) > 0) return [s];
    const near = [stops[i - 1], stops[i + 1]].filter((o) => o && alphaOf(o.color) > 0).map((o) => ({ at: s.at, color: `rgba(${(/\(([^)]+)/.exec(o!.color)?.[1] ?? '0,0,0').split(/[\s,/]+/).slice(0, 3).join(', ')}, 0)` }));
    return near.length ? near : [s];
  });
}

/** Its colours as they are seen through what is only partly there. */
export const thinned = (g: Omit<Gauge, 'x' | 'y'>, opacity: number): Omit<Gauge, 'x' | 'y'> =>
  opacity >= 0.95 ? g : { ...g, stops: g.stops.map((s) => ({ ...s, color: withAlpha(s.color, opacity) })) };

/** Fills the shape that `ctx` holds. `x`, `y`: the corner of the plate, px of the page; `s`: pixels for each. */
export function paintGauge(ctx: CanvasRenderingContext2D, g: Gauge, x: number, y: number, s: number): void {
  const left = (x + g.x) * s, top = (y + g.y) * s, w = g.w * s, h = g.h * s, rad = (g.turn * Math.PI) / 180;
  let fill: CanvasGradient, [cx, cy] = [left + w / 2, top + h / 2];
  let stops = g.stops;
  if (g.spot) {
    const [rx, ry] = [g.spot[0] * w, g.spot[1] * h], last = Math.max(1, stops.at(-1)!.at);
    fill = ctx.createRadialGradient(0, 0, 0, 0, 0, last);
    for (const { at, color } of stops) fill.addColorStop(Math.max(0, Math.min(1, at / last)), color);
    ctx.save();
    ctx.clip();
    ctx.translate(left + w * g.middle![0], top + h * g.middle![1]);
    ctx.scale(rx, ry);
    ctx.fillStyle = fill;
    ctx.fillRect(-g.middle![0] * w / rx, -g.middle![1] * h / ry, w / rx, h / ry);
    ctx.restore();
    return;
  }
  if (g.middle) {
    [cx, cy] = [left + w * g.middle[0], top + h * g.middle[1]];
    fill = ctx.createConicGradient(rad - Math.PI / 2, cx, cy);
  } else {
    // A canvas takes no stops beyond the ends: the line is made as long as they need.
    const first = Math.min(0, stops[0]!.at), last = Math.max(1, stops.at(-1)!.at), half = (Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad))) / 2;
    const [dx, dy] = [Math.sin(rad) * half, -Math.cos(rad) * half], point = (at: number) => [cx + dx * (2 * at - 1), cy + dy * (2 * at - 1)] as const;
    fill = ctx.createLinearGradient(...point(first), ...point(last));
    stops = stops.map((o) => ({ ...o, at: (o.at - first) / (last - first) }));
  }
  for (const { at, color } of stops) fill.addColorStop(Math.max(0, Math.min(1, at)), color);
  ctx.save();
  if (g.hole) { ctx.clip(); ctx.beginPath(); ctx.rect(left, top, w, h); ctx.arc(cx, cy, g.hole * s, 0, Math.PI * 2); }
  ctx.fillStyle = fill;
  ctx.fill(g.hole ? 'evenodd' : 'nonzero');
  ctx.restore();
}
