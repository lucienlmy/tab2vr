// WebGL: for the second eye three.js goes through the whole world again, and tells the graphics card the same things as for the first one, but for
// the few numbers that hang on the camera. So what it says for the first eye is written down and said again, with those numbers turned into the
// other eye's. What there is to turn, and how, is not guessed: now and then three.js draws the second eye itself, and the two are compared.
// Wherever they differ in anything else, three.js goes on drawing both.
import type { Matrix4, Vector3 } from 'three';
import { asideOf, type Aside } from './aside';
import { Between, firstWay, inverse, times, Way, waysFor } from './eye-numbers-of';
import { wideLens } from './second-eye';
import { keepSeen, sidesOf, type Sides } from './seen-by-one';
import { ShapesKept } from './shape-kept';
import type { Object3D, PerspectiveCamera, WebGLRenderer } from './three';

type Gl = WebGL2RenderingContext;
type Method = (...args: unknown[]) => unknown;
/** One number, vector or matrix of a program. `value`: what the card has now; null: nobody has set it since we listen. */
interface Uniform { loc: object; prog: Prog; name: string; value: ArrayLike<number> | null; size: number; op: number; sampler: boolean; kind: number; ways: number; seen: boolean; stamp: number; was: ArrayLike<number> | null; late: boolean; /** it shows each eye a picture of its own */ split: boolean; /** we have made it for each eye */ given: boolean }
interface Prog { id: object; all: Uniform[]; known: boolean; /** changed since the tape began */ told: Uniform[]; tape: number; ready: number; /** three.js knows nothing of it, and it asks for nothing */ plain: boolean }
/** One switch of the card. */
interface Switch { key: number; op: number; args: unknown[]; stamp: number; was: unknown[] | null }
/** One draw, or something else that changes a picture. */
interface Deed { /** the thing that has worked something out itself before this draw */ by: object | null; op: number; args: unknown[]; into: unknown; prog: Prog | null; shape: unknown; values: Map<Uniform, ArrayLike<number> | null>; pictures: Map<number, unknown>; /** it hides what is behind it, whichever of the two comes first */ solid: boolean }
interface Tape { /** the buffers that the smoothed picture goes to from the one where the world began, in order: each eye may have its own */ outs: object[]; ops: number[]; at: number[]; args: unknown[]; bad: string; deeds: Deed[] | null; view: number[]; lens: number[]; home: Map<number, unknown[]>; draws: number; /** those of them that the second eye has, too */ mine: number; progs: Prog[]; unit: number; /** something that has not been compared yet */ fresh: object | null; /** pictures of the first eye's own that it shows */ halves: Set<object> }
interface Leaf { addr?: object; id?: unknown; type?: number; seq?: Leaf[]; cache?: ArrayLike<number> }
interface EyeView { matrixWorld: Matrix4; projectionMatrix: Matrix4 }
/** `wide`: a lens that sees what either eye does. `own`: that of the first eye. What is seen by each of the two. */
export interface Both { wide: Matrix4; own: Matrix4; first: Sides; second: Sides }
interface Pose { view: number[]; lens: number[] }

const FB = 0x8d40, READ_FB = 0x8ca8, DRAW_FB = 0x8ca9, SCISSOR_TEST = 0xc11, DEPTH_TEST = 0xb71, STENCIL_TEST = 0xb90, BLEND = 0xbe2, NEARER = [0x201, 0x203, 0x204, 0x206], UNIFORM_BUFFER = 0x8a11, FEEDBACK_BUFFER = 0x8c8e, ELEMENTS = 0x8893, TEXTURE0 = 0x84c0;
const isSampler = (t: number): boolean => (t >= 0x8b5e && t <= 0x8b62) || (t >= 0x8dc1 && t <= 0x8dc5) || (t >= 0x8dca && t <= 0x8dd7);

/** They change a picture: into the buffer that is on. */
const MANY = ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']; // many things of one kind with one call, by an extension
const DEEDS = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', ...MANY, 'clear', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'clearBufferfi', 'blitFramebuffer', 'invalidateFramebuffer', 'invalidateSubFramebuffer', 'generateMipmap', 'copyTexSubImage2D', 'copyTexImage2D', 'copyTexSubImage3D', 'readBuffer', 'drawBuffers'];
const DRAWS = 5 + MANY.length; // of these
/** They hold until told otherwise. */
const SWITCHES = ['enable', 'disable', 'activeTexture', 'bindTexture', 'bindVertexArray', 'bindFramebuffer', 'viewport', 'scissor', 'depthMask', 'depthFunc', 'depthRange', 'colorMask', 'clearColor', 'clearDepth', 'clearStencil', 'blendColor', 'blendFunc', 'blendFuncSeparate', 'blendEquation', 'blendEquationSeparate', 'cullFace', 'frontFace', 'stencilFunc', 'stencilMask', 'stencilOp', 'polygonOffset', 'lineWidth', 'bindSampler', 'bindRenderbuffer', 'bindBuffer', 'useProgram'];
/** The shape of a thing: it stays with the thing. Where two things share one, `ShapesKept` sees to it. */
const SHAPES = ['vertexAttribPointer', 'vertexAttribIPointer', 'vertexAttribDivisor', 'enableVertexAttribArray', 'disableVertexAttribArray', 'vertexAttrib1fv', 'vertexAttrib2fv', 'vertexAttrib3fv', 'vertexAttrib4fv', 'uniformBlockBinding', 'bindBufferBase', 'bindBufferRange'];
/** Not for a tape. */
const NEVER = ['beginTransformFeedback', 'endTransformFeedback', 'readPixels', 'fenceSync', 'stencilFuncSeparate', 'stencilMaskSeparate', 'stencilOpSeparate'];
const NUMBERS: Record<string, number> = { uniform1f: 1, uniform2f: 2, uniform3f: 3, uniform4f: 4, uniform1i: 1, uniform2i: 2, uniform3i: 3, uniform4i: 4, uniform1ui: 1, uniform2ui: 2, uniform3ui: 3, uniform4ui: 4 };
const LISTS: Record<string, number> = { uniform1fv: 1, uniform2fv: 2, uniform3fv: 3, uniform4fv: 4, uniform1iv: 1, uniform2iv: 2, uniform3iv: 3, uniform4iv: 4, uniform1uiv: 1, uniform2uiv: 2, uniform3uiv: 3, uniform4uiv: 4 };
const MATRICES: Record<string, number> = { uniformMatrix2fv: 4, uniformMatrix3fv: 9, uniformMatrix4fv: 16, uniformMatrix2x3fv: 6, uniformMatrix3x2fv: 6, uniformMatrix2x4fv: 8, uniformMatrix4x2fv: 8, uniformMatrix3x4fv: 12, uniformMatrix4x3fv: 12 };
const NAMES = [...DEEDS, ...SWITCHES, ...SHAPES, ...Object.keys(NUMBERS), ...Object.keys(LISTS), ...Object.keys(MATRICES)];
const op = (name: string): number => NAMES.indexOf(name);
const BLIT = op('blitFramebuffer'), MIPMAP = op('generateMipmap'), COPY_LAST = op('copyTexSubImage3D');
const DEED_END = DEEDS.length, NUMBER_AT = op('uniform1f'), LIST_AT = op('uniform1fv'), MATRIX_AT = op('uniformMatrix2fv');
const [BIND_FB, VIEWPORT, SCISSOR, ENABLE, DISABLE, ACTIVE, TEXTURE, VAO, PROGRAM, BUFFER, SAMPLER] = ['bindFramebuffer', 'viewport', 'scissor', 'enable', 'disable', 'activeTexture', 'bindTexture', 'bindVertexArray', 'useProgram', 'bindBuffer', 'bindSampler'].map(op) as [number, number, number, number, number, number, number, number, number, number, number];
const KINDS = [0x0de1, 0x8513, 0x806f, 0x8c1a]; // flat, cube, 3D, a pile
/** Which of the KINDS such a sampler reads, -1: not known. On the same unit pictures of the other kinds may lie, left there by something else. */
const kindOf = (t: number): number => [[0x8b5e, 0x8b62, 0x8dca, 0x8dd2], [0x8b60, 0x8dc5, 0x8dcc, 0x8dd4], [0x8b5f, 0x8dcb, 0x8dd3], [0x8dc1, 0x8dc4, 0x8dcf, 0x8dd7]].findIndex((all) => all.includes(t));
/** Two ways to say the same: blending for all, or colours and what shows through apart. */
const TWINS = new Map([['blendFuncSeparate', 'blendFunc'], ['blendEquationSeparate', 'blendEquation']].map(([a, b]) => [op(a!), op(b!)]));
/** Which picture each eye is drawn to, and where in it. */
const DRAW_TO = op('bindFramebuffer') * 65536, READ_FROM = DRAW_TO + 1, isPlace = (key: number): boolean => key === DRAW_TO || key === READ_FROM || key === VIEWPORT * 65536 || key === SCISSOR * 65536 || key === ENABLE * 65536 + SCISSOR_TEST;

