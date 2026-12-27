// Pages look at their own screen past three.js: a replay of the last seconds, a photo, a mark of what is under the cursor. In VR nothing is drawn
// on the page's canvas, the picture is in the headset's buffer, and they would get black. So while the page's frame runs, whoever reads
// from the canvas gets the picture of the eye that is drawn: as large as the canvas and in its shape, cut from around the middle of the lens.
type Gl = WebGL2RenderingContext;
interface Box { x: number; y: number; w: number; h: number }
/** Where the picture is: in which buffer, in which part of it, and where the middle of the lens is there (-1..1). */
export interface Shown { frame: WebGLFramebuffer | null; at: Box; middle: readonly [number, number] }
type Call = (this: unknown, ...args: any[]) => unknown;
interface Store { frame: WebGLFramebuffer; pixels: WebGLRenderbuffer; w: number; h: number }
const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D picture;
out vec4 color;
void main() { color = vec4(texelFetch(picture, ivec2(gl_FragCoord.xy), 0).rgb, 1.0); }`;
interface Printer { program: WebGLProgram; vao: WebGLVertexArrayObject; texture: WebGLTexture; frame: WebGLFramebuffer; w: number; h: number }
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
  private readonly samples = new WeakMap<WebGLFramebuffer, boolean>();
  private busy = false;
  private printer: Printer | null = null;
  private broken = false;

  /** `shown`: null outside the page's frame. `between`: puts what the page has drawn since then on its canvas. `small`: puts a small picture there that the page has just drawn, and says what to copy. */
  constructor(private readonly gl: Gl, private readonly shown: () => Shown | null, private readonly between: () => void = () => {}, private readonly small: (args: unknown[]) => unknown[] | null = () => null) {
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
    for (const name of ['toBlob', 'toDataURL']) this.wrap(canvas, name, (was) => function (this: unknown, ...args) { self.photo(); return was.apply(this, args); });
    for (const kind of [win.CanvasRenderingContext2D, win.OffscreenCanvasRenderingContext2D]) if (kind) this.wrap(kind.prototype, 'drawImage', (was) => function (this: unknown, ...args) {
      if (args[0] === canvas) {
        const own = self.busy ? null : self.small(args);
        if (own) return was.apply(this, own);
        self.photo();
      }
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

  /** Puts the picture on the canvas itself: the browser takes it from there without the page waiting for the card. Drawn, not copied: a smooth canvas takes no copies. */
  private photo(): void {
    const { gl } = this, { width, height } = gl.canvas, shown = this.busy || this.broken ? null : this.shown();
    if (!shown) return this.outside();
    if (!shown.frame || !width || !height) return; // no buffer of its own: the picture is on the canvas already
    const get = <T>(what: number) => gl.getParameter(what) as T, frames = [get<WebGLFramebuffer | null>(gl.READ_FRAMEBUFFER_BINDING), get<WebGLFramebuffer | null>(gl.DRAW_FRAMEBUFFER_BINDING)] as const;
    const program = get<WebGLProgram | null>(gl.CURRENT_PROGRAM), vao = get<WebGLVertexArrayObject | null>(gl.VERTEX_ARRAY_BINDING), unit = get<number>(gl.ACTIVE_TEXTURE), view = get<Int32Array>(gl.VIEWPORT); // the browser knows these without asking the card, but not the mask of the colours: three.js leaves that open
    const off = [gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST, gl.BLEND].filter((what) => gl.isEnabled(what));
    gl.activeTexture(gl.TEXTURE0);
    const texture = get<WebGLTexture | null>(gl.TEXTURE_BINDING_2D), sampler = get<WebGLSampler | null>(gl.SAMPLER_BINDING);
    this.busy = true;
    try {
      const from = this.picture(shown), to = this.print(width, height);
      for (const what of off) gl.disable(what);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.frame);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.useProgram(to.program);
      gl.bindVertexArray(to.vao);
      gl.bindTexture(gl.TEXTURE_2D, to.texture);
      gl.bindSampler(0, null);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } catch { this.broken = true; } finally {
      gl.bindSampler(0, sampler);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.activeTexture(unit);
      gl.bindVertexArray(vao);
      gl.useProgram(program);
      gl.viewport(view[0]!, view[1]!, view[2]!, view[3]!);
      for (const what of off) gl.enable(what);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, frames[0]);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frames[1]);
      this.busy = false;
    }
  }

  /** Its texture is as large as the canvas. The caller puts back what is bound. */
  private print(w: number, h: number): Printer {
    const { gl } = this;
    if (!this.printer) {
      const program = gl.createProgram()!;
      for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, text);
        gl.compileShader(s);
        gl.attachShader(program, s);
        gl.deleteShader(s);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('screen reads: ' + gl.getProgramInfoLog(program));
      this.printer = { program, vao: gl.createVertexArray()!, texture: gl.createTexture()!, frame: gl.createFramebuffer()!, w: 0, h: 0 };
    }
    const p = this.printer;
    if (p.w === w && p.h === h) return p;
    gl.deleteTexture(p.texture); // the size of this kind can't be changed
    Object.assign(p, { texture: gl.createTexture()!, w, h });
    gl.bindTexture(gl.TEXTURE_2D, p.texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.frame);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.texture, 0);
    return p;
  }

  dispose(): void {
    for (const f of this.undo.splice(0).reverse()) f();
    const { gl, printer: p } = this;
    if (p) { gl.deleteProgram(p.program); gl.deleteVertexArray(p.vao); gl.deleteTexture(p.texture); gl.deleteFramebuffer(p.frame); }
    this.printer = null;
    for (const s of this.stores.splice(0)) if (s) { this.gl.deleteFramebuffer(s.frame); this.gl.deleteRenderbuffer(s.pixels); }
  }

  private outside(): void {
    if (this.busy) return;
    this.busy = true;
    try { this.between(); } catch { /* as before: an empty canvas */ } finally { this.busy = false; }
  }

  private read(run: () => unknown): unknown {
    const { gl } = this;
    if (this.busy || gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)) return run();
    const shown = this.shown();
    if (!shown) { this.outside(); return run(); }
    if (!shown.frame) return run(); // no buffer of its own: the picture is on the canvas already, and three.js copies the part of each eye itself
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
      const { x, y, w, h } = from, { at } = shown, still = this.sampled(shown.frame); // samples can't be moved either: they stay in their place
      const eye = still ? this.store(0, at.x + at.w, at.y + at.h) : this.store(0, w, h), [l, b] = still ? [x, y] : [0, 0];
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, shown.frame);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, eye);
      gl.blitFramebuffer(x, y, x + w, y + h, l, b, l + w, b + h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      if (!still && w === width && h === height) return eye;
      const all = this.store(1, width, height);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, eye);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, all);
      gl.blitFramebuffer(l, b, l + w, b + h, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      return all;
    } finally {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
      if (cut) gl.enable(gl.SCISSOR_TEST);
    }
  }

  /** Has it several samples for each pixel? Asked once: the page's thread waits for the answer. */
  private sampled(frame: WebGLFramebuffer | null): boolean {
    const { gl, samples } = this;
    if (!frame) return false;
    let many = samples.get(frame);
    if (many === undefined) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame); // the caller puts back what was there
      samples.set(frame, many = (gl.getParameter(gl.SAMPLES) as number) > 0);
    }
    return many;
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
