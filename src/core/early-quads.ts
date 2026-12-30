// WebGPU pages whose whole pipeline runs once for each eye may draw part of it before: soft shade in the corners, worked out from the world as
// the page's camera sees it, goes into a buffer of its own, and the pipeline takes it from there by the place on the screen. Drawn once, it is
// that of a third place between the eyes, seen through another lens: the shade of a wall lies on the grass beside it, and has no depth.
// The same goes for clouds that a page works out from its camera's matrices alone: for both eyes in one place, they hang nearer or farther than
// the sky. So what a page draws like that waits until the pipeline comes, and is drawn for each eye right before it.
import type { Drawn } from './eye-history';
import type { Mesh, Object3D, WebGLRenderer, WebGLRenderTarget } from './three';

type Colours = Pick<WebGLRenderer, 'toneMapping' | 'toneMappingExposure' | 'outputColorSpace' | 'autoClear'>;
/** One full-screen step of the page, and what it was to be drawn with. */
export interface Early { quad: Object3D; target: WebGLRenderTarget; colours: Colours; draw: () => void }

const coloursOf = ({ toneMapping, toneMappingExposure, outputColorSpace, autoClear }: Colours): Colours => ({ toneMapping, toneMappingExposure, outputColorSpace, autoClear });
const materialOf = (quad: Object3D): unknown => (quad as Mesh).material;

export class EarlyQuads {
  /** Steps that have the world drawn from inside, or whose shader reads the page's camera. */
  private readonly holding = new WeakSet<object>();
  private readonly known = new WeakSet<object>();
  private now: Object3D | null = null;
  private waiting: Early[] = [];
  /** The page draws one step twice, with other numbers in between: those can't wait. */
  private changing = false;

  /** `ofView`: is this one of the matrices of the page's camera, or made of them? */
  constructor(private readonly renderer: WebGLRenderer, private readonly ofView: (value: unknown) => boolean = () => false) {}

  /** The page draws a full-screen step into a buffer of its own. What follows one that waits may read it, and waits too. */
  beside(quad: Object3D, target: WebGLRenderTarget, draw: () => void): void {
    const { waiting, renderer: r } = this;
    if (!this.changing && (waiting.length || this.holding.has(quad))) {
      if (!waiting.some((w) => w.quad === quad || materialOf(w.quad) === materialOf(quad))) {
        waiting.push({ quad, target, colours: coloursOf(r), draw });
        return;
      }
      this.changing = true;
      for (const w of this.take()) this.draw(w);
    }
    const outer = this.now;
    this.now = quad;
    try { draw(); } finally { this.now = outer; }
  }

  /** The world is drawn with the page's camera, from inside of something else. */
  world(): void { if (this.now) this.holding.add(this.now); }

  /** three.js draws something while no eye is drawn. Full-screen steps have a camera of their own: whoever reads the page's works out what is seen from there. */
  drawn(object: Drawn): void {
    const { now, known } = this;
    if (!now || object.object !== now || known.has(object)) return;
    known.add(object);
    for (const { bindings } of object.getBindings()) for (const { uniforms } of bindings) {
      if (uniforms?.some((u) => this.ofView(u.nodeUniform?.node?.value))) { this.holding.add(now); return; }
    }
  }

  /** The pipeline comes, or the page has left it out. */
  take(): Early[] { return this.waiting.splice(0); }

  /**
   * At the size of the eye, like the pipeline, though the page may have made its buffer for another one, as it has until it hears of a new
   * sharpness. Both may have one pass: sized anew between them, its buffers are gone, and what the first eye has drawn from them can't be
   * drawn again for the second one.
   */
  draw({ target, colours, draw }: Early): void {
    const r = this.renderer, own = coloursOf(r), previous = r.getRenderTarget(), side = r.getActiveCubeFace(), level = r.getActiveMipmapLevel();
    r.setRenderTarget(target);
    Object.assign(r, colours);
    try { draw(); } finally {
      Object.assign(r, own);
      r.setRenderTarget(previous, side, level);
    }
  }
}