interface Told { value: unknown }
const elementsOf = (u: Told): ArrayLike<number> => (u.value as { elements?: ArrayLike<number> } | null)?.elements ?? [];
const alikeOnCard = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => { if (a.length !== b.length || !a.length) return false; for (let i = 0; i < a.length; i++) if (Math.fround(a[i]!) !== Math.fround(b[i]!)) return false; return true; }; // as the card gets it
/** Whether this number is not the first eye's in the second one. */
const isTurned = (u: Uniform): boolean => u.given || (u.ways > 1 && !(u.ways & 1));
const OWN = 'each eye has a picture of its own there, and not always the same one';
const SURE = 3; // pictures that have shown the same
const CHECK = 240; // pictures after which it is looked again
const PARTINGS = 20; // then nothing will ever be played, and to compare costs more than to draw
const FAR = 200; // deeds: so far on a thing of the other eye is looked for
const REST = 600; // pictures, the first time: whoever draws like that today will hardly do otherwise in a moment
const same = (a: ArrayLike<unknown>, b: ArrayLike<unknown>): boolean => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

const nameOf = (to: unknown, home: unknown, outs: readonly object[]): unknown => {
  if (to === home) return 'home';
  const i = outs.indexOf(to as object);
  return i < 0 ? to : `out ${i}`;
};

export class GlTape {
  private readonly gl: Gl;
  private readonly shapes: ShapesKept;
  private readonly own: Method[] = [];
  private readonly undo: Array<() => void> = [];
  private readonly switches = new Map<number, Switch>();
  private readonly progs = new Map<object, Prog>();
  private readonly byLoc = new WeakMap<object, Uniform>();
  private prog: Prog | null = null;
  private unit = 0;
  private tape: Tape | null = null; // what is written to at the moment
  private first: { tape: Tape; scene: object; camera: object } | null = null;
  private stamp = 1; // each tape is a new one
  private after = false; // the tape has ended, and others go on
  private changed: Switch[] = [];
  private touched: Uniform[] = [];
  /** the buffers that the second eye is drawn to: a map of shadows is good for both */
  private wanted = new Set<unknown>();
  /** and all that were drawn to for the first one */
  private heard = new Set<unknown>();
  private sure = 0;
  private left = 0;
  private rest = 0;
  private pause = REST;
  private turn: Between | null = null;
  private lens: { camera: PerspectiveCamera; own: Matrix4 } | null = null;
  private atStart: (() => void) | null = null;
  /** What is ours is not for the tape. */
  private readonly ours: Aside;
  private pose: Pose | null = null;
  readonly stats = { played: 0, compared: 0, given: 0, ops: 0, why: '' };

  static fits(renderer: WebGLRenderer): boolean {
    const gl = renderer.getContext?.() as Partial<Gl> | undefined, { state, info } = renderer as unknown as { state?: { useProgram?: unknown }; info?: { programs?: unknown } };
    return !!gl && typeof gl.drawElementsInstanced === 'function' && typeof gl.bindVertexArray === 'function' && typeof state?.useProgram === 'function' && Array.isArray(info?.programs);
  }

  constructor(private readonly renderer: WebGLRenderer, private readonly say: (text: string) => void = () => {}) {
    this.gl = renderer.getContext() as Gl;
    this.ours = asideOf(this.gl);
    this.shapes = new ShapesKept(this.gl, (name) => this.own[op(name)]!);
    NAMES.forEach((name, i) => this.wrap(name, i));
    for (const name of NEVER) this.forbid(this.gl, name);
    for (const name of ['bufferData', 'bufferSubData', 'texImage2D', 'texSubImage2D', 'texSubImage3D']) this.onUpload(name);
    this.onDelete();
    this.onShape();
    const many = this.gl.getExtension('WEBGL_multi_draw');
    if (many) for (const name of MANY) this.wrapMany(many as unknown as Record<string, Method>, name);
    this.readSwitches();
  }

  dispose(): void { this.lensBack(); this.first = this.tape = null; for (const f of this.undo.splice(0).reverse()) f(); }

  /** Another world, or the headset's lenses have changed. */
  reset(): void { this.first = null; this.sure = this.left = this.watch = 0; this.asked = new WeakMap(); this.heard = new Set(); this.wanted = new Set(); for (const p of this.progs.values()) { p.ready = 0; for (const u of p.all) { u.ways = -1; u.split = u.given = false; } } this.mates.clear(); this.mirrored = this.presents = false; }

  /** three.js draws the world for the first eye with `draw`. `eyes`: what the two see. */
  record(scene: Object3D, camera: PerspectiveCamera, eyes: (() => Both | null) | null, draw: () => void, gifts: readonly Told[] = []): void {
    this.first = null;
    this.gifts = gifts.map((of) => ({ of, first: Array.from(elementsOf(of)), second: [] }));
    if (this.tape || this.rest-- > 0) return draw();
    const both = eyes?.();
    if (!both) return draw();
    this.both = both;
    this.stamp++; this.after = false; this.changed.length = this.touched.length = 0;
    const learn = this.sure < SURE || this.left-- <= 0;
    if (this.batches === 1 || this.hooks === 1) this.findHooks(scene);
    this.batchEye = { camera, lens: both.wide, world: null, inverse: null, at: null };
    let tape: Tape | null;
    try { tape = this.write(scene, camera, both.own, learn, draw); } finally { if (!learn) this.batchEye = null; }
    this.after = true;
    if (tape) this.first = { tape, scene, camera };
  }

