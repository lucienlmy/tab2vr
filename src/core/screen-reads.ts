// Pages look at their own screen past three.js: a replay of the last seconds, a photo, a mark of what is under the cursor. In VR nothing is drawn
// on the page's canvas, the picture is in the headset's buffer, and they would get black. So while the page's frame runs, whoever reads
// from the canvas gets the picture of the eye that is drawn: as large as the canvas and in its shape, cut from around the middle of the lens.
type Gl = WebGL2RenderingContext;
interface Box { x: number; y: number; w: number; h: number }
/** Where the picture is: in which buffer, in which part of it, and where the middle of the lens is there (-1..1). */
export interface Shown { frame: WebGLFramebuffer | null; at: Box; middle: readonly [number, number] }
type Call = (this: unknown, ...args: any[]) => unknown;
interface Store { frame: WebGLFramebuffer; pixels: WebGLRenderbuffer; w: number; h: number }
/** A photo is drawn and saved from the same picture, and a page that draws its screen in each frame does not wait for the card in each. */
const SAME_MS = 100;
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
  private still: { canvas: HTMLCanvasElement; at: number } | null = null;

  /** `shown`: null outside the page's frame. */
  constructor(private readonly gl: Gl, private readonly shown: () => Shown | null) {
    if (typeof gl.blitFramebuffer !== 'function') return; // WebGL 1 can't cut it out
    for (const name of READERS) this.wrap(gl, name, (was) => (...args) => {
        const mask = args[8] as number, rest = name === 'blitFramebuffer' ? mask & ~gl.COLOR_BUFFER_BIT : 0;
        if (rest) { // the picture has no depth: that comes from where the page asks for it, and so do the errors
          args[8] = rest;
          was.apply(gl, args);
          if (rest === mask) return;
          args[8] = gl.COLOR_BUFFER_BIT;
        }
        return this.read(() => was.apply(gl, args));
      });
    // The same for a photo: the canvas is drawn on another one, or saved as a file.
    const canvas = gl.canvas as HTMLCanvasElement, win = canvas.ownerDocument?.defaultView as (Window & typeof globalThis) | null | undefined, self = this;
    if (!win) return;
    for (const name of ['toBlob', 'toDataURL']) this.wrap(canvas, name, (was) => (...args) => was.apply(self.photo() ?? canvas, args));
    for (const kind of [win.CanvasRenderingContext2D, win.OffscreenCanvasRenderingContext2D]) if (kind) this.wrap(kind.prototype, 'drawImage', (was) => function (this: unknown, ...args) {
      if (args[0] === canvas) args[0] = self.photo() ?? canvas;
      return was.apply(this, args);
    });
  }

  private wrap(on: object, name: string, make: (was: Call) => Call): void {
    const all = on as Record<string, Call>, own = Object.getOwnPropertyDescriptor(on, name), mine = all[name] = make(all[name]!);
    this.undo.push(() => {
      if (all[name] !== mine) return; // someone else has wrapped it since
      if (own) Object.defineProperty(on, name, own); else delete all[name];
    });
  }

  /** The picture as a canvas of the same size. */
  private photo(): HTMLCanvasElement | null {
    const { gl } = this, { width, height } = gl.canvas, now = performance.now(), shown = this.busy ? null : this.shown();
    if (!shown || !width || !height) return null;
    const { canvas } = this.still ??= { canvas: (gl.canvas as HTMLCanvasElement).ownerDocument.createElement('canvas'), at: -Infinity };
    if (now - this.still.at < SAME_MS && canvas.width === width && canvas.height === height) return canvas;
    const pixels = new Uint8ClampedArray(width * height * 4), line = width * 4;
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, pack = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
    const ways = [gl.PACK_ROW_LENGTH, gl.PACK_SKIP_ROWS, gl.PACK_SKIP_PIXELS], set = ways.map((w) => gl.getParameter(w) as number);
    this.busy = true;
    try {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      ways.forEach((w) => gl.pixelStorei(w, 0));
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.picture(shown));
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer));
    } finally {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
      ways.forEach((w, i) => gl.pixelStorei(w, set[i]!));
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
      this.busy = false;
    }
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
    const row = new Uint8ClampedArray(line);
    for (let a = 0, b = (height - 1) * line; a < b; a += line, b -= line) { // the card's first line is the lowest
      row.set(pixels.subarray(a, a + line));
      pixels.copyWithin(a, b, b + line);
      pixels.set(row, b);
    }
    Object.assign(canvas, { width, height });
    canvas.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0);
    this.still.at = now;
    return canvas;
  }

  dispose(): void {
    for (const f of this.undo.splice(0).reverse()) f();
    this.still = null;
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
