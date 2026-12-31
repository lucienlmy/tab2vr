// Reads the page's HTML interface (menus, HUD) as a list of texts and boxes, and draws it on a canvas.
// Browsers can't render HTML into a texture, so this is a simplified copy: text, buttons, form controls, selection.

import type { Sight } from './freed-mouse';
import { asksName } from './name-field';
import { PageWalk } from './page-walk';
import { denseSide, fillsOf, gradientColor, hasCut, inLetters, shownPart, solidOf, type Art, type Cut, type PageArt } from './page-art';
import { plainColors } from './plain-colors';
import { paintDrawings, withAlpha, type Drawing } from './page-drawings';
import { fadesIn, gaugeIn, paintGauge, thinned, type Fade, type Gauge } from './gauges';
import { usedOf } from './hud-extent';
import { linearOf, outlineOf, polygonOf, slantOf, STRAIGHT, traceOutline, type Linear } from './outline';
import { movedLabel } from './far-marks';
import { overlap } from './hud-pieces';
import { hasNumber, liveNumber, tidy, type LiveNumber } from './live-numbers';
import { brief, inKeyList, isLikelyKey, keyCapOf, makeRoom, type Aside, type Edit, type Hints } from './hints';
import { findStartAsk } from './start-ask';

export const PANEL_TAG = 'tab2vr-panel';
/** The attribute of what is under the mouse or the ray on our panel. */
export const LIT = 'data-lit';

export interface Rect { x: number; y: number; w: number; h: number }
export interface TextItem extends Rect {
  text: string;
  color: string;
  style: string; weight: string; size: number; family: string; spacing: number;
  opacity: number;
  /** belongs to the tab2vr panel, not to the page */
  own: boolean;
  /** how much wider than on the page: a longer name of a button */
  grown?: number;
  /** a key in a list of controls: it grows to the left, away from what it does */
  listed?: boolean;
  /** the letter of the keyboard that stood there */
  key?: string;
  /** part of a paragraph: how far to the right that goes */
  edge?: number;
  /** one backing for all of its paragraph: a box of the kind `text` */
  backed?: boolean;
  /** its letters lean, see `slantOf`; `x` and `w` are the whole space they take */
  slant?: number;
  /** wider than the page has room for: `x` and `w` are of the part that shows, these are of all of it, and whether it ends with dots */
  whole?: { x: number; w: number; dots: boolean };
  /** what lies over a part of it and lets nothing through */
  without?: Rect[];
}
export interface Box extends Rect {
  /** text: the backing of a paragraph */
  kind: 'text' | 'plate' | 'button' | 'selected' | 'check' | 'range' | 'bar';
  own: boolean;
  color?: string;
  /** plate, button: how round its corners are, px, and the colour of its edge */
  round?: number;
  edge?: string;
  /** plate, button: its corners when it is slanted or cut out, fractions of the box, see `outlineOf` */
  outline?: number[];
  /** the outline is cut out of the box, and the edge with it: there is no line along a cut */
  trimmed?: true;
  /** plate: the shape its colour is cut into, its middle counted from the corner of the box */
  cut?: Cut;
  /** plate, button: what it says with a gradient, over `under`; `color` is what that comes to on the whole */
  gauge?: Gauge & { under?: string };
  /** wide, plate, button: its colours, where they go over into each other; `color` is their average */
  fade?: Fade;
  /** what lies over a part of it and lets nothing through */
  without?: Rect[];
  /** how much of its light comes through what the page has laid over it, see `lightOn` */
  light?: number;
  /** button: a picture of the page is under its dark words, and `color` is at most a tint over that, see `papered` */
  paper?: true;
  /** checkbox: 0 / 1; slider and bar: 0…1 */
  value?: number;
  /** button: a smaller one of another colour over it, so that only a ring of `color` or `gauge` is left; counted from the corner of the box */
  face?: Rect & { round: number; color: string };
  /** plate: it lies over the pictures of a button, under its words, see `readOver` */
  over?: true;
  /** selected: it marks a thing of the game's world, see isMark */
  mark?: true;
}
/** `thick`: how much of what is behind it it takes, 0–1. */
export interface Wide extends Box { thick: number }
export interface Layout { width: number; height: number; items: TextItem[]; boxes: Box[]; dialog: boolean; panels?: Panels;
  /** panels over a large part of the window: a menu needs them, a HUD would only darken the game */
  wide?: Wide[];
  /** whose the texts are */
  from?: ReadonlyMap<TextItem | Box, Element>;
  /** texts with a number in them */
  numbers?: LiveNumber[];
  /** where longer names have moved the texts, and the icons between them have to go along */
  aside?: Aside[] }

/** Elements that are fading in or out are left out: they flickered. */
const TIGHT = 1.25; // times too wide for its button: a name gets a shorter form
const MIN_OPACITY = 0.5;
const SELECTED = '.selected,[aria-selected="true"],[aria-current]:not([aria-current="false"])';
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'option', 'iframe', 'canvas', 'video']);

interface Clip { left: number; top: number; right: number; bottom: number }
/** What an element gets from its ancestors. `absClip` is for its absolutely positioned descendants. */
interface Inherited { opacity: number; clip: Clip | null; absClip: Clip | null; /** with its own */ linear: Linear }

/** `cover`: CSS selector of what hides everything else on the page while it is there. `hints`: names the buttons of the controllers where the page names keys. */
export function readPageUi(win: Window & typeof globalThis, cover?: string, hints?: Hints): Layout {
  const reading = readingPageUi(win, cover, hints);
  for (;;) { const step = reading.next(); if (step.done) return step.value; }
}