  /** The same world for the second eye. `draw`: three.js would do it. `parted`: how many of the page's numbers have become another for each eye. */
  second(scene: Object3D, camera: PerspectiveCamera, draw: () => void, parted = 0): void {
    const { first, batchEye } = this;
    this.first = this.batchEye = null;
    if (parted !== this.parted) { // what has been compared is no longer so
      this.parted = parted; this.reset();
      if (first && ++this.partings > PARTINGS) { this.giveUp('its numbers become others for each eye all the time'); return draw(); }
      if (first && !first.tape.deeds) { this.stats.given++; return draw(); }
    }
    if (!first || this.tape || first.scene !== scene || first.camera !== camera) return draw();
    const { tape } = first;
    for (const g of this.gifts) g.second = Array.from(elementsOf(g.of));
    if (tape.bad) { this.giveUp(tape.bad); return draw(); }
    if (this.batches === 1) { this.stats.given++; return draw(); } // each eye has still found its own things for them
    if (!camera.parent && camera.matrixWorldAutoUpdate !== false) camera.updateMatrixWorld();
    const pose = poseOf(camera), turn = new Between(tape.view, tape.lens, pose.view, pose.lens);
    if (tape.deeds) { this.batchEye = batchEye; return this.compare(tape, turn, scene, camera, draw); }
    if (tape.fresh) { this.lookFor(tape.fresh); return draw(); } // something new has come into view: next time
    const here = this.switches.get(DRAW_TO)?.args[1] as object | null | undefined, outs = (here && this.outs.get(here)) || [];
    for (const t of tape.halves) if (!this.mates.has(t)) { this.lookFor(t); return draw(); }
    if (outs.length < tape.outs.length) { this.lookFor(here ?? this); return draw(); } // where this eye's picture goes to is not known yet
    this.turn = turn;
    this.play(tape, outs);
    this.stats.played++; this.partings = 0; this.stats.ops = tape.ops.length;
  }

  // ---- writing

  private write(scene: Object3D, camera: PerspectiveCamera, looks: Matrix4, learn: boolean, draw: () => void): Tape | null {
    const { info } = this.renderer, tape: Tape = { outs: [], ops: [], at: [], args: [], bad: '', deeds: learn ? [] : null, view: [], lens: [], home: new Map(), draws: 0, mine: 0, progs: [], unit: 0, fresh: null, halves: new Set() };
    for (const [key, s] of this.switches) if (isPlace(key)) tape.home.set(key, [s.op, ...s.args]);
    // By the lens three.js finds out what is in view, and what is behind what: for both eyes it is the first one's own. Even a little further
    // back things would change places: two floors of one height, and the other one is seen. With its first program it is the eye's own again.
    this.lens = { camera, own: camera.projectionMatrix.clone() };
    camera.projectionMatrix.copy(looks);
    (this.renderer.state as unknown as { useProgram(p: null): void }).useProgram(null);
    this.pose = null;
    this.atStart = () => { this.lensBack(); this.pose = poseOf(camera); };
    // three.js counts its draws, but begins anew after the shadows: not now, or those would be missing.
    const { autoReset } = info, before = info.render.calls;
    info.autoReset = false;
    tape.unit = this.unit;
    this.sent.clear();
    // What stands still needs no update, and three.js does it again: but where a thing is has to be known here already.
    const old = scene as unknown as { matrixWorldAutoUpdate?: boolean; autoUpdate?: boolean };
    if (old.matrixWorldAutoUpdate ?? old.autoUpdate) scene.updateMatrixWorld();
    const { both } = this, back = both && keepSeen(scene, both.first, both.second);
    this.tape = tape;
    this.shapes.start();
    try { draw(); } finally { back?.(); info.autoReset = autoReset; this.tape = null; this.atStart = null; this.lensBack(); this.shapes.end(); }
    const pose = this.pose as Pose | null;
    if (!pose) return null; // nothing was drawn
    Object.assign(tape, pose);
    if (!tape.bad && info.render.calls - before !== tape.draws) tape.bad = `${info.render.calls - before} draws, ${tape.draws} heard`;
    return tape;
  }

  private lensBack(): void { if (this.lens) { this.lens.camera.projectionMatrix.copy(this.lens.own); this.lens = null; } }

  private wrap(name: string, i: number): void {
    const gl = this.gl as unknown as Record<string, Method>, was = gl[name];
    if (typeof was !== 'function') return;
    const own = this.own[i] = was.bind(gl) as Method;
    let mine: Method;
    if (i >= MATRIX_AT) mine = (loc, turned, v, from, count) => { this.number(i, loc, v as ArrayLike<number>, from as number, count as number, MATRICES[name]!, turned === true); if (from === undefined) own(loc, turned, v); else own(loc, turned, v, from, count); };
    else if (i >= LIST_AT) mine = (loc, v, from, count) => { this.number(i, loc, v as ArrayLike<number>, from as number, count as number, LISTS[name]!, false); if (from === undefined) own(loc, v); else own(loc, v, from, count); };
    else if (i >= NUMBER_AT) {
      const size = NUMBERS[name]!, few = [0];
      mine = size === 1 ? (loc, x) => { few[0] = +(x as number); this.number(i, loc, few, 0, 0, 1, false); own(loc, x); } : (loc, ...v) => { this.number(i, loc, v as number[], 0, 0, size, false); own(loc, ...v); };
    } else if (i === PROGRAM) mine = (p) => { if (p && this.atStart) { const f = this.atStart; this.atStart = null; f(); } this.use(p as object | null); this.note(i, [p]); own(p); };
    else if (i < DEED_END) mine = (...args) => { if (this.tape) { this.deed(i, args); if (i < DRAWS) this.shapes.draw(); } own(...args); };
    else if (i === VAO) mine = (id) => { this.shapes.bind((id ?? null) as object | null); this.flip(i, [id]); this.note(i, [id]); own(id); };
    else if (i === BUFFER) mine = (...args) => { this.shapes.bindBuffer(args[0] as number, args[1] ?? null); this.flip(i, args); this.note(i, args); own(...args); };
    else if (i < DEED_END + SWITCHES.length) mine = (...args) => { this.flip(i, args); this.note(i, args); own(...args); };
    else mine = (...args) => { this.shapes.say(name, args); this.note(i, args); if (this.tape && args[0] === UNIFORM_BUFFER && !this.tape.bad && name === 'bindBufferRange') this.tape.bad = name; own(...args); };
    this.put(gl, name, mine);
  }

  private put(on: Record<string, Method>, name: string, mine: Method): void {
    const own = Object.getOwnPropertyDescriptor(on, name);
    on[name] = mine;
    this.undo.push(() => { if (on[name] === mine) { if (own) Object.defineProperty(on, name, own); else delete on[name]; } });
  }

  /** The lists are three.js's own, and it writes the next ones into the same place: the tape has a copy of what counts. */
  private wrapMany(many: Record<string, Method>, name: string): void {
    const was = many[name], i = op(name);
    if (typeof was !== 'function') return;
    const own = this.own[i] = was.bind(many) as Method;
    this.put(many, name, (...args) => {
      if (this.tape) { this.batches ||= 1; const n = args[args.length - 1] as number; this.deed(i, args.map((v, k) => (typeof v === 'object' && v ? (v as Int32Array).slice(0, (args[k + 1] as number) + n) : v))); this.shapes.draw(); }
      own(...args);
    });
  }

