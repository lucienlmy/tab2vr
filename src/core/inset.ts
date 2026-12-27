// A map or a mirror in a corner of the page's picture: the same world once more, with another camera, straight to the screen.
// In VR that hangs with the page's HUD, where it is on the flat picture.
import type { Color, Vector4 } from 'three';
import type { WebGLRenderer } from './three';

export type Four = [number, number, number, number]; // x, y from the bottom left, width, height
const LARGEST = 0.3; // of the picture. More is one of several views side by side, and would hide the world in VR
const part = (read: (to: Vector4) => unknown): Four => {
  let out: Four = [0, 0, Infinity, Infinity];
  read({ copy: ({ x, y, z, w }: Vector4) => { out = [x, y, z, w]; } } as never);
  return out;
};

/** How large the part is that the page draws to now, as a side of a whole picture, 0–1. By area: a mirror may be as wide as the picture, and flat. */
export function shareOfPicture(r: WebGLRenderer, picture: { width: number; height: number }): number {
  if (!r.getViewport) return 1;
  const share = ([, , w, h]: Four) => Math.sqrt(Math.min(1, w / picture.width) * Math.min(1, h / picture.height));
  const seen = share(part((to) => r.getViewport(to)));
  return r.getScissorTest?.() ? Math.min(seen, share(part((to) => r.getScissor(to)))) : seen;
}

/** Where the page draws to now. A very old three.js does not say. */
export function viewOf(r: WebGLRenderer): Four { return part((to) => r.getViewport?.(to)); }

/**
 * The size of the picture that the page fills now, null: it does not. `told` is the size of the eye. A page that has set the size of its canvas in
 * a frame of its own took that of its `window`, and lays out all the rest by it.
 */
export function filled(r: WebGLRenderer, told: { w: number; h: number }, window: { w: number; h: number }): { w: number; h: number } | null {
  if (!r.getScissorTest?.()) {
    const [x, y, w, h] = viewOf(r);
    if (Math.max(Math.abs(x), Math.abs(y), Math.abs(w - window.w), Math.abs(h - window.h)) < 1.5) return window;
  }
  return shareOfPicture(r, { width: told.w, height: told.h }) >= 0.95 ? told : null;
}

/**
 * Where on a HUD of the size `hud` the page draws now: `view`, and `cut`, which is all of it that is to be seen. Null: that is no small part of its
 * `picture`. `at`: where in that it belongs, if that is known better.
 */
export function insetOn(r: WebGLRenderer, picture: Four, hud: { w: number; h: number }, at: Four | null = null): { view: Four; cut: Four } | null {
  if (!r.getViewport) return null;
  const [px, py, pw, ph] = picture, told = viewOf(r), view = at ?? told;
  let cut = common(view, picture);
  if (r.getScissorTest?.()) {
    const [sx, sy, sw, sh] = part((to) => r.getScissor(to));
    cut = common(cut, [sx + view[0] - told[0], sy + view[1] - told[1], sw, sh]);
  }
  const [x, y, w, h] = cut;
  if (!(w >= 1 && h >= 1) || w * h > LARGEST * pw * ph) return null;
  // As far from the edges as it is there, also where the page lays out its picture for another shape than the HUD has.
  const k = Math.min(hud.w / pw, hud.h / ph), along = (at: number, size: number, all: number, to: number) => (all > size ? (at / (all - size)) * (to - size * k) : 0);
  const left = along(x - px, w, pw, hud.w), low = along(y - py, h, ph, hud.h);
  return { view: [left + (view[0] - x) * k, low + (view[1] - y) * k, view[2] * k, view[3] * k].map(Math.round) as Four, cut: [left, low, w * k, h * k].map(Math.round) as Four };
}
const common = ([ax, ay, aw, ah]: Four, [bx, by, bw, bh]: Four): Four => {
  const x = Math.max(ax, bx), y = Math.max(ay, by);
  return [x, y, Math.min(ax + aw, bx + bw) - x, Math.min(ay + ah, by + bh) - y];
};

/** A page may wipe the corner itself before it draws there. In VR that would leave a hole in the left eye's picture. `take`: it has gone to the HUD. */
export function watchClears(renderer: WebGLRenderer, take: (wipe: () => void) => boolean): () => void {
  const own = Object.getOwnPropertyDescriptor(renderer, 'clear'), { clear } = renderer;
  const mine: WebGLRenderer['clear'] = function (this: WebGLRenderer, ...args) {
    if (!renderer.getScissorTest?.() || !take(() => { clear.apply(renderer, args); })) clear.apply(this, args);
  };
  renderer.clear = mine;
  return () => {
    if (renderer.clear !== mine) return;
    if (own) Object.defineProperty(renderer, 'clear', own); else delete (renderer as Partial<WebGLRenderer>).clear;
  };
}

/**
 * What the renderer was told when the page drew its world. By the end of the page's frame that is often what the map wants: another
 * background, and a small picture, for which lines are made thicker. The world drawn again for a frame that the page left out needs its own.
 */
export class WorldSettings {
  /** Where the page drew its world. */
  view: Four | null = null;
  private readonly color = { r: 0, g: 0, b: 0 };
  private alpha = 1;

  note(r: WebGLRenderer): void {
    if (!r.getViewport || !r.getClearColor) return;
    this.view = part((to) => r.getViewport(to));
    this.alpha = readColor(r, this.color);
  }

  during(r: WebGLRenderer, draw: () => void): void {
    const { view } = this;
    if (!view) return draw();
    const color = { r: 0, g: 0, b: 0 }, alpha = readColor(r, color), was = part((to) => r.getViewport(to));
    set(r, this.color, this.alpha, view);
    try { draw(); } finally { set(r, color, alpha, was); }
  }

  /** A page that lays out its picture for the headset's buffer has more room than its window. */
  larger({ width, height }: { width: number; height: number }): { width: number; height: number } {
    return { width: Math.max(width, this.view?.[2] ?? 0), height: Math.max(height, this.view?.[3] ?? 0) };
  }

  forget(): void { this.view = null; }
}

/** three.js tells the graphics card what to clear with only when that is set. */
export function toldAgain(r: WebGLRenderer): void { const color = { r: 0, g: 0, b: 0 }, alpha = readColor(r, color); r.setClearColor({ isColor: true, ...color } as never, alpha); }

type Rgb = { r: number; g: number; b: number };
function readColor(r: WebGLRenderer, into: Rgb): number {
  r.getClearColor({ copy: ({ r, g, b }: Color) => Object.assign(into, { r, g, b }) } as never);
  return r.getClearAlpha();
}
function set(r: WebGLRenderer, color: Rgb, alpha: number, view: Four): void {
  r.setClearColor({ isColor: true, ...color } as never, alpha);
  r.setViewport(...view);
}
