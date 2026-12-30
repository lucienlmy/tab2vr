// Some games keep their HUD on a 2D canvas that is nowhere in the page, and lay it over the finished picture in the shader of their last step. In
// the headset the corners of that picture are out of sight, and each eye would have the hearts and numbers somewhere else. So that step gets an
// empty picture instead, and the canvas goes where the rest of a drawn HUD is, see drawn-hud.
import type { Object3D, Texture } from 'three';
import { isFlatCanvas, lookOf } from './page-canvases';

const W = 48, H = 27; // px to look at
const AGAIN = 500; // ms between two looks, until it is known
const CHANGES = 2; // times that the page has drawn on it: scratches on a lens are drawn once
const SAME = 0.04; // of its shape: it covers the picture, and is no map that goes into a corner
const LEAST = 0.2; // of its height
const FEW = 4; // things in a step

interface Size { w: number; h: number }
type Uniforms = Record<string, { value?: unknown } | undefined>;
export interface LaidHud { canvas: HTMLCanvasElement; version: number; /** its pixels are to be seen */ hard: boolean; /** It has kept the shape of the page's window: that one, and not the picture's, is its own. */ kept: boolean; /** Draws the step without it. */ without: (draw: () => void) => void }

export class LaidHuds {
  private readonly known = new WeakMap<HTMLCanvasElement, { is: boolean; at: number; version: number }>();
  private readonly empty = new WeakMap<Texture, Texture>();
  private ctx: CanvasRenderingContext2D | null = null;

  constructor(private readonly win: Window & typeof globalThis) {}

  /** What the page lays over its picture in this last step. `told`: the size that it believes that to have. `shape`: of its window, width by height, which a
   * page that takes no notice of a new size goes by. */
  in(scene: Object3D, told: Size, shape: number): LaidHud | null {
    if (!scene) return null;
    const things = scene.children?.length ? scene.children : [scene];
    if (things.length > FEW) return null;
    for (const o of things) {
      const { uniforms } = ((o as { material?: unknown }).material ?? {}) as { uniforms?: Uniforms };
      if (!uniforms || !o.visible) continue;
      const all = Object.values(uniforms);
      for (const u of all) {
        const t = u?.value as Texture | undefined, canvas = t?.isTexture ? (t.image as unknown) : null;
        if (!(canvas instanceof this.win.HTMLCanvasElement) || !this.isHud(canvas, t!.version, told, shape) || !all.some((o) => o !== u && isPicture(o?.value))) continue;
        return {
          canvas, version: t!.version, kept: !alike(canvas, told.w / told.h), hard: t!.magFilter === 1003, // NearestFilter
          without: (draw) => { u!.value = this.emptyOf(t!); try { draw(); } finally { u!.value = t; } },
        };
      }
    }
    return null;
  }

  private isHud(c: HTMLCanvasElement, version: number, { w, h }: Size, shape: number): boolean {
    if (c.isConnected || !isFlatCanvas(c) || version < CHANGES || c.height < h * LEAST || !(alike(c, w / h) || alike(c, shape))) return false;
    const known = this.known.get(c), now = this.win.performance.now();
    if (known && (known.is || known.version === version || now - known.at < AGAIN)) return known.is;
    let is = false;
    try {
      const ctx = this.ctx ??= Object.assign(this.win.document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true })!;
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(c, 0, 0, W, H);
      is = lookOf(ctx.getImageData(0, 0, W, H).data, true) === 'hud';
    } catch { /* a picture from another site is on it */ }
    this.known.set(c, { is, at: now, version });
    return is;
  }

  private emptyOf(of: Texture): Texture {
    let t = this.empty.get(of);
    if (!t) {
      t = new (of.constructor as new (image: HTMLCanvasElement) => Texture)(Object.assign(this.win.document.createElement('canvas'), { width: 1, height: 1 }));
      t.needsUpdate = true;
      this.empty.set(of, t);
    }
    return t;
  }
}

const alike = (c: HTMLCanvasElement, shape: number): boolean => Math.abs(c.width / c.height / shape - 1) <= SAME;

/** Something that three.js has drawn before. */
function isPicture(v: unknown): boolean {
  const t = v as (Texture & { isRenderTargetTexture?: boolean }) | null | undefined, image = t?.isTexture ? (t.image as { width?: number; data?: unknown; nodeName?: string } | null) : null;
  return !!t?.isTexture && (!!t.isRenderTargetTexture || (!!image && !image.data && !image.nodeName && (image.width ?? 0) > 1 && !('close' in image)));
}