  /** 0: no such call yet, 1: heard one, 2: their things are looked for */
  private batches = 0;
  private batchEye: { camera: PerspectiveCamera; lens: Matrix4; world: Matrix4 | null; inverse: Matrix4 | null; at: Vector3 | null } | null = null;

  /** 0: nobody has picked for one eye only, 1: somebody has, 2: they are watched */
  private hooks = 0;
  private looks = 0;
  /** where a hook of the page or of three.js has been found */
  private readonly hooked = new WeakSet<object>();
  /** Things that pick by the camera what of them is drawn, and those that do more than that. */
  private readonly pickers = new WeakSet<object>();
  private readonly refused = new WeakSet<object>();
  private by: object | null = null;

  /**
   * Things drawn with one call find out by themselves which of them are in view, and in what order: they are to do so alike for both eyes. Some
   * of the page's do that, too, like a wood that picks its parts: those are known once they have drawn more for one eye.
   */
  private findHooks(scene: Object3D): void {
    if (this.batches) this.batches = 2;
    if (this.hooks) this.hooks = 2;
    const self = this, all = this.hooks > 0;
    scene.traverse((o) => {
      if (!all && !(o as { isBatchedMesh?: boolean }).isBatchedMesh) return;
      let on: object | null = o, up: object | null;
      while (on && !Object.prototype.hasOwnProperty.call(on, 'onBeforeRender')) on = Object.getPrototypeOf(on) as object | null;
      if (!on || this.hooked.has(on) || !(up = Object.getPrototypeOf(on) as object | null) || !('onBeforeRender' in up)) return; // the last one is that of every thing: it does nothing
      this.hooked.add(on);
      const was = (on as Object3D).onBeforeRender as unknown as Method;
      this.put(on as Record<string, Method>, 'onBeforeRender', function (this: Object3D, ...args: unknown[]) {
        const eye = self.batchEye, camera = args[2] as PerspectiveCamera, batch = !!(this as { isBatchedMesh?: boolean }).isBatchedMesh;
        if (self.tape) self.by = this;
        if (!eye || camera !== eye.camera || !(batch || self.pickers.has(this))) return was.apply(this, args);
        const lens = camera.projectionMatrix.clone(), world = camera.matrixWorld.clone(), inverse = camera.matrixWorldInverse.clone(), at = camera.position.clone();
        eye.world ??= world.clone(); eye.inverse ??= inverse.clone(); eye.at ??= at.clone();
        const before = !batch && self.tape?.deeds ? self.told(args[4] as object) : null;
        camera.projectionMatrix.copy(eye.lens); camera.matrixWorld.copy(eye.world); camera.matrixWorldInverse.copy(eye.inverse); camera.position.copy(eye.at);
        try { was.apply(this, args); } finally { camera.projectionMatrix.copy(lens); camera.matrixWorld.copy(world); camera.matrixWorldInverse.copy(inverse); camera.position.copy(at); }
        if (before && !same(before, self.told(args[4] as object))) { // it tells its shader about the camera, too, and that has to be the eye's own
          self.pickers.delete(this); self.refused.add(this);
          was.apply(this, args);
        }
      });
    });
  }

  /** The numbers that a material hands to its shader. */
  private told(material: object): unknown[] {
    const { properties } = this.renderer as unknown as { properties?: { get(o: object): { uniforms?: Record<string, { value?: unknown }> } } };
    const all = (material as { uniforms?: Record<string, { value?: unknown }> }).uniforms ?? properties?.get(material).uniforms ?? {};
    return Object.values(all).flatMap((u) => { const v = u?.value as { toArray?(): unknown[]; isTexture?: boolean } | number | null; return typeof v === 'number' || typeof v === 'boolean' ? [v] : v && !(v as { isTexture?: boolean }).isTexture && typeof v.toArray === 'function' ? v.toArray() : []; });
  }

  /** It has drawn more for one eye: from now on it picks once for both. */
  private picks(by: object | null): void {
    if (by && !this.refused.has(by)) this.pickers.add(by);
    else if (!by && this.looks < 5) { this.looks++; this.hooks = 1; }
  }

  private forbid(on: object, name: string): void {
    const to = on as Record<string, Method>, was = to[name];
    if (typeof was === 'function') this.put(to, name, (...args) => { if (this.tape) this.tape.bad ||= name; return was.apply(on, args); });
  }

  /** What is sent to the card in a tape is there for the second eye, too: unless it is sent twice, for one thing after the other. */
  private onUpload(name: string): void {
    const gl = this.gl as unknown as Record<string, Method>, was = gl[name]!, buffer = name.startsWith('buffer'), seen = new Map<unknown, number>();
    this.put(gl, name, (...args) => {
      const { tape } = this;
      if (tape && !tape.bad) {
        const target = args[0] as number;
        if (target === UNIFORM_BUFFER || target === FEEDBACK_BUFFER) tape.bad = 'a block of numbers is sent';
        else {
          const to = this.switches.get(buffer ? BUFFER * 65536 + (target & 0xffff) : TEXTURE * 65536 + this.unit * 8 + Math.max(KINDS.indexOf(target), target >= 0x8515 && target <= 0x851a ? 1 : 0) + 1)?.args[1], at = this.stamp * 1e6 + tape.mine, before = target === ELEMENTS ? undefined : seen.get(to);
          if (before !== undefined && Math.floor(before / 1e6) === this.stamp && before !== at) tape.bad = 'something is sent twice';
          if (!buffer && to) this.sent.add(to);
          if (seen.size > 5000) seen.clear();
          if (to) seen.set(to, at);
        }
      }
      return was.apply(gl, args);
    });
  }

  /** Matrices of the page that we make for each eye, such as the one that says where a point of the water is in its picture. */
  private gifts: Array<{ of: Told; first: number[]; second: number[] }> = [];

  /** A mirror in the world shows each eye something else: the first eye's picture, and the one that the second eye has in its place. */
  private readonly mates = new Map<object, object>();
  /** there is such a matrix */
  private presents = false;
  /** there is such a mirror */
  private mirrored = false;

  /** A picture that is gone, as when its size changes, has another one in its place, and that has to be found out anew. */
  private onDelete(): void {
    const gl = this.gl as unknown as Record<string, Method>, was = gl.deleteTexture;
    if (typeof was !== 'function') return;
    this.put(gl, 'deleteTexture', (t) => { for (const [a, b] of this.mates) if (a === t || b === t) this.mates.delete(a); return was.call(gl, t); });
  }

  private onShape(): void {
    const gl = this.gl as unknown as Record<string, Method>, { createVertexArray: make, deleteVertexArray: drop } = gl;
    if (typeof make !== 'function' || typeof drop !== 'function') return;
    this.put(gl, 'createVertexArray', () => { const id = make.call(gl); this.shapes.made(id as object | null); return id; });
    this.put(gl, 'deleteVertexArray', (id) => { this.shapes.deleted((id ?? null) as object | null); return drop.call(gl, id); });
  }

