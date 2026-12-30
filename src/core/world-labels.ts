// Pages without a profile: names over people, peaks and shops are usually HTML. The page asks three.js where a thing is on the screen
// (`Vector3.project`) and moves an element there. On a screen near the player such names would be beside their things, and a dozen of them would
// look like a menu. What shows them is not their look, but that they stand exactly where the page has just calculated.
import { movedLabel, stretched, type Size } from './far-marks';
import { gradientColor } from './page-art';
import { alphaOf, PANEL_TAG, type Rect } from './page-ui';

/** What the page has stretched over a thing: `stage` is what its % are of, `point` a place the page has calculated, 0..1 of the element. */
export interface Fitted { stage: Rect; point: readonly [number, number] }

const NEAR = 1.5; // px: pages round
const SURE = 4; // times that something in a container stood at a calculated place
const MOST = 40;
const LOST = 3; // readings in a row
const LATE = 24; // px: the page may have moved it since it calculated
const ABOVE = 90; // px, as in far-marks
const LARGE = 0.35; // of the window
const SIGHT = 0.12; // of its height
const WIDE = 0.6; // of the window: a screen in a cockpit
const EDGE = 0.75; // px
const SWAY = 8; // px: a ship is never quite still
const SEEN = 0.1; // of a colour: what is fainter isn't drawn out there
/** What can be pressed has to stay within reach of the laser, where there is one: see `pressed`. */
const PRESSED = 'button,a[href],[role="button"],[onclick]';
/** What is typed into, and pictures: they are not drawn out there. */
const NEVER = 'input,select,textarea,img,canvas,video,picture,iframe';
const TYPED = 'input,select,textarea,img,picture,iframe';
const NOT_THERE = `${PRESSED},${NEVER}`;

export class WorldLabels {
  private readonly votes = new WeakMap<Element, number>();
  private readonly known = new WeakSet<Element>();
  /** Those with their middle on the place, not their corner, and where that was when it was last found out. */
  private readonly middles = new WeakMap<Element, readonly [number, number]>();

  private readonly fits = new WeakMap<Element, Fitted & { votes: number }>();

  /** From where the page has moved it to, to the place of its thing. */
  private readonly offsets = new WeakMap<Element, readonly [number, number]>();
  private readonly lost = new WeakMap<Element, number>();
  /** What names stand in. */
  private readonly boxes = new Set<Element>();

  /** `points`: what the page has turned into px in its last frame, `eye`: the size of the picture it draws in VR. */
  constructor(private readonly win: Window & typeof globalThis, private readonly points: () => ReadonlyArray<readonly [number, number, number]>, private readonly eye: () => Size | null) {}

