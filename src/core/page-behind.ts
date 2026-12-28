// Many pages draw on a canvas that can be seen through and leave the sky, or the table under a board, to the page: a colour, a gradient or a
// picture behind that canvas. The browser puts the two together, the headset gets the canvas alone, and all of that was black there. Here the
// same is painted once, in the page's own styles, and hung far away around the player: in front of him it fills just what the page's window
// shows of the world, and what is past its edges goes on from them: a gradient as it is, a picture without anything that can be told apart.
// Mirrored, a table had two lamps and two windows, and long stripes below it.
import { alphaOf, PANEL_TAG } from './page-ui';
import { addressOf, paintBackground, type Fill } from './css-paint';
import { layersOf } from './page-art';

/** One box behind the canvas, px from the canvas's upper left corner. */
export interface Layer { x: number; y: number; w: number; h: number; color: string; alpha: number; filter: string; fill: Fill | null }
/** `soft`: a picture, with room to its left and right as well as above and below. */
export interface Backdrop { canvas: HTMLCanvasElement; key: string; soft: boolean }

const MOST = 12; // boxes
const LOOKED = 60; // elements of a page that are asked about
const PART = 0.02; // of the canvas: less is no background
const SEEN = 0.02; // opacity
const DARK = 4; // of 255: black behind it is what the headset shows anyway
const LARGEST = 2048, SMOOTH = 512; // pixels across: a picture, a gradient
export const SIDE = 0.25; // of a picture's width: room to the left and to the right of it
const CELLS = 16, FEW = 4; // across, of a picture in which nothing can be told apart, and of one with little more than its light
const TILE = 48; // pixels of what lies beside the window, for each window's width
const MELTS = 0.12; // of the window's size: so far past its edge nothing sharp is left

type Placed = Pick<CSSStyleDeclaration, 'position' | 'zIndex' | 'transform' | 'opacity'>;
/** Is `a` painted before `b`, two children of one element? `first`: it comes first in the page. */
export function isUnder(a: Placed, b: Placed, first: boolean): boolean {
  const level = (s: Placed) => parseInt(s.zIndex, 10) || 0, lifted = (s: Placed) => s.position !== 'static' || (!!s.transform && s.transform !== 'none') || +s.opacity < 1;
  if (level(a) !== level(b)) return level(a) < level(b);
  return lifted(a) === lifted(b) ? first : lifted(b);
}

