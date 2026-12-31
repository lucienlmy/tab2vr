// Sparks, snow and stars are often points: the page says how many pixels of its picture each of them takes. An eye's picture has more pixels than
// the page's, and shows more of the world with them. A size that the page has made for its window is a dot too small to see in the headset, and
// one that follows the height of the picture alone gets too large. Here each point takes as much of the world as it does on the monitor.
import type { PerspectiveCamera } from 'three';

export const DOT = 'tab2vrDot';
const FRAMES = 20; // until the page has heard of its new size
const SURE = 3; // looks at a number that still is of the size before
const HEARS = 5000; // ms: so long it may take a page to hear of its new size. A fast one draws dozens of frames until then
const LARGE = 40; // a number that may be about the size of the picture

/** What the size of a shader's points is made of. */
export interface DotSize { numbers: string[]; lens: boolean; /** three.js's own shader: do its points get smaller further away? */ three: 'far' | 'same' | null }

/** Null: it draws no points of a world. */
export function aboutDots(source: string): DotSize | null {
  if (!source.includes('gl_PointSize') || source.includes(DOT)) return null;
  const code = source.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, ' ');
  const puts = [...code.matchAll(/([A-Za-z_]\w*)(?:\s*\.\s*\w+|\s*\[[^\]]*\])?\s*[*/+-]?=(?!=)([^;]*);/g)].map((m) => ({ to: m[1]!, by: m[2]! }));
  const sizes = puts.filter((p) => p.to === 'gl_PointSize');
  // One pixel each: they put numbers into a picture, and nobody sees them.
  if (!sizes.length || !/\b(?:projection|viewProj)\w*/i.test(code) || !/\bvoid\s+main\s*\(/.test(code) || sizes.every((p) => /^\s*[01]?\.?0*\s*$/.test(p.by))) return null;
  const known = new Set(['gl_PointSize']), texts: string[] = [];
  for (const name of known) {
    const own = puts.filter((p) => p.to === name).map((p) => p.by), at = new RegExp(String.raw`\b(?:float|vec[234])\s+${name}\s*\([^)]*\)\s*\{`).exec(code);
    if (at) own.push(code.slice(at.index + at[0].length, code.indexOf('\n}', at.index) + 1 || undefined)); // a function of the page
    for (const t of own) { texts.push(t); for (const [w] of t.matchAll(/(?<![\w.])[A-Za-z_]\w*/g)) if (w !== 'gl_Position' && w !== 'mvPosition') known.add(w); }
  }
  const given = [...code.matchAll(/\buniform\s+(?:(?:highp|mediump|lowp)\s+)?(?:float|vec2)\s+([^;]+);/g)].flatMap((m) => m[1]!.split(',').map((n) => n.trim()));
  return {
    numbers: given.filter((n) => known.has(n)),
    lens: texts.some((t) => /\bprojectionMatrix\s*\[\s*[01]\s*\]/.test(t)),
    three: /\buniform\s+float\s+scale\s*;/.test(code) && /\buniform\s+float\s+size\s*;/.test(code) && code.includes('USE_SIZEATTENUATION') ? (/#define\s+USE_SIZEATTENUATION/.test(code) ? 'far' : 'same') : null,
  };
}

const withDot = (source: string): string => source.replace(/\bvoid\s+main\s*\(\s*(?:void)?\s*\)/g, `void ${DOT}Main()`)
  + `\nuniform highp float ${DOT};\nvoid main() {\n  ${DOT}Main();\n  if (${DOT} > 0.0) gl_PointSize *= ${DOT};\n}\n`;

/**
 * Is a picture of this shape one of what the eye sees, whole or smaller? The page also draws maps, mirrors and pictures full of numbers.
 * They keep their own size and lens in the headset, and so do the points in them.
 */
export const isEyes = (width: number, height: number, eye: { width: number; height: number }): boolean => Math.abs((width * eye.height) / (height * eye.width) - 1) < 0.03;

/**
 * Many pages open their lens in a narrow picture, so that as much is seen to the sides. An eye's picture is narrow, but the eye has a lens of its
 * own, so what counts for the size of things is the lens the page had on the monitor. How many times that one was stronger; 1 if the page has
 * done no such thing. `flat`, `own`: its lens before VR and now. `shapes`: how wide each picture is for its height.
 */
export const opened = (flat: number, own: number, shapes: { page: number; eye: number }): number => {
  const by = flat / own;
  return flat > 0 && by > 1.01 && by < (shapes.page / shapes.eye) * 1.05 ? by : 1;
};

/** A picture: its height in pixels, how many of them the page counts as one, and how much the lens makes things larger. */
export interface Sight { height: number; density: number; lens: number }

/**
 * How much of the change from the page's picture to the eye's is in `value` already. Null: nobody knows. `old`: what it was before VR.
 */
export function partOf(value: number, old: number | null, page: Sight, eye: Sight): number | 'old' | null {
  const near = (a: number, b: number) => Math.abs(a / b - 1) < 0.004, tall = (s: Sight) => [[s.height, 1], [s.height / s.density, 1], [s.height, s.lens], [s.height / s.density, s.lens]] as const;
  const mine = tall(eye), its = tall(page);
  for (const [i, [h, l]] of mine.entries()) {
    const [ph, pl] = its[i]!, by = (h * l) / (ph * pl);
    if (near(by, 1)) continue;
    if (old && near(value / old, by)) return by;
    if (old && near(old / value, by)) return by; // the size of one pixel: it is divided by that
    for (const k of [1, 0.5]) if (near(value, h * l * k) || near(1 / value, h * l * k)) return by;
  }
  for (const [h, l] of its) for (const k of [1, 0.5]) if (near(value, h * l * k) || near(1 / value, h * l * k)) return 'old';
  if (eye.density !== page.density && old !== null && near(value, eye.density) && near(old, page.density)) return eye.density / page.density;
  if (old !== null && near(value, old)) return 1;
  const size = Math.abs(value);
  return size < LARGE && (size > 1 / LARGE || !size) ? 1 : null;
}

type Gl = WebGL2RenderingContext;
interface Program { size: DotSize; old: Map<string, number>; frames: number; looks: number; /** which of its numbers follow the picture, and with the lens? */ follows: { height: number; lens: number; density: number; fixed: number } | null; leave: boolean; place: WebGLUniformLocation | null | undefined; is: number; used: boolean }

/** The page's programs that draw points. */
export class Dots {
  private readonly shaders = new WeakMap<WebGLShader, DotSize>();
  private readonly programs = new Map<WebGLProgram, Program>();
  private readonly use: Gl['useProgram'];
  private readonly set: Gl['uniform1f'];
  private now: WebGLProgram | null = null;
  private page: Sight | null = null;
  private eye: Sight | null = null;
  /** Of the page's lens: it may come closer for a moment, to aim, and the points are not to change with that. */
  private wide = 0;
  private narrow = 0;
  /** The part of a picture that is drawn into now, and how wide an eye's is. */
  private into: { width: number; height: number } | null = null;
  private across = 0;
  /** The page's lens and the shape of its picture on the monitor; how much it has opened the lens for the headset, looked at in the first frames. */
  private flat = 0;
  private shape = 1;
  private opened = 1;
  private heard = 0;
  /** When the first frame for an eye came. */
  private since = 0;

  constructor(private readonly gl: Gl, private readonly clock: () => number = () => performance.now()) {
    const { shaderSource, attachShader, useProgram, uniform1f, deleteProgram } = gl;
    this.use = useProgram;
    this.set = uniform1f;
    gl.shaderSource = (shader, source) => {
      const size = typeof source === 'string' ? aboutDots(source) : null;
      if (size) this.shaders.set(shader, size);
      shaderSource.call(gl, shader, size ? withDot(source) : source);
    };
    gl.attachShader = (program, shader) => {
      const size = this.shaders.get(shader);
      if (size) this.programs.set(program, { size, old: new Map(), frames: 0, looks: 0, follows: null, leave: false, place: undefined, is: 0, used: false });
      attachShader.call(gl, program, shader);
    };
    gl.deleteProgram = (program) => { if (program) this.programs.delete(program); deleteProgram.call(gl, program); };
    gl.useProgram = (program) => {
      useProgram.call(gl, program);
      this.now = program;
      const its = program && this.programs.size ? this.programs.get(program) : undefined;
      if (its) its.used = true;
    };
    const { viewport } = gl;
    gl.viewport = (x, y, width, height) => { viewport.call(gl, x, y, width, height); this.into = { width, height }; };
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'] as const) {
      const draw = gl[name] as (...args: unknown[]) => void;
      (gl as unknown as Record<string, typeof draw>)[name] = (mode, a, b, c, d) => {
        const p = mode === 0 && this.eye && this.now ? this.programs.get(this.now) : undefined; // 0: points
        if (!p?.is || !p.place || !this.into || isEyes(this.into.width, this.into.height, { width: this.across, height: this.eye!.height })) { draw.call(gl, mode, a, b, c, d); return; }
        this.set.call(gl, p.place, 0);
        draw.call(gl, mode, a, b, c, d);
        this.set.call(gl, p.place, p.is);
      };
    }
  }

  /** The headset comes next: until now the page has drawn for its window. */
  before(density: number, lens: number): void {
    if (this.eye) return;
    this.flat = lens;
    this.shape = this.gl.drawingBufferWidth / this.gl.drawingBufferHeight;
    this.opened = 1;
    this.heard = 0;
    this.page = { height: this.gl.drawingBufferHeight, density, lens: 0 };
    this.wide = this.narrow = 0;
    for (const [program, p] of this.programs) {
      Object.assign(p, { frames: 0, looks: 0, follows: null, leave: false });
      p.old.clear();
      if (p.used) for (const n of p.size.numbers) { const v = this.number(program, n); if (v !== null) p.old.set(n, v); }
    }
  }

  /** Once a frame: what an eye sees now, and how much the lens of the page makes things larger. */
  sees(width: number, height: number, density: number, lens: number, own: number): void {
    const { page } = this;
    if (!page || !this.programs.size || !(own > 0) || !(lens > 0) || !(height > 0) || !(width > 0)) return;
    this.across = width;
    if (!this.wide || own < this.wide) { this.wide = own; this.narrow = 0; } else if (own > this.wide * 1.01 && ++this.narrow > 700) { this.wide = own; this.narrow = 0; } else if (own <= this.wide * 1.01) this.narrow = 0;
    // Its lens opens when it hears of the size: that may be long after the first frames. The widest one counts, as it may aim meanwhile.
    if (!this.heard++) this.since = this.clock();
    const news = this.heard < FRAMES || this.clock() - this.since < HEARS;
    if (news && this.heard > FRAMES / 2) this.opened = opened(this.flat, this.wide, { page: this.shape, eye: width / height });
    page.lens = this.wide * this.opened;
    const eye = this.eye = { height, density, lens }, all = (height * lens) / (page.height * page.lens);
    let other = false;
    for (const [program, p] of this.programs) {
      if (!p.used || p.leave) continue;
      if ((!p.follows || news) && ++p.frames % FRAMES === 0) this.look(program, p, page, eye);
      const f = p.follows as Program['follows'];
      if (!f) continue;
      const has = f.fixed * (height / page.height) ** f.height * (lens / page.lens) ** f.lens * (density / page.density) ** f.density, by = Math.round((all / has) * 200) / 200;
      if (by === p.is) continue;
      this.put(program, p, by);
      other = true;
    }
    if (other) this.use.call(this.gl, this.now);
  }

  /** The page draws for its window again. */
  rest(): void {
    this.eye = null;
    for (const [program, p] of this.programs) if (p.is) this.put(program, p, 0);
    this.use.call(this.gl, this.now);
  }

  get told(): string { return [...this.programs.values()].filter((p) => p.used).map((p) => (p.leave ? '?' : p.is || '-')).join(' '); }

  private put(program: WebGLProgram, p: Program, by: number): void {
    const { gl } = this;
    p.place ??= gl.getUniformLocation(program, DOT);
    p.is = by;
    this.use.call(gl, program);
    this.set.call(gl, p.place, by);
  }

  /** Which numbers of the page follow the size of its picture. */
  private look(program: WebGLProgram, p: Program, page: Sight, eye: Sight): void {
    const follows = { height: 0, lens: p.size.lens ? 1 : 0, density: 0, fixed: 1 }, h = eye.height / page.height, d = eye.density / page.density, l = eye.lens / page.lens;
    if (p.size.three) { // it goes by the height of the headset's own picture, however large the page draws for an eye, and counts each pixel as one
      const half = p.size.three === 'far' ? this.number(program, 'scale') : null;
      follows.fixed = half ? (half * 2) / page.height : 1 / page.density;
      p.follows = follows;
      return;
    }
    p.looks++;
    for (const n of p.size.numbers) {
      const value = this.number(program, n);
      if (value === null) { p.leave = true; return; }
      const part = partOf(value, p.old.get(n) ?? null, page, eye);
      if (part === 'old' && p.looks < SURE) return; // it may not have heard yet
      if (part === null) { p.leave = true; return; }
      if (part === 'old' || part === 1) continue;
      const like = (x: number) => Math.abs(part / x - 1) < 0.004;
      if (like(h * l)) { follows.height = 1; follows.lens = 1; } else if (like(h)) follows.height = 1;
      else if (like((h / d) * l)) { follows.height = 1; follows.density -= 1; follows.lens = 1; } else if (like(h / d)) { follows.height = 1; follows.density -= 1; } else follows.density += 1;
    }
    p.follows = follows;
  }

  /** A number the page has given its shader; of two, the second: how tall. */
  private number(program: WebGLProgram, name: string): number | null {
    const { gl } = this, place = gl.getUniformLocation(program, name);
    if (!place) return 1; // the shader does without it
    const v = gl.getUniform(program, place) as number | Float32Array;
    return typeof v === 'number' ? v : v?.[1] ?? null;
  }
}

const watched = new WeakMap<object, Dots>();

/** Every shader the page hands to this context from now on. */
export function watchDots(gl: RenderingContext | null): void {
  if (gl && 'texStorage2D' in gl && !watched.has(gl)) watched.set(gl, new Dots(gl as Gl));
}
export const dotsOf = (gl: object): Dots | undefined => watched.get(gl);

/** How much a camera of the page makes things larger. */
export const lensPower = (c: PerspectiveCamera): number => (c.zoom || 1) / Math.tan((c.fov * Math.PI) / 360);