// `coloured`: every element with a colour behind it is shown with that: a bar, the panel under a number. A selector: only in the menus it names, what the page lays over its world beside them is not of the menu.
// `shaped`: what is slanted or cut out keeps its shape, and a button what lies over its picture. Only a menu needs that, and during the game each piece of it would take time from the frames.
/** The same in small steps: big pages take longer than there is between two frames of the headset. */
export function* readingPageUi(win: Window & typeof globalThis, cover?: string, hints?: Hints, pinned?: string, bars?: string, plates?: string, coloured: boolean | string = false, without: readonly Element[] = [], art?: PageArt, game?: Element | null, shaped = true): Generator<void, Layout> {
  const doc = win.document;
  const width = win.innerWidth, height = win.innerHeight;
  const out: Layout = { width, height, items: [], boxes: [], dialog: false };
  const menus = typeof coloured === 'string' ? [...doc.querySelectorAll(coloured)].filter((el) => el.checkVisibility()) : null;
  const range = doc.createRange();
  const memo = new Map<Element, Inherited>();
  const root: Inherited = { opacity: 1, clip: null, absClip: null, linear: STRAIGHT };

  const inherited = (el: Element | null): Inherited => {
    if (!el || el === doc.body || el === doc.documentElement) return root;
    let v = memo.get(el);
    if (v) return v;
    const node = el.getRootNode();
    const p = inherited(el.parentElement ?? (node instanceof win.ShadowRoot ? node.host : null));
    const cs = win.getComputedStyle(el);
    let clip = cs.position === 'fixed' ? null : cs.position === 'absolute' ? p.absClip : p.clip;
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
      const r = el.getBoundingClientRect();
      clip = {
        left: Math.max(r.left, clip?.left ?? -Infinity), top: Math.max(r.top, clip?.top ?? -Infinity),
        right: Math.min(r.right, clip?.right ?? Infinity), bottom: Math.min(r.bottom, clip?.bottom ?? Infinity),
      };
    }
    const container = cs.position !== 'static' || cs.transform !== 'none';
    v = { opacity: pinned && el.matches(pinned) ? 0 : p.opacity * (parseFloat(cs.opacity) || 0), clip, absClip: container ? clip : p.absClip, linear: shaped ? linearOf(p.linear, cs.transform) : p.linear };
    memo.set(el, v);
    return v;
  };
  const shown = (r: DOMRect, clip: Clip | null): boolean => {
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < width && r.top < height &&
      (!clip || (x >= clip.left && x <= clip.right && y >= clip.top && y <= clip.bottom));
  };
  const rect = (r: DOMRect): Rect => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });

  /** Texts of the same paragraph, and whether it takes more than one line. */
  const paragraphs = new Map<Element, { items: TextItem[]; wrapped: boolean }>();
  const paragraphOf = (el: Element): { items: TextItem[]; wrapped: boolean } => {
    let block = el;
    while (block.parentElement && block !== doc.body && win.getComputedStyle(block).display === 'inline') block = block.parentElement;
    let p = paragraphs.get(block);
    if (!p) paragraphs.set(block, (p = { items: [], wrapped: false }));
    return p;
  };

  const from = new Map<TextItem | Box, Element>(), panels: Panels = [], wide: Array<[Element, Wide, Box]> = [];
  out.from = from;
  const numbers: LiveNumber[] = out.numbers = [];

  const addText = (r: DOMRect, text: string, cs: CSSStyleDeclaration, opacity: number, own: boolean, zoom: number, slant = 0, clip: Clip | null = null, dots = false) => {
    const left = Math.max(r.left, clip?.left ?? -Infinity), right = Math.min(r.right, clip?.right ?? Infinity);
    const whole = !slant && right - left < r.width - 2 && { x: Math.round(r.left), w: Math.round(r.width), dots: (dots || cs.textOverflow === 'ellipsis') && right < r.right };
    // Gradient text is transparent text that shows its background: it gets the colour of that.
    const fill = cs.getPropertyValue('-webkit-text-fill-color') || cs.color;
    out.items.push({
      ...rect(r), text: cs.textTransform === 'uppercase' ? text.toUpperCase() : text,
      color: alphaOf(fill) < 0.1 ? (inLetters(cs) && fillOf(cs)) || '#fff' : fill,
      style: cs.fontStyle, weight: cs.fontWeight, size: Math.min(parseFloat(cs.fontSize) * zoom, r.height), family: cs.fontFamily,
      spacing: (parseFloat(cs.letterSpacing) || 0) * zoom, opacity: Math.round(opacity * 10) / 10, own, ...(slant && { slant }), ...(whole && { x: Math.round(left), w: Math.round(right - left), whole }),
    });
  };

  const editsOf = (raw: string, el: Element): Edit[] => {
    const caught = !!doc.pointerLockElement, listed = hints!.lists(el), cap = listed ? 'yes' : keyCapOf(el, caught);
    const name = cap !== 'no' && (el.localName === 'kbd' || listed || isLikelyKey(raw, cap)) ? hints!.cap(raw, listed || caught || inKeyList(el)) : null;
    if (name) return [{ start: raw.search(/\S/), end: raw.trimEnd().length, text: name }];
    const button = el.closest('button,a,[role="button"]');
    if (button && !shaped && game && isKeyOn(button, el, raw)) { const pressed = hints!.presses(raw); if (pressed) return [{ start: raw.search(/\S/), end: raw.trimEnd().length, text: pressed }]; }
    return !caught && button ? [] : hints!.edits(raw);
  };
  /** The last text gets another wording: how much wider is it now? */
  const reword = (before: string, after: string, cs: CSSStyleDeclaration, listed = false, on: Element | null = null) => {
    const item = out.items.at(-1)!;
    if (item.whole) { item.x = item.whole.x; item.w = item.whole.w; delete item.whole; } // the room was for the words of the page
    item.text = cs.textTransform === 'uppercase' ? after.toUpperCase() : after;
    const k = widthOf(doc, item.text, cs) / (widthOf(doc, cs.textTransform === 'uppercase' ? before.toUpperCase() : before, cs) || 1);
    const w = Math.round(item.w * k);
    if (w !== item.w) item.grown = w - item.w;
    item.w = w;
    if (before.length === 1) item.key = before;
    if (on && item.grown) { // in the middle of a button it stays there, and inside of it
      const b = on.getBoundingClientRect(), mid = item.x + (item.w - item.grown) / 2;
      if (Math.abs(mid - b.left - b.width / 2) < 3) {
        const room = Math.round(b.width - 6), short = item.w > room * TIGHT ? brief(after) : after; // letters pressed together to a third are none
        if (short !== after) { const said = cs.textTransform === 'uppercase' ? short.toUpperCase() : short; item.w = Math.round((item.w * widthOf(doc, said, cs)) / (widthOf(doc, item.text, cs) || 1)); item.text = said; }
        item.w = Math.min(item.w, room); item.x = Math.round(mid - item.w / 2); delete item.grown;
      }
    }
    if (listed) item.listed = true;
  };

  const readText = (node: Text, own: boolean) => {
    const start = out.items.length;
    readWords(node, own);
    if (!own && node.parentElement) for (const item of out.items.slice(start)) from.set(item, node.parentElement);
  };
  const readWords = (node: Text, own: boolean) => {
    const raw = node.data;
    const el = node.parentElement ?? ((node.getRootNode() as ShadowRoot).host as Element | undefined);
    if (!raw.trim() || !el) return;
    range.selectNodeContents(node);
    if (/^\s/.test(raw)) range.setStart(node, raw.search(/\S/)); // "<b>High</b><i> view</i>": the words begin after the space
    const rects = range.getClientRects();
    if (!rects.length) return;
    const cs = win.getComputedStyle(el);
    const { opacity, clip, linear } = inherited(el), slant = own ? 0 : slantOf(linear);
    if (cs.visibility !== 'visible' || opacity < MIN_OPACITY) return;
    const edits = own || !hints ? [] : editsOf(raw, el), paragraph = paragraphOf(el), before = out.items.length;
    const together = () => { paragraph.items.push(...out.items.slice(before)); };
    // Of a line that ends with dots the browser tells the whole of it, and the part that shows.
    const [line, part] = rects, dots = rects.length === 2 && part!.left === line!.left && part!.top === line!.top && part!.width < line!.width;
    if (rects.length === 1 || dots) {
      if (!shown(dots ? part! : line!, clip)) return;
      const text = tidy(raw);
      addText(line!, text, cs, opacity, own, zoomOf(el), slant, clip, dots);
      if (edits.length) reword(text, tidy(applyEdits(raw, edits)), cs, hints!.lists(el), el.closest('button,a,[role="button"]'));
      else if (!own && hasNumber(raw) && !out.items.at(-1)!.whole) { const n = liveNumber(node, out.items.at(-1)!, raw, cs.textTransform === 'uppercase'); if (n) numbers.push(n); }
      together();
      return;
    }
    // Wrapped text: word by word.
    paragraph.wrapped = true;
    const edge = Math.max(...[...rects].map((r) => r.right));
    for (const m of raw.matchAll(/\S+/g)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const r = range.getBoundingClientRect();
      if (!shown(r, clip)) continue;
      const end = m.index + m[0].length, inside = edits.filter((e) => e.start < end && e.end > m.index);
      // A name of several words is drawn in the place of the first one.
      if (inside.length && inside.every((e) => e.start < m.index)) {
        if (inside[0]!.end >= end) continue;
        addText(r, m[0].slice(inside[0]!.end - m.index), cs, opacity, own, zoomOf(el), slant, clip);
        continue;
      }
      addText(r, m[0], cs, opacity, own, zoomOf(el), slant, clip);
      if (!inside.length) continue;
      reword(m[0], applyEdits(m[0], inside.map((e) => ({ ...e, start: e.start - m.index, end: Math.min(e.end, end) - m.index }))), cs);
      const item = out.items.at(-1)!;
      range.setStart(node, m.index);
      range.setEnd(node, Math.max(end, inside.at(-1)!.end));
      item.grown = item.w - Math.round(range.getClientRects()[0]?.width ?? r.width); // the words it replaces on this line
      item.edge = edge;
    }
    together();
  };

  /** Words that the page hangs on an element with `::before` and `::after`, on the line of its text: often the key that does what the text says. */
  const readTold = (el: HTMLElement) => {
    if (el.firstChild && el.firstChild.nodeType !== 3 && el.lastChild!.nodeType !== 3) return;
    for (const which of ['::before', '::after'] as const) {
      const cs = win.getComputedStyle(el, which), text = toldBy(cs, el);
      if (!text) continue;
      const first = which === '::before', beside = first ? el.firstChild : el.lastChild;
      if (beside && (beside.nodeType !== 3 || !(beside as Text).data.trim())) continue;
      const of = win.getComputedStyle(el), { opacity, clip } = inherited(el), seen = opacity * +cs.opacity;
      if (/flex|grid/.test(of.display) && /column/.test(of.flexDirection)) continue;
      const zoom = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : zoomOf(el), px = (v: string) => (parseFloat(v) || 0) * zoom;
      const edge = [px(cs.paddingLeft) + px(cs.borderLeftWidth), px(cs.paddingRight) + px(cs.borderRightWidth)] as const, tall = px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth);
      const own = cs.boxSizing === 'border-box' ? edge[0] + edge[1] : 0, wide = cs.width === 'auto' ? widthOf(doc, text, cs) * zoom : px(cs.width) - own, high = (cs.height === 'auto' ? px(cs.lineHeight) || px(cs.fontSize) * 1.2 : px(cs.height) - (own && tall));
      let at: DOMRect | undefined = el.getBoundingClientRect(), x = at.left + px(of.borderLeftWidth) + px(of.paddingLeft) + px(cs.marginLeft);
      if (beside) {
        range.selectNodeContents(beside);
        const lines = range.getClientRects(), gap = /flex|grid/.test(of.display) ? px(of.columnGap) : 0;
        at = first ? lines[0] : lines[lines.length - 1];
        if (!at) continue;
        x = first ? at.left - gap - px(cs.marginRight) - edge[0] - edge[1] - wide : at.right + gap + px(cs.marginLeft);
      }
      const y = at.top + at.height / 2 - (high + tall) / 2, box = new win.DOMRect(x, y, edge[0] + wide + edge[1], high + tall);
      if (cs.visibility !== 'visible' || seen < MIN_OPACITY || !shown(box, clip)) continue;
      const fill = colorOf(cs) ?? undefined, line = edge[0] && px(cs.borderTopWidth) && cs.borderTopStyle !== 'none' && alphaOf(cs.borderTopColor) > 0.1 ? cs.borderTopColor : undefined;
      const caught = !!doc.pointerLockElement, name = hints && isLikelyKey(text, 'yes') && (caught || !el.closest('button,a,[role="button"]')) ? hints.cap(text, caught) : null;
      if (fill || line) out.boxes.push({ ...rect(box), kind: 'plate', own: false, round: Math.round(Math.min(box.height / 2, px(cs.borderTopLeftRadius))), ...(fill && { color: fill }), ...(line && { edge: line }) });
      addText(new win.DOMRect(x + edge[0], y + tall / 2, wide, high), text, cs, seen, false, zoom);
      if (name) reword(text, name, cs);
    }
  };

  /** An empty element with `::before` and `::after`: a crosshair, the knob of a switch. */
  const readHung = (el: HTMLElement) => {
    const r = el.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    if (r.width * r.height > width * height * 0.35) return;
    const hung = hungOn(el, win);
    if (!hung.length) return;
    const { opacity, clip } = inherited(el), [kx, ky] = [w ? r.width / w : 1, h ? r.height / h : 1];
    if (win.getComputedStyle(el).visibility !== 'visible') return;
    for (const { x, y, w: bw, h: bh, fill, line, round, a, turn: [ta, tb, tc, td, te, tf] } of hung) {
      const seen = opacity * a, at = { x: r.x + (ta! * x + te!) * kx, y: r.y + (td! * y + tf!) * ky, width: bw * ta! * kx, height: bh * td! * ky };
      if (Math.abs(tb!) > 0.01 || Math.abs(tc!) > 0.01 || at.width <= 0 || at.height <= 0 || at.width * at.height > width * height * 0.35 || seen < MIN_OPACITY || !shown(new win.DOMRect(at.x, at.y, at.width, at.height), clip)) continue;
      const thin = (c: string) => (seen < 0.95 ? withAlpha(c, Math.round(seen * 10) / 10) : c);
      out.boxes.push({ x: Math.round(at.x), y: Math.round(at.y), w: Math.max(1, Math.round(at.width)), h: Math.max(1, Math.round(at.height)), kind: 'plate', own: false, round: Math.round(round * kx), ...(fill && { color: thin(fill) }), ...(line && { edge: thin(line) }) });
    }
  };

  /** A page may lay a gradient over the whole window, dense at the side where its menu stands. That side is the pane the menu is read on; the rest is only a shadow. */
  const paneOf = (cs: CSSStyleDeclaration, b: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, opacity: number): { box: Box; dark: number } | null => {
    if (!cs.backgroundImage.includes('linear-gradient(') || cs.visibility !== 'visible' || alphaOf(cs.backgroundColor) > 0.1 || opacity < MIN_OPACITY) return null;
    const side = denseSide(cs.backgroundImage, b.width, b.height);
    if (!side) return null;
    const x = Math.max(0, b.left + side.x), y = Math.max(0, b.top + side.y), r = Math.min(width, b.left + side.x + side.w), d = Math.min(height, b.top + side.y + side.h);
    let on = 0;
    for (const e of doc.querySelectorAll('button,a[href],[role=button],input,select')) {
      const q = e.getBoundingClientRect(), cx = q.x + q.width / 2, cy = q.y + q.height / 2;
      if (q.width && cx > x && cx < r && cy > y && cy < d && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && ++on >= CHOICES) break;
    }
    if (on < CHOICES) return null;
    return { dark: alphaOf(side.color) * opacity, box: { x: Math.round(x), y: Math.round(y), w: Math.round(r - x), h: Math.round(d - y), kind: 'plate', own: false, color: opacity < 0.95 ? withAlpha(side.color, Math.round(opacity * 10) / 10) : side.color } };
  };
  const underMenu = (el: HTMLElement, cs: CSSStyleDeclaration): boolean => {
    if (!cs.backgroundImage.includes('linear-gradient(') || el.offsetWidth * el.offsetHeight <= width * height * 0.35) return false;
    const pane = paneOf(cs, el.getBoundingClientRect(), inherited(el).opacity);
    if (!pane) return false;
    out.boxes.push(pane.box);
    if (pane.dark >= FAINT) panels.push({ el, ...pane });
    return true;
  };

  /** What the browser lays under a modal dialog, over the rest of the page: many menus have their dark there and none of their own. */
  const readBackdrop = (dialog: HTMLElement) => {
    const cs = win.getComputedStyle(dialog, '::backdrop'), opacity = +cs.opacity, smears = blurOf(cs) >= UNREADABLE;
    if (cs.display === 'none' || cs.visibility !== 'visible' || !(opacity >= MIN_OPACITY)) return;
    const pane = smears ? null : paneOf(cs, { left: 0, top: 0, width, height }, opacity);
    if (pane) { out.boxes.push(pane.box); return; }
    if (!game || !isWhole(cs, smears)) return;
    const box: Box = { x: 0, y: 0, w: width, h: height, kind: 'plate', own: false, round: 0 }, color = colorOf(cs);
    if (smears) wide.push([dialog, { ...box, color: withAlpha(GLASS, FROST * opacity), thick: FROST * opacity }, box]);
    if (color) wide.push([dialog, { ...box, color: withAlpha(color, opacity), thick: alphaOf(color) * opacity }, box]);
  };

  /** Its shape when that is not its box; `box`: the part of it that shows. A colour that lies under it in a `::before` brings its own. */
  const shapeOf = (el: HTMLElement, cs: CSSStyleDeclaration, r: DOMRect, linear: Linear, back: Hung | null, box?: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>): Pick<Box, 'outline' | 'trimmed'> | null => {
    if (!shaped) return null;
    const size = { w: el.offsetWidth, h: el.offsetHeight }, cut = cs.clipPath && cs.clipPath !== 'none' ? polygonOf(cs.clipPath, size.w, size.h) : null;
    const outline = outlineOf(size, r, slantOf(linear), cut ?? (back && cornersOf(back)), box);
    return outline && { outline, ...(cut && !slantOf(linear) && { trimmed: true as const }) };
  };

  /** What it has of its own: a colour, an edge. Over most of the window it would only darken the game, but it hides what is under it all the same, and a menu is read on it. */
  const readPlate = (el: HTMLElement) => {
    const cs = win.getComputedStyle(el), filling = fillingOf(el, cs, win), plain = filling ?? colorOf(cs), back = !plain && cs.position !== 'static' && el.firstChild && el.offsetWidth * el.offsetHeight <= width * height * 0.35 ? backOf(el, win) : null, color = plain ?? (back && backColor(back));
    const edge = filling ? colorOf(cs) ?? undefined : parseFloat(cs.borderTopWidth) && parseFloat(cs.borderBottomWidth) && cs.borderTopStyle !== 'none' && alphaOf(cs.borderTopColor) > 0.1 ? cs.borderTopColor : undefined;
    const smears = blurOf(cs) >= UNREADABLE || (el.offsetWidth * el.offsetHeight > width * height * 0.35 && isFrosted(el, win));
    if (!edge && !smears && !filling && underMenu(el, cs)) return;
    if ((!color && !edge && !smears) || cs.visibility !== 'visible' || cs.display === 'contents' || (!edge && !smears && isShade(el, cs) && !(el.offsetWidth * el.offsetHeight <= width * height * 0.35 && gaugeIn(cs, el.offsetWidth, el.offsetHeight)))) return;
    const b = el.getBoundingClientRect(), { opacity, clip, linear } = inherited(el);
    if (opacity < MIN_OPACITY || cutOf(cs.clipPath, b.width, b.height) < MOST) return;
    const [l, t, r, d] = [Math.max(b.left, clip?.left ?? 0), Math.max(b.top, clip?.top ?? 0), Math.min(b.right, clip?.right ?? width), Math.min(b.bottom, clip?.bottom ?? height)];
    if (r - l < 1 || d - t < 1) return;
    const cut = art?.cutOf(el, cs);
    if (cut === null) return; // a shape that isn't known yet: the whole box would be a block of colour in front of the game
    if (cut) {
      if (color && b.width * b.height <= width * height * 0.35) out.boxes.push({ x: l, y: t, w: r - l, h: d - t, kind: 'plate', own: false, color: opacity < 0.95 ? withAlpha(color, Math.round(opacity * 10) / 10) : color, cut: { ...cut, x: (b.left + b.right) / 2 - l, y: (b.top + b.bottom) / 2 - t } });
      return;
    }
    const dark = smears && opacity >= 0.95 ? 1 : color ? alphaOf(color) * opacity : 0;
    const hides = dark >= FAINT && (r - l) * (d - t) > width * height * PANEL && (dark >= 0.85 && b.width * b.height <= width * height * 0.35 || isWhole(cs, smears));
    if (b.width * b.height > width * height * 0.35 || (!color && !edge)) {
      const box: Box = { x: Math.round(l), y: Math.round(t), w: Math.round(r - l), h: Math.round(d - t), kind: 'plate', own: false, round: roundOf(cs, el, b) };
      if (hides) panels.push({ el, box, dark });
      // Behind the game's canvas it can only be seen where the game leaves that free.
      if (!game || el.contains(game) || !isWhole(cs, smears) || !isAbove(win, el, game)) return;
      const lay = (more: Partial<Box>, thick: number) => wide.push([el, { ...box, ...more, thick: thick * opacity }, box]);
      if (smears) lay({ color: withAlpha(GLASS, FROST * opacity) }, FROST);
      if (color || edge) lay({ ...(color && { color: withAlpha(color, opacity) }), ...(edge && { edge: withAlpha(edge, opacity) }), ...(color && !filling && fadeOf(cs, b, Math.round(l), Math.round(t), opacity)) }, color ? alphaOf(color) : 0);
      return;
    }
    const seen = (c: string) => (opacity < 0.95 ? withAlpha(c, Math.round(opacity * 10) / 10) : c);
    out.boxes.push({ x: Math.round(l), y: Math.round(t), w: Math.max(1, Math.round(r - l)), h: Math.max(1, Math.round(d - t)), kind: 'plate', own: false, round: roundOf(cs, el, b), ...(color && { color: seen(color) }), ...(edge && { edge: seen(edge) }), ...shapeOf(el, cs, b, linear, back, { left: l, top: t, width: r - l, height: d - t }), ...(!filling && (gaugeOf(cs, b, l, t, opacity) ?? fadeOf(cs, b, l, t, opacity))) });
    if (hides) panels.push({ el, box: out.boxes.at(-1)!, dark });
  };

  /** `x`, `y`: the corner of its plate, px of the page. */
  const gaugeOf = (cs: CSSStyleDeclaration, r: DOMRect, x: number, y: number, opacity: number): Pick<Box, 'gauge'> | null => {
    const found = inLetters(cs) ? null : gaugeIn(cs, r.width, r.height), under = found && alphaOf(cs.backgroundColor) > 0.1 ? withAlpha(cs.backgroundColor, opacity) : undefined;
    return found && { gauge: { ...thinned(found, opacity), x: Math.round(r.left - x), y: Math.round(r.top - y), ...(under && { under }) } };
  };

  const fadeOf = (cs: CSSStyleDeclaration, r: DOMRect, x: number, y: number, opacity: number): Pick<Box, 'fade'> | null => {
    if (inLetters(cs) || !cs.backgroundImage.includes('gradient(')) return null;
    const found = fadesIn(cs, r.width, r.height), under = found && alphaOf(cs.backgroundColor) > 0 ? withAlpha(cs.backgroundColor, opacity) : undefined;
    return found && { fade: { ...(under && { under }), layers: found.map((g) => ({ ...thinned(g, opacity), x: Math.round(r.left - x), y: Math.round(r.top - y) })) } };
  };

  /** What a button has over its picture in a `::before` or `::after`: a stripe under its name, a corner in the colour of the chosen one. One that would hide the rest is left out: what is over it can't be told. */
  const readOver = (el: HTMLElement, r: DOMRect, back: Hung | null, opacity: number) => {
    const [kx, ky] = [r.width / (el.offsetWidth || r.width), r.height / (el.offsetHeight || r.height)];
    for (const { x, y, w, h, fill, a, z, round, by, turn: [ta, tb, tc, td, te, tf] } of hungOn(el, win)) {
      if (!fill || z < 0 || by === back?.by || Math.abs(tb!) > 0.01 || Math.abs(tc!) > 0.01 || ta! <= 0 || td! <= 0) continue;
      const cs = win.getComputedStyle(el, by), at = new win.DOMRect(r.x + (ta! * x + te!) * kx, r.y + (td! * y + tf!) * ky, w * ta! * kx, h * td! * ky), seen = a * opacity;
      const left = Math.max(at.left, r.left), top = Math.max(at.top, r.top), place = { left, top, width: Math.min(at.right, r.right) - left, height: Math.min(at.bottom, r.bottom) - top };
      if (place.width < 1 || place.height < 1) continue;
      const fade = fadeOf(cs, at, left, top, seen)?.fade, clear = !fade?.under && !!fade?.layers.every((l) => l.stops.some((s) => alphaOf(s.color) < 0.1));
      if (!clear && (cs.backgroundImage !== 'none' || at.width * at.height > r.width * r.height * 0.35)) continue;
      const cut = polygonOf(cs.clipPath, w, h), outline = cut && outlineOf({ w, h }, at, 0, cut, place);
      if (cut ? !outline : cs.clipPath !== 'none') continue;
      out.boxes.push({ x: left, y: top, w: place.width, h: place.height, kind: 'plate', own: false, over: true, round: Math.round(round * kx), color: seen < 0.95 ? withAlpha(fill, Math.round(seen * 10) / 10) : fill, ...(outline && { outline }), ...(clear && { fade }) });
    }
  };

  const readElement = (el: Element, own: boolean) => {
    const tag = el.localName;
    const input = tag === 'input' ? (el as HTMLInputElement) : null;
    const button = tag === 'button' || el.getAttribute('role') === 'button' || (input && /^(button|submit|reset)$/.test(input.type));
    const full = bars && !own && el.matches(bars) ? el.firstElementChild : null;
    const plate = !!plates && !own && el.matches(plates);
    const chosen = own ? el.hasAttribute(LIT) : el.matches(SELECTED) || el === doc.activeElement, room = chosen && coloured && !own && !button && !input ? roomOf(el, width * height, win) : undefined;
    const selected = chosen && room !== 'screen';
    // Many pages make the shade under a window a button, so that a click beside the window closes it.
    const shade = button && !input && !el.textContent?.trim() && el instanceof win.HTMLElement && el.offsetWidth * el.offsetHeight > width * height * 0.8;
    const inMenu = !menus || (!full && menus.some((menu) => holds(menu, el)));
    if (coloured && !own && (!button || shade) && !selected && !input && el instanceof win.HTMLElement && inMenu) {
      readPlate(el);
      if (tag !== 'select' && tag !== 'textarea') { if (!el.firstChild) readHung(el); readTold(el); return; } // what is chosen or written in these is no text of the page's own
    }
    if (room === 'window' && inMenu) readPlate(el as HTMLElement); // the light around it tells that this is a menu, but it is a window all the same
    if (!button && !selected && !plate && !full && !input && tag !== 'select' && tag !== 'textarea') return;
    const r = el.getBoundingClientRect();
    const { opacity, clip, linear } = inherited(el);
    const cs = win.getComputedStyle(el);
    if (cs.visibility !== 'visible' || opacity < MIN_OPACITY || !shown(r, clip)) return;
    // The list of our settings is longer than its window: a button at its edge must not be drawn over what is next to it.
    const seen = own && clip && (button || selected) ? new win.DOMRect(r.left, Math.max(r.top, clip.top), r.width, Math.min(r.bottom, clip.bottom) - Math.max(r.top, clip.top)) : r;
    const box = (kind: Box['kind'], more: Partial<Box> = {}) => out.boxes.push({ ...rect(seen), kind, own, ...more });

    if (plate) {
      const color = colorOf(cs), edge = parseFloat(cs.borderTopWidth) && alphaOf(cs.borderTopColor) > 0.1 ? cs.borderTopColor : undefined;
      if (color || edge) box('plate', { round: roundOf(cs, el, r), ...(color && { color }), ...(edge && { edge }) });
    }
    if (full) box('bar', { color: colorOf(win.getComputedStyle(full)) ?? '#fff', value: Math.round((full.getBoundingClientRect().width / r.width) * 100) / 100 });
    // A focused game container is not a selected menu item.
    if (selected && r.width * r.height < width * height * 0.5 && tag !== 'canvas') box('selected', !own && isMark(el, win) ? { mark: true } : {});
    if (button && !plate) {
      const plain = coloured ? colorOf(cs) : cs.backgroundColor, top = plain && !coloured ? null : backOf(el, win, !!plain), face = plain && top && !own ? faceOf(el as HTMLElement, top, r) : null, back = face ? null : top, color = back ? backColor(back) : plain; // of a gradient, its average
      const filled = !!color && alphaOf(color) > 0.1, line = coloured && !own && parseFloat(cs.borderTopWidth) && parseFloat(cs.borderBottomWidth) && cs.borderTopStyle !== 'none' && alphaOf(cs.borderTopColor) > 0.1 && r.width * r.height <= width * height * 0.35;
      const paper = coloured && !own && !back && papered(cs);
      if ((filled || line || paper) && cutOf(cs.clipPath, r.width, r.height) >= MOST && !(art && hasCut(cs))) box('button', { ...(filled && { color }), ...(line && { edge: cs.borderTopColor }), ...(paper && { paper }), ...(face && { face }), round: roundOf(cs, el, r), ...(coloured && !own && el instanceof win.HTMLElement && shapeOf(el, cs, r, linear, plain ? null : back)), ...(filled && coloured && !own && (!plain || color === plain) && (gaugeOf(cs, r, r.left, r.top, 1) ?? fadeOf(cs, r, r.left, r.top, 1))) });
      if (shaped && coloured && !own && el.childElementCount && el instanceof win.HTMLElement && r.width * r.height <= width * height * 0.35) readOver(el, r, back, opacity);
    }
    if (input) {
      if (input.type === 'checkbox' || input.type === 'radio') box('check', { value: +input.checked });
      else if (input.type === 'range') {
        const min = +input.min || 0, max = input.max === '' ? 100 : +input.max;
        box('range', { value: Math.round(((+input.value - min) / (max - min || 1)) * 1000) / 1000 });
      } else if (input.type !== 'hidden') {
        const text = input.type === 'password' ? '•'.repeat(input.value.length) : input.value || input.placeholder;
        if (text) addText(r, text, cs, opacity, own, zoomOf(el));
      }
    } else if (tag === 'select') {
      const from = own ? 0 : Math.min((parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0), r.width / 4);
      addText(new win.DOMRect(r.left + from, r.top, r.width - from, r.height), ((el as HTMLSelectElement).selectedOptions[0]?.text ?? '') + ' ▾', cs, opacity, own, zoomOf(el));
    } else if (tag === 'textarea' && (el as HTMLTextAreaElement).value) addText(r, (el as HTMLTextAreaElement).value, cs, opacity, own, zoomOf(el));
    if (coloured && !own && !input && el instanceof win.HTMLElement) readTold(el);
  };

  const { SHOW_ELEMENT, SHOW_TEXT, FILTER_ACCEPT, FILTER_REJECT } = win.NodeFilter;
  function* walk(start: Node, own: boolean): Generator<void, void> {
    const walker = doc.createTreeWalker(start, SHOW_ELEMENT | SHOW_TEXT, (n) => {
      if (n.nodeType !== 1) return FILTER_ACCEPT;
      const el = n as Element;
      if (SKIP.has(el.localName) || without.includes(el)) return FILTER_REJECT;
      // checkVisibility() is also false for display: contents, whose children are visible.
      return el.checkVisibility() || win.getComputedStyle(el).display === 'contents' ? FILTER_ACCEPT : FILTER_REJECT;
    });
    const steps = new PageWalk(start, walker);
    for (let n: Node | null = start.nodeType === 1 ? start : steps.next(); n; n = steps.next()) {
      yield;
      if (!(n = steps.still(n))) return;
      if (n.nodeType === 3) { readText(n as Text, own); continue; }
      const el = n as Element;
      const texts = out.items.length, boxes = out.boxes.length;
      readElement(el, own);
      if (coloured && !own) for (const it of [...out.items.slice(texts), ...out.boxes.slice(boxes)]) from.set(it, el);
      if (el.shadowRoot) yield* walk(el.shadowRoot, own || el.localName === PANEL_TAG);
      if (!(n = steps.still(n))) return;
    }
  }

  // A modal dialog covers the rest of the page (and holds our panel while it is open).
  const dialogs = [...doc.getElementsByTagName('dialog')].filter((d) => d.open);
  out.dialog = dialogs.length > 0;
  const modal = modalOf(doc);
  const covers = modal || !cover ? [] : [...doc.querySelectorAll(cover)].filter((el) => el.checkVisibility());
  yield;
  if (modal) readBackdrop(modal);
  for (const el of covers.length ? [...covers, ...doc.getElementsByTagName(PANEL_TAG)] : [modal ?? doc.body]) yield* walk(el, false);
  if (panels.length) {
    out.panels = panels;
    yield;
    // The words of a paragraph are all in one place, and asking what is above that takes the most time.
    const told = new Map<Element, Map<Element, boolean>>(), above: typeof isAbove = (w, a, b) => {
      let of = told.get(a), is = of?.get(b);
      if (!of) told.set(a, (of = new Map()));
      if (is === undefined) of.set(b, (is = isAbove(w, a, b)));
      return is;
    };
    let n = 0;
    const gone = new Set<TextItem | Box>();
    for (const it of [...out.items, ...out.boxes]) {
      const el = from.get(it);
      if (!el) continue;
      if (++n % 4 === 0) yield;
      if (isGone(win, panels, el, it, above)) gone.add(it);
    }
    out.items = out.items.filter((i) => !gone.has(i));
    out.boxes = out.boxes.filter((b) => !gone.has(b));
    for (const it of [...out.items, ...out.boxes]) {
      const el = from.get(it);
      if (!el) continue;
      if (++n % 4 === 0) yield;
      const over = coveredBy(win, panels, el, it, above), light = lightOn(win, panels, el, it, above);
      if (over.length) it.without = over;
      if (light < 1) { if ('text' in it) it.opacity = Math.round(it.opacity * light * 100) / 100; else it.light = light; }
    }
    // The backing of a paragraph is ours, not the page's: it goes with the words on it.
    for (const b of out.boxes) {
      if (b.kind !== 'text') continue;
      const on = out.items.find((i) => i.backed && i.without && i.x >= b.x && i.y >= b.y && i.x + i.w <= b.x + b.w && i.y + i.h <= b.y + b.h);
      if (on) b.without = on.without!;
    }
  }
  if (wide.length) out.wide = wide.filter(([el, , at]) => !isGone(win, panels, el, at)).map(([, box]) => box);
  if (hints) out.items = joinSticks(out.items, hints);
  const aside = makeRoom(out.items, width, out.boxes);
  if (aside.length) out.aside = aside;
  for (const { items, wrapped } of paragraphs.values()) if (wrapped) backTogether(items.filter((i) => out.items.includes(i)), out.boxes);
  return out;
}