/** What the page shows behind this canvas, from the back to the front. */
export function layersBehind(win: Window, canvas: HTMLCanvasElement): Layer[] {
  const doc = canvas.ownerDocument, root = doc.documentElement, { body } = doc, home = canvas.getBoundingClientRect(), whole = home.width * home.height;
  if (!whole) return [];
  let asked = 0;
  const css = (el: Element) => { asked++; return win.getComputedStyle(el); };
  const boxOf = (el: Element, cs: CSSStyleDeclaration, opacity: number, page = false): Layer | null => {
    const r = page ? { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight } : el.getBoundingClientRect();
    const across = Math.min(r.left + r.width, home.right) - Math.max(r.left, home.left), down = Math.min(r.top + r.height, home.bottom) - Math.max(r.top, home.top);
    if (across <= 0 || down <= 0 || across * down < whole * PART || cs.visibility === 'hidden' || cs.display === 'none') return null;
    const alpha = opacity * +cs.opacity, box = { x: r.left - home.left, y: r.top - home.top, w: r.width, h: r.height, color: cs.backgroundColor, alpha, filter: cs.filter || 'none' };
    if (alpha < SEEN) return null;
    const { currentSrc } = el as Partial<HTMLImageElement>;
    if (el.localName === 'img' && currentSrc) {
      const fit = cs.objectFit;
      return { ...box, fill: { image: `url("${currentSrc}")`, size: fit === 'cover' || fit === 'contain' ? fit : fit === 'none' ? 'auto' : '100% 100%', position: cs.objectPosition, repeat: 'no-repeat' } };
    }
    const letters = cs.backgroundClip === 'text', fills = cs.backgroundImage !== 'none' && !letters;
    if (!fills && (letters || alphaOf(cs.backgroundColor) < SEEN)) return null;
    return { ...box, fill: fills ? { image: cs.backgroundImage, size: cs.backgroundSize, position: cs.backgroundPosition, repeat: cs.backgroundRepeat } : null };
  };
  const out: Layer[] = [], add = (l: Layer | null) => { if (l && out.length < MOST) out.push(l); };
  const inside = (el: Element, opacity: number, deep: number) => {
    if (asked > LOOKED || el.localName === PANEL_TAG || /^(canvas|script|style|link|svg|video|iframe)$/.test(el.localName)) return;
    const cs = css(el);
    if (cs.display === 'none' || opacity * +cs.opacity < SEEN) return;
    add(boxOf(el, cs, opacity));
    if (deep) for (const c of el.children) inside(c, opacity * +cs.opacity, deep - 1);
  };
  // The background of the page itself is all of the window, whichever of the two it is written for.
  const plain = (cs: CSSStyleDeclaration) => cs.backgroundImage === 'none' && alphaOf(cs.backgroundColor) < SEEN;
  const top = css(root), ofPage = !plain(top) ? root : body && !plain(css(body)) ? body : null;
  if (win.parent === win) add({ x: 0, y: 0, w: home.width, h: home.height, color: /^dark/.test(top.colorScheme) ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)', alpha: 1, filter: 'none', fill: null });
  if (ofPage) add(boxOf(ofPage, css(ofPage), 1, true));
  const way: Element[] = [];
  for (let el: Element | null = canvas; el && el !== root; el = el.parentElement) way.unshift(el);
  way.forEach((el, i) => {
    const parent = el.parentElement, cs = css(el);
    if (parent) {
      let first = true;
      for (const c of parent.children) {
        if (c === el) { first = false; continue; }
        if (asked <= LOOKED && isUnder(css(c), cs, first)) inside(c, 1, 2);
      }
    }
    if (el !== ofPage && (i || el !== body)) add(boxOf(el, cs, 1));
  });
  return out;
}

/** Which way the page's window lies and how the rest goes round it: places on a ball of 1 around the eyes, and of the picture of `Backdrop`. `lens`: half of the window's width and height, a meter away. */
export function domeOf([wide, high]: readonly [number, number], soft = false): { points: number[][]; uv: number[]; index: number[] } {
  const side = Math.atan(wide), rest = 2 * Math.PI - 2 * side, columns: Array<[number, number]> = [];
  const [left, right] = soft ? [SIDE / (1 + 2 * SIDE), (1 + SIDE) / (1 + 2 * SIDE)] : [0, 1];
  for (let i = 0; i <= 16; i++) { const t = i / 16; columns.push([Math.atan((2 * t - 1) * wide), left + (right - left) * t]); }
  if (soft) {
    // As much again on each side as the window has. Past that it is one colour, also where the two sides meet.
    const past = Math.min(2 * side, rest / 2 - 0.01), back = side + rest / 2;
    for (let i = 1; i <= 12; i++) columns.push([side + (i / 12) * past, right + (1 - right) * (i / 12)]);
    for (let i = 1; i <= 8; i++) columns.push([side + past + (i / 8) * (back - side - past), 1]);
    for (let i = 0; i < 8; i++) columns.push([back + (i / 8) * (back - side - past), 0]);
    for (let i = 0; i <= 12; i++) columns.push([side + rest - past + (i / 12) * past, left * (i / 12)]);
  } else {
    const copies = Math.max(1, 2 * Math.round((rest / (2 * side) - 1) / 2) + 1), steps = Math.max(2, Math.ceil(40 / copies)); // an odd number of them, or the last does not meet the first
    for (let c = 0; c < copies; c++) for (let i = 1; i <= steps; i++) { const t = i / steps; columns.push([side + ((c + t) / copies) * rest, c % 2 ? t : 1 - t]); }
  }
  const points: number[][] = [], uv: number[] = [], index: number[] = [], rows = 32, edge = rows / 4;
  for (const [yaw, u] of columns) {
    const near = Math.cos(Math.min(side, yaw)), up = Math.atan(high * near), room = Math.PI / 2 - up, reach = soft ? Math.min(2 * up, room * 0.8) : room;
    for (let j = 0; j <= rows; j++) {
      const past = j < edge ? -(1 - j / edge) : j > rows - edge ? (j - rows + edge) / edge : 0;
      // The last row but one ends what goes on from a picture, the last one is straight up or down.
      const part = Math.abs(past), way = !soft ? part : Math.min(1, (part * edge) / (edge - 1)), v = past ? 0.5 + Math.sign(past) * (0.25 + way / 4) : j / rows;
      const pitch = past ? Math.sign(past) * (part === 1 ? Math.PI / 2 : up + way * reach) : Math.atan(((v - 0.25) * 4 - 1) * high * near);
      points.push([Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]);
      uv.push(u, v);
    }
  }
  for (let i = 0; i + 1 < columns.length; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j, b = a + rows + 1; index.push(a, b, a + 1, b, b + 1, a + 1); }
  return { points, uv, index };
}

/**
 * What lies around a picture, in a square of three by three of its sizes: its colours go on from its edges, melt together, and end in one colour for all sides.
 * `cells`: the picture in CELLS x CELLS, RGBA. Right at the edge it lets through what is under it.
 */
export function around(cells: ArrayLike<number>, tile = TILE): Uint8ClampedArray {
  const few = new Float64Array(FEW * FEW * 3), mean = [0, 0, 0], by = CELLS / FEW, out = new Uint8ClampedArray((3 * tile) ** 2 * 4);
  for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) for (let c = 0; c < 3; c++) {
    const n = cells[(y * CELLS + x) * 4 + c]!;
    few[(Math.floor(y / by) * FEW + Math.floor(x / by)) * 3 + c]! += n / by ** 2;
    mean[c]! += n / CELLS ** 2;
  }
  const mirrored = (i: number, n: number) => { const k = ((i % (2 * n)) + 2 * n) % (2 * n); return k < n ? k : 2 * n - 1 - k; };
  const at = (of: ArrayLike<number>, n: number, step: number, x: number, y: number, c: number) => {
    const px = x * n - 0.5, py = y * n - 0.5, [ix, iy] = [Math.floor(px), Math.floor(py)], [fx, fy] = [px - ix, py - iy], one = (i: number, j: number) => of[(mirrored(j, n) * n + mirrored(i, n)) * step + c]!;
    return (one(ix, iy) * (1 - fx) + one(ix + 1, iy) * fx) * (1 - fy) + (one(ix, iy + 1) * (1 - fx) + one(ix + 1, iy + 1) * fx) * fy;
  };
  const smooth = (from: number, to: number, d: number) => { const t = Math.max(0, Math.min(1, (d - from) / (to - from))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < 3 * tile; j++) for (let i = 0; i < 3 * tile; i++) {
    const x = (i + 0.5) / tile - 1, y = (j + 0.5) / tile - 1, d = Math.hypot(Math.max(0, -x, x - 1), Math.max(0, -y, y - 1)), o = (j * 3 * tile + i) * 4;
    if (!d) continue;
    const a = smooth(0, 0.5, d), b = smooth(0.25, 0.95, d);
    for (let c = 0; c < 3; c++) { const near = at(cells, CELLS, 4, x, y, c); out[o + c] = (near + (at(few, FEW, 3, x, y, c) - near) * a) * (1 - b) + mean[c]! * b; }
    out[o + 3] = 255 * smooth(0, MELTS, d);
  }
  return out;
}

/** Paints what is behind the page's canvas: the window in the middle half of the picture, above and below that what goes on from its edges, for a picture to the sides too. */
export class PageBehind {
  /** Null: nothing, or only black. */
  shown: Backdrop | null = null;
  private asked = '';
  private coming = false;
  private readonly pictures = new Map<string, Promise<HTMLImageElement | null>>();

  constructor(private readonly win: Window & typeof globalThis, private readonly say: (what: string) => void = () => {}) {}

  look(canvas: HTMLCanvasElement): void {
    if (this.coming) return;
    const layers = layersBehind(this.win, canvas), { width: w, height: h } = canvas.getBoundingClientRect(), key = JSON.stringify([Math.round(w), Math.round(h), layers]);
    if (key === this.asked) return;
    this.asked = key;
    if (!layers.length) { this.shown = null; return; }
    const wanted = [...new Set(layers.flatMap((l) => l.fill ? layersOf(l.fill.image).map(addressOf).filter((a) => a !== null) : []))];
    this.coming = true;
    Promise.all(wanted.map((src) => this.bring(src))).then((all) => {
      const pictures = new Map(wanted.flatMap((src, i) => all[i] ? [[src, all[i]] as const] : [])), k = Math.min(1, LARGEST / w, LARGEST / 2 / h, pictures.size ? Infinity : SMOOTH / w);
      if (this.asked === key) this.finish(key, [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))], layers, w, h, pictures);
    }).catch((e: unknown) => { this.say(`what is behind the page's canvas can't be painted: ${String(e)}`); }).finally(() => { this.coming = false; });
  }

  forget(): void { this.shown = null; this.asked = ''; }

  /** Null: it is not there, or the page may not read it: it would spoil our canvas. */
  private bring(src: string): Promise<HTMLImageElement | null> {
    let known = this.pictures.get(src);
    if (!known) {
      const image = new this.win.Image();
      image.crossOrigin = 'anonymous';
      image.src = new this.win.URL(src, this.win.document.baseURI).href;
      this.pictures.set(src, (known = image.decode().then(() => image, () => { this.say('a picture behind the page\'s canvas can\'t be read'); return null; })));
    }
    return known;
  }

  private paint(ctx: CanvasRenderingContext2D, layers: Layer[], pictures: ReadonlyMap<string, HTMLImageElement>): void {
    for (const l of layers) {
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.globalAlpha = l.alpha;
      if (l.filter !== 'none' && !l.filter.includes('url(')) ctx.filter = l.filter;
      ctx.fillStyle = l.color;
      ctx.fillRect(0, 0, l.w, l.h);
      if (l.fill) paintBackground(ctx, l, l.fill, pictures);
      ctx.restore();
    }
  }

  private finish(key: string, [w, h]: readonly [number, number], layers: Layer[], wide: number, high: number, pictures: ReadonlyMap<string, HTMLImageElement>): void {
    const canvas = this.win.document.createElement('canvas'), edge = Math.ceil(h / 2), soft = pictures.size > 0, side = soft ? Math.round(w * SIDE) : 0;
    canvas.width = w + 2 * side;
    canvas.height = h + 2 * edge;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.setTransform(w / wide, 0, 0, h / high, side, edge);
    ctx.beginPath();
    ctx.rect(0, 0, wide, high);
    ctx.fill(); // under a frame of another site nobody knows what there is
    ctx.save();
    ctx.clip();
    this.paint(ctx, layers, pictures);
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const mean = (y: number, rows: number) => {
      const { data } = ctx.getImageData(side, y, w, rows), sum = [0, 0, 0];
      let most = 0;
      for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) { sum[c]! += data[i + c]!; most = Math.max(most, data[i + c]!); }
      return { color: sum.map((n) => Math.round(n / (data.length / 4))), most };
    };
    if (mean(edge, h).most < DARK) { this.shown = null; return; }
    if (soft) this.melt(ctx, w, h, side, edge); else for (const up of [true, false]) {
      const from = up ? edge : edge + h - 1, [r, g, b] = mean(from, 1).color, far = up ? 0 : edge + h, fade = ctx.createLinearGradient(0, from, 0, up ? edge * 0.4 : edge + h + edge * 0.6);
      ctx.drawImage(canvas, 0, from, w, 1, 0, far, w, edge);
      fade.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
      fade.addColorStop(1, `rgb(${r}, ${g}, ${b})`);
      ctx.fillStyle = fade;
      ctx.fillRect(0, far, w, edge);
    }
    if (!this.shown) this.say(`the page shows through its canvas: ${layers.length} layers behind it go into the headset`);
    this.shown = { canvas, key, soft };
  }

  /** What lies around a picture. Its room is narrower than what it stands for: a whole width of the window at each side, and a whole height. */
  private melt(ctx: CanvasRenderingContext2D, w: number, h: number, side: number, edge: number): void {
    const { canvas } = ctx, small = (n: number) => { const c = this.win.document.createElement('canvas'); c.width = c.height = n; return c.getContext('2d', { willReadFrequently: true })!; };
    // By halves: at one go only a few pixels of the picture would count.
    let from: HTMLCanvasElement = canvas, area = [side, edge, w, h] as [number, number, number, number], n = CELLS * 32;
    for (; n >= CELLS; n /= 2) { const c = small(n); c.drawImage(from, ...area, 0, 0, n, n); from = c.canvas; area = [0, 0, n, n]; }
    const soft = small(3 * TILE), data = soft.createImageData(3 * TILE, 3 * TILE), xs = [0, side, side + w, 2 * side + w], ys = [0, edge, edge + h, 2 * edge + h];
    data.data.set(around(from.getContext('2d')!.getImageData(0, 0, CELLS, CELLS).data));
    soft.putImageData(data, 0, 0);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
      if (x === 1 && y === 1) continue;
      const wide = xs[x + 1]! - xs[x]!, high = ys[y + 1]! - ys[y]!;
      ctx.save();
      ctx.translate(x === 1 ? xs[x]! : xs[x]! + wide, y === 1 ? ys[y]! : ys[y]! + high);
      ctx.scale(x === 1 ? 1 : -1, y === 1 ? 1 : -1);
      ctx.drawImage(canvas, side, edge, w, h, 0, 0, wide, high);
      ctx.restore();
      ctx.drawImage(soft.canvas, x * TILE, y * TILE, TILE, TILE, xs[x]!, ys[y]!, wide, high);
    }
  }
}