  private note(i: number, args: unknown[]): void {
    if (this.ours.on) return;
    const { tape } = this;
    if (!tape || tape.bad) return;
    tape.ops.push(i); tape.at.push(tape.args.length);
    for (const a of args) tape.args.push(a);
  }

  private keyOf(i: number, args: unknown[]): number {
    const a = args[0] as number;
    if (i === ENABLE || i === DISABLE) return ENABLE * 65536 + a;
    if (i === TEXTURE) return i * 65536 + this.unit * 8 + KINDS.indexOf(a) + 1;
    if (i === BUFFER) return i * 65536 + (a & 0xffff);
    if (i === SAMPLER) return i * 65536 + a;
    return (TWINS.get(i) ?? i) * 65536;
  }

  private flip(i: number, args: unknown[]): void {
    if (this.ours.on) return;
    if (i === ACTIVE) this.unit = (args[0] as number) - TEXTURE0;
    if (i === TEXTURE && this.tape && this.mates.has(args[1] as object)) this.tape.halves.add(args[1] as object);
    if (i === BIND_FB) {
      const [target, to] = args;
      if (target !== READ_FB) this.set(DRAW_TO, i, [DRAW_FB, to]);
      if (target !== DRAW_FB) this.set(READ_FROM, i, [READ_FB, to]);
    } else if (i !== BUFFER || args[0] !== ELEMENTS) this.set(this.keyOf(i, args), i, args);
  }

  private set(key: number, i: number, args: unknown[]): void {
    let s = this.switches.get(key);
    if (!s) this.switches.set(key, s = { key, op: i, args, stamp: 0, was: null });
    if (s.stamp !== this.stamp) { s.stamp = this.stamp; s.was = [s.op, ...s.args]; this.changed.push(s); }
    s.op = i; s.args = args;
  }

  private use(p: object | null): void {
    if (!p) { this.prog = null; return; }
    let prog = this.progs.get(p);
    if (!prog) this.progs.set(p, prog = { id: p, all: [], known: false, told: [], tape: 0, ready: 0, plain: false });
    this.prog = prog;
    if (this.tape && prog.tape !== this.stamp) { prog.tape = this.stamp; this.tape.progs.push(prog); if (!prog.known) this.meet(prog); }
  }

  /** The names of a program's numbers, and which of them are pictures. */
  private meet(prog: Prog): void {
    const p = (this.renderer.info.programs as unknown as Array<{ program?: object; getUniforms?(): Leaf }>).find((x) => x.program === prog.id);
    // One that asks for nothing draws the same for both eyes, like the step of ours that cleans the smoothed picture.
    if (!p && this.gl.getProgramParameter(prog.id as WebGLProgram, this.gl.ACTIVE_UNIFORMS) === 0) { prog.known = prog.plain = true; return; }
    if (!p?.getUniforms) { if (this.tape) this.tape.bad ||= 'a program of the page\'s own'; return; }
    prog.known = true;
    const walk = (leaf: Leaf): void => {
      for (const l of leaf.seq ?? []) walk(l);
      if (!leaf.addr) return;
      const u = this.uniform(leaf.addr, prog);
      u.name = String(leaf.id ?? '');
      u.sampler = isSampler(leaf.type ?? 0);
      u.kind = kindOf(leaf.type ?? 0);
      // Sent before anybody listened: three.js remembers it. Without it, a thing that is drawn before the number is told anew would get the new one.
      if (!u.value && leaf.cache?.length) { u.value = Array.from(leaf.cache); if (!u.sampler) u.size = u.value.length; }
    };
    walk(p.getUniforms());
  }

  private uniform(loc: object, prog: Prog): Uniform {
    let u = this.byLoc.get(loc);
    if (!u) { this.byLoc.set(loc, u = { loc, prog, name: '', value: null, size: 1, op: 0, sampler: false, kind: -1, ways: -1, seen: false, stamp: 0, was: null, late: false, split: false, given: false }); prog.all.push(u); }
    return u;
  }

  private number(i: number, loc: unknown, v: ArrayLike<number>, from = 0, count = 0, size: number, turned: boolean): void {
    if (!loc || !this.prog) return;
    const u = this.byLoc.get(loc as object) ?? this.uniform(loc as object, this.prog), n = count || v.length - from, { tape } = this;
    u.size = size;
    if (u.stamp !== this.stamp) { u.stamp = this.stamp; u.was = u.value; u.late = false; u.value = null; this.touched.push(u); }
    if (this.after && !u.late) { u.late = true; if (!u.was) u.was = u.value; u.value = null; } // the last one is in the tape
    // In a tape each value is kept, else only the last one.
    let now = u.value as number[] | null; // a typed one would take ten times as long to make, and there are thousands in a picture
    if (tape || !now || now.length !== n) u.value = now = new Array<number>(n);
    for (let k = 0; k < n; k++) now[k] = v[from + k]!;
    u.op = i;
    if (!tape || tape.bad) return;
    if (turned) { tape.bad = 'a matrix the other way round'; return; }
    tape.ops.push(i); tape.at.push(tape.args.length);
    tape.args.push(u, now);
  }

  private deed(i: number, args: unknown[]): void {
    if (this.ours.on) return;
    const tape = this.tape!, { by } = this;
    if (i < DRAWS) this.by = null;
    if (i < DRAWS) { if (!this.prog?.plain) tape.draws++; if (this.atStart) tape.bad ||= 'a draw before any program'; }
    if (tape.bad) return;
    if (i === MIPMAP && this.sent.has(this.pictureAt(this.unit, Math.max(KINDS.indexOf(args[0] as number), 0)))) return; // of a picture that has just been sent: it is there for both
    this.note(i, args);
    if (i === BLIT) this.outOf(tape);
    if (i < DRAWS) { const into = this.into(tape); if (into === 'home' || this.wanted.has(into)) tape.mine++; }
    if (!tape.deeds) {
      const into = this.into(tape);
      if (!this.heard.has(into) || (i < DRAWS && this.wanted.has(into) && this.prog!.ready < SURE)) tape.fresh ??= this.heard.has(into) ? this.prog! : typeof into === 'object' && into ? into : this;
      if (i < DRAWS && this.presents) for (const u of this.prog?.all ?? []) if (u.given && !this.gifts.some((g) => alikeOnCard(g.first, u.value ?? u.was ?? []))) tape.fresh ??= u;
      if (i < DRAWS && this.mirrored) for (const u of this.prog?.all ?? []) if (u.split) for (const unit of Array.from(u.value ?? u.was ?? [])) {
        const s = this.switches.get(TEXTURE * 65536 + unit * 8 + u.kind + 1), t = s?.args[1] as object | null | undefined;
        if (s?.stamp !== this.stamp) tape.bad = "a picture of each eye's own was there before"; // the tape cannot put another one in its place
        else if (!t || !this.mates.has(t)) tape.fresh ??= t ?? u;
      }
      return;
    }
    const values: Deed['values'] = new Map(), pictures: Deed['pictures'] = new Map(), draws = i < DRAWS;
    if (draws) for (const u of this.prog?.all ?? []) {
      values.set(u, u.value ?? u.was);
      if (u.sampler) for (const unit of Array.from(u.value ?? u.was ?? [])) for (let k = 0; k < 4; k++) if (u.kind < 0 || u.kind === k) pictures.set(unit * 4 + k, this.pictureAt(unit, k));
    }
    if (i >= MIPMAP && i <= COPY_LAST) { const k = Math.max(KINDS.indexOf(args[0] as number), (args[0] as number) >= 0x8515 && (args[0] as number) <= 0x851a ? 1 : 0); pictures.set(-1, this.pictureAt(this.unit, k)); }
    tape.deeds.push({ by, op: i, args, into: this.into(tape), prog: draws ? this.prog : null, shape: draws ? this.switches.get(VAO * 65536)?.args[0] ?? null : null, values, pictures, solid: draws && this.solid() });
  }