/** A backing behind each word makes a long text hard to read. */
export function backTogether(items: TextItem[], boxes: Box[]): void {
  const [first] = items;
  if (items.length < 2 || !first) return;
  const x = Math.min(...items.map((i) => i.x)), y = Math.min(...items.map((i) => i.y));
  boxes.push({ kind: 'text', own: first.own, color: first.color, x, y, w: Math.max(...items.map((i) => i.x + i.w)) - x, h: Math.max(...items.map((i) => i.y + i.h)) - y });
  for (const i of items) i.backed = true;
}

/** Four pictures of keys in a row, W A S D, are one stick. */
export function joinSticks(items: TextItem[], hints: Pick<Hints, 'stick'>): TextItem[] {
  const out: TextItem[] = [];
  for (let i = 0; i < items.length; i++) {
    const n = [4, 2].find((k) => i + k <= items.length && items.slice(i, i + k).every((t) => t.key) && hints.stick(items.slice(i, i + k).map((t) => t.key!)));
    if (!n) { out.push(items[i]!); continue; }
    const run = items.slice(i, i + n), first = run[0]!, text = hints.stick(run.map((t) => t.key!))!;
    const left = Math.min(...run.map((t) => t.x)), right = Math.max(...run.map((t) => t.x + t.w - (t.grown ?? 0)));
    const w = Math.round((first.w * text.length) / first.text.length);
    out.push({ ...first, text: first.text === first.text.toUpperCase() ? text.toUpperCase() : text, x: left, w, grown: w - (right - left) });
    i += n - 1;
  }
  return out;
}


export function applyEdits(text: string, edits: Edit[]): string {
  return [...edits].reverse().reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), text);
}

let ruler: CanvasRenderingContext2D | null = null;
function widthOf(doc: Document, text: string, cs: CSSStyleDeclaration): number {
  ruler ??= doc.createElement('canvas').getContext('2d');
  if (!ruler) return text.length;
  ruler.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  return ruler.measureText(text).width + (parseFloat(cs.letterSpacing) || 0) * text.length;
}

/** CSS zoom: sizes in computed styles don't include it, rectangles do. */
function zoomOf(el: Element): number { return (el as { currentCSSZoom?: number }).currentCSSZoom ?? 1; }

export function alphaOf(color: string): number {
  if (color === 'transparent') return 0;
  const m = /^rgba\(.*,\s*([\d.]+)\)$/.exec(color) ?? /\/\s*([\d.]+)\)$/.exec(color);
  return m ? +m[1]! : 1;
}

/** How much an element blurs what is behind it, px. */
export function blurOf(cs: Pick<CSSStyleDeclaration, 'backdropFilter'>): number { return parseFloat(/blur\(([\d.]+)px\)/.exec(cs.backdropFilter ?? '')?.[1] ?? '0'); }
/** Its glass may hang on it as `::before` or `::after`, all over it: a menu fades that in alone, and its words stay sharp. */
export function isFrosted(el: HTMLElement, win: Pick<Window, 'getComputedStyle'>): boolean {
  return ['::before', '::after'].some((which) => {
    const cs = win.getComputedStyle(el, which);
    return blurOf(cs) >= UNREADABLE && cs.content !== 'none' && cs.content !== 'normal' && (cs.position === 'absolute' || cs.position === 'fixed') && cs.display !== 'none' && cs.visibility === 'visible' && +cs.opacity >= 0.95
      && (!cs.maskImage || cs.maskImage === 'none') && parseFloat(cs.width) >= el.offsetWidth * 0.95 && parseFloat(cs.height) >= el.offsetHeight * 0.95;
  });
}
/** Frosted glass: the game can't be blurred behind it, so this lets little of it through instead. Its own tint comes over it. */
const GLASS = 'rgb(16,19,26)', FROST = 0.85;

/** The same all over: the sight of a rifle, dark around a clear middle, takes the whole window too. */
export function isWhole(cs: Pick<CSSStyleDeclaration, 'backgroundColor' | 'backgroundImage' | 'maskImage'>, smears = false): boolean {
  if (cs.maskImage && cs.maskImage !== 'none') return false;
  if (smears || alphaOf(cs.backgroundColor) >= FAINT) return true;
  const stops = plainColors(cs.backgroundImage).match(/rgba?\([^)]+\)|transparent/g) ?? [];
  return stops.length > 0 && stops.every((c) => alphaOf(c) >= FAINT);
}
const FAINT = 0.3; // a thinner layer counts for nothing
const LEFT = 0.3; // of the light of what is under several layers: less can hardly be read on a monitor
const UNREADABLE = 4; // px: letters behind it are only a smear

/** Pages put the focus on a whole screen or window, so that keys work in it, or call a screen selected. It is not a chosen thing in a menu but what the menu stands on, and it hides what is under it. */
function roomOf(el: Element, area: number, win: Window & typeof globalThis): 'screen' | 'window' | undefined {
  if (!(el instanceof win.HTMLElement) || el === el.ownerDocument.body) return;
  const { width, height } = el.getBoundingClientRect();
  if (width * height >= area * 0.5) return 'screen';
  return el.tabIndex < 0 && (el.matches('dialog,[role="dialog"],[role="alertdialog"]') || el.querySelector('button,input,select,textarea,a[href],[role="button"]')) ? 'window' : undefined;
}

/** The dialog that has the rest of the page out of reach: only what is in it is read, and the pictures and drawings of the rest go with their texts. */
export function modalOf(doc: Document): HTMLDialogElement | undefined { return [...doc.getElementsByTagName('dialog')].filter((d) => d.open && d.matches(':modal')).at(-1); }

