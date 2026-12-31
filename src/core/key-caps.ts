// Pages that draw their HUD on a canvas draw a key as a small box with its name inside, often letter by letter.
// While in VR the name of the controller's button goes there instead.
import { isLikelyKey, type Hints } from './hints';
import { applyEdits } from './page-ui';

type Ctx = CanvasRenderingContext2D;
interface Box { l: number; t: number; r: number; b: number; /** a plain rectangle, no rounded corners */ sharp?: boolean; /** a circle */ round?: boolean; /** a key: how far it reaches to the left of its place */ grew?: number }
interface Letter { fill: boolean; text: string; x: number; y: number; style: Partial<Ctx> }
/** What stands in the way of a wider box moves to the right, as far as the row goes. */
interface Shift extends Box { by: number }
/** A key that grows to the left, and what gives way to it there. */
interface Plan { key: Box; gives: Shift[] }

const STYLE = ['font', 'fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY', 'textAlign', 'textBaseline'] as const;
const METHODS = ['beginPath', 'moveTo', 'lineTo', 'arcTo', 'arc', 'roundRect', 'fillText', 'strokeText', 'measureText', 'clearRect', 'fillRect', 'strokeRect'] as const;
const GAP = /(\s{3,})/;
/** "Shift   Sprint     ·     C   Slow time" */
const BETWEEN = /(\s{2,}[·•|/]\s{2,})/;
const SQUEEZE = 0.72; // of the usual width
const LINES = 200; // of text, kept with the names in them
/** "LEFT STICK ↑" */
const WAY = /^(.*\S) ([↑↓←→])$/;

/** The four ways of one stick, drawn as they lie on a keyboard: one above, and right below it the other three in a row. */
function isCross(ways: ReadonlyMap<string, Box> | undefined): boolean {
  const [up, down, left, right] = ['↑', '↓', '←', '→'].map((w) => ways?.get(w));
  if (!up || !down || !left || !right) return false;
  const h = down.b - down.t, mid = (b: Box) => (b.l + b.r) / 2, level = (b: Box) => Math.abs(b.t - down.t) < h * 0.3;
  return level(left) && level(right) && up.b < down.t + h * 0.3 && down.t - up.b < h && mid(left) < mid(down) && mid(down) < mid(right) && mid(right) - mid(left) < h * 5;
}
/** Dark letters stand on a light key: that is how a page shows one that is held down. */
function isDark(style: unknown): boolean {
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(`${style}`)?.slice(1).map((n) => parseInt(n, 16)) ?? /^rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(`${style}`)?.slice(1).map(Number);
  return !!hex && hex[0]! * 0.3 + hex[1]! * 0.59 + hex[2]! * 0.11 < 90;
}