  /** Nothing shines through, and the nearer one stays. */
  private solid(): boolean {
    const is = (cap: number): boolean => this.switches.get(ENABLE * 65536 + cap)?.op === ENABLE, one = (name: string): unknown => this.switches.get(op(name) * 65536)?.args[0];
    return is(DEPTH_TEST) && !is(BLEND) && !is(STENCIL_TEST) && one('depthMask') === true && NEARER.includes(one('depthFunc') as number);
  }

  private pictureAt(unit: number, kind: number): unknown { return this.switches.get(TEXTURE * 65536 + unit * 8 + kind + 1)?.args[1] ?? null; }

  /** The buffer that is drawn to: 'home' is the one that it was when the world began, 'out 0' the first that a picture was copied to from there. */
  private into(tape: Tape): unknown {
    const to = this.switches.get(DRAW_TO)?.args[1] ?? null;
    return nameOf(to, tape.home.get(DRAW_TO)?.[2] ?? null, tape.outs);
  }

  /** The smoothed picture of an eye is copied from the buffer it was drawn to: such a buffer has another one that goes with it. */
  private outOf(tape: Tape): void {
    const from = this.switches.get(READ_FROM)?.args[1] ?? null, to = (this.switches.get(DRAW_TO)?.args[1] ?? null) as object | null, home = tape.home.get(DRAW_TO)?.[2] ?? null;
    if (home && to && from === home && to !== home && !tape.outs.includes(to)) tape.outs.push(to);
  }

  // ---- comparing

  private compare(a: Tape, turn: Between, scene: Object3D, camera: PerspectiveCamera, draw: () => void): void {
    // The same things in the same order as for the first eye: by the lens and the place that were taken there.
    const looks = camera.projectionMatrix.clone(), out = new Array<number>(16).fill(0);
    times(out, this.both!.own.elements, inverse(turn.view));
    looks.fromArray(out);
    this.stamp++; this.after = false; this.changed.length = this.touched.length = 0;
    let b: Tape | null;
    try { b = this.write(scene, camera, looks, true, draw); } finally { this.batchEye = null; }
    this.stats.compared++;
    if (!b || b.bad) return this.giveUp(b?.bad ?? 'nothing for the second eye');
    if (!same3(b.view, turn.viewB) || !same3(b.lens, turn.lensB)) return this.giveUp('the camera moves on the way');
    const wanted = new Set(b.deeds!.map((d) => d.into)), mine = a.deeds!.filter((d) => wanted.has(d.into)), theirs = b.deeds!;
    if (mine.length !== theirs.length) return this.giveUp(`${mine.length} deeds for one eye, ${theirs.length} for the other`, true);
    const met = new Set<Prog>(), shared = new Set<unknown>(), split = new Map<object, object>();
    let news = false;
    for (let i = 0; i < mine.length; i++) {
      const x = mine[i]!, y = theirs[i]!;
      let odd = this.differ(x, y, turn);
      // Of two things equally far away either may come first, by the last digit: for solid ones that is all the same, and the first eye's order does.
      if (odd && x.solid) for (let j = i, z = y; odd && z.solid && z.into === x.into && ++j < theirs.length && j < i + FAR;) if ((z = theirs[j]!).solid && z.into === x.into && !this.differ(x, z, turn)) { theirs[j] = y; theirs[i] = z; odd = null; }
      if (odd) { if (odd.more) this.picks(x.by); return this.giveUp(odd.why.replace('#', `${i} of ${mine.length}`), odd.soon); }
      for (const [u, ways] of this.found) { u.ways = ways; u.seen = true; }
      for (const u of this.mades) { if (!u.given) news = true; u.given = u.seen = this.presents = true; u.ways = 1; }
      for (const [u, t, w] of this.parts) { if ((split.get(t) ?? w) !== w) return this.giveUp(OWN); u.split = this.mirrored = true; split.set(t, w); }
      for (const [at, t] of x.pictures) if (t && t === y.pictures.get(at)) shared.add(t);
      if (x.prog) met.add(x.prog);
    }
    for (const [t, w] of split) { if (shared.has(t)) return this.giveUp(OWN); if (!this.mates.has(t)) { news = true; this.mates.set(t, w); } }
    if (news) this.sure = 0;
    this.misses = 0;
    for (const t of [a, b]) { const home = t.home.get(DRAW_TO)?.[2]; if (home && t.outs.length) this.outs.set(home, t.outs); }
    for (const p of met) p.ready++;
    // Some are drawn to in every other picture only, like the maps of far shadows: those of the pictures before stay known.
    if (this.heard.size > 64) { this.heard = new Set(); this.wanted = new Set(); }
    for (const d of wanted) this.wanted.add(d);
    for (const d of a.deeds!) this.heard.add(d.into);
    if (this.watch > 0) this.watch--;
    if (this.sure < SURE) { if (++this.sure === SURE) this.say(`the second eye: ${theirs.length} draws are said again instead of being worked out anew`); }
    if ([...met].every((p) => p.ready >= SURE) && this.sure >= SURE && !this.watch) { this.left = CHECK; this.pause = REST; }
  }

  /** In what the deeds of the two eyes are not the same one; null: they are, and `found` has what leads from the numbers of the one to those of the other. */
  private differ(x: Deed, y: Deed, turn: Between): { why: string; soon: boolean; more?: boolean } | null {
    const { found, parts, mades } = this;
    found.length = parts.length = mades.length = 0;
    const alike = x.op === y.op && x.into === y.into && x.prog === y.prog && x.shape === y.shape;
    // Pages pick by themselves which parts of a wood are near enough, from the place of the eye: now and then one is, for one eye only.
    if (alike && x.op < DRAWS && x.args.length === y.args.length && x.args[0] === y.args[0] && x.args.every((v, k) => v === y.args[k] || (typeof v === 'number' && k > 0)) && !same(x.args, y.args)) return { why: `deed # has more for one eye: ${NAMES[x.op]}`, soon: true, more: true };
    if (!alike || !(same(x.args, y.args) || x.args.every((v, k) => v === y.args[k] || (typeof v === 'object' && !!v && !!y.args[k] && 'length' in v && same(v as ArrayLike<unknown>, y.args[k] as ArrayLike<unknown>))))) return { why: `deed # is another one: ${NAMES[x.op]}, ${NAMES[y.op]}`, soon: true };
    for (const [at, t] of x.pictures) {
      const w = y.pictures.get(at) ?? null;
      if (t === w) continue;
      const by = [...x.values.keys()].filter((u) => u.sampler && u.kind === (at & 3) && Array.from(x.values.get(u) ?? []).includes(at >> 2));
      if (at < 0 || !t || !w || !by.length || (this.mates.get(t) ?? w) !== w) return { why: OWN, soon: false };
      for (const u of by) parts.push([u, t, w]);
    }
    if (!x.prog) return null;
    for (const [u, v] of x.values) {
      const w = y.values.get(u);
      if (!v && !w) continue;
      if (!v || !w || v.length !== w.length) return { why: `${u.name}: not known yet`, soon: true };
      if (u.sampler) continue;
      const { size } = u, all = u.ways < 0 ? waysFor(size) : u.ways;
      if (v === w || (all === 1 && same(v, w))) { if (u.ways < 0) found.push([u, all]); continue; }
      const ways = turn.fits(all, v, w, size);
      if (!ways && this.gifts.some((g) => alikeOnCard(g.first, v) && alikeOnCard(g.second, w))) { mades.push(u); continue; }
      if (!ways) return { why: `${u.name}: another number for each eye, no telling how`, soon: false };
      found.push([u, ways]);
    }
    return null;
  }
  private readonly found: Array<[Uniform, number]> = [];
  private readonly mades: Uniform[] = [];
  private readonly parts: Array<[Uniform, object, object]> = [];