/** The panels of the page that darken what is behind them. `dark`: how much of it they take, 1 for frosted glass. Menus often lay two or three thin ones over each other. */
export type Panels = Array<{ el: Element; box: Rect; dark: number }>;
/** What a filled panel hides from the eyes is not on the screen either. The page may let the mouse through it, so that it cannot be asked what is on top. */
export function isHidden(win: Window, panels: Panels, el: Element, at: Rect, above = isAbove): boolean {
  const x = at.x + at.w / 2, y = at.y + at.h / 2;
  const over = panels.filter(({ el: p, box: b }) => b !== at && x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h && !holds(p, el) && !holds(el, p));
  const left = (of: Panels) => of.reduce((n, { dark }) => n * (1 - dark), 1) <= LEFT + 1e-6;
  return left(over) && left(over.filter((p) => above(win, p.el, el))); // asking what is above takes the most time
}
/** The same for a card, a picture or words: when a window covers its middle, but not all of it, the rest is still to be seen. */
export function isGone(win: Window, panels: Panels, el: Element, at: Rect, above = isAbove): boolean {
  return isHidden(win, panels.filter(({ box: b, dark }) => dark < SOLID || !(at.x < b.x - REST || at.y < b.y - REST || at.x + at.w > b.x + b.w + REST || at.y + at.h > b.y + b.h + REST)), el, at, above);
}
/** The panels that lie over a part of it and let nothing through: a window over the cards of a menu. That part is not on the screen either. */
export function coveredBy(win: Window, panels: Panels, el: Element, at: Rect, above = isAbove): Rect[] {
  return panels.filter(({ el: p, box: b, dark }) => dark >= SOLID && b !== at && b.x < at.x + at.w && b.x + b.w > at.x && b.y < at.y + at.h && b.y + b.h > at.y &&
    !holds(p, el) && !holds(el, p) && above(win, p, el)).map(({ box: { x, y, w, h } }) => ({ x, y, w, h }));
}
/** How much light of it is left under the panels that let some of it through: the shade that a page lays over its menu when it opens a window on it, 0–1. */
export function lightOn(win: Window, panels: Panels, el: Element, at: Rect, above = isAbove): number {
  const x = at.x + at.w / 2, y = at.y + at.h / 2;
  let light = 1;
  for (const { el: p, box: b, dark } of panels) {
    if (dark < SOLID && b !== at && x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h && !holds(p, el) && !holds(el, p) && above(win, p, el)) light *= 1 - dark;
  }
  return Math.round(light * 20) / 20;
}
const SOLID = 0.85; // of what is behind it
const REST = 4; // px: a thinner edge is not worth drawing
const PANEL = 0.04; // of the window: a smaller one is a bar or a button

/** `contains` ends at a shadow root: what a page builds in one stands in the element that has it all the same. */
export function holds(a: Element, b: Element): boolean {
  if (a.contains(b)) return true;
  for (let host = hostOf(b); host; host = hostOf(host)) if (a.contains(host)) return true;
  return false;
}
const hostOf = (el: Element): Element | undefined => (el.getRootNode() as Partial<ShadowRoot>).host;
/** The two as they stand in one tree: what is in a shadow root is where the element that has it is. */
function inOneTree(a: Element, b: Element): [Element, Element] {
  const from: Element[] = [];
  for (let e: Element | undefined = a; e; e = hostOf(e)) from.push(e);
  for (let e: Element | undefined = b; e; e = hostOf(e)) {
    const root = e.getRootNode(), same = from.find((f) => f.getRootNode() === root);
    if (same) return [same, e];
  }
  return [a, b];
}

/** Is `a` painted over `b`? Neither holds the other. */
export function isAbove(win: Window, a: Element, b: Element): boolean {
  [a, b] = inOneTree(a, b);
  let top: Element | null = a;
  while (top && !top.contains(b)) top = top.parentElement;
  // Where it stands among all that is in the ancestor of both: the outermost element with a level of its own counts.
  const level = (el: Element): number => {
    let z = -0.5; // in the flow: under everything that has a place of its own
    for (let e: Element | null = el; e && e !== top; e = e.parentElement) {
      const cs = win.getComputedStyle(e), placed = cs.position !== 'static', parent = e.parentElement && win.getComputedStyle(e.parentElement).display;
      if (cs.zIndex !== 'auto' && (placed || /flex|grid/.test(parent ?? ''))) z = +cs.zIndex;
      else if (cs.opacity !== '1' || cs.transform !== 'none' || cs.filter !== 'none' || cs.isolation === 'isolate' || cs.position === 'fixed') z = 0;
      else if (placed && z === -0.5) z = 0;
    }
    return z;
  };
  const [la, lb] = [level(a), level(b)];
  return la !== lb ? la > lb : !!(b.compareDocumentPosition(a) & 4); // DOCUMENT_POSITION_FOLLOWING
}

/** "Dive" with a small "S" under it: a button of the HUD, and the key that does the same. The name of the button stands beside it, in an element of its own. */
export function isKeyOn(button: Element, el: Element, text: string): boolean {
  const key = text.trim();
  return el !== button && !/^[a-z\d]$/.test(key) && (el.textContent ?? '').trim() === key && /\p{L}{2}/u.test((button.textContent ?? '').replace(key, ''));
}

/** The colour of what is behind the contents of an element. */
function colorOf(cs: CSSStyleDeclaration): string | null { return inLetters(cs) ? null : fillOf(cs); }
function fillOf(cs: CSSStyleDeclaration): string | null {
  return alphaOf(cs.backgroundColor) > 0.1 ? cs.backgroundColor : solidOf(cs) ?? gradientColor(fillsOf(cs));
}

/** How much of its box a shape that is cut out as a polygon takes, 0–1. A corner of a sheet must not be shown as a whole rectangle. */
export function cutOf(clipPath: string, w: number, h: number): number {
  const at = polygonOf(clipPath, w, h);
  if (!at) return 1;
  const twice = at.reduce((sum, [x, y], i) => { const [nx, ny] = at[(i + 1) % at.length]!; return sum + x * ny - nx * y; }, 0);
  return Math.min(1, Math.abs(twice) / 2 / (w * h));
}
/** Dark words on a picture of the page, brass or paper, with at most a tint over it. Without the picture they would be dark on dark. */
const papered = (cs: CSSStyleDeclaration): true | undefined => (cs.backgroundImage.includes('url(') && alphaOf(cs.backgroundColor) <= 0.1 && !solidOf(cs) && isDark(cs.color)) || undefined;
const MOST = 0.7; // of its box: cut corners and slanted sides are still a button

/** Nothing but a shadow that fades away, in a corner or along an edge: one colour all over would be a pane in front of the game. */
const isShade = (el: Element, cs: CSSStyleDeclaration): boolean => !el.hasChildNodes() && alphaOf(cs.backgroundColor) <= 0.1 && /gradient\(.*rgba\([^)]*, 0\)/.test(plainColors(cs.backgroundImage)) && !solidOf(cs);

/** A shape that is cut out can't have a border: pages lay a slightly smaller one of another colour over it, and what is left to see is an edge. */
export function fillingOf(el: Element, cs: CSSStyleDeclaration, win: Pick<Window, 'getComputedStyle'>): string | null {
  if (!cs.clipPath || cs.clipPath === 'none') return null;
  for (const which of ['::before', '::after']) {
    const over = win.getComputedStyle(el, which);
    if (over.content === 'none' || over.position !== 'absolute' || parseFloat(over.opacity) < 0.9) continue;
    if (parseFloat(over.width) < parseFloat(cs.width) * 0.8 || parseFloat(over.height) < parseFloat(cs.height) * 0.8) continue;
    const color = colorOf(over);
    if (color && alphaOf(color) > 0.5) return color;
  }
  return null;
}

/** The words of a `::before` or `::after` that stands in the line. Icons have no letters, and what is placed by itself is an ornament more often than not. */
function toldBy(cs: CSSStyleDeclaration, el: Element): string | null {
  const m = /^"((?:[^"\\]|\\.)*)"$|^attr\(([\w-]+)\)$/.exec(cs.content);
  if (!m || cs.display === 'none' || !/^(?:static|relative)$/.test(cs.position)) return null;
  const text = tidy((m[2] ? el.getAttribute(m[2]) ?? '' : m[1]!).replace(/\\(.)/g, '$1'));
  return /[\p{L}\p{N}]/u.test(text) && !/\p{Co}/u.test(text) ? text : null;
}

/** What a page hangs on an element with `::before` and `::after`: a box of its own, without words. Crosshairs are often nothing else. */
export interface Hung { /** px of the element, from its edge */ x: number; y: number; w: number; h: number; fill?: string; line?: string; /** px, of the line */ wide: number; round: number; /** a b c d e f, around its own point */ turn: number[]; a: number; z: number; by: '::before' | '::after' }
interface Side { wide: number; color: string }
export function hungOn(el: Element, win: Pick<Window, 'getComputedStyle'>): Hung[] {
  const out: Hung[] = [], px = (v: string) => parseFloat(v) || 0;
  for (const which of ['::before', '::after'] as const) {
    const cs = win.getComputedStyle(el, which);
    if (!/^["']["']$/.test(cs.content) || cs.position !== 'absolute' || cs.display === 'none' || cs.visibility !== 'visible' || +cs.opacity < MIN_OPACITY) continue;
    const line = px(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && alphaOf(cs.borderTopColor) > 0.1 ? cs.borderTopColor : undefined, fill = colorOf(cs) ?? undefined;
    const inner = cs.boxSizing === 'border-box', more = (a: string, b: string, c: string, d: string) => (inner ? 0 : px(a) + px(b) + px(c) + px(d));
    const w = px(cs.width) + more(cs.borderLeftWidth, cs.borderRightWidth, cs.paddingLeft, cs.paddingRight), h = px(cs.height) + more(cs.borderTopWidth, cs.borderBottomWidth, cs.paddingTop, cs.paddingBottom);
    const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).map((s) => ({ wide: cs[`border${s}Style`] === 'none' ? 0 : px(cs[`border${s}Width`]), color: cs[`border${s}Color`] }));
    const seen = sides.map((s) => s.wide > 0 && alphaOf(s.color) > 0.1), [top, right, bottom, left] = sides as [Side, Side, Side, Side];
    // The corners of a frame have a line on two of their sides. Where nothing is left between the lines, they are a triangle.
    const some = seen.includes(true) && seen.includes(false) && w - left.wide - right.wide >= 1 && h - top.wide - bottom.wide >= 1;
    if ((!line && !fill && !some) || w < 0.5 || h < 0.5) continue;
    const of = win.getComputedStyle(el), x = px(of.borderLeftWidth) + px(cs.left) + px(cs.marginLeft), y = px(of.borderTopWidth) + px(cs.top) + px(cs.marginTop);
    const corner = cs.borderTopLeftRadius, m = /^matrix\(([^)]*)\)$/.exec(cs.transform)?.[1]!.split(',').map(Number) ?? [1, 0, 0, 1, 0, 0], [ox = w / 2, oy = h / 2] = cs.transformOrigin.split(' ').map(px);
    const [a, b, c, d, e, f] = m as [number, number, number, number, number, number], [cx, cy] = [x + ox, y + oy];
    const all: Hung = { x, y, w, h, ...(fill && { fill }), ...(line && !some && { line }), wide: px(cs.borderTopWidth), round: Math.min(w / 2, h / 2, corner.endsWith('%') ? (px(corner) / 100) * Math.min(w, h) : px(corner)), turn: [a, b, c, d, cx + e - a * cx - c * cy, cy + f - b * cx - d * cy], a: +cs.opacity, z: parseInt(cs.zIndex) || 0, by: which };
    if (fill || !some) out.push(all);
    if (some) [{ y, h: top.wide }, { x: x + w - right.wide, w: right.wide }, { y: y + h - bottom.wide, h: bottom.wide }, { w: left.wide }].forEach((strip, i) => { if (seen[i]) out.push({ ...all, ...strip, fill: sides[i]!.color, wide: 0, round: 0 }); });
  }
  return out;
}

/** The colour that an element without one gets from a `::before` or `::after` laid under its words, all over it: that is how pages make slanted buttons, or two colours that fade into each other.
 * Over a colour of its own (`over`) it is what the page shows as well: a button that lights up, with dark words on it then. */
export function backOf(el: Element, win: Pick<Window, 'getComputedStyle'>, over = false): Hung | null {
  const w = (el as HTMLElement).offsetWidth, h = (el as HTMLElement).offsetHeight;
  const all = hungOn(el, win).filter(({ fill, a, turn: [kx, b, , ky], ...of }) => fill && alphaOf(fill) * a > (over ? 0.8 : 0.5) && (!over || of.z >= 0) && Math.abs(b!) < 0.01 && of.w * kx! >= w * 0.8 && of.h * ky! >= h * 0.8);
  return all.reduce<Hung | null>((top, one) => (top && top.z > one.z ? top : one), null);
}
const backColor = ({ a, fill }: Hung): string => (a < 0.95 ? withAlpha(fill!, Math.round(a * 10) / 10) : fill!);
/** It leaves a ring of what is under it all around: how long a skill still loads. px of the page, from the corner of the element. Null: it is as large as the button, or leans. */
function faceOf(el: HTMLElement, { x, y, w, h, round, turn: [a, b, c, d, e, f], ...back }: Hung, r: { width: number; height: number }): Box['face'] | null {
  const kx = r.width / (el.offsetWidth || r.width), ky = r.height / (el.offsetHeight || r.height), left = a! * x + e!, top = d! * y + f!, right = el.offsetWidth - left - a! * w, bottom = el.offsetHeight - top - d! * h;
  if (Math.abs(b!) > 0.01 || Math.abs(c!) > 0.01 || Math.min(left, top, right, bottom) < 1.5) return null;
  return { x: left * kx, y: top * ky, w: a! * w * kx, h: d! * h * ky, round: round * kx, color: backColor({ x, y, w, h, round, turn: [a!, b!, c!, d!, e!, f!], ...back }) };
}
/** Of a slanted one, px of the element it hangs on. */
function cornersOf({ x, y, w, h, turn: [a, b, c, d, e, f] }: Hung): Array<[number, number]> | null {
  return Math.abs(c!) < 0.02 ? null : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => [a! * px! + c! * py! + e!, b! * px! + d! * py! + f!]);
}

/** Its corners, px of the page: the element may be shown larger or smaller than it is. */
function roundOf(cs: CSSStyleDeclaration, el: Element, r: { width: number; height: number }): number {
  const v = cs.borderTopLeftRadius, n = parseFloat(v) || 0;
  return Math.round(v.includes('%') ? (Math.min(r.width, r.height) * n) / 100 : n * (r.width / ((el as HTMLElement).offsetWidth || r.width)));
}

