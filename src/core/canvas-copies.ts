// Pages that use their own canvas as a workbench: they draw small pictures there, such as the icons of a menu, and copy them into flat canvases.
// In VR what they draw goes to the headset, and they would copy a canvas on which nothing has been drawn since. When a page copies it, its last
// draws for the screen are done once more, flat and as large as the page believes its canvas to be, and it gets that.
import type { WebGLRenderer } from './three';
import { withCanvasBuffers, withSize } from './eye-pipeline';
import type { GpuRenderer } from './webgpu';

type RenderArgs = Parameters<WebGLRenderer['render']>;
type Drawing = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
interface CanvasTarget { setPixelRatio(ratio: number): void; setSize(width: number, height: number, style?: boolean): void; dispose(): void }
interface Targets { getCanvasTarget?(): CanvasTarget; setCanvasTarget?(target: CanvasTarget): void }

const MOST = 8; // draws that make up one picture
const SHOWN = 1000; // ms since the last copy
const ALL = 0.8; // of the window: such a copy is the page's whole picture, which the headset has already

export class CanvasCopies {
  private draws: RenderArgs[] = [];
  private frame = -1;
  /** What the page has asked for. The canvas keeps its size in VR. */
  private size: [number, number];
  private ratio: number;
  private own: { canvas: HTMLCanvasElement; target: CanvasTarget; size: string } | null = null;
  /** The last draws are on the canvas of our own. */
  private done = false;
  private failed = false;
  private readonly undo: Array<() => void> = [];
  /** Draws that are done now are no part of the page's frame. */
  busy = false;

  static supported(gpu: GpuRenderer): boolean { const { getCanvasTarget, setCanvasTarget } = gpu as Targets; return !!getCanvasTarget && !!setCanvasTarget; }

  /** `before`: the canvas before the session. three.js changes its size for the headset. */
  constructor(private readonly win: Window & typeof globalThis, private readonly renderer: WebGLRenderer, private readonly gpu: GpuRenderer, private readonly render: WebGLRenderer['render'], before: { width: number; height: number; ratio: number }, private readonly onFail: (e: unknown) => void) {
    const canvas = renderer.domElement;
    this.ratio = before.ratio;
    this.size = [before.width, before.height];
    this.hear('setSize', (w, h) => { this.size = [w * this.ratio, h * this.ratio]; });
    this.hear('setPixelRatio', (ratio) => { this.size = [this.size[0] / this.ratio * ratio, this.size[1] / this.ratio * ratio]; this.ratio = ratio; });
    const self = this;
    for (const C of [win.CanvasRenderingContext2D, win.OffscreenCanvasRenderingContext2D] as Array<{ prototype: Drawing } | undefined>) {
      if (!C) continue;
      const proto = C.prototype as unknown as { drawImage(...args: unknown[]): void }, { drawImage } = proto;
      const mine = proto.drawImage = function (this: Drawing, image: unknown, ...at: unknown[]) {
        if (image !== canvas) return drawImage.call(this, image, ...at);
        if (self.isWhole(this, at)) return self.leaveOpen(this, at as number[]);
        return drawImage.call(this, self.picture() ?? image, ...at);
      };
      this.undo.push(() => { if (proto.drawImage === mine) proto.drawImage = drawImage; });
    }
  }

  private hear(name: 'setSize' | 'setPixelRatio', heard: (...args: number[]) => void): void {
    const r = this.renderer as unknown as Record<string, unknown>, own = Object.getOwnPropertyDescriptor(r, name), run = r[name] as (...args: unknown[]) => unknown;
    const mine = r[name] = function (this: unknown, ...args: unknown[]) { heard(...(args as number[])); return run.apply(this, args); };
    this.undo.push(() => { if (r[name] !== mine) return; if (own) Object.defineProperty(r, name, own); else delete r[name]; });
  }

  /** The page has drawn for its screen. */
  drew(args: RenderArgs, frame: number): void {
    if (this.renderer.autoClear || frame !== this.frame || this.draws.length >= MOST) this.draws = [];
    this.frame = frame;
    this.draws.push([...args]);
    this.done = false;
  }