  /** `soon`: it may have been a chance, like a thing at the very edge of the picture, or two that have changed places: it is looked at again at once, a few times. */
  private giveUp(why: string, soon = false): void {
    this.first = null; this.stats.given++;
    if (soon && this.misses++ < 20) return;
    this.misses = 0;
    if (this.stats.why !== why) this.say(`the second eye is drawn by three.js: ${this.stats.why = why}`);
    this.reset(); this.partings = 0;
    this.rest = this.pause; this.pause = Math.min(this.pause * 2, REST * 16);
  }
  /** Something that has not been compared yet: the next picture is. If it is not in that one, as when it blinks or is drawn in every other picture,
   *  more and more of them in a row are, or it would never be met. What still does not come is a rare one, and there one picture is enough. */
  private lookFor(thing: object): void {
    const n = this.asked.get(thing) ?? 0;
    this.asked.set(thing, n + 1);
    this.watch = n < 6 ? 2 ** n : 1;
    this.left = 0; this.stats.given++;
  }
  private asked = new WeakMap<object, number>();
  private watch = 0;
  private misses = 0;
  private parted = 0;
  /** how many times that has been so since the tape was last played */
  private partings = 0;
  /** by the buffer that an eye is drawn to: those that its picture is copied to */
  private readonly sent = new Set<unknown>(); // pictures that the page has sent to the card in this tape
  private readonly outs = new WeakMap<object, readonly object[]>();
  private both: Both | null = null;

  // ---- playing

  private play(tape: Tape, outs: readonly object[]): void {
    const { own, wanted } = this, { home } = tape, turn = this.turn!, some = new Float32Array(16), sixteen: number[] = new Array(16).fill(0), three = new Float32Array(9), long: Record<number, Float32Array> = { 16: some, 9: three };
    const send = (u: Uniform, v: ArrayLike<number>, turned: boolean): void => {
      const { size, op: i } = u, gift = turned && u.given ? this.gifts.find((g) => alikeOnCard(g.first, v)) : undefined;
      if (gift) { own[i]!(u.loc, false, Float32Array.from(gift.second)); return; }
      const way = turned && u.ways > 0 ? firstWay(u.ways) : Way.Same;
      if (way !== Way.Same && v.length === size) { turn.turn(way, sixteen, v, 0, size); v = sixteen; if (i >= MATRIX_AT) { const to = long[size]!; for (let k = 0; k < size; k++) to[k] = sixteen[k]!; own[i]!(u.loc, false, to); return; } }
      else if (way !== Way.Same) { const all = new Float32Array(v.length), part: number[] = []; for (let at = 0; at < v.length; at += size) { turn.turn(way, part, v, at, size); for (let k = 0; k < size; k++) all[at + k] = part[k]!; } v = all; }
      if (i >= MATRIX_AT) { let to = v.length === size ? long[size] : undefined; if (to) for (let k = 0; k < size; k++) to[k] = v[k]!; else to = Float32Array.from(v); own[i]!(u.loc, false, to); }
      else if (i >= LIST_AT) { const n = NAMES[i]!; own[i]!(u.loc, v instanceof Float32Array ? v : n.endsWith('uiv') ? Uint32Array.from(v) : n.endsWith('iv') ? Int32Array.from(v) : Float32Array.from(v)); }
      else if (size === 1) own[i]!(u.loc, v[0]); else if (size === 2) own[i]!(u.loc, v[0], v[1]); else if (size === 3) own[i]!(u.loc, v[0], v[1], v[2]); else own[i]!(u.loc, v[0], v[1], v[2], v[3]);
    };
    // As it was when the tape began: the switches, and the numbers that nobody tells again.
    const now = new Map<number, [number, ...unknown[]]>();
    for (const s of this.changed) now.set(s.key, [s.op, ...s.args]);
    const unit = this.unit, program = this.prog;
    this.shapes.back();
    for (const s of this.changed) if (s.was && !isPlace(s.key) && s.op !== PROGRAM && s.op !== ACTIVE) this.put1(s.key, s.was, own);
    const told = new Set<Uniform>(this.touched), again: Uniform[] = [];
    const groups = new Map<Prog, Uniform[]>();
    for (const p of tape.progs) { const l: Uniform[] = []; for (const u of p.all) { const turned = isTurned(u); if (turned || told.has(u)) l.push(u); } groups.set(p, l); }
    for (const [p, l] of groups) if (l.length) {
      own[PROGRAM]!(p.id);
      for (const u of l) {
        const was = told.has(u) ? u.was : u.value, turned = isTurned(u);
        if (was && (turned || (u.value && !same(was, u.value)) || u.late)) { send(u, was, true); }
        if (turned || u.late) again.push(u);
      }
    }
    own[PROGRAM]!((tape.home.get(PROGRAM * 65536)?.[1] ?? null) as object | null);
    own[ACTIVE]!(TEXTURE0 + tape.unit);
    // The tape itself.
    const { ops, at, args } = tape;
    const start = home.get(DRAW_TO)?.[2] ?? null, startRead = home.get(READ_FROM)?.[2] ?? null, here = this.switches.get(DRAW_TO)?.args[1] ?? null, hereRead = this.switches.get(READ_FROM)?.args[1] ?? null;
    let into: unknown = 'home', goes = wanted.has('home');
    for (let k = 0; k < ops.length; k++) {
      const i = ops[k]!, a = at[k]!, z = k + 1 < ops.length ? at[k + 1]! : args.length, f = own[i]!;
      if (i >= NUMBER_AT) { send(args[a] as Uniform, args[a + 1] as ArrayLike<number>, true); continue; }
      if (i < DEED_END) { if (!goes) continue; }
      else if (i === BIND_FB) {
        const target = args[a] as number, to = args[a + 1] ?? null, reads = target === READ_FB;
        if (!reads) { into = nameOf(to, start, tape.outs); goes = wanted.has(into); }
        const out = tape.outs.indexOf(to as object);
        f(target, to === start ? here : reads && to === startRead ? hereRead : out < 0 ? to : outs[out]);
        continue;
      } else if (i === VIEWPORT || i === SCISSOR) {
        const was = home.get(i * 65536), four = args.slice(a, z), is = this.switches.get(i * 65536);
        if (was && is && same(was.slice(1), four)) { f(...is.args); continue; }
      }
      if (i === TEXTURE && tape.halves.has(args[a + 1] as object)) { f(args[a], this.mates.get(args[a + 1] as object)); continue; }
      switch (z - a) {
        case 0: f(); break;
        case 1: f(args[a]); break;
        case 2: f(args[a], args[a + 1]); break;
        case 3: f(args[a], args[a + 1], args[a + 2]); break;
        case 4: f(args[a], args[a + 1], args[a + 2], args[a + 3]); break;
        case 5: f(args[a], args[a + 1], args[a + 2], args[a + 3], args[a + 4]); break;
        default: f(...args.slice(a, z));
      }
    }
    // And back to what three.js believes.
    this.shapes.again();
    let on: Prog | null = null;
    for (const u of again) if (u.value ?? u.was) { if (u.prog !== on) own[PROGRAM]!((on = u.prog).id); send(u, (u.value ?? u.was)!, false); }
    for (const [key, s] of now) if (s[0] !== PROGRAM && s[0] !== ACTIVE) this.put1(key, s, own);
    own[PROGRAM]!(program?.id ?? null);
    own[ACTIVE]!(TEXTURE0 + unit);
  }