function lightOf(color: string): number {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(plainColors(color));
  return m ? 0.3 * +m[1]! + 0.6 * +m[2]! + 0.1 * +m[3]! : 255;
}
/** A strong red is meant for a dark ground. */
const isDark = (color: string): boolean => lightOf(color) < 90 && !/^rgba?\((?:1[5-9]|2\d)\d,/.test(plainColors(color));
/** Grey words straight on the game are meant to be hardly noticed. A light strip behind them would be the brightest thing in a night: they get a dark one like the others, and are a bit lighter. */
function quiet(color: string): string | null {
  const light = lightOf(color), [r = 0, g = 0, b = 0] = plainColors(color).match(/\d+/g)?.map(Number) ?? [];
  if (light < 60 || light >= 90 || Math.max(r, g, b) - Math.min(r, g, b) > 40) return null;
  const k = 135 / light;
  return `rgb(${[r, g, b].map((c) => Math.min(255, Math.round(c * k))).join(',')})`;
}

export type ScreenState = 'menu' | 'hud' | 'empty';
/** `clip`: the part of it that shows, when it doesn't fit its scrolling container. `src`: of an image, which looks the same until that changes.
 * `hole`: a square in the middle of a canvas that is left out, a fraction of its height. */
export interface Picture extends Rect { canvas: HTMLCanvasElement | HTMLImageElement | ImageBitmap; clip?: Rect; src?: string; hole?: number; /** a canvas that is the face of a button (a map to press, a card with a car): the colour of the button goes behind it */ face?: true; /** what a panel is made of (wood, paper): everything on the panel goes over it */ ground?: true; /** parts of the page where it is not shown */ without?: Rect[]; /** the part of the image that shows, its own pixels */ from?: Rect; /** its corners, px */ round?: number; /** a canvas that has been looked at: another number, another picture */ version?: number; /** a colour over it */ shade?: string; /** the colour under it, and how the page mixes the two */ tint?: Art['tint']; /** a background: under everything else */ behind?: boolean; /** the only colour of an icon */ ink?: string; /** the page's colour behind it */ back?: string; /** how much of it the page lets show, if not all */ opacity?: number }
export interface Content { state: ScreenState; items: TextItem[]; boxes: Box[]; pictures?: Picture[]; drawings?: Drawing[]; /** under everything else */ wide?: Wide[] }

const VIEW_PAD = 12;
const BAR_GAP = 8;
/** How far above its place on the page our row of buttons is shown in VR: there it would cover the page's own HUD and menus. */
export function barShiftOf(bar: { bottom: number; height: number } | null): number { return bar?.height ? Math.round(bar.bottom) + BAR_GAP : 0; }
/** The room it takes there. Not the same: inside a dialog of the page the row may lie far from the top. */
export function barRoomOf(bar: { height: number } | null): number { return bar?.height ? Math.round(bar.height) + BAR_GAP * 2 : 0; }

/**
 * Where the cursor of the mouse is shown, px. The mouse can't leave the page, so what is above the page is reached through the place
 * where the row really is, and through everything above that: a mouse pushed up to the edge stays on the row.
 */
export function cursorY(mouse: { x: number; y: number }, bar: { left: number; right: number; top: number; bottom: number } | null, shift: number): number {
  if (!shift || !bar || mouse.x < bar.left || mouse.x > bar.right || mouse.y > bar.bottom) return mouse.y;
  return Math.max(mouse.y, (bar.top + bar.bottom) / 2) - shift;
}

/** Our row of buttons above the page's top edge. */
export function liftOwn(c: Content, shift: number): Content {
  const lift = <T extends Rect & { own: boolean }>(list: T[]) => list.map((i) => (i.own ? { ...i, y: i.y - shift } : i));
  return { ...c, items: lift(c.items), boxes: lift(c.boxes) };
}

/** Our row of buttons in its own place: nothing of the page shows through it. */
export function withoutUnder(c: Content, bar: { left: number; right: number; top: number; bottom: number }): Content {
  const clear = <T extends Rect & { own: boolean }>(list: T[]) => list.filter((i) => i.own || i.x >= bar.right || i.x + i.w <= bar.left || i.y >= bar.bottom || i.y + i.h <= bar.top || i.w > bar.right - bar.left);
  return { ...c, items: clear(c.items), boxes: clear(c.boxes) };
}

const STANDS = 600, AFTER_SHOT = 500; // ms

/** Further from the middle than this fraction of the height, marks are no crosshair of a ship. */
const OFF_MIDDLE = 0.012;

/**
 * What the page has in its middle to aim with, out of small pieces of the page: ours is in the world, where the hand aims. It is there also
 * when nobody shoots. What comes for a moment after a shot tells of a hit, and stays.
 */
export class OwnAim {
  /** ms: the last time a trigger was pulled. */
  shotAt = -Infinity;
  private since = new Map<string, number>();
  private readonly known = new Set<string>();
  /** The page has something to aim with there at the moment, and it was left out. */
  found = false;

  /** `hole`: a square in the middle, a fraction of the height. `centred`: only what is around the very middle is a crosshair; a page that puts its mark elsewhere knows better where shots go. */
  without(c: Content, page: { width: number; height: number }, hole: number, now: number, centred = false): Content {
    const a = (page.height * hole) / 2, [x, y] = [page.width / 2, page.height / 2], seen = new Map<string, number>(), all = [Infinity, Infinity, -Infinity, -Infinity];
    const aims = (r: Rect, kind: string) => {
      if (r.x < x - a || r.x + r.w > x + a || r.y < y - a || r.y + r.h > y + a) return false;
      // A crosshair opens and closes, and changes its colour: its pieces keep their size and their side.
      const dx = r.x + r.w / 2 - x, dy = r.y + r.h / 2 - y, side = Math.hypot(dx, dy) < 2 ? 'middle' : (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
      const key = [kind, side, Math.round(r.w / 2), Math.round(r.h / 2)].join();
      const from = Math.max(this.since.get(key) ?? now, this.shotAt + AFTER_SHOT);
      seen.set(key, this.since.get(key) ?? now);
      if (now - from >= STANDS) this.known.add(key);
      if (this.known.has(key)) [all[0], all[1], all[2], all[3]] = [Math.min(all[0]!, r.x), Math.min(all[1]!, r.y), Math.max(all[2]!, r.x + r.w), Math.max(all[3]!, r.y + r.h)];
      return this.known.has(key);
    };
    const without: Content = {
      ...c,
      items: c.items.filter((i) => i.own || !/^[^\p{L}\p{N}]{1,2}$/u.test(i.text) || !aims(i, i.text)),
      boxes: c.boxes.filter((b) => b.own || b.kind !== 'plate' || !aims(b, 'plate')),
      ...(c.pictures && { pictures: c.pictures.filter((p) => !aims(p, 'picture')) }),
      ...(c.drawings && { drawings: c.drawings.filter((d) => !aims(d, 'drawing')) }),
    };
    this.since = seen;
    this.found = all[2]! >= all[0]! && (!centred || Math.hypot((all[0]! + all[2]!) / 2 - x, (all[1]! + all[3]!) / 2 - y) < page.height * OFF_MIDDLE);
    return centred && !this.found ? c : without;
  }
}

/** The part of the page to show, px: the settings fill the whole screen, however large the window is. `strip`: room above the page. */
export function viewOf(l: Layout, settings: { left: number; top: number; width: number; height: number } | null, strip = 0): Rect {
  if (!settings?.width || !settings.height) return { x: 0, y: -strip, w: l.width, h: l.height + strip };
  return {
    x: Math.round(settings.left) - VIEW_PAD, y: Math.round(settings.top) - VIEW_PAD,
    w: Math.round(settings.width) + VIEW_PAD * 2, h: Math.round(settings.height) + VIEW_PAD * 2,
  };
}

/** Is any of these elements on the page and visible? */
export function anyVisible(doc: Document, selector: string): boolean {
  return [...doc.querySelectorAll(selector)].some((el) => el.checkVisibility());
}

/** Canvases, images, icons (svg) and elements with a picture behind them that the profile wants to see on the screen. `within`: only those inside elements that match it. Yields after each. */
export function* readingPictures(doc: Document, selector: string | readonly Element[], within?: string, hole?: number, art?: PageArt, panels?: Panels): Generator<void, Picture[]> {
  const out: Picture[] = [], clips: Clips = new Map();
  // A page may keep hundreds of icons in menus that are closed: they are not even looked at.
  const open = within && typeof selector === 'string' ? [...doc.querySelectorAll(within)].filter((el) => el.checkVisibility()) : null;
  const all = open ? new Set(open.flatMap((el) => [...(el.matches(selector as string) ? [el] : []), ...el.querySelectorAll(selector as string)])) : typeof selector === 'string' ? doc.querySelectorAll(selector) : selector;
  yield;
  for (const el of all) {
    const pictures = pictureOf(el as HTMLElement, doc, clips, hole, art);
    // The dark disc under the lines of a map is often a style of the page. Over the whole window it would only shade the world.
    if (typeof selector !== 'string' && !fills(el.getBoundingClientRect(), doc)) {
      const back = colorOf(doc.defaultView!.getComputedStyle(el));
      if (back) for (const p of pictures) p.back = back;
    }
    for (const p of pictures) {
      const over = panels?.length ? coveredBy(doc.defaultView!, panels, el, p) : [];
      if (over.some((b) => b.x <= p.x && b.y <= p.y && b.x + b.w >= p.x + p.w && b.y + b.h >= p.y + p.h)) continue;
      if (over.length) p.without = [...(p.without ?? []), ...over];
      const light = panels?.length ? lightOn(doc.defaultView!, panels, el, p) : 1;
      if (light < 1) p.opacity = (p.opacity ?? 1) * light;
      out.push(p);
    }
    yield;
  }
  return out;
}

function pictureOf(el: HTMLElement, doc: Document, clips: Clips, hole?: number, art?: PageArt): Picture[] {
  if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return [];
  const box = el.getBoundingClientRect();
  if (el.localName !== 'canvas') {
    const found = el.localName === 'img' ? imageOf(el as HTMLImageElement, doc) : art?.of(el), ground = !/^(img|svg)$/.test(el.localName) && !!el.childElementCount;
    return found && box.width && box.height ? clipped(el, { ...found, ...placeOf(box), ...rounded(el, box), ...(ground && { ground }) }, clips) : [];
  }
  const canvas = el as HTMLCanvasElement;
  if (!canvas.width || !canvas.height) return [];
  const used = usedOf(canvas), own = fills(box, doc) ? unstretched(box, used) : null;
  const picture: Picture = { canvas, ...placeOf(own ?? box), ...rounded(el, box) }, opacity = shownOf(el);
  if (used.width < canvas.width || used.height < canvas.height) picture.from = { x: 0, y: 0, w: used.width, h: used.height };
  if (opacity < 1) picture.opacity = opacity;
  if (hole) picture.hole = hole;
  const button = own ? null : el.closest<HTMLElement>('button, [role="button"]');
  if (button) {
    picture.face = true;
    // A round button cuts what is in it.
    const cs = doc.defaultView!.getComputedStyle(button);
    if (!picture.round && cs.overflow !== 'visible') Object.assign(picture, rounded(button, box));
  }
  // Half of an eye may be half a pixel short of the canvas: what the page never wipes there would show as a line along the edge.
  return clipped(el, picture, clips, own ? { x: picture.x + 1, y: picture.y + 1, w: picture.w - 2, h: picture.h - 2 } : undefined);
}

/** How much of an element shows through what it is in: 0 to 1. */
export function shownOf(el: Element): number {
  let all = 1;
  for (let e: Element | null = el; e; e = e.parentElement) all *= +el.ownerDocument.defaultView!.getComputedStyle(e).opacity;
  return Math.round(all * 20) / 20; // one that fades is not drawn anew for every little step
}

const placeOf = (r: { left: number; top: number; width: number; height: number }): Rect => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });

function rounded(el: HTMLElement, box: DOMRect): { round?: number } {
  const round = el.localName === 'svg' ? 0 : roundOf(el.ownerDocument.defaultView!.getComputedStyle(el), el, box);
  return round ? { round } : {};
}

function clipped(el: Element, picture: Picture, clips: Clips, usual?: Rect): Picture[] {
  const clip = clipOf(el, picture, clips) ?? usual;
  if (clip) picture.clip = clip;
  return clip && (clip.w <= 0 || clip.h <= 0) ? [] : [picture];
}

function imageOf(img: HTMLImageElement, doc: Document): Pick<Picture, 'canvas' | 'src' | 'from'> | null {
  if (!img.width || !img.height || !isDrawable(img, doc)) return null;
  const { objectFit, objectPosition } = doc.defaultView!.getComputedStyle(img);
  const from = objectFit === 'cover' ? shownPart({ w: img.width, h: img.height }, { w: img.naturalWidth, h: img.naturalHeight }, 'cover', objectPosition) : undefined;
  return { canvas: img, src: img.currentSrc, ...(from && { from }) };
}

const fills = (r: DOMRect, doc: Document) => r.width >= doc.documentElement.clientWidth - 1 && r.height >= doc.documentElement.clientHeight - 1;

/** In VR the page may lay out its full-window canvas for the shape of an eye, while its place on the page keeps the shape of the window. Null: they have the same shape. */
export function unstretched(box: { left: number; top: number; width: number; height: number }, own: { width: number; height: number }): { left: number; top: number; width: number; height: number } | null {
  if (Math.abs((own.width * box.height) / (own.height * box.width) - 1) < 0.02) return null;
  const k = Math.min(box.width / own.width, box.height / own.height), [width, height] = [own.width * k, own.height * k];
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height };
}

const OVER = 2; // pixels
/** Keeps a canvas free of the gradients the page draws across its whole width to darken the edges of the view:
 * on a screen in the air they are dark bars. `over`: also those that reach over an edge of it, for they would end there as if cut off.
 * Returns what undoes it. */
export function withoutShades(canvas: HTMLCanvasElement, over = false): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const fill = ctx.fillRect;
  ctx.fillRect = function (x, y, w, h) {
    if (typeof this.fillStyle === 'object' && 'addColorStop' in this.fillStyle) {
      const { a, b, c, d, e, f } = this.getTransform();
      if (Math.abs(w * a) >= usedOf(canvas).width - 1) return;
      const xs = [x, x + w].map((v) => a * v + e), ys = [y, y + h].map((v) => d * v + f);
      if (over && !b && !c && (Math.min(...xs) < -OVER || Math.min(...ys) < -OVER || Math.max(...xs) > canvas.width + OVER || Math.max(...ys) > canvas.height + OVER)) return;
    }
    fill.call(this, x, y, w, h);
  };
  return () => { delete (ctx as Partial<CanvasRenderingContext2D>).fillRect; };
}

/** An image of another site would make our screen unreadable for WebGL. */
function isDrawable(img: HTMLImageElement, doc: Document): boolean {
  return img.complete && img.naturalWidth > 0 && (img.currentSrc.startsWith('data:') || new URL(img.currentSrc, doc.baseURI).origin === doc.location.origin);
}

/** What each container leaves of its contents, edges: left, top, right, bottom. Null: all of it. */
type Clips = Map<Element, readonly [number, number, number, number] | null>;

function clipsOf(e: Element | null, clips: Clips): readonly [number, number, number, number] | null {
  if (!e || e === e.ownerDocument.body) return null;
  const known = clips.get(e);
  if (known !== undefined) return known;
  let edges = clipsOf(e.parentElement, clips);
  if (e.ownerDocument.defaultView!.getComputedStyle(e).overflow !== 'visible') {
    const b = e.getBoundingClientRect();
    edges = edges ? [Math.max(edges[0], b.left), Math.max(edges[1], b.top), Math.min(edges[2], b.right), Math.min(edges[3], b.bottom)] : [b.left, b.top, b.right, b.bottom];
  }
  clips.set(e, edges);
  return edges;
}

/** What the page's containers leave of it. Undefined: all of it. */
function clipOf(el: Element, r: Rect, clips: Clips): Rect | undefined {
  const edges = clipsOf(el.parentElement, clips);
  if (!edges) return undefined;
  const left = Math.max(r.x, edges[0]), top = Math.max(r.y, edges[1]), right = Math.min(r.x + r.w, edges[2]), bottom = Math.min(r.y + r.h, edges[3]);
  const clip = { x: Math.round(left), y: Math.round(top), w: Math.round(right - left), h: Math.round(bottom - top) };
  return clip.w >= r.w && clip.h >= r.h ? undefined : clip;
}

const POINTS = [[0.5, 0.5], [0.3, 0.3], [0.5, 0.3], [0.7, 0.3], [0.3, 0.5], [0.7, 0.5], [0.3, 0.7], [0.5, 0.7], [0.7, 0.7]] as const;

const SETTING = 'input[type="range"],input[type="checkbox"],input[type="radio"],select';
const BACK = /^\s*(?:[×✕✖⨯]|(?:close|back|done|return|cancel|apply|save|ok|назад|закрыть|готово|отмена|сохранить|вернуться|zurück|schließen|fertig|retour|fermer|volver|cerrar|listo)(?![\p{L}]))/iu;