  /** Words, or a frame or a bar without any, and colours, also those that run into each other. What has a picture behind it, or nothing to show, is left to those who can. */
  private isPlain(el: HTMLElement, shades = false): boolean { // `shades`: a colour that runs into another one is enough
    const all = [el, ...el.querySelectorAll('*')].slice(0, 20).map((e) => [e, this.win.getComputedStyle(e)] as const);
    if (!all.every(([, { backgroundImage: b }]) => b === 'none' || (!b.includes('url(') && !!gradientColor(b)))) return false;
    return !!(el.textContent ?? '').trim() || all.some(([e, cs]) => {
      const { width, height } = e.getBoundingClientRect();
      return width >= 2 && height >= 2 && (alphaOf(cs.backgroundColor) >= SEEN || (shades && alphaOf(gradientColor(cs.backgroundImage) ?? 'transparent') >= SEEN) || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && alphaOf(cs.borderTopColor) >= SEEN));
    });
  }

  /**
   * The page's own sight, which it moves over its picture to where the next shot goes: with a stick or the mouse, while the view stays. It belongs on
   * the page's line of fire, or it would be beside what is aimed at. Nothing but a small mark, alone in a layer as large as the window.
   */
  private isSight(el: HTMLElement): boolean {
    const { win } = this, { innerWidth: w, innerHeight: h } = win, by = movedLabel(el, win), box = el.parentElement!;
    if (!by || !el.style.transform || by[4] < 0 || by[5] < 0 || by[4] > w || by[5] > h || (el.textContent ?? '').trim() || el.childElementCount > 6 || el.matches(NOT_THERE) || el.querySelector(NOT_THERE)) return false;
    const r = el.getBoundingClientRect(), over = box.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.width > h * SIGHT || r.height > h * SIGHT || Math.abs(r.width - r.height) > 2 || over.width < w * 0.9 || over.height < h * 0.9) return false;
    // It is moved to the place it points at, and stands around that.
    if (Math.abs(r.x + r.width / 2 - over.x - by[4]) > 2 || Math.abs(r.y + r.height / 2 - over.y - by[5]) > 2) return false;
    return win.getComputedStyle(el).pointerEvents === 'none' && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }

  /** The page has stretched it over a thing. */
  fitOf(el: HTMLElement): Fitted | null { const f = this.fits.get(el); return f && f.votes >= SURE ? f : null; }

  /**
   * All four of its sides are at places the page has just calculated: text and lights over the screens of a cockpit. On our screen, which is as wide
   * as the page's own lens, they would be beside those, for the page has gone by the lens of an eye.
   */
  private isStretched(el: HTMLElement, points: ReadonlyArray<readonly [number, number, number]>, pressed: boolean): boolean {
    const { win } = this, { innerWidth: w, innerHeight: h } = win, { style } = el;
    if (!style.width || !style.height || !style.left || !style.top) return false;
    const old = this.fits.get(el);
    if (points.length) {
      const o = (el.offsetParent ?? win.document.documentElement).getBoundingClientRect(), stage = { x: o.x, y: o.y, w: o.width, h: o.height }, r = o.width >= w * 0.9 && o.height >= h * 0.9 ? stretched(el, stage) : null;
      const xs = (v: number, near = EDGE) => points.find(([x]) => Math.abs(stage.x + ((x + 1) / 2) * stage.w - v) < near), ys = (v: number, near = EDGE) => points.some(([, y]) => Math.abs(stage.y + ((1 - y) / 2) * stage.h - v) < near);
      const left = r && xs(r.x), is = !!left && !!xs(r.x + r.w) && ys(r.y) && ys(r.y + r.h);
      const late = !is && !!old && !!r && !!xs(r.x, SWAY) && !!xs(r.x + r.w, SWAY) && ys(r.y, SWAY) && ys(r.y + r.h, SWAY); // the page has turned its view since it put it there
      const votes = Math.min((old?.votes ?? 0) + (is ? 1 : late ? 0 : -1), SURE * 2);
      if (votes <= 0) this.fits.delete(el);
      else this.fits.set(el, { votes, stage: is ? stage : old!.stage, point: is ? [0, (stage.y + ((1 - left![1]) / 2) * stage.h - r.y) / r.h] : old!.point });
    }
    if (!this.fitOf(el) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width <= w * WIDE && r.height <= h * WIDE && !el.matches(NOT_THERE) && !el.querySelector(TYPED) && (pressed || !this.isPressed(el)) && (!!el.querySelector('canvas,video') || this.isPlain(el, true));
  }

  /** Its middle is on its thing: the page has taken half its size away from the place. */
  isMiddle(el: HTMLElement): boolean { return this.middles.has(el); }

  /** The page takes the mouse on it. */
  isPressed(el: HTMLElement): boolean {
    return el.matches(PRESSED) || !!el.closest('button,a[href]') || !!el.querySelector(PRESSED) || this.win.getComputedStyle(el).cursor === 'pointer';
  }

  /**
   * What can be pressed and is no longer at the place of its thing: that is out of sight, and the page keeps the mark in the window to tell the way
   * there. It does so on the screen; in the world it would hang beside nothing.
   */
  private isKept(el: HTMLElement, places: ReadonlyArray<readonly [number, number]>): boolean {
    const by = this.offsets.get(el), at = by && places.length ? movedLabel(el, this.win) : null;
    if (!at || !this.isPressed(el)) return false;
    const [x, y] = [at[4] + by![0], at[5] + by![1]], n = places.some(([a, b]) => Math.abs(a - x) < LATE && Math.abs(b - y) < LATE) ? 0 : (this.lost.get(el) ?? 0) + 1;
    this.lost.set(el, n);
    return n >= LOST;
  }

  /** Where the names of a page are, and what may become one: they come and go between two readings. */
  *around(): Generator<HTMLElement> {
    let n = 0;
    for (const box of this.boxes) {
      if (!box.isConnected) { this.boxes.delete(box); continue; }
      for (const el of box.children) if (el instanceof this.win.HTMLElement && movedLabel(el, this.win) && !this.fits.has(el)) { if (++n > MOST) return; yield el; }
    }
  }

  /** One of those is there, and is a name. */
  isShown(el: HTMLElement): boolean {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    return this.known.has(el) ? !this.isPressed(el) : this.isName(el, el.parentElement!, true, this.places(), false);
  }

  private places(): Array<readonly [number, number]> {
    const { innerWidth: w, innerHeight: h } = this.win, points = this.points();
    return [{ w, h }, this.eye()].filter((s): s is Size => !!s).flatMap((s) => points.map(([x, y]) => [((x + 1) / 2) * s.w, ((1 - y) / 2) * s.h] as const));
  }

  /** It stands where the page has just calculated a place, and looks like a name. `sure`: others beside it are names. */
  private isName(el: HTMLElement, box: Element, sure: boolean, places: ReadonlyArray<readonly [number, number]>, pressed: boolean): boolean {
    const { win } = this, { innerWidth: w, innerHeight: h } = win, at = places.length ? movedLabel(el, win) : null;
    if (!at) return false;
    let [px, py] = [at[4], at[5]], by: readonly [number, number] = [0, 0];
    if (!places.some(([x, y]) => Math.abs(x - at[4]) < NEAR && Math.abs(y - at[5]) < NEAR)) {
      const r = el.getBoundingClientRect(), mx = r.x + r.width / 2, my = r.y + r.height / 2, was = this.middles.get(el);
      // One that stands over its thing is one if others beside it are. What stays where it is may be passed by a place once in a while.
      if (!r.width || !places.some(([x, y]) => Math.abs(x - mx) < NEAR && (sure ? y - my > -NEAR && y - my < ABOVE : Math.abs(y - my) < NEAR))) return false;
      if (was && !sure && Math.hypot(was[0] - mx, was[1] - my) < 2 * NEAR) return false;
      this.middles.set(el, [mx, my]);
      [px, py] = [mx, my];
      const [x, y] = places.find(([x, y]) => Math.abs(x - mx) < NEAR && (sure ? y - my > -NEAR && y - my < ABOVE : Math.abs(y - my) < NEAR))!;
      by = [x - at[4], y - at[5]];
    }
    if (Math.abs(px - w / 2) < 3 && Math.abs(py - h / 2) < 3) return false; // a crosshair stands there too
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    if (r.width > w * LARGE || r.height > h * LARGE || el.matches(NEVER) || el.querySelector(NEVER) || (!pressed && this.isPressed(el)) || !this.isPlain(el)) return false;
    const votes = (this.votes.get(box) ?? 0) + 1;
    this.votes.set(box, votes);
    if (votes >= SURE) this.boxes.add(box);
    this.known.add(el);
    this.offsets.set(el, by);
    return true;
  }

  /**
   * Those that stand for things in the world. `sights`: the page's own sight as well, where there is none of ours. `pressed`: those that can be pressed
   * too, for no laser reaches them now: a game with a gamepad picks its targets with buttons, and their names belong on them.
   */
  *finding(sights = false, pressed = false): Generator<void, HTMLElement[]> {
    const { win } = this, points = this.points(), places = this.places();
    const found: HTMLElement[] = [], fitted: HTMLElement[] = [], aims: HTMLElement[] = [];
    let n = 0;
    for (const el of win.document.querySelectorAll<HTMLElement>('[style*="translate"],[style*="left:"]')) {
      if (++n % 20 === 0) yield;
      if (!(el instanceof win.HTMLElement) || el.localName === PANEL_TAG || !el.parentElement) continue;
      if (this.isStretched(el, points, pressed)) { if (fitted.length < MOST) fitted.push(el); continue; }
      if (sights && aims.length < 2 && this.isSight(el)) { aims.push(el); continue; } // of several, none: sparks, snow
      const box = el.parentElement, sure = (this.votes.get(box) ?? 0) >= SURE;
      if (!this.known.has(el) || !sure) { if (!this.isName(el, box, sure, places, pressed)) continue; }
      else if (!pressed && this.isPressed(el)) continue;
      if (pressed && this.isKept(el, places)) continue;
      if (found.length < MOST) found.push(el);
    }
    return [...(aims.length === 1 ? aims : []), ...fitted.filter((el) => !fitted.some((o) => o !== el && o.contains(el))), ...found.filter((el) => !fitted.some((o) => o.contains(el))).filter((el) => (this.votes.get(el.parentElement!) ?? 0) >= SURE && !found.some((o) => o !== el && o.contains(el)))];
  }
}