  private put1(key: number, s: readonly unknown[], own: Method[]): void {
    const i = s[0] as number;
    if (i === TEXTURE) own[ACTIVE]!(TEXTURE0 + ((key - i * 65536) >> 3));
    own[i]!(...s.slice(1));
  }

  /** What the switches are before we have heard of any: asked once. */
  private readSwitches(): void {
    const { gl } = this, get = (n: number): unknown => gl.getParameter(n), was = get(gl.ACTIVE_TEXTURE) as number;
    const put = (name: string, ...args: unknown[]): void => { const i = op(name); this.switches.set(this.keyOf(i, args), { key: this.keyOf(i, args), op: i, args, stamp: 0, was: null }); };
    for (let u = 0, n = Math.min(32, get(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) as number); u < n; u++) {
      this.own[ACTIVE]!(TEXTURE0 + u); this.unit = u;
      for (const [t, b] of [[gl.TEXTURE_2D, gl.TEXTURE_BINDING_2D], [gl.TEXTURE_CUBE_MAP, gl.TEXTURE_BINDING_CUBE_MAP], [gl.TEXTURE_3D, gl.TEXTURE_BINDING_3D], [gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BINDING_2D_ARRAY]] as const) put('bindTexture', t, get(b));
    }
    this.own[ACTIVE]!(was); this.unit = was - TEXTURE0; put('activeTexture', was);
    for (const c of [gl.BLEND, gl.CULL_FACE, gl.DEPTH_TEST, gl.POLYGON_OFFSET_FILL, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.RASTERIZER_DISCARD]) put(gl.isEnabled(c) ? 'enable' : 'disable', c);
    const all = (n: number): unknown[] => Array.from(get(n) as ArrayLike<unknown>);
    put('bindVertexArray', get(gl.VERTEX_ARRAY_BINDING)); put('viewport', ...all(gl.VIEWPORT)); put('scissor', ...all(gl.SCISSOR_BOX));
    put('bindBuffer', gl.ARRAY_BUFFER, get(gl.ARRAY_BUFFER_BINDING)); put('bindRenderbuffer', gl.RENDERBUFFER, get(gl.RENDERBUFFER_BINDING));
    put('depthMask', get(gl.DEPTH_WRITEMASK)); put('depthFunc', get(gl.DEPTH_FUNC)); put('depthRange', ...all(gl.DEPTH_RANGE)); put('colorMask', ...all(gl.COLOR_WRITEMASK));
    put('clearColor', ...all(gl.COLOR_CLEAR_VALUE)); put('clearDepth', get(gl.DEPTH_CLEAR_VALUE)); put('clearStencil', get(gl.STENCIL_CLEAR_VALUE));
    put('cullFace', get(gl.CULL_FACE_MODE)); put('frontFace', get(gl.FRONT_FACE)); put('polygonOffset', get(gl.POLYGON_OFFSET_FACTOR), get(gl.POLYGON_OFFSET_UNITS)); put('lineWidth', get(gl.LINE_WIDTH));
    put('blendFuncSeparate', get(gl.BLEND_SRC_RGB), get(gl.BLEND_DST_RGB), get(gl.BLEND_SRC_ALPHA), get(gl.BLEND_DST_ALPHA)); put('blendEquationSeparate', get(gl.BLEND_EQUATION_RGB), get(gl.BLEND_EQUATION_ALPHA)); put('blendColor', ...all(gl.BLEND_COLOR));
    put('stencilFunc', get(gl.STENCIL_FUNC), get(gl.STENCIL_REF), get(gl.STENCIL_VALUE_MASK)); put('stencilMask', get(gl.STENCIL_WRITEMASK)); put('stencilOp', get(gl.STENCIL_FAIL), get(gl.STENCIL_PASS_DEPTH_FAIL), get(gl.STENCIL_PASS_DEPTH_PASS));
    this.switches.set(DRAW_TO, { key: DRAW_TO, op: BIND_FB, args: [DRAW_FB, get(gl.DRAW_FRAMEBUFFER_BINDING)], stamp: 0, was: null });
    this.switches.set(READ_FROM, { key: READ_FROM, op: BIND_FB, args: [READ_FB, get(gl.READ_FRAMEBUFFER_BINDING)], stamp: 0, was: null });
    const p = get(gl.CURRENT_PROGRAM) as object | null;
    put('useProgram', p); this.use(p);
  }
}

/** Where the camera is, and its lens. */
function poseOf(camera: PerspectiveCamera): Pose { return { view: Array.from(camera.matrixWorldInverse.elements), lens: Array.from(camera.projectionMatrix.elements) }; }
function same3(a: ArrayLike<number>, b: ArrayLike<number>): boolean { for (let i = 0; i < 16; i++) if (Math.abs(a[i]! - b[i]!) > 1e-6 * (1 + Math.abs(b[i]!))) return false; return true; }

/** What the two eyes see, when the camera is that of the first one. */
export function forBoth(camera: PerspectiveCamera, eyes: readonly EyeView[]): Both | null {
  const [a, b] = eyes;
  if (!a || !b || eyes.length !== 2) return null;
  if (!camera.parent && camera.matrixWorldAutoUpdate !== false) camera.updateMatrixWorld();
  const home = { matrixWorld: camera.matrixWorld, projectionMatrix: camera.projectionMatrix };
  const other = { matrixWorld: a.matrixWorld.clone().invert().premultiply(camera.matrixWorld).multiply(b.matrixWorld), projectionMatrix: b.projectionMatrix };
  const sides = ({ matrixWorld, projectionMatrix }: EyeView): Sides => sidesOf(matrixWorld.clone().invert().premultiply(projectionMatrix));
  return { wide: wideLens(camera.projectionMatrix.clone(), [home, other] as never, 0, camera.near), own: camera.projectionMatrix.clone(), first: sides(home), second: sides(other) };
}
