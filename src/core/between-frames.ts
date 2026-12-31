// A page draws once more between two of its frames, for a picture to keep: a card with the player's result, made when a button is pressed. Then it takes
// that picture from its canvas. In VR such a draw never reaches the canvas, and the picture was black. So the draw is remembered until the
// next frame, and done again, on the canvas, only if the page does ask for the picture: a page that never asks pays nothing.
import { realAspect } from './flat-aspect';
import type { PerspectiveCamera, WebGLRenderer } from './three';

type Sized = Pick<WebGLRenderer, 'domElement' | 'getPixelRatio' | 'getViewport' | 'setViewport' | 'getRenderTarget' | 'setRenderTarget'> & { xr: { enabled: boolean } };
const MOST = 16;

export class BetweenFrames {
  private draws: Array<() => void> = [];
  /** What the page has asked for since its last frame. three.js refuses to change the canvas in VR. */
  private asked: readonly [number, number, number?] | null = null;
  private before: readonly [number, number] | null = null;
  private readonly undo: Array<() => void> = [];
  private depth = 0;

  private lens: { camera: PerspectiveCamera; own: number; set: number } | null = null;

  /** `keeps`: false with WebGPU, whose canvas stays the page's own. */
  constructor(private readonly renderer: Sized, private readonly inFrame: () => boolean, keeps = true) {
    if (!keeps) return;
    const r = renderer as unknown as Record<string, ((...args: unknown[]) => unknown) | undefined>;
    for (const name of ['setSize', 'setDrawingBufferSize']) {
      const own = Object.getOwnPropertyDescriptor(r, name), run = r[name], self = this;
      if (!run) continue;
      const mine = r[name] = function (this: unknown, ...args: unknown[]) {
        if (!self.depth && !self.inFrame()) self.asked = [args[0] as number, args[1] as number, name === 'setSize' ? undefined : args[2] as number];
        self.depth++; // one calls the other
        try { return run.apply(this, args); } finally { self.depth--; }
      };
      this.undo.push(() => { if (r[name] !== mine) return; if (own) Object.defineProperty(r, name, own); else delete r[name]; });
    }
  }

  /** The page has drawn to its screen, outside its frame. */
  note(draw: () => void): void { if (this.draws.push(draw) > MOST) this.draws.shift(); }

  /**
   * A photo in a buffer of the page's own, in the shape of its canvas. In VR the page thinks that its window is one eye, and its camera has the shape of that:
   * the photo would be stretched. The camera gets the shape of the photo until the next frame, for the steps that finish the picture too.
   */
  shape(camera: PerspectiveCamera, target: { width: number; height: number }, canvas: number): void {
    const set = target.width / target.height;
    if (this.lens || camera.view?.enabled || !(Math.abs(set / canvas - 1) < 0.03) || !(Math.abs(set / realAspect(camera) - 1) > 0.03)) return;
    this.lens = { camera, own: realAspect(camera), set };
    camera.aspect = set;
    camera.updateProjectionMatrix();
  }

  /** Puts what the page has drawn since its last frame on the canvas, as large as it has asked for. */
  draw(): void {
    const draws = this.draws.splice(0), { renderer: r, asked } = this, canvas = r.domElement;
    if (!draws.length) return;
    const { enabled } = r.xr, target = r.getRenderTarget(), view: number[] = [], ratio = r.getPixelRatio(), old = [canvas.width, canvas.height] as const;
    const [w, h] = asked ? [asked[0], asked[1]].map((n) => Math.floor(n * (asked[2] ?? ratio))) as [number, number] : old;
    if (w > 0 && h > 0 && (w !== old[0] || h !== old[1])) {
      this.before ??= old;
      canvas.width = w;
      canvas.height = h;
    }
    r.getViewport({ copy: ({ x, y, z, w }: Record<'x' | 'y' | 'z' | 'w', number>) => { view.push(x, y, z, w); } } as never);
    r.xr.enabled = false;
    try {
      r.setRenderTarget(null); // three.js leaves the headset's in place after a frame
      if (asked) r.setViewport(0, 0, w / ratio, h / ratio); // as three.js does for a new size
      for (const draw of draws) draw();
    } finally {
      r.xr.enabled = enabled;
      if (asked) r.setViewport(view[0]!, view[1]!, view[2]!, view[3]!);
      r.setRenderTarget(target);
    }
  }

  /** The page's next frame begins. */
  frame(): void {
    if (this.draws.length) this.draws = [];
    this.asked = null;
    if (this.lens) {
      const { camera, own, set } = this.lens;
      this.lens = null;
      if (camera.aspect === set) { camera.aspect = own; camera.updateProjectionMatrix(); }
    }
    if (!this.before) return;
    [this.renderer.domElement.width, this.renderer.domElement.height] = this.before;
    this.before = null;
  }

  dispose(): void {
    this.frame();
    for (const f of this.undo.splice(0)) f();
  }
}