const GO = /^\s*(?:start|play|resume|continue|new game|begin|enter|deploy|старт|начать|играть|продолжить|новая игра|в игру|spielen|starten|weiter|fortsetzen|jouer|commencer|continuer|reprendre|jugar|empezar|comenzar|continuar|iniciar|jogar)(?![\p{L}])/iu;
const WORD = /\p{L}{2}/u;
/** It is no button to the browser, but the word on it starts the game. */
export function saysGo(el: Element): boolean { const says = saysOf(el); return says.length < 40 && GO.test(says); }
/** What a button says, without the key of a pad or a keyboard that the page has drawn beside it in a piece of its own: "A" and "Start from here", "Start" and "Space". */
function saysOf(b: Element): string {
  const all = b.textContent ?? '', bare = withoutKeys(b);
  if (bare !== null) return bare;
  let first: Node = b;
  while (first.nodeType === 1) {
    const next = [...first.childNodes].find((n) => (n.nodeType === 1 || n.nodeType === 3) && n.textContent?.trim());
    if (!next) return all;
    first = next;
  }
  const key = first.parentNode === b ? '' : first.textContent!.trim();
  return key && key.length < 3 && WORD.test(all.trim().slice(key.length)) ? all.trim().slice(key.length) : all;
}
/** Without what stands in a `<kbd>`, or "Start" and "Space" would be one word. Null: there is none, or the button is nothing but a key. */
function withoutKeys(b: Element): string | null {
  if (!b.querySelector('kbd')) return null;
  const bare = b.cloneNode(true) as Element;
  for (const key of bare.querySelectorAll('kbd')) key.replaceWith(' ');
  return WORD.test(bare.textContent ?? '') ? bare.textContent!.trim() : null;
}
const AGAIN = /(?<!\p{L})(?:again|re-?start|retry|rematch|next (?:level|race|round|stage|track|mission|lap)|new (?:game|run|race)|ещ[её] раз|заново|nochmal|rejouer|otra vez|de novo)(?!\p{L})/iu;
/** The result, somewhere at the side: a panel with something to read, and a button to go on with. */
function isResult(win: Window & typeof globalThis, button: Element, width: number, height: number): boolean {
  for (let el = button.parentElement; el && el !== win.document.body; el = el.parentElement) {
    if (alphaOf(win.getComputedStyle(el).backgroundColor) < 0.5) continue;
    const r = el.getBoundingClientRect(), pressed = [...el.querySelectorAll('button,a[href],[role="button"]')].reduce((n, b) => n + (b.textContent ?? '').trim().length, 0);
    return r.width * r.height > width * height * 0.03 && r.height > button.getBoundingClientRect().height * 2.5 && (el.textContent ?? '').trim().length - pressed > 20;
  }
  return false;
}

/** One back, one on, and a button that takes what is shown: the player chooses the car or the hero, who stands in the game's own picture. Nobody does that while playing. */
function picksOne(buttons: Element[], usable: (el: Element) => boolean): boolean {
  const has = (is: RegExp): boolean => buttons.some((b) => (is.test(saysOf(b)) || is.test(b.getAttribute('aria-label') ?? '')) && usable(b));
  return has(NEXT) && has(PREVIOUS) && buttons.some((b) => (GO.test(saysOf(b)) || TAKE.test(saysOf(b))) && usable(b));
}
const NEXT = /^\s*(?:next(?!\p{L})|след|[❯›»▶►→>]\s*$)/iu, PREVIOUS = /^\s*(?:prev|пред|[❮‹«◀◄←<]\s*$)/iu;
const TAKE = /^\s*(?:race|drive|ride|fly|fight|launch|select|choose|confirm|гонка|ехать|выбрать|в бой)(?!\p{L})/iu;

/** A title beside the game's picture: a large part of the window that keeps the mouse from the game, with the button that starts it and another as large, however they stand. */
function isTitle(win: Window & typeof globalThis, start: Element, others: Array<{ b: Element; r: DOMRect }>, width: number, height: number): boolean {
  const tall = (r: DOMRect): boolean => r.height >= height * LIST.tall;
  if (!tall(start.getBoundingClientRect())) return false;
  let card = start.parentElement;
  while (card && !/^(?:fixed|absolute)$/.test(win.getComputedStyle(card).position)) card = card.parentElement;
  if (!card || card === win.document.body || card.querySelector('canvas') || win.getComputedStyle(card).pointerEvents === 'none') return false;
  const { width: w, height: h } = card.getBoundingClientRect();
  return w * h > width * height * TITLE && others.some(({ b, r }) => card.contains(b) && tall(r));
}
const TITLE = 0.15; // of the window

/** The name of the game in large letters and a button under it: it has not begun, and while it is played nobody needs its name that large. Either the words are
 * the page's own name, then the button may say anything ("Walk in", "Set sail"), or it is a button that starts, on one sheet with them over the game. */