/** Returns what undoes it. */
export function renameKeyCaps(canvas: HTMLCanvasElement, hintsNow: () => Pick<Hints, 'cap' | 'edits'>, later: (f: () => void) => void = queueMicrotask): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const page = Object.fromEntries(METHODS.map((m) => [m, ctx[m]])) as unknown as Pick<Ctx, (typeof METHODS)[number]>;
  let hints = hintsNow();
  const lines = new Map<string, string>();
  let path: Box | null = null; // the rounded corners of the current path, or the last plain box
  let letters: Letter[] = [];
  let shifts: Shift[] = [];
  // What stands where: in this picture so far, and in the one before it.
  let now: Box[] = [], before: Box[] = [];
  // What gives way is drawn first, so the picture before says where everything will stand.
  let plans: Plan[] = [], next: Plan[] = [];
  // The ways of each stick, by its name, in the same two pictures.
  let ways = new Map<string, Map<string, Box>>(), waysBefore = new Map<string, Map<string, Box>>();

  const add = (x: number, y: number) => {
    path = path ? { l: Math.min(path.l, x), t: Math.min(path.t, y), r: Math.max(path.r, x), b: Math.max(path.b, y) } : { l: x, t: y, r: x, b: y };
  };
  // Everything is compared as the page meant it, before it was moved.
  const moved = (x: number, y: number): number => {
    let by = 0;
    for (const p of plans) by -= p.gives.find((g) => y >= g.t && y <= g.b && x >= g.l && x <= g.r)?.by ?? 0;
    for (const s of shifts) {
      if (y < s.t || y > s.b || x < s.l || x > s.r) continue;
      s.r = Math.max(s.r, x + (s.b - s.t) * 2.5);
      by += s.by;
    }
    return x + by;
  };
  /** The same for a box: only one as low as the row, not a background. */
  const movedBox = (x: number, y: number, w: number, h: number): number =>
    [...shifts, ...plans.flatMap((p) => p.gives)].some((s) => Math.abs(h) < (s.b - s.t) * 1.5) ? moved(x + w / 2, y + h / 2) - w / 2 : x;
  const sizeNow = (): number => parseFloat(/([\d.]+)px/.exec(ctx.font)?.[1] ?? '0');
  const note = (s: string, x: number, y: number) => {
    if (now.length > 300) return;
    const size = sizeNow(), w = s.length * size * 0.6, l = x - (ctx.textAlign === 'center' ? w / 2 : ctx.textAlign === 'right' || ctx.textAlign === 'end' ? w : 0);
    now.push({ l, r: l + w, t: y - size / 2, b: y + size / 2 });
  };
  /** A key at the left end of what stands in the right half of the picture: there is room on its left, and none on its right. */
  const growsLeft = (box: Box, by: number): boolean => {
    const { a, e } = ctx.getTransform(), mid = (box.t + box.b) / 2;
    if (((box.l + box.r) / 2) * a + e < canvas.width / 2 || (box.l - by) * a + e < 0) return false;
    const near = (i: Box) => i.t < mid && i.b > mid;
    return ![...now, ...before].some((i) => near(i) && i.r > box.l - by && i.l < box.l - 1);
  };
  /**
   * On its right stands what is drawn already and cannot move, on its left other keys: then those give way, each as far as it has to.
   * Null: there is room, or none on the left either.
   */
  const pushesLeft = (box: Box, by: number): Plan | null => {
    const { a, e } = ctx.getTransform(), mid = (box.t + box.b) / 2, h = box.b - box.t, gap = h * 0.25;
    if (!before.length || ((box.l + box.r) / 2) * a + e < canvas.width / 2) return null;
    const near = (i: Box) => i.t < mid && i.b > mid, right = (i: Box) => near(i) && i.l >= box.r - 1;
    const drawn = now.filter(right), after = before.filter((i) => right(i) && i.l < box.r + h * 2.5 && !drawn.some((d) => d.l < i.r && d.r > i.l));
    const end = Math.max(box.r, ...after.map((i) => i.r)) + by + gap;
    if (!drawn.some((i) => i.l < end)) return null;
    const gives: Shift[] = [];
    let edge = box.l - by;
    for (const i of before.filter((i) => near(i) && i.r <= box.l + 1).sort((p, q) => q.r - p.r)) {
      const push = i.r - (edge - gap);
      if (push <= 0) break;
      gives.push({ l: i.l, r: i.r, t: Math.min(i.t, box.t), b: Math.max(i.b, box.b), by: push });
      edge = i.l - (i.grew ?? 0) - push;
    }
    return edge * a + e < 0 ? null : { key: box, gives };
  };
  const named = (key: string, does: string): string | null => {
    const name = hints.cap(key);
    return name && (does === does.toUpperCase() ? name.toUpperCase() : name);
  };
  /** "TAB   MAP     SHIFT   RUN": keys and what they do, in columns. */
  const columns = (s: string): string | null => {
    const parts = s.trim().split(GAP);
    if (parts.length < 7 || parts.length % 4 !== 3) return null;
    const names = parts.map((p, i) => (i % 2 ? null : hints.cap(p))); // at the odd places: the gaps
    if (names.some((n, i) => n && i % 4 === 2) || names.filter(Boolean).length < 2) return null;
    return parts.map((p, i) => (names[i] && named(p, parts[i + 2]!)) ?? p).join('');
  };
  /** One key with what it does, or a sentence. */
  const piece = (s: string, i: number, all: string[]): string => {
    if (i % 2) return s; // what stands between them
    const [, before, key, gap, does] = /^(\s*)(\S.*?)(\s{3,})(\S.*)$/.exec(s) ?? [];
    if (does !== undefined) return /\p{L}{3}/u.test(does) && !GAP.test(does) && isLikelyKey(key!, 'yes') ? before! + (named(key!, does) ?? key) + gap + does : s;
    const next = all[i + 2];
    if (next && s.trim().length > 1) { const name = named(s, s); if (name) return s.replace(s.trim(), () => name); } // "LEFT CLICK    ·    Break free"
    return applyEdits(s, hints.edits(s));
  };
  const listed = (s: string): string => {
    if (s.length < 5 || !/\p{L}/u.test(s)) return s;
    const latest = hintsNow();
    if (latest !== hints || lines.size > LINES) { hints = latest; lines.clear(); }
    let line = lines.get(s);
    if (line === undefined) lines.set(s, line = columns(s) ?? s.split(BETWEEN).map(piece).join(''));
    return line;
  };
  const isCap = (x: number, y: number): boolean => {
    const size = sizeNow(), p = path;
    return !!p && !p.round && x >= p.l && x <= p.r && y >= p.t && y <= p.b && p.b - p.t < size * 3;
  };

  /** A key in a circle: the name has to fit in there, a word to a line. */
  const inCircle = (s: string, x: number, y: number): boolean => {
    const p = path, size = sizeNow(), r = p ? (p.r - p.l) / 2 : 0;
    if (!p?.round || r > size * 2 || Math.hypot(x - (p.l + r), y - (p.t + r)) > r * 0.5 || ctx.textAlign !== 'center' || !isLikelyKey(s, 'maybe')) return false;
    const name = hintsNow().cap(s)?.toUpperCase();
    if (!name) return false;
    if (now.length <= 300) now.push({ l: p.l, t: p.t, r: p.r, b: p.b });
    const words = name.split(' '), widest = Math.max(...words.map((w) => page.measureText.call(ctx, w).width));
    const by = Math.min(1, (r * 1.75) / widest, (r * 1.6) / (words.length * size));
    ctx.save();
    ctx.font = ctx.font.replace(/([\d.]+)px/, (_, px: string) => +(+px * by).toFixed(2) + 'px');
    words.forEach((w, i) => page.fillText.call(ctx, w, moved(x, y), y + (i - (words.length - 1) / 2) * size * by));
    ctx.restore();
    return true;
  };

  /** How far the key that was drawn reaches to the left of its place. */
  const flush = (): number => {
    if (!letters.length || !path) return 0;
    const list = letters, box = path, off = moved(box.l, (box.t + box.b) / 2) - box.l;
    letters = [];
    const fills = list.filter((i) => i.fill), last = fills.at(-1);
    const name = fills.map((i) => i.text).join('');
    const label = last && hints.cap(name);
    ctx.save();
    if (!label) {
      for (const i of list) { Object.assign(ctx, i.style); (i.fill ? page.fillText : page.strokeText).call(ctx, i.text, i.x + off, i.y); }
      ctx.restore();
      return 0;
    }
    const [, stick, way] = WAY.exec(label) ?? [];
    if (stick) (ways.get(stick) ?? ways.set(stick, new Map()).get(stick)!).set(way!, box);
    // Four times the name of the stick has no room there and hides what is beside it: how the four stand says it already.
    const crossed = !!stick && isCross(waysBefore.get(stick)), text = crossed ? way! : label.toUpperCase();
    Object.assign(ctx, last.style, { textAlign: 'center' });
    const h = box.b - box.t, w = box.r - box.l, wide = crossed ? w : Math.max(w, page.measureText.call(ctx, text).width + h * 0.6), by = wide - w;
    let left = by > 0 && !!box.sharp && growsLeft(box, by) ? by : 0;
    const plan = by > 0 && box.sharp && !left ? pushesLeft(box, by) : null;
    if (plan) {
      next.push(plan);
      if (plans.some(({ key }) => Math.abs(key.l - box.l) < 1 && Math.abs(key.t - box.t) < 1)) left = by;
    }
    if (by > 0) {
      // Drawn anew, as wide as the name needs.
      page.clearRect.call(ctx, box.l + off - 2, box.t - 2, w + 4, h + 4);
      page.beginPath.call(ctx);
      page.roundRect.call(ctx, box.l + off - left, box.t, wide, h, h * 0.12);
      ctx.fillStyle = isDark(last.style.fillStyle) ? 'rgba(245,245,245,0.85)' : 'rgba(10,10,10,0.5)';
      ctx.fill();
      Object.assign(ctx, { strokeStyle: last.style.fillStyle, lineWidth: Math.max(1, h * 0.05) });
      ctx.stroke();
      ctx.fillStyle = last.style.fillStyle!;
      // Another row may be close: only what is at the height of the box.
      if (!left) shifts.push({ l: box.r, t: box.t - h * 0.05, r: box.r + h * 2.5, b: box.b + h * 0.05, by });
    }
    page.fillText.call(ctx, text, box.l + off - left + wide / 2, last.y);
    ctx.restore();
    return left;
  };

  /** How wide a line with longer names may be: up to what stands beside it. Letters that are squeezed too much nobody can read. */
  const roomFor = (was: string, is: string, x: number, y: number): number => {
    const [w, wide] = [was, is].map((s) => page.measureText.call(ctx, s).width) as [number, number], h = sizeNow() / 2;
    if (wide <= w) return Infinity;
    const align = ctx.textAlign, end = align === 'right' || align === 'end', middle = align === 'center';
    const l = end ? x - w : middle ? x - w / 2 : x, r = l + w, grows = middle ? (wide - w) / 2 : wide - w;
    let free = grows;
    for (const i of [...now, ...before]) {
      if (i.t > y + h || i.b < y - h) continue;
      if ((end || middle) && i.r <= l + 1) free = Math.min(free, l - i.r - h);
      if (!end && i.l >= r - 1) free = Math.min(free, i.l - r - h);
    }
    return free >= grows ? Infinity : Math.max(wide * SQUEEZE, w + Math.max(0, free) * (middle ? 2 : 1));
  };

  const text = (fill: boolean) => function (this: Ctx, given: string, x: number, y: number, max?: number) {
    const s = `${given}`; // pages draw numbers, too: a canvas makes text of anything
    if (fill && inCircle(s, x, y)) return;
    if (path?.sharp) { // its name comes in one piece, and nothing else is held back: many things stand in plain boxes
      const box = path;
      if (fill && isCap(x, y) && isLikelyKey(s, 'maybe') && hints.cap(s)) {
        letters = [{ fill, text: s, x, y, style: Object.fromEntries(STYLE.map((k) => [k, ctx[k]])) }];
        now.push({ ...box, grew: flush() });
        path = null;
        return;
      }
    } else if (isCap(x, y) && (listed(s) === s || hints.cap(s))) { // a sentence that names a key is none itself, and the box may be from another corner of the picture
      if (!letters.length) later(flush);
      letters.push({ fill, text: s, x, y, style: Object.fromEntries(STYLE.map((k) => [k, ctx[k]])) });
      return;
    }
    flush();
    // What was held back may have moved this one, too.
    const said = listed(s), args = [said, moved(x, y), y] as const, most = said === s ? max : Math.min(max ?? Infinity, roomFor(s, said, x, y));
    if (fill) note(s, x, y);
    (fill ? page.fillText : page.strokeText).apply(ctx, most === undefined || most === Infinity ? [...args] : [...args, most]);
  };
  Object.assign(ctx, {
    beginPath() { flush(); path = null; page.beginPath.call(ctx); },
    moveTo(x: number, y: number) { page.moveTo.call(ctx, moved(x, y), y); },
    lineTo(x: number, y: number) { page.lineTo.call(ctx, moved(x, y), y); },
    arcTo(x1: number, y1: number, x2: number, y2: number, r: number) {
      add(x1, y1); add(x2, y2);
      page.arcTo.call(ctx, moved(x1, y1), y1, moved(x2, y2), y2, r);
    },
    arc(x: number, y: number, r: number, from: number, to: number, back?: boolean) {
      if (!path) path = { l: x - r, t: y - r, r: x + r, b: y + r, round: true };
      else if (path.round) path.r = Infinity; // several make another shape
      page.arc.call(ctx, moved(x, y), y, r, from, to, back);
    },
    /** As wide as what will stand there: the page draws a plate behind it. */
    measureText(s: string) { return page.measureText.call(ctx, listed(`${s}`)); },
    roundRect(x: number, y: number, w: number, h: number, r?: number) {
      add(x, y); add(x + w, y + h);
      page.roundRect.call(ctx, moved(x, y), y, w, h, r);
    },
    clearRect(x: number, y: number, w: number, h: number) {
      flush();
      shifts = [];
      if (now.length) { before = now; now = []; plans = next; next = []; }
      if (ways.size) { waysBefore = ways; ways = new Map(); }
      page.clearRect.call(ctx, x, y, w, h);
    },
    fillRect(x: number, y: number, w: number, h: number) { flush(); page.fillRect.call(ctx, movedBox(x, y, w, h), y, w, h); },
    strokeRect(x: number, y: number, w: number, h: number) {
      flush();
      path = { l: Math.min(x, x + w), t: Math.min(y, y + h), r: Math.max(x, x + w), b: Math.max(y, y + h), sharp: true };
      page.strokeRect.call(ctx, movedBox(x, y, w, h), y, w, h);
    },
    fillText: text(true),
    strokeText: text(false),
  });
  return () => { flush(); for (const m of METHODS) delete (ctx as Partial<Ctx>)[m]; };
}