  /** The page's whole picture, for all of its window: the player looks at the world itself, through what has nothing on it. One that can't be seen through needs its picture, or it is a black wall. */
  private isWhole(drawing: Drawing, at: unknown[]): boolean {
    const to = drawing.canvas;
    if ((drawing as Partial<CanvasRenderingContext2D>).getContextAttributes?.().alpha === false) return false;
    if (at.length > 4 && (at[2] as number) * (at[3] as number) < ALL * this.size[0] * this.size[1]) return false;
    const box = (to as HTMLCanvasElement).isConnected ? (to as HTMLCanvasElement).getBoundingClientRect() : null, { innerWidth, innerHeight } = this.win;
    return !!box && box.width * box.height >= ALL * innerWidth * innerHeight;
  }

  /** What was there before, a picture for the monitor, would hide the world. */
  private leaveOpen(drawing: Drawing, at: readonly number[]): void {
    const [x, y, w, h] = at.length > 4 ? at.slice(4) : at.length > 2 ? at : [...at, ...this.size];
    drawing.clearRect(x!, y!, w!, h!);
    this.open = { canvas: drawing.canvas as HTMLCanvasElement, at: this.win.performance.now() };
  }

  private open: { canvas: HTMLCanvasElement; at: number } | null = null;
  /** The page shows its picture on this canvas now, and not on its own one: whatever lies under it is not seen there, and must not hide the world here. */
  get shownOn(): HTMLCanvasElement | null { const { open } = this; return open && this.win.performance.now() - open.at < SHOWN && open.canvas.checkVisibility() ? open.canvas : null; }

  private picture(): HTMLCanvasElement | null {
    if (this.failed || this.busy || !this.draws.length) return null;
    try {
      const [w, h] = this.size.map((n) => Math.max(1, Math.floor(n + 1e-6))) as [number, number], size = w + 'x' + h, own = this.own ??= this.make();
      if (!this.done || own.size !== size) this.draw(own, [w, h], own.size !== size);
      own.size = size;
      this.done = true;
      return own.canvas;
    } catch (e) {
      this.failed = true;
      this.onFail(e);
      return null;
    }
  }

  private make(): NonNullable<CanvasCopies['own']> {
    const canvas = this.win.document.createElement('canvas'), now = (this.gpu as Targets).getCanvasTarget!();
    return { canvas, target: new (now.constructor as new (canvas: HTMLCanvasElement) => CanvasTarget)(canvas), size: '' };
  }

  private draw({ canvas, target }: NonNullable<CanvasCopies['own']>, size: [number, number], anew: boolean): void {
    const { renderer: r, gpu, draws } = this, targets = gpu as unknown as Required<Targets>, page = targets.getCanvasTarget();
    const { enabled } = r.xr, { autoClear } = r, output = gpu.getOutputRenderTarget(), previous = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    this.busy = true;
    r.xr.enabled = false;
    try {
      targets.setCanvasTarget(target);
      if (anew) target.setSize(...size, false); // three.js makes new buffers only for the one that it draws to
      gpu.setOutputRenderTarget(null);
      r.setRenderTarget(null);
      // In the middle of the page's frame the renderer tells everybody the size of an eye, and three.js would make the depth of this canvas as large.
      withSize(r as never, ...size, () => { withCanvasBuffers(gpu, () => canvas, () => {
        draws.forEach((args, i) => {
          r.autoClear = !i || autoClear;
          this.render.apply(r, args);
        });
      }); });
    } finally {
      r.autoClear = autoClear;
      r.setRenderTarget(previous, face, mip);
      gpu.setOutputRenderTarget(output);
      targets.setCanvasTarget(page);
      r.xr.enabled = enabled;
      this.busy = false;
    }
  }

  dispose(): void {
    for (const back of this.undo.splice(0)) back();
    this.own?.target.dispose();
    this.own = null;
    this.draws = [];
  }
}