function hasName(win: Window & typeof globalThis, list: Array<{ b: Element; r: DOMRect }>, sheet: Element | null | undefined, height: number): boolean {
  const { document: doc } = win, bare = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const large = (el: Element): boolean => parseFloat(win.getComputedStyle(el).fontSize) >= height * NAME;
  const over = (el: Element, under: typeof list): boolean => {
    const h = el.getBoundingClientRect();
    return h.bottom > 0 && h.top < height && under.some(({ r }) => r.top >= h.top + h.height / 2 && r.left < h.right && r.right > h.left) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const starts = sheet ? list.filter(({ b, r }) => r.height >= height * LIST.tall && sheet.contains(b) && GO.test(saysOf(b))) : [];
  if (starts.length && [...sheet!.querySelectorAll('*')].some((el) => [...el.childNodes].some((n) => n.nodeType === 3 && WORD.test(n.nodeValue ?? '')) && large(el) && over(el, starts))) return true;
  const names = new Set([doc.title, ...doc.title.split(/\s*[|–—:·•,]\s*|\s+-\s+/)].map(bare).filter((n) => n.length > 2)), any = names.size ? list.filter(({ r }) => r.height >= height * NAME / 2) : [];
  return any.length > 0 && [...doc.querySelectorAll('h1,h2,[class*="title" i],[class*="logo" i],[id*="title" i]')].some((el) =>
    (el.textContent ?? '').length <= 80 && names.has(bare(el.textContent ?? '')) && [el, ...el.querySelectorAll('*')].some(large) && over(el, any));
}
const NAME = 0.05; // of the window's height: a name in the corner of a game is smaller

const ROWS = 0.04; // of the window: a row of small buttons at the edge of a game takes less
const GAP = 0.2; // of the window: no list is torn apart that far, but a HUD has its news above and the ship below at the same edge
const BROAD = 0.2; // of the window: two buttons as large as this leave nothing to play with, wherever they stand
/** What lies over all of the game, seen or not, and keeps the mouse from it. */
function sheetOf(win: Window & typeof globalThis, width: number, height: number): Element | null {
  for (const el of win.document.elementsFromPoint(width / 2, height / 2)) {
    if (el.localName === PANEL_TAG) continue;
    const r = el.getBoundingClientRect();
    if (r.width < width * 0.9 || r.height < height * 0.9) continue;
    return el.localName === 'canvas' || el.querySelector('canvas') || el === win.document.body || el === win.document.documentElement ? null : el;
  }
  return null;
}

/** What stands one below the other from `first` on, up to the first large gap. */
function columnFrom<T extends { r: DOMRect }>(first: DOMRect, list: T[], gap: number): T[] {
  let end = first.bottom;
  return list.filter(({ r }) => Math.abs(r.left - first.left) < 4 && r.top >= first.top).sort((a, b) => a.r.top - b.r.top)
    .filter(({ r }) => { if (r.top - end > gap) return false; end = Math.max(end, r.bottom); return true; });
}

/**
 * A menu that leaves the middle to the game: it is a list of large things to press, or it has a button that starts or goes on, among others. Or a panel at the side, for the
 * player to see in the game what its settings change. A HUD has nothing to set but the volume, and nothing to close.
 */
function hasPanel(win: Window & typeof globalThis, width: number, height: number): boolean {
  const { document: doc } = win;
  if (doc.pointerLockElement) return false; // the mouse turns the view
  const usable = (el: Element): boolean => {
    const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (r.width < 4 || r.height < 4 || x < 0 || y < 0 || x > width || y > height || el.matches(':disabled')) return false;
    const top = doc.elementsFromPoint(x, y).find((e) => e.localName !== PANEL_TAG);
    return !!top && (el.contains(top) || (el as HTMLInputElement).labels?.[0]?.contains(top) === true) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  // The game asks who is playing and waits, however small the field is: nobody types a name while playing.
  for (const el of doc.querySelectorAll('input')) if (asksName(el) && usable(el)) return true;
  const buttons = [...doc.querySelectorAll('button,a[href],[role="button"]')], texts = buttons.filter((b) => WORD.test(b.textContent ?? ''));
  if (texts.some((b) => GO.test(saysOf(b)) && usable(b))) {
    let n = 0;
    for (const b of texts) if (usable(b) && ++n > 2) return true;
  }
  if (texts.some((b) => AGAIN.test(saysOf(b)) && usable(b) && isResult(win, b, width, height))) return true;
  // Words right on the game's picture, with no panel behind them: the page has put the keys on "Ride again", beside other words to choose from. A click alone,
  // on "Restart" in a row of tools, leaves no such mark.
  const on = doc.activeElement;
  if (on && texts.includes(on) && AGAIN.test(saysOf(on)) && on.matches(':focus-visible') && usable(on) && texts.filter((b) => b !== on && usable(b)).length > 1) return true;
  if (picksOne(buttons, usable)) return true;
  // What is written on a button may be a picture, or a part of the game's own: then only its label says what it is.
  const named = buttons.filter((b) => WORD.test(b.textContent ?? '') || WORD.test(b.getAttribute('aria-label') ?? ''));
  const sheet = sheetOf(win, width, height), list = named.filter(usable).map((b) => ({ b, r: b.getBoundingClientRect() }));
  if (list.length > 1 && list.reduce((n, { r }) => n + r.width * r.height, 0) > width * height * BROAD) return true;
  // Two are a list if one of them starts the game: "Play", "Watch a demo".
  const large = (some: typeof list) => some.length > (some.some(({ b }) => GO.test(saysOf(b))) ? 1 : 2) && some.reduce((n, { r }) => n + r.width * r.height, 0) > width * height * ROWS;
  // Without a sheet the mouse still reaches the game between them: only what stands one below the other is a list then, and not what a finger plays with.
  if ((sheet && large(list.filter(({ b }) => sheet.contains(b)))) || list.some(({ r }) => large(columnFrom(r, list, height * GAP)))) return true;
  if (list.some(({ b }) => GO.test(saysOf(b)) && isTitle(win, b, list.filter((x) => x.b !== b), width, height))) return true;
  if (hasName(win, list, sheet, height)) return true;
  let settings = 0;
  for (const el of doc.querySelectorAll(SETTING)) if (usable(el) && ++settings > 2) return true;
  if (!settings) return false;
  return buttons.some((b) => (BACK.test(saysOf(b)) || BACK.test(b.getAttribute('aria-label') ?? '')) && usable(b));
}

/** The page says itself that nothing but this can be used now, and it is there: what fills it may look like a game, as a large map does. */
function saysModal(win: Window & typeof globalThis): boolean {
  const { document: doc, innerWidth: width, innerHeight: height } = win;
  return [...doc.querySelectorAll('[aria-modal="true"]')].some((el) => {
    const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (!r.width || !r.height || x < 0 || y < 0 || x > width || y > height || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    return el.contains(doc.elementsFromPoint(x, y).find((e) => e.localName !== PANEL_TAG) ?? null);
  });
}

/**
 * Pages without a profile: is this a menu? A menu lies between the player and the game: over the middle of the window there is something
 * to see or to press. A HUD stays at the edges, or lets the mouse through. Undefined: the page has no picture there.
 */
export function guessMenu(win: Window & typeof globalThis, l: Layout): boolean | undefined {
  if (l.dialog || saysModal(win)) return true;
  const { width, height } = l;
  const middle = (r: Rect) => { const x = r.x + r.w / 2, y = r.y + r.h / 2; return x > width * 0.25 && x < width * 0.75 && y > height * 0.25 && y < height * 0.75; };
  if (l.boxes.some((b) => !b.own && b.kind === 'selected' && !b.mark && middle(b))) return true;
  let games = 0;
  const covered = POINTS.map(([x, y]) => {
    for (const el of win.document.elementsFromPoint(x * width, y * height)) {
      if (el.localName === PANEL_TAG) continue;
      const large = el.localName === 'canvas' && el.clientWidth > width * 0.5 && el.clientHeight > height * 0.5;
      if (large) { games++; return false; }
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const pressed = el.closest('button,a[href],[role="button"]');
      if (pressed && isMark(pressed, win)) continue;
      const cs = win.getComputedStyle(el);
      if (cs.cursor === 'pointer' || el.matches('button,a[href],input,select,textarea,[role="button"]')) return true;
      if (el !== win.document.body && el !== win.document.documentElement && (alphaOf(cs.backgroundColor) > 0.2 || cs.backgroundImage !== 'none')) return true;
    }
    return false;
  });
  const n = covered.filter(Boolean).length;
  if (covered[0] || n >= 4) return true;
  if (findStartAsk(win)) return true;
  if (hasPanel(win, width, height)) return true;
  if (hasNewTry(win, l)) return true;
  if (hasChoice(win) || hasList(win, width, height) || hasTitledButton(win, width, height) || isKeyScreen(win, height)) return true;
  if (SIDES.some(([x, points]) => points.every((i) => covered[i]) && hasRows(win, x * width, height, width))) return true;
  // The mouse may go through the game's picture too: then it is not among what lies under a point.
  if (!games && ![...win.document.querySelectorAll('canvas')].some((c) => c.clientWidth > width * 0.5 && c.clientHeight > height * 0.5 && c.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) return undefined;
  // It lets the mouse through, but nobody could play behind it. A text of several lines comes in words: one shout across the window is no menu.
  const texts = l.items.filter((i) => !i.own && middle(i)), much = (some: TextItem[]) => some.reduce((n, i) => n + (i.backed ? 0.25 : 1), 0) > MANY;
  return much(texts) && much(texts.filter((i) => !isAside(win, l, i)));
}

/**
 * What the player has picked in the world, not in a list: the page moves the mark to where the thing is seen, in a layer that itself leaves the mouse to
 * the game. It may well be in the middle of the window, while the game goes on. What hangs on a small mark belongs to it: "Dock", under a station's name.
 */
function isMark(el: Element, win: Window & typeof globalThis): boolean {
  for (let e: Element | null = el; e?.parentElement; e = e.parentElement) {
    if (!(e instanceof win.HTMLElement) || !isShifted(e, win)) continue;
    const { width, height } = e.parentElement!.getBoundingClientRect();
    if (width && height && win.getComputedStyle(e.parentElement!).pointerEvents !== 'none') continue;
    if (e === el) return true;
    const r = e.getBoundingClientRect(), most = win.innerHeight * MARK;
    return r.width < most && r.height < most;
  }
  return false;
}
/** Moved by `transform`, along both sides of the window: left and top alone may be where the page has put a button of its menu for good. */
function isShifted({ style }: HTMLElement, win: Window & typeof globalThis): boolean {
  const at = movedLabel({ style: { transform: style.transform, left: '', top: '', marginLeft: '', marginTop: '' } } as HTMLElement, win);
  return !!at && !!at[4] && !!at[5];
}
const MARK = 0.1; // of the window's height: a panel that the page has moved has its list in it

const SIDES = [[0.3, [1, 4, 6]], [0.7, [3, 5, 8]]] as const; // of POINTS
/**
 * A list of things to press that are no buttons to the browser: rows of words, one below the other, on a panel that covers this side from top to
 * bottom. They must be large: a HUD may have a list of tasks or players there, but it leaves the game most of the window.
 */
function hasRows(win: Window & typeof globalThis, x: number, height: number, width: number): boolean {
  const rows = new Set<Element>();
  for (let y = 0.05; y < 1; y += 0.05) {
    let el = win.document.elementsFromPoint(x, y * height).find((e) => e.localName !== PANEL_TAG) ?? null;
    if (!el || win.getComputedStyle(el).cursor !== 'pointer') continue;
    // What is in a row has the row's cursor.
    while (el.parentElement && win.getComputedStyle(el.parentElement).cursor === 'pointer') el = el.parentElement;
    if (WORD.test(el.textContent ?? '')) rows.add(el);
  }
  const all = [...rows].map((el) => el.getBoundingClientRect());
  return all.some(({ left }) => {
    const list = all.filter((r) => Math.abs(r.left - left) < 4);
    return list.length > 2 && list.reduce((n, r) => n + r.width * r.height, 0) > width * height * BROAD;
  });
}

/** Buttons of which one is always pressed in, with their words: a player chooses the side or the difficulty there. Nobody does that in the middle of the game, wherever they stand. */
function hasChoice(win: Window & typeof globalThis): boolean {
  const groups = new Map<string, number>(), sees = { opacityProperty: true, visibilityProperty: true };
  for (const input of win.document.querySelectorAll<HTMLInputElement>('input[type="radio"]:enabled')) {
    // The round button itself is often hidden, and the words are what one presses.
    const label = input.labels?.[0] ?? input, r = label.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (!r.width || !r.height || x < 0 || y < 0 || x > win.innerWidth || y > win.innerHeight || !label.checkVisibility(sees) || label.closest('[inert]')) continue;
    const n = (groups.get(input.name) ?? 0) + 1;
    if (n >= CHOICES) return true;
    groups.set(input.name, n);
  }
  return false;
}

const LIST = { rows: 5, tall: 0.05 }; // of the window's height, from one row to the next: a row of tools is smaller
/**
 * Large buttons with words, one under another, and the page has put the keys' focus on one of them: a list to choose from, wherever it stands.
 * Some start menus are only that, at the side of the game's picture.
 */
function hasList(win: Window & typeof globalThis, width: number, height: number): boolean {
  const ROW = 'button:enabled,a[href],[role="button"],[role="menuitem"]', at = win.document.activeElement;
  if (!at?.matches(ROW)) return false;
  const first = at.getBoundingClientRect(), lined: DOMRect[] = [];
  for (const b of win.document.querySelectorAll<HTMLElement>(ROW)) {
    const r = b.getBoundingClientRect(), y = r.y + r.height / 2;
    // Some pages move the row that is chosen a little to the side: it is still one of them.
    if (!r.width || Math.abs(r.x - first.x) > Math.max(width * 0.01, first.height) && Math.abs(r.x + r.width / 2 - first.x - first.width / 2) > width * 0.01) continue;
    if (r.height < height * LIST.tall || y < 0 || y > height || !/\p{L}{2}/u.test(b.textContent ?? '') || b.closest('[inert]')) continue;
    if (b.checkVisibility({ opacityProperty: true, visibilityProperty: true })) lined.push(r);
  }
  // The others stand in one line among themselves, or each is somewhere of its own.
  const inLine = (a: DOMRect, b: DOMRect) => Math.abs(a.x - b.x) <= width * 0.01 || Math.abs(a.x + a.width / 2 - b.x - b.width / 2) <= width * 0.01;
  return lined.some((one) => {
    const rows = lined.filter((r) => inLine(r, one) || inLine(r, first) && r.y === first.y).map((r) => r.y + r.height / 2).sort((a, b) => a - b);
    return rows.filter((y, i) => !i || y - rows[i - 1]! >= height * LIST.tall).length >= LIST.rows;
  });
}

const LAST = 0.8; // of the window's height: what is lower belongs to the HUD
/** What a button says, or its label where the page has drawn the letters: such letters are no text. */
const namedBy = (b: Element): string => (/\p{L}{2}/u.test(b.textContent ?? '') ? saysOf(b) : b.getAttribute('aria-label') ?? '');
/** "22 m", large, and "Run again" right under it: the run is over, also where no panel lies behind the words and the keys' focus is elsewhere. */
function hasNewTry(win: Window & typeof globalThis, l: Layout): boolean {
  const { width, height } = l, b = askingButton(win, width, height, (b) => AGAIN.test(namedBy(b)));
  if (!b) return false;
  const r = b.getBoundingClientRect(), mid = r.x + r.width / 2;
  if (r.bottom >= height * LAST) return false;
  const heads = (x: number, y: number, w: number, h: number) => y + h <= r.top + 1 && r.top - y < height * TITLED.apart && Math.abs(x + w / 2 - mid) < width * ASKS.aside;
  if (l.items.some((i) => !i.own && !b.contains(l.from?.get(i) ?? null) && i.size >= height * TITLED.title && heads(i.x, i.y, i.w, i.h))) return true;
  return [...win.document.querySelectorAll('[role="img"][aria-label],h1[aria-label],h2[aria-label],h3[aria-label]')].some((e) => {
    const t = e.getBoundingClientRect();
    return t.height >= height * TITLED.title && t.width < width * 0.9 && /[\p{L}\d]/u.test(e.getAttribute('aria-label') ?? '') && heads(t.x, t.y, t.width, t.height) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  });
}

const TITLED = { title: 0.04, button: 0.04, apart: 0.5, aligned: 0.02 }; // of the window's height, the last one of its width
/**
 * A large heading, and under it the button that the page has put the keys' focus on: "Paused", "Go on". Nothing else has to say that it is a menu,
 * not even a panel behind it: it may stand right on the game's picture, at its side, with one button only. What a HUD is headed with is small.
 */
function hasTitledButton(win: Window & typeof globalThis, width: number, height: number): boolean {
  const b = win.document.activeElement;
  if (!b?.matches('button:enabled,a[href],[role="button"]') || !/\p{L}{2}/u.test(b.textContent ?? '') || b.closest('[inert]')) return false;
  const shows = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }), r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  if (r.height < height * TITLED.button || !shows(b)) return false;
  if (!b.contains(win.document.elementsFromPoint(x, y).find((e) => e.localName !== PANEL_TAG) ?? null)) return false;
  return [...win.document.querySelectorAll('h1,h2,h3,[role="heading"]')].some((h) => {
    // Drawn letters are no text: such a heading says in its label what it is.
    if (!/\p{L}{2}/u.test(h.textContent?.trim() || h.getAttribute('aria-label') || '') || parseFloat(win.getComputedStyle(h).fontSize) < height * TITLED.title || !shows(h)) return false;
    const t = h.getBoundingClientRect(), near = width * TITLED.aligned;
    return t.bottom > 0 && t.bottom <= r.top + 1 && r.top - t.bottom < height * TITLED.apart && (Math.abs(t.x - r.x) < Math.max(near, r.height) || Math.abs(t.x + t.width / 2 - x) < near);
  });
}

/**
 * A page's list of its keys, opened from a menu: a large heading, the keys, and the one word that leads back. The keys look like the hints of a game that goes on, but
 * a game that shows its keys during play has no large way back below them.
 */
function isKeyScreen(win: Window & typeof globalThis, height: number): boolean {
  const { document: doc } = win, shows = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  if (doc.querySelectorAll('kbd').length < KEYS) return false;
  return [...doc.querySelectorAll('button:enabled,a[href],[role="button"]')].some((b) => {
    if (!WORD.test(b.textContent ?? '') || !BACK.test(saysOf(b)) || b.closest('[inert]') || !shows(b)) return false;
    const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (r.height < height * TITLED.button || !b.contains(doc.elementsFromPoint(x, y).find((e) => e.localName !== PANEL_TAG) ?? null)) return false;
    let screen = b.parentElement;
    while (screen && screen !== doc.body && !screen.querySelector('h1,h2,h3,[role="heading"]')) screen = screen.parentElement;
    if (!screen || screen === doc.body) return false;
    const above = (e: Element) => { const { height: h, bottom } = e.getBoundingClientRect(); return h > 0 && bottom <= r.top + 1 && shows(e); };
    return [...screen.querySelectorAll('h1,h2,h3,[role="heading"]')].some((h) => above(h) && parseFloat(win.getComputedStyle(h).fontSize) >= height * TITLED.title)
      && [...screen.querySelectorAll('kbd')].filter(above).length >= KEYS;
  });
}
const KEYS = 4;

const CHOICES = 3; // two are a switch, which may stand in the HUD
const MANY = 5; // texts
const NOTE = 0.1; // of the window: a message is smaller
const ROW = 0.2; // of its height: a row of hints with the picture of each key above its word
/** The button or the key that a hint begins with: "RT Punch", "D-pad ↑ Hook", "L stick Walk". */
const SIGN = /^(?:[a-z0-9]|[lr][bt123]|[lr]s|[lr] ?stick|d-?pad.{0,3}|view|menu|select|start|esc|tab|shift|ctrl|alt|space|enter|wasd|[lrm]mb|f\d\d?|[↑↓←→△○□✕ ]+|(?:left|right) (?:stick|grip|trigger)|(?:(?:left|right|hold|mouse) ?)?(?:click|drag|mouse)(?: ?(?:[+&]|and) ?(?:drag|move))?)$/i;
/** Part of a row of hints, "RT Punch  A Jump  Y Get in" on one line: a game shows it for a while during play, and there are as many words in it as in a menu. */
function isHint(el: Element, height: number): boolean {
  for (let row = el.parentElement, up = 0; row && up < 3; row = row.parentElement, up++) {
    const hints = [...row.children].filter((c) => {
      let first: Node = c;
      for (let next: Node | undefined = c; next; next = [...next.childNodes].find((n) => n.textContent?.trim())) first = next;
      const sign = first.textContent!.trim();
      return first.nodeType === 3 && SIGN.test(sign) && WORD.test(c.textContent!.trim().slice(sign.length));
    });
    if (hints.length > 2 && hints.length > row.childElementCount / 2) {
      const r = row.getBoundingClientRect();
      return r.height < height * NOTE || (r.height < height * ROW && r.width > r.height * 4);
    }
  }
  return false;
}
/**
 * A text that reaches the middle, but does not stand between the player and the game: part of a small message at the side, the key on a button that says what it does,
 * or what is written at a thing of the world: a picked station has its name, how far it is and the keys for it, wherever it is seen.
 */
function isAside(win: Window & typeof globalThis, { from, width, height }: Layout, item: TextItem): boolean {
  const el = from?.get(item);
  if (!el) return false;
  if ((item.key ?? item.text).length === 1 && WORD.test(el.closest('button,a[href],[role="button"]')?.textContent ?? '')) return true;
  if (isMark(el, win)) return true;
  if (isHint(el, height)) return true;
  let card: Element | null = el;
  while (card && !/^(?:fixed|absolute)$/.test(win.getComputedStyle(card).position)) card = card.parentElement;
  if (!card) return false;
  const r = card.getBoundingClientRect(), x = (r.x + r.width / 2) / width;
  return r.width * r.height < width * height * NOTE && (x < 0.25 || x > 0.75);
}

/** What lies over the game where a menu would, and the texts there. What lets the mouse through is seen by its texts only. */
export function sightOf(win: Window & typeof globalThis, l: Layout): Sight {
  const { width, height } = l, over = POINTS.map(([x, y]) => {
    const el = win.document.elementsFromPoint(x * width, y * height).find((e) => e.localName !== PANEL_TAG && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    return el && el.localName !== 'canvas' && el !== win.document.body && el !== win.document.documentElement && !el.querySelector('canvas') ? el : null;
  });
  const texts = l.items.filter((i) => { const x = i.x + i.w / 2, y = i.y + i.h / 2; return !i.own && x > width * 0.25 && x < width * 0.75 && y > height * 0.25 && y < height * 0.75; }).length;
  return { over, texts, button: askingButton(win, width, height) };
}

const ASKS = { wide: 0.08, tall: 0.03, above: 0.25, aside: 0.12 }; // of the window; what is at its edges belongs to the HUD
/** A button of the page with words on it, about the middle from side to side, that a click would reach. */
function askingButton(win: Window & typeof globalThis, width: number, height: number, asks = (b: Element) => /\p{L}{2}/u.test(b.textContent ?? '')): Element | null {
  for (const b of win.document.querySelectorAll<HTMLElement>('button:enabled,[role="button"]:not([aria-disabled="true"])')) {
    const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (r.width < width * ASKS.wide || r.height < height * ASKS.tall || Math.abs(x / width - 0.5) > ASKS.aside || y < height * ASKS.above || y > height) continue;
    if (!asks(b) || !b.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (b.contains(win.document.elementsFromPoint(x, y).find((e) => e.localName !== PANEL_TAG) ?? null)) return b;
  }
  return null;
}

/** Is the page showing a menu, or is it the HUD during play? `menu`: the site's profile knows, no need to guess. `pictures`: the HUD has some, even if there is no text. */
export function chooseContent(l: Layout, o: { hud: boolean; settingsOpen: boolean; mouseActive: boolean; menu?: boolean; pictures?: boolean }): Content {
  if (o.settingsOpen) return { state: 'menu', items: l.items.filter((i) => i.own), boxes: l.boxes.filter((b) => b.own) };
  const items = l.items.filter((i) => !i.own);
  const menu = o.menu ?? (items.length > 10 || l.boxes.some((b) => b.kind === 'selected'));
  if (o.mouseActive || l.dialog || menu) {
    return { state: 'menu', items: l.items, boxes: l.boxes, ...(l.wide?.length && { wide: l.wide }) };
  }
  if (!o.hud || !(items.length || o.pictures)) return { state: 'empty', items: [], boxes: [] };
  return { state: 'hud', items, boxes: withoutFilmBars(l.boxes.filter((b) => !b.own), items, l) };
}

const BAR = { least: 0.03, most: 0.25 }; // of the window's height

const isBlack = (color: string): boolean => alphaOf(color) >= 0.85 && (plainColors(color).match(/[\d.]+/g) ?? []).slice(0, 3).every((c) => +c <= 24);

/** The two black bars that make a flat screen look like a film. In front of the world they would be two planks in the air. */
export function withoutFilmBars(boxes: Box[], items: readonly TextItem[], { width, height }: { width: number; height: number }): Box[] {
  const bars = boxes.filter((b) => b.kind === 'plate' && !b.cut && !b.edge && b.color && isBlack(b.color) && b.x <= 1 && b.x + b.w >= width - 1 && b.h >= height * BAR.least && b.h <= height * BAR.most);
  const top = bars.filter((b) => b.y <= 1), bottom = bars.filter((b) => b.y + b.h >= height - 1), [a, z] = [top[0], bottom[0]];
  if (!a || !z || top.length > 1 || bottom.length > 1 || Math.abs(a.h - z.h) > Math.max(2, height * 0.01)) return boxes;
  // Strips that hold something are a part of the HUD; "skip" may stand on one of a film's.
  const empty = (bar: Box) => ![...items, ...boxes.filter((b) => b !== a && b !== z)].some((i) => overlap(i, bar));
  return empty(a) || empty(z) ? boxes.filter((b) => b !== a && b !== z) : boxes;
}

/** What is on a part of the picture, px of the page. Texts and boxes reach a little over their edges. */
export function contentIn(content: Content, part: Rect): Content {
  const near = (r: Rect) => {
    const m = 16 + (r.w + r.h) * 0.1;
    return r.x - m < part.x + part.w && r.x + r.w + m > part.x && r.y - m < part.y + part.h && r.y + r.h + m > part.y;
  };
  const out: Content = { state: content.state, items: content.items.filter(near), boxes: content.boxes.filter(near) };
  const pictures = content.pictures?.filter(near);
  if (pictures?.length) out.pictures = pictures;
  const wide = content.wide?.filter(near);
  if (wide?.length) out.wide = wide;
  const drawings = content.drawings?.filter((d) => near(d.open ?? d));
  if (drawings?.length) out.drawings = drawings;
  return out;
}

/** A colour in the shape of a picture. */
function paintCut(ctx: CanvasRenderingContext2D, box: Rect, cut: Cut, color: string, s: number): void {
  const w = Math.ceil(cut.w * s), h = Math.ceil(cut.h * s), sheet = w > 0 && h > 0 ? new OffscreenCanvas(w, h) : null, c = sheet?.getContext('2d');
  if (!sheet || !c) return;
  c.drawImage(cut.canvas, cut.from.x, cut.from.y, cut.from.w, cut.from.h, 0, 0, w, h);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = color;
  c.fillRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath(); ctx.rect(box.x * s, box.y * s, box.w * s, box.h * s); ctx.clip();
  ctx.transform(...cut.turn, (box.x + cut.x) * s, (box.y + cut.y) * s);
  ctx.drawImage(sheet, -w / 2, -h / 2);
  ctx.restore();
}

/** The backing of what is dark. */
const LIGHT = 'rgba(255,255,255,0.75)';

/** Where a message is, a fraction of the height of the picture. */
export const MESSAGE_AT = 0.18;

/** As much of a text as there is room for, and dots after it, as the page shows it. */
function withDots(ctx: CanvasRenderingContext2D, text: string, room: number): string {
  let n = Math.min(text.length, Math.ceil(text.length * room / (ctx.measureText(text).width || 1)) + 2);
  while (n > 0 && ctx.measureText(text.slice(0, n).trimEnd() + '…').width > room) n--;
  return text.slice(0, n).trimEnd() + '…';
}

/** `whole`: size of the whole picture, `part`: where the canvas is on it, pixels. */
export function drawPageUi(
  ctx: CanvasRenderingContext2D, view: Rect, content: Content, message: string, backdrop: 'none' | 'frame' | 'solid',
  { width, height }: { width: number; height: number } = ctx.canvas, part: { x: number; y: number } = { x: 0, y: 0 },
): void {
  const s = width / view.w;
  const pad = 10 * s;
  const shape = (x: number, y: number, w: number, h: number, r: number) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
  /** `least`: how round a plain one is at the least, px of the canvas. */
  const shapeBox = (b: Box, least = 0) => {
    const round = (b.round ?? 0) * s;
    if (b.outline) traceOutline(ctx, b.outline, b.x * s, b.y * s, b.w * s, b.h * s, b.trimmed ? 0 : round);
    else shape(b.x * s, b.y * s, b.w * s, b.h * s, Math.max(least, Math.min(round, (b.h / 2) * s)));
  };
  const edgeBox = (b: Box) => { // of the shape that is there now
    if (!b.edge) return;
    ctx.strokeStyle = b.edge; ctx.lineWidth = 2 * s;
    if (!b.trimmed) return ctx.stroke();
    ctx.save(); ctx.clip(); ctx.lineWidth = 4 * s; shape(b.x * s, b.y * s, b.w * s, b.h * s, 0); ctx.stroke(); ctx.restore();
  };
  const toView = () => ctx.setTransform(1, 0, 0, 1, -view.x * s - part.x, -view.y * s - part.y);
  const toPicture = () => ctx.setTransform(1, 0, 0, 1, -part.x, -part.y);
  const leave = (all: Rect, r: Rect) => { // the part of `all` under `r` stays as it is
    const x = Math.max(all.x, r.x), y = Math.max(all.y, r.y), w = Math.min(all.x + all.w, r.x + r.w) - x, h = Math.min(all.y + all.h, r.y + r.h) - y;
    if (w <= 0 || h <= 0) return;
    ctx.beginPath(); ctx.rect(all.x * s, all.y * s, all.w * s, all.h * s); ctx.rect(x * s, y * s, w * s, h * s); ctx.clip('evenodd');
  };
  const fillBox = ({ x, y, color, gauge, fade }: Box) => { // the shape that is there now
    const plain = gauge ? gauge.under : fade ? fade.under : color;
    if (plain) { ctx.fillStyle = plain; ctx.fill(); }
    for (const g of fade?.layers ?? []) paintGauge(ctx, g, x, y, s);
    if (gauge) paintGauge(ctx, gauge, x, y, s);
  };
  const uncovered = (b: Box | TextItem, draw: () => void) => {
    const light = 'light' in b ? b.light : undefined;
    if (!b.without && light === undefined) return draw();
    ctx.save();
    if (light !== undefined) ctx.globalAlpha *= light;
    for (const r of b.without ?? []) leave({ x: b.x - 16, y: b.y - 16, w: b.w + 32, h: b.h + 32 }, r); // with its edge
    draw();
    ctx.restore();
  };
  const paint = (pictures: Picture[] = []) => {
    for (const p of pictures) {
      ctx.save();
      if (p.opacity !== undefined) ctx.globalAlpha = p.opacity;
      if (p.round) { shape(p.x * s, p.y * s, p.w * s, p.h * s, p.round * s); ctx.clip(); }
      if (p.clip) { ctx.beginPath(); ctx.rect(p.clip.x * s, p.clip.y * s, p.clip.w * s, p.clip.h * s); ctx.clip(); }
      const a = p.h * (p.hole ?? 0);
      for (const r of [...(a ? [{ x: p.x + (p.w - a) / 2, y: p.y + (p.h - a) / 2, w: a, h: a }] : []), ...(p.without ?? [])]) {
        leave(p, r);
      }
      if (p.back) { ctx.fillStyle = p.back; ctx.fillRect(p.x * s, p.y * s, p.w * s, p.h * s); }
      if (p.tint) { ctx.fillStyle = p.tint.color; ctx.fillRect(p.x * s, p.y * s, p.w * s, p.h * s); ctx.globalCompositeOperation = p.tint.blend; }
      if (p.from) ctx.drawImage(p.canvas, p.from.x, p.from.y, p.from.w, p.from.h, p.x * s, p.y * s, p.w * s, p.h * s);
      else ctx.drawImage(p.canvas, p.x * s, p.y * s, p.w * s, p.h * s);
      if (p.tint) ctx.globalCompositeOperation = 'source-over';
      if (p.shade) { ctx.fillStyle = p.shade; ctx.fillRect(p.x * s, p.y * s, p.w * s, p.h * s); }
      ctx.restore();
    }
  };
  const inside = (i: Rect, b: Rect) => i.x >= b.x - 2 && i.y >= b.y - 2 && i.x + i.w <= b.x + b.w + 2 && i.y + i.h <= b.y + b.h + 2;
  const buttons = content.boxes.filter((b) => b.kind === 'button'), onButton = (d: Rect) => buttons.some((b) => inside(d, b)); // its icon: the colour of the button goes behind it
  const badges = new Set<Box>(), before: Box[] = []; // plates on a button come after it on the page: the letter of a class on a card, the knob of a switch
  for (const b of content.boxes) if (b.kind === 'button') before.push(b); else if (b.kind === 'plate' && !b.cut && !b.over && before.some((o) => inside(b, o))) badges.add(b);
  const frames = buttons.filter((b) => b.edge && !b.color); // only an edge: what makes its words readable fills it
  const lighter = new Map<Rect, string>();
  const plates = content.boxes.filter((b) => b.kind === 'plate' && !b.cut && !b.over), grounds = content.pictures?.filter((p) => p.ground && !p.behind && !onButton(p)) ?? [], front = content.pictures?.filter((p) => !p.behind && !grounds.includes(p));
  /** On something of the page that is dense enough to read on. */
  const stands = (i: Rect) => !!content.drawings?.some((d) => d.solid?.some((b) => inside(i, b))) || plates.some((b) => alphaOf(b.color ?? 'transparent') > 0.6 && inside(i, b)) || !!content.wide?.some((b) => b.thick > 0.6 && inside(i, b));
  const lay = (b: Box) => uncovered(b, () => {
    shapeBox(b);
    fillBox(b);
    edgeBox(b);
  });
  toPicture();
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, width, height);
  if (backdrop === 'solid') { ctx.fillStyle = 'rgba(10,12,16,0.88)'; shape(0, 0, width, height, 24); ctx.fill(); }
  else {
    if (backdrop === 'frame') { // the edges of the page: there may be nothing else to aim at
      ctx.fillStyle = 'rgba(10,12,16,0.25)'; ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 3;
      shape(2, 2, width - 4, height - 4, 20); ctx.fill(); ctx.stroke();
    }
    toView();
    // A backing behind each text, like subtitles. One big backing would turn a HUD in the corners into a grey window.
    const texts = [...content.boxes.filter((b) => b.kind === 'text'), ...content.items.filter((t) => !t.backed)], backed = new Set<Rect>();
    const backing = (i: Box | TextItem) => {
      if (backed.has(i) || stands(i) || frames.some((b) => inside(i, b))) return;
      backed.add(i);
      const grey = quiet(i.color ?? '');
      if (grey) for (const t of 'text' in i ? [i] : content.items) if (t === i || (t.backed && inside(t, i))) lighter.set(t, grey);
      ctx.fillStyle = !grey && isDark(i.color ?? '') ? LIGHT : 'rgba(0,0,0,0.55)';
      uncovered(i, () => { shape(i.x * s - pad, i.y * s - pad / 2, i.w * s + pad * 2, i.h * s + pad, 12); ctx.fill(); });
    };
    const ground = (p: Picture) => { for (const i of texts) if (inside(i, p)) backing(i); paint([p]); }; // the backing only shows where the picture lets it through
    content.wide?.forEach(lay);
    paint(content.pictures?.filter((p) => p.behind));
    const over = grounds.map((p) => plates.findLastIndex((b) => inside(p, b))); // the plate it lies on
    for (let i = -1; i < plates.length; i++) {
      if (i >= 0 && !badges.has(plates[i]!)) lay(plates[i]!);
      grounds.forEach((p, k) => { if (over[k] === i) ground(p); });
    }
    for (const b of content.boxes) if (b.cut && b.color) paintCut(ctx, b, b.cut, b.color, s);
    paint(front?.filter((p) => !p.src && !p.face));
    if (content.drawings) paintDrawings(ctx, content.drawings.filter((d) => !onButton(d)), s);
    for (const p of content.pictures ?? []) { // a dark icon of a light tab can't be seen against a night
      if (!p.ink || p.clip || !isDark(p.ink) || stands(p)) continue;
      ctx.fillStyle = LIGHT;
      shape(p.x * s - pad / 2, p.y * s - pad / 2, p.w * s + pad, p.h * s + pad, 12);
      ctx.fill();
    }
    texts.forEach(backing);
  }
  toView();
  const order: Box['kind'][] = ['button', 'bar', 'range', 'selected', 'check'];
  const lit = content.boxes.filter((o) => o.kind !== 'plate' && o.kind !== 'text').sort((a, c) => order.indexOf(a.kind) - order.indexOf(c.kind));
  const put = (b: Box) => uncovered(b, () => {
    const [x, y, w, h] = [b.x * s, b.y * s, b.w * s, b.h * s];
    const value = Math.max(0, Math.min(1, b.value ?? 0));
    if (b.kind === 'button') { shapeBox(b, 8);
      if (b.paper) { // its picture is there, or something as light has to be
        if (!content.pictures?.some((p) => inside(b, p) && p.w * p.h < b.w * b.h * 2)) { ctx.fillStyle = LIGHT; ctx.fill(); }
        if (b.color) fillBox(b);
      } else if (!frames.includes(b)) fillBox({ ...b, color: b.color ?? '#444' });
      else if (backdrop !== 'solid' && !stands(b)) {
        const words = content.items.filter((t) => inside(t, b)), first = words[0]?.color ?? '', grey = quiet(first);
        if (grey) for (const t of words) lighter.set(t, grey);
        ctx.fillStyle = !grey && isDark(first) ? LIGHT : 'rgba(0,0,0,0.55)';
        ctx.fill();
      }
      edgeBox(b);
      if (b.face) { const f = b.face; ctx.fillStyle = f.color; shape((b.x + f.x) * s, (b.y + f.y) * s, f.w * s, f.h * s, Math.min(f.round, f.h / 2) * s); ctx.fill(); }
    }
    else if (b.kind === 'bar') {
      const t = Math.max(h, 6 * s), top = y + (h - t) / 2;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; shape(x - 2 * s, top - 2 * s, w + 4 * s, t + 4 * s, t / 2); ctx.fill();
      if (value) { ctx.fillStyle = b.color ?? '#fff'; shape(x, top, w * value, t, t / 2); ctx.fill(); }
    } else if (b.kind === 'range') {
      const cy = y + h / 2, t = Math.max(4 * s, h * 0.18);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; shape(x, cy - t / 2, w, t, t / 2); ctx.fill();
      ctx.fillStyle = '#2a6df4'; shape(x, cy - t / 2, w * value, t, t / 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + w * value, cy, Math.max(7 * s, h * 0.32), 0, Math.PI * 2); ctx.fill();
    } else if (b.kind === 'selected') {
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.strokeStyle = 'rgba(255,200,90,0.95)'; ctx.lineWidth = 3 * s;
      shape(x - pad / 2, y - pad / 2, w + pad, h + pad, 14); ctx.fill(); ctx.stroke();
    } else {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * s;
      shape(x, y, w, h, 6); ctx.stroke();
      if (value) { ctx.fillStyle = '#ffc85a'; shape(x + w * 0.2, y + h * 0.2, w * 0.6, h * 0.6, 4); ctx.fill(); }
    }
  });
  lit.filter((b) => b.kind === 'button').forEach(put);
  if (backdrop !== 'solid') badges.forEach(lay);
  lit.filter((b) => b.kind !== 'button').forEach(put);
  if (backdrop !== 'solid' && content.drawings) paintDrawings(ctx, content.drawings.filter(onButton), s);
  paint(front?.filter((p) => p.src || p.face)); // icons are often inside buttons
  if (backdrop !== 'solid') content.boxes.filter((b) => b.over).forEach(lay);
  ctx.textBaseline = 'middle';
  const write = (i: TextItem) => {
    ctx.globalAlpha = Math.min(1, i.opacity);
    ctx.fillStyle = lighter.get(i) ?? i.color;
    ctx.font = `${i.style} ${i.weight} ${i.size * s}px ${i.family}`;
    ctx.letterSpacing = i.spacing * s + 'px';
    const { whole } = i, y = (i.y + i.h / 2) * s, most = (whole ?? i).w * s * 1.08 + 4;
    if (!whole) {
      const lean = i.slant ?? 0, aside = Math.min(i.w * 0.45, Math.abs(lean) * i.h / 2); // where it begins, half way up
      if (lean) ctx.transform(1, 0, lean, 1, -lean * y, 0);
      ctx.fillText(i.text, (i.x + aside) * s, y, (i.w - aside * 2) * s * 1.08 + 4);
      if (lean) toView();
      return;
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(i.x * s, (i.y - i.h) * s, i.w * s, i.h * 3 * s); ctx.clip();
    ctx.fillText(whole.dots ? withDots(ctx, i.text, (i.x + i.w - whole.x) * s) : i.text, whole.x * s, y, most);
    ctx.restore();
  };
  for (const i of content.items) uncovered(i, () => write(i));
  if (message) {
    toPicture();
    ctx.globalAlpha = 1;
    ctx.letterSpacing = '0px';
    ctx.font = `600 ${width * 0.018}px system-ui, sans-serif`;
    const w = ctx.measureText(message).width, h = width * 0.036, x = (width - w) / 2, y = height * MESSAGE_AT;
    ctx.fillStyle = 'rgba(20,60,160,0.85)'; shape(x - h / 2, y - h / 2, w + h, h, h / 3); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(message, x, y);
  }
}
