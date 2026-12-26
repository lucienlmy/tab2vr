// Pages that take the size of their picture from their canvas, frame by frame. three.js makes the canvas as large as the headset's whole buffer when
// a session starts, both eyes side by side, and then leaves it alone, whatever it is told. Such a page draws all of that for each eye: twice the pixels, in
// the wrong shape, and no smaller when the card can't keep up. While the page works on a frame, its canvas then says that it is as large as one eye is to
// be. It really is as before: nothing in VR is drawn there.
import type { WebGLRenderer } from './three';

const LASTS = 1500; // ms: some wait until their window has come to rest, and need no help
const FRAMES = 20;

type Size = readonly [number, number];

export class CanvasSize {
  /** The canvas says what the page has been told. */
  on = false;
  /** That was no help, or the page can't stand it. */
  private vain = false;
  private frames = 0;
  private since = 0;

  constructor(private readonly renderer: WebGLRenderer) {}

  /**
   * After each frame. `world`: pixels of the world that the page has drawn, `told`: how many it has been told to draw.
   * True: from now on the canvas says something else than before, so the page has to be told anew.
   */
  see(world: Size, told: Size, now: number): boolean {
    const { width, height } = this.renderer.domElement, close = (a: Size, b: Size) => Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1;
    if (this.vain || !world[0]) return false;
    if (!close(world, [width, height]) || close(told, [width, height])) { this.frames = 0; return false; }
    if (!this.frames++) this.since = now;
    if (this.frames < FRAMES || now - this.since < LASTS) return false;
    this.frames = 0;
    this.vain = this.on;
    this.on = !this.on;
    return true;
  }

  giveUp(): void { this.on = false; this.vain = true; }

  /** `run`: the page works on a frame. */
  during([width, height]: Size, run: () => void): void {
    if (!this.on) return run();
    const { renderer } = this, canvas = renderer.domElement as HTMLCanvasElement, undo: Array<() => void> = [];
    const put = (o: object, k: string, own: PropertyDescriptor) => {
      const before = Object.getOwnPropertyDescriptor(o, k);
      if (before && !before.configurable) return;
      Object.defineProperty(o, k, { ...own, configurable: true });
      undo.push(() => { if (before) Object.defineProperty(o, k, before); else delete (o as Record<string, unknown>)[k]; });
    };
    for (const [k, value] of [['width', width], ['height', height]] as const) {
      const real = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(canvas) as object, k);
      if (real?.set) put(canvas, k, { get: () => value, set(n: number) { real.set!.call(canvas, n); } });
    }
    // The page finds its canvas larger than its window, and wants to set that right in every frame. three.js would only complain each time.
    const { setSize } = renderer;
    put(renderer, 'setSize', { writable: true, value(this: unknown, ...args: Parameters<typeof setSize>) { if (!renderer.xr.isPresenting) setSize.apply(renderer, args); } });
    try { run(); } finally { for (const back of undo.reverse()) back(); }
  }
}
