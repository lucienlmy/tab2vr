// Pages look at their own screen past three.js: a replay of the last seconds, a photo, a mark of what is under the cursor. In VR nothing is drawn
// on the page's canvas, the picture is in the headset's buffer, and they would get black. So while the page's frame runs, whoever reads
// from the canvas gets the picture of the eye that is drawn: as large as the canvas and in its shape, cut from around the middle of the lens.
type Gl = WebGL2RenderingContext;
interface Box { x: number; y: number; w: number; h: number }
/** Where the picture is: in which buffer, in which part of it, and where the middle of the lens is there (-1..1). */
export interface Shown { frame: WebGLFramebuffer | null; at: Box; middle: readonly [number, number] }
interface Store { frame: WebGLFramebuffer; pixels: WebGLRenderbuffer; w: number; h: number }
const READERS = ['blitFramebuffer', 'readPixels', 'copyTexImage2D', 'copyTexSubImage2D', 'copyTexSubImage3D'] as const;

/** The largest part of an eye's picture that has the shape of the canvas, with the lens's middle in its own as far as there is room. */
export function cutFor({ at, middle: [mx, my] }: Pick<Shown, 'at' | 'middle'>, width: number, height: number): Box {
  const s = Math.min(at.w / width, at.h / height), w = Math.max(1, Math.round(width * s)), h = Math.max(1, Math.round(height * s));
  const put = (from: number, all: number, own: number, m: number) => from + Math.round(Math.min(all - own, Math.max(0, ((m + 1) / 2) * all - own / 2)));
  return { x: put(at.x, at.w, w, mx), y: put(at.y, at.h, h, my), w, h };
}

export class ScreenReads {
  private readonly undo: Array<() => void> = [];
  /** One pixel for each of the eye's samples, then the size of the canvas: samples can't be scaled in one step. */
  private readonly stores: Array<Store | undefined> = [];
  private busy = false;

  /** `shown`: null outside the page's frame. */
  constructor(private readonly gl: Gl, private readonly shown: () => Shown | null) {
    if (typeof gl.blitFramebuffer !== 'function') return; // WebGL 1 can't cut it out
    const all = gl as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const name of READERS) {
      const was = all[name]!, own = Object.getOwnPropertyDescriptor(gl, name);
      const mine = all[name] = (...args: unknown[]) => {
        const mask = args[8] as number, rest = name === 'blitFramebuffer' ? mask & ~gl.COLOR_BUFFER_BIT : 0;
        if (rest) { // the picture has no depth: that comes from where the page asks for it, and so do the errors
          args[8] = rest;
          was.apply(gl, args);
          if (rest === mask) return;
          args[8] = gl.COLOR_BUFFER_BIT;
        }
        return this.read(() => was.apply(gl, args));
      };
      this.undo.push(() => {
        if (all[name] !== mine) return; // someone else has wrapped it since
        if (own) Object.defineProperty(gl, name, own); else delete all[name];
      });
    }
  }

  dispose(): void {
    for (const f of this.undo.splice(0).reverse()) f();
    for (const s of this.stores.splice(0)) if (s) { this.gl.deleteFramebuffer(s.frame); this.gl.deleteRenderbuffer(s.pixels); }
  }

  private read(run: () => unknown): unknown {
    const { gl } = this, shown = this.busy || gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) ? null : this.shown();
    if (!shown) return run();
    this.busy = true;
    try {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.picture(shown));
      return run();
    } finally {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      this.busy = false;
    }
  }

  private picture(shown: Shown): WebGLFramebuffer {
    const { gl } = this, { width, height } = gl.canvas, from = cutFor(shown, width, height);
    const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, cut = gl.isEnabled(gl.SCISSOR_TEST);
    if (cut) gl.disable(gl.SCISSOR_TEST);
    try {
      const { x, y, w, h } = from, eye = this.store(0, w, h);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, shown.frame);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, eye);
      gl.blitFramebuffer(x, y, x + w, y + h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      if (w === width && h === height) return eye;
      const all = this.store(1, width, height);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, eye);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, all);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      return all;
    } finally {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
      if (cut) gl.enable(gl.SCISSOR_TEST);
    }
  }

  private store(i: number, w: number, h: number): WebGLFramebuffer {
    const { gl } = this, s = (this.stores[i] ??= { frame: gl.createFramebuffer()!, pixels: gl.createRenderbuffer()!, w: 0, h: 0 });
    if (s.w === w && s.h === h) return s.frame;
    Object.assign(s, { w, h });
    const bound = gl.getParameter(gl.RENDERBUFFER_BINDING) as WebGLRenderbuffer | null, draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.bindRenderbuffer(gl.RENDERBUFFER, s.pixels);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.frame);
    gl.framebufferRenderbuffer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, s.pixels);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    gl.bindRenderbuffer(gl.RENDERBUFFER, bound);
    return s.frame;
  }
}
