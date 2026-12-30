// WebGPU pages whose whole pipeline runs once for each eye: three.js goes through everything in the world again for the second one, although
// only the numbers of the camera are different then, and those lie in groups that all things share. So what the card is told for the first eye
// is written down (as a "render bundle") and played again for the second, after the shared numbers have been set for it.
// Whatever turns out to be different for the second eye is drawn anew, in its place among the others.
import type { Material, Matrix4, Object3D, PerspectiveCamera, Scene } from 'three';
import type { Eye } from './eye-pipeline';
import { turnLens } from './gpu-mirrors';
import type { GpuRenderer } from './webgpu';

/** One number, vector or matrix of a shader: three.js takes it from its node, which many things may share. */
interface Uniform { offset?: number; nodeUniform?: { node?: object }; getValue?(): unknown }
/** `values`: what three.js compares new numbers with. `updateByType` puts one of them into the buffer, and tells whether it is a new one. */
interface Binding { buffer?: ArrayBufferView | null; values?: number[]; uniforms?: readonly Uniform[]; updateByType?(u: Uniform): boolean; clearUpdateRanges?(): void; groupNode?: { shared?: boolean }; attribute?: Listed | null; textureNode?: { value?: unknown } }
/** A list that a shader reads as a whole, `data`: one that several lists share. */
interface Listed { version: number; usage: number; data?: { version: number; usage: number } }
interface Group { bindings: readonly Binding[] }
/** One draw as three.js prepares it. */
interface Drawn { pipeline?: object | null; context?: object; getBindings(): readonly Group[] }
interface Sets { attributes: object; bindingGroups: unknown[]; pipeline: null; index: null }
interface Pass { currentPass?: GPURenderPassEncoder | null; currentSets?: Sets; bundleGPU?: GPURenderBundle; group?: object; bundleEncoders?: unknown }
interface Backend {
  /** three.js before r185 remembers here which shader a pass has, and doesn't tell the pass the same one twice. */
  pipelineUtils?: { _activePipelines?: WeakMap<object, unknown> };
  get(of: object): Pass;
  draw(object: Drawn, info: unknown): void;
  beginRender(context: object): void;
  finishRender(context: object): void;
  beginBundle(context: object): void;
  finishBundle(context: object, bundle: object): void;
  updateBinding(binding: Binding): void;
  compute(...args: unknown[]): void;
  copyFramebufferToTexture(to: object, ...args: unknown[]): void;
  destroyTexture(texture: object, ...rest: unknown[]): void;
}
type Args = [object: Object3D, scene: Scene, camera: PerspectiveCamera, geometry: object, material: Material, ...rest: unknown[]];
type DrawObject = (...args: Args) => void;
interface Renderer {
  renderObject: DrawObject;
  getRenderObjectFunction?(): DrawObject | null;
  setRenderObjectFunction?(f: DrawObject | null): void;
  getRenderTarget(): object | null;
  getMRT?(): object | null;
}

/** What one draw read: compared with the same draw for the other eye. */
interface Look { pipeline: unknown; groups: unknown[]; numbers: Uint8Array[]; own: readonly Binding[] }
/** Numbers of one thing that are others for the second eye, although they stand among its own. */
interface Eyed { binding: Binding; uniforms: Uniform[] }
/** What is known about a thing with one of its materials. */
interface Known { version: number; before: unknown; after: unknown; same: number; other: number }
/** A shared number, or a list of them that has no nodes, and what the first eye had in it. */
interface Shared { of: object; read: () => ArrayLike<number> | null; was: ArrayLike<number> | null }
type Item = { bundle: GPURenderBundle } | { args: Args; known: Known | null; looks: Look[] };
interface Tape { target: object | null; mrt: object | null; items: Item[]; /** they bring the shared numbers up to date for the second eye */ leaders: Args[]; led: Set<object>; /** groups of such numbers, each to be set from them */ common: Binding[]; eyed: Eyed[]; /** things that would only bring numbers that have been the same for both eyes so far */ excused: Array<{ args: Args; shared: Shared[] }>; /** those that the leaders bring, to compare them */ tried: Shared[]; /** what those numbers were for the first eye */ told: Map<object, number[]>; /** pictures of its own for every eye that things in a bundle read */ memories: Set<object>; /** what is in the bundles */ drawn: Drawn[]; broken: boolean }
interface Now { tape: Tape; camera: PerspectiveCamera; eye: number; /** in a mirror */ there: boolean; context: object | null; open: boolean; /** all of the world is drawn: what comes now is drawn as three.js does it */ ended: boolean; lens: (() => void) | null; look: Look[] | null; /** something else was drawn on the way */ busy: boolean; /** passes of three.js's own within this one */ inner: number; /** numbers that hang on the eye, as the second one has them */ seen: Map<object, number[]> }

const blank = (target: object | null, mrt: object | null): Tape => ({ target, mrt, items: [], leaders: [], led: new Set(), common: [], eyed: [], excused: [], tried: [], told: new Map(), memories: new Set(), drawn: [], broken: false });
const SURE = 2, GIVE_UP = 4; // looks that found the same for both eyes, or not
const SETTLED = 3, SHORT = 1024; // times that a shared number was the same for both eyes; bytes
const CUSTOM_BLENDING = 5, DYNAMIC_DRAW = 35048;

const bytes = (v: ArrayBufferView): Uint8Array => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
const words = (a: Uint8Array): Uint32Array | null => a.byteOffset % 4 ? null : new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2);
/** Four at a time, without a call for each: a page with thousands of things of one kind has megabytes of numbers for them. */
export function alike(a: Uint8Array, b: Uint8Array): boolean {
  const n = a.length, v = words(a), w = words(b);
  if (n !== b.length) return false;
  let i = 0;
  if (v && w) {
    for (const k = v.length; i < k; i++) if (v[i] !== w[i]) return false;
    i *= 4;
  }
  for (; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}
/**
 * What to compare of a thing's own numbers. A list goes to the card only when the page says that it is a new version; the card may fill it
 * itself, too, and then it is only large here: the lights of each part of a picture were 8 MB, and dozens of things read them.
 */
export function copyOf(binding: Pick<Binding, 'buffer' | 'attribute'>): Uint8Array {
  const { attribute, buffer } = binding, of = attribute?.data ?? attribute;
  return of && of.usage !== DYNAMIC_DRAW && Number.isFinite(of.version) ? bytes(Float64Array.of(of.version)) : bytes(buffer!).slice();
}
const list = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The numbers in a value of three.js, or null if it is something else. */
function numbersOf(v: unknown): number[] | null {
  if (typeof v === 'number') return [v];
  const o = v as { elements?: ArrayLike<number>; toArray?(): number[] } | null | undefined;
  return o?.elements ? Array.from(o.elements) : typeof o?.toArray === 'function' ? o.toArray() : null;
}

/** A list of shared numbers that three.js has no nodes for, if it is short. */
const shortOf = ({ buffer, attribute }: Binding): Uint8Array | null => ArrayBuffer.isView(buffer) && !attribute && buffer.byteLength <= SHORT ? bytes(buffer).slice() : null;

/**
 * Which shared numbers are the same for both eyes, like how far shadows reach? Every material may have some of its own, and a thing would have
 * to be gone through again for each only to find that out. Once a number has been another for the second eye it is never taken for one of these.
 */
export class Settled {
  private readonly times = new WeakMap<object, number>();

  has(of: object): boolean { return (this.times.get(of) ?? 0) >= SETTLED; }

  compare(of: object, first: ArrayLike<number> | null, second: ArrayLike<number> | null): void {
    this.times.set(of, sameNumbers(first, second) ? (this.times.get(of) ?? 0) + 1 : -Infinity);
  }
}
const sameNumbers = (a: ArrayLike<number> | null, b: ArrayLike<number> | null): boolean => {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Whose numbers differ between two copies of a buffer? Null: that can't be told. */
export function differing(uniforms: readonly Uniform[], a: Uint8Array, b: Uint8Array): Set<Uniform> | null {
  const found = new Set<Uniform>(), sorted = uniforms.filter((u) => u.offset !== undefined).sort((x, y) => x.offset! - y.offset!);
  if (a.length !== b.length || sorted.length !== uniforms.length) return null;
  let k = -1;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    while (k + 1 < sorted.length && sorted[k + 1]!.offset! * 4 <= i) k++;
    if (k < 0) return null;
    found.add(sorted[k]!);
  }
  return found;
}

/**
 * three.js is to set these numbers again next time, although they are the same. A list of numbers (where many trees stand) it sets
 * each time anyway, and that list is the page's own: it is read again for the next thing, and must stay as it is.
 */
export function forget(binding: Pick<Binding, 'buffer' | 'values' | 'uniforms'>): void {
  if (binding.uniforms) (binding.values ?? binding.buffer as Float32Array | null | undefined)?.fill(NaN);
}

/**
 * The nodes behind a group of numbers, if it can be set from them alone. Every material may have a group of its own with the same few
 * numbers of the camera in it: one thing for each number is enough then, not one for each group. Null: three.js has to set it.
 */
export function nodesOf(binding: Pick<Binding, 'uniforms' | 'updateByType' | 'values'>): object[] | null {
  const { uniforms } = binding;
  if (!uniforms?.length || !binding.updateByType) return null;
  const nodes = uniforms.map((u) => u.getValue ? u.nodeUniform?.node : undefined);
  return nodes.every((n) => n !== undefined) ? nodes as object[] : null;
}

/** Has the thing a function of its own that three.js calls when it draws it? */
function plain(o: Object3D, name: 'onBeforeRender' | 'onAfterRender'): boolean {
  let base: unknown;
  for (let p: object | null = o; p; p = Object.getPrototypeOf(p) as object | null) if (Object.hasOwn(p, name)) base = (p as Object3D)[name];
  return o[name] === base;
}

/** Of what a bundle can't hold, or what needs the picture that is drawn so far. */
function special(o: Object3D, m: Material): boolean {
  const { transmission, transmissionNode, backdropNode } = m as Material & { transmission?: number; transmissionNode?: unknown; backdropNode?: unknown };
  return !!(m.stencilWrite || m.blending === CUSTOM_BLENDING || (transmission ?? 0) > 0 || transmissionNode || backdropNode
    || (o as { occlusionTest?: boolean }).occlusionTest || (o as { isBatchedMesh?: boolean }).isBatchedMesh || !plain(o, 'onBeforeRender') || !plain(o, 'onAfterRender'));
}

/** A lens for `eyes[i]` that has in it all that either of the two sees. Only to find out what is in the picture. */
export function wideLens(out: Matrix4, eyes: readonly Eye[], i: number, near: number): Matrix4 {
  const [a, b] = [eyes[0]!, eyes[1]!], home = a.matrixWorld.clone(), e = home.elements, f = b.matrixWorld.elements;
  const back = Math.max(Math.hypot(e[12]! - f[12]!, e[13]! - f[13]!, e[14]! - f[14]!), 1e-4);
  for (let k = 0; k < 3; k++) e[12 + k] = (e[12 + k]! + f[12 + k]!) / 2 + e[8 + k]! * back;
  const view = home.clone().invert(), m = out;
  let [l, r, d, u] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const eye of [a, b]) {
    const p = eye.projectionMatrix.elements, w = m.multiplyMatrices(view, eye.matrixWorld).elements;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const x = (sx + p[8]!) / p[0]!, y = (sy + p[9]!) / p[5]!, ray = [0, 1, 2].map((k) => w[k]! * x + w[4 + k]! * y - w[8 + k]!);
      for (const [from, along] of [[1, near], [0, 1]] as const) {
        const [px, py, pz] = [0, 1, 2].map((k) => from * w[12 + k]! + along * ray[k]!) as [number, number, number];
        l = Math.min(l, px / -pz); r = Math.max(r, px / -pz); d = Math.min(d, py / -pz); u = Math.max(u, py / -pz);
      }
    }
  }
  const lens = eyes[i]!.projectionMatrix.clone(), n = lens.elements;
  n[0] = 2 / (r - l); n[5] = 2 / (u - d); n[8] = (r + l) / (r - l); n[9] = (u + d) / (u - d);
  return out.multiplyMatrices(lens, view).multiply(eyes[i]!.matrixWorld);
}

/** From an eye to where it stands behind a mirror, if this camera is that of one: what a mirror does twice is nothing. Null: it is another camera. */
export function mirrorOf(camera: PerspectiveCamera, eye: Eye): Matrix4 | null {
  const m = camera.matrixWorld.clone().multiply(camera.matrixWorld.clone().makeScale(-1, 1, 1)).multiply(eye.matrixWorld.clone().invert()), e = m.elements;
  const twice = m.clone().multiply(m).elements, own = camera.projectionMatrix.elements, lens = eye.projectionMatrix.elements;
  const far = Math.max(1, Math.abs(e[12]!), Math.abs(e[13]!), Math.abs(e[14]!));
  if (m.determinant() > 0 || twice.some((n, i) => Math.abs(n - (i % 5 ? 0 : 1)) > (i < 12 ? 1e-3 : 1e-3 * far))) return null;
  return Math.abs(own[0]! / lens[0]! - 1) < 0.01 && Math.abs(own[5]! / lens[5]! - 1) < 0.01 && Math.abs(own[8]! + lens[8]!) < 0.01 && Math.abs(own[9]! - lens[9]!) < 0.01 ? m : null;
}

/** The eyes as they stand behind that mirror. */
export function mirrored(eyes: readonly Eye[], mirror: Matrix4): Eye[] {
  return eyes.map((eye) => {
    const matrixWorld = mirror.clone().multiply(eye.matrixWorld).multiply(mirror.clone().makeScale(-1, 1, 1)), projectionMatrix = eye.projectionMatrix.clone();
    projectionMatrix.elements[8]! *= -1;
    return { ...eye, matrixWorld, projectionMatrix };
  });
}

export class SecondEye {
  private eye = -1;
  private eyes: readonly Eye[] = [];
  private tapes: Tape[] = [];
  /** The world as a mirror in it shows it, by the picture it is drawn into. */
  private mirrors = new Map<object, { tape: Tape; mirror: Matrix4 }>();
  /** In a mirror things are drawn in another way, and other numbers of theirs may hang on the eye. */
  private knownThere = new WeakMap<object, WeakMap<Material, Known>>();
  private turn = 0;
  private now: Now | null = null;
  private muted = false;
  /** what three.js calls for each thing while the world is drawn */
  private ours: DrawObject | null = null;
  /** pictures of what is drawn so far, taken on the way */
  private readonly taken = new WeakSet<object>();
  /** what goes into the bundle at the moment */
  private leader: Args | null = null;
  private known = new WeakMap<object, WeakMap<Material, Known>>();
  /** Nodes whose number hangs on the eye alone, like where its camera was in the last picture; and those that turned out to hang on the thing too. */
  private readonly ofEye = new Set<object>();
  private readonly ofThing = new WeakSet<object>();
  private eyed = new WeakMap<object, Eyed[]>();
  private readonly shared = new WeakMap<object, readonly Binding[]>();
  private readonly settled = new Settled();
  /** How many things were excused in this picture, and which of them is gone through all the same: its numbers may have begun to hang on the eye. */
  private excused = 0;
  private again = 0;
  private readonly held = new Set<Object3D>();
  private readonly renderer: Renderer;
  private readonly backend: Backend;
  private readonly restore: Array<() => void> = [];
  private readonly able: boolean;

  /**
   * `memories`: the pictures of the page's that the thing reads and every eye has its own one of; `bring` has the one of the eye that is on put
   * in its place, unless it has been drawn anew. three.js would have that done for each thing it goes through.
   */
  constructor(gpu: GpuRenderer, private readonly memories: (drawn: object) => readonly object[], private readonly bring: (picture: object) => void) {
    this.renderer = gpu as unknown as Renderer;
    this.backend = gpu.backend as unknown as Backend;
    const b = this.backend;
    this.able = !!this.renderer.setRenderObjectFunction && !!this.renderer.getRenderObjectFunction && !!b.beginBundle && !!b.finishBundle && !!b.updateBinding;
    if (this.able) this.listen();
  }

  /** From here on eye `i` is drawn. */
  begin(i: number, eyes: readonly Eye[], camera: PerspectiveCamera): void {
    this.eye = this.able && eyes.length === 2 ? i : -1;
    this.eyes = eyes;
    this.turn = 0;
    if (i) return;
    this.again = this.again + 1 < this.excused ? this.again + 1 : 0;
    this.excused = 0;
    this.tapes = [];
    this.mirrors.clear();
    this.held.clear();
    for (const c of camera.children) c.traverse((o) => { this.held.add(o); });
  }

  end(): void { this.eye = -1; }

  /** Only the shared numbers are being set. */
  private get silent(): boolean { return this.muted && !!this.now && !this.now.inner; }

  /** The page draws its world with its camera, for the eye that is on. */
  world(scene: Scene, camera: PerspectiveCamera, draw: () => void): void {
    if (this.now) return this.apart(draw);
    const r = this.renderer, own = this.able ? r.getRenderObjectFunction!() : null;
    if (this.eye < 0 || own || scene.overrideMaterial || !camera.isPerspectiveCamera) return draw();
    const target = r.getRenderTarget(), mrt = r.getMRT?.() ?? null, k = this.turn++;
    let tape = this.tapes[k];
    if (this.eye === 0) this.tapes[k] = tape = blank(target, mrt);
    if (!tape || tape.target !== target || tape.mrt !== mrt || tape.broken) return draw();
    const lens = camera.projectionMatrix.clone();
    wideLens(camera.projectionMatrix, this.eyes, this.eye, camera.near);
    this.record(tape, camera, lens, false, draw);
  }

  /** `lens`: the camera's own; it has a wider one until three.js has looked for what is in the picture. */
  private record(tape: Tape, camera: PerspectiveCamera, lens: Matrix4, there: boolean, draw: () => void): void {
    const r = this.renderer, now: Now = this.now = { tape, camera, eye: this.eye, there, context: null, open: false, ended: false, lens: null, look: null, busy: false, inner: 0, seen: new Map() };
    now.lens = () => { camera.projectionMatrix.copy(lens); now.lens = null; };
    this.ours = (...args) => {
      if (now.ended) r.renderObject(...args); else if (!now.eye) this.first(now, args);
    };
    r.setRenderObjectFunction!(this.ours);
    let done = false;
    try { draw(); done = true; } finally {
      now.lens?.();
      if (!done) tape.broken = true;
      this.now = null;
      this.muted = false;
      r.setRenderObjectFunction!(null);
    }
  }

  /** A mirror, or the map of a light, is drawn on the way: a world of its own for each eye. */
  apart(draw: () => void, scene?: Scene, camera?: PerspectiveCamera): void {
    const { now, ours, muted, leader } = this, r = this.renderer;
    if (!now) return draw();
    const own = r.getRenderObjectFunction!();
    now.busy = true;
    this.now = this.leader = null;
    this.muted = false;
    if (own === ours) r.setRenderObjectFunction!(null); // else it is three.js's own, for shadows
    try {
      if (own !== ours || now.there || !scene || !camera?.isPerspectiveCamera || scene.overrideMaterial || !this.behind(now.camera, scene, camera, draw)) draw();
    } finally {
      Object.assign(this, { now, ours, muted, leader });
      r.setRenderObjectFunction!(own);
    }
  }

  /** Older mirrors of three.js have their lens turned round only when they are drawn: here it has to be known before. */
  private behind(player: PerspectiveCamera, scene: Scene, camera: PerspectiveCamera, draw: () => void): boolean {
    if (camera.parent === null) camera.updateMatrixWorld();
    const back = turnLens(player, camera);
    try { return this.mirror(scene, camera, draw); } finally { back?.(); }
  }

  /** The same world in a mirror: where the second eye stands behind it is known from the first one. False: nothing has been drawn. */
  private mirror(scene: Scene, camera: PerspectiveCamera, draw: () => void): boolean {
    const r = this.renderer, target = r.getRenderTarget(), mrt = r.getMRT?.() ?? null, eye = this.eyes[this.eye];
    if (!target || !eye) return false;
    const mirror = mirrorOf(camera, eye), known = this.mirrors.get(target);
    if (!mirror) { if (known) known.tape.broken = true; return false; }
    let tape = known?.tape;
    if (this.eye === 0) {
      if (tape) { tape.broken = true; return false; } // twice in one picture
      this.mirrors.set(target, { tape: tape = blank(target, mrt), mirror });
    } else if (!tape || tape.broken || tape.mrt !== mrt || known!.mirror.elements.some((n, i) => Math.abs(n - mirror.elements[i]!) > 1e-3 * Math.max(1, Math.abs(n)))) return false;
    const lens = camera.projectionMatrix.clone(), e = camera.projectionMatrix.elements;
    wideLens(camera.projectionMatrix, mirrored(this.eyes, mirror), this.eye, camera.near);
    for (const k of [2, 6, 10, 14]) e[k] = lens.elements[k]!; // it begins at the mirror, not at the eye
    this.record(tape, camera, lens, true, draw);
    return true;
  }

  dispose(): void {
    for (const f of this.restore.splice(0)) f();
    this.tapes = [];
    this.mirrors.clear();
    this.ofEye.clear();
    this.eye = -1;
  }

  private first(now: Now, args: Args): void {
    const known = this.about(args[0], args[4], now.there), sure = !!known && known.same >= SURE;
    if (sure) this.open(now); else this.close(now);
    const looks: Look[] = [];
    if (!sure && known && known.other < GIVE_UP) now.look = looks;
    this.leader = sure ? args : null;
    now.busy = false;
    try { this.renderer.renderObject(...args); } finally { now.look = null; this.leader = null; }
    if (sure && now.busy) { // a mirror that another thing has asked for until now
      known.same = 0;
      known.other = GIVE_UP;
      if (now.open) now.tape.leaders.unshift(args); // before those that set the numbers: the mirror's camera sets them too
    }
    if (!now.open) now.tape.items.push({ args, known: sure ? null : known, looks });
  }

  /** Everything is in the list by now, and nothing has been drawn for the second eye yet. */
  private play(now: Now): void {
    const { tape } = now, r = this.renderer;
    for (const t of tape.memories) this.bring(t);
    this.muted = true;
    try {
      for (const args of tape.leaders) r.renderObject(...args);
      // What else is drawn, like a mirror, another picture of the world or the last step of one, may have left another number there. One thing
      // that has it brings it back for all: so it is looked for before each of them, not once before the first.
      for (const { args, shared } of tape.excused) if (shared.some(({ read, was }) => !sameNumbers(was, read()))) r.renderObject(...args);
    } finally { this.muted = false; }
    for (const { of, read, was } of tape.tried) this.settled.compare(of, was, read());
    for (const b of tape.common) this.set(b, b.uniforms!);
    for (const { binding, uniforms } of tape.eyed) this.set(binding, uniforms);
    for (const item of tape.items) {
      if ('bundle' in item) { this.execute(now, item.bundle); continue; }
      const { args, known, looks } = item, mine: Look[] = [];
      if (!looks.length || !known) { r.renderObject(...args); continue; }
      now.look = mine;
      now.busy = false;
      try { r.renderObject(...args); } finally { now.look = null; }
      const same = !now.busy && looks.length === mine.length
        && looks.every((a, i) => { const b = mine[i]!; return a.pipeline === b.pipeline && list(a.groups, b.groups) && this.agree(a, b); });
      if (same) known.same++; else { known.same = 0; known.other++; }
    }
  }

  /** Numbers of nodes that are up to date by now. */
  private set(binding: Binding, uniforms: readonly Uniform[]): void {
    let is = false;
    for (const u of uniforms) is = binding.updateByType!(u) || is;
    if (!is) return;
    this.backend.updateBinding(binding);
    binding.clearUpdateRanges?.();
  }

  /** Null: it is always drawn for each eye. */
  private about(o: Object3D, m: Material, there: boolean): Known | null {
    const known = there ? this.knownThere : this.known;
    let all = known.get(o);
    if (!all) known.set(o, all = new WeakMap());
    let k = all.get(m);
    if (!k || k.version !== m.version || k.before !== o.onBeforeRender || k.after !== o.onAfterRender) {
      all.set(m, k = { version: m.version, before: o.onBeforeRender, after: o.onAfterRender, same: 0, other: special(o, m) ? GIVE_UP : 0 });
    }
    return k.other >= GIVE_UP || this.held.has(o) ? null : k;
  }

  private open(now: Now): void {
    if (now.open || !now.context) return;
    if ((now.context as { occlusionQueryCount?: number }).occlusionQueryCount) return; // a bundle can't count what is hidden
    this.backend.beginBundle(now.context);
    now.open = true;
  }

  private close(now: Now): void {
    if (!now.open) return;
    now.open = false;
    const key = {};
    this.backend.finishBundle(now.context!, key);
    const bundle = this.backend.get(key).bundleGPU!;
    now.tape.items.push({ bundle });
    this.execute(now, bundle);
  }

  private execute(now: Now, bundle: GPURenderBundle): void {
    const data = this.backend.get(now.context!), pass = data.currentPass!;
    pass.executeBundles([bundle]);
    this.backend.pipelineUtils?._activePipelines?.delete(pass);
    data.currentSets = { attributes: {}, bindingGroups: [], pipeline: null, index: null }; // a pass forgets everything after a bundle
  }

  /** Numbers that three.js sets once for all things that are drawn: also those of the camera. */
  private sharedBy(drawn: Drawn): readonly Binding[] {
    const groups = drawn.getBindings();
    let all = this.shared.get(groups);
    if (!all) this.shared.set(groups, all = groups.flatMap((g) => g.bindings.filter((b) => b.groupNode?.shared)));
    return all;
  }

  private ownOf(drawn: Drawn): Binding[] {
    return drawn.getBindings().flatMap((g) => g.bindings.filter((b) => b.groupNode && !b.groupNode.shared && ArrayBuffer.isView(b.buffer)));
  }

  /** Are a thing's own numbers the same for both eyes, but for those that hang on the eye? */
  private agree(a: Look, b: Look): boolean {
    if (a.numbers.length !== b.numbers.length) return false;
    return a.numbers.every((n, j) => {
      const m = b.numbers[j]!, binding = b.own[j]!;
      if (alike(n, m)) return true;
      const others = binding.values && binding.updateByType && binding.uniforms ? differing(binding.uniforms, n, m) : null;
      return !!others && [...others].every((u) => {
        const node = u.nodeUniform?.node;
        if (!node || !u.getValue || this.ofThing.has(node) || !numbersOf(u.getValue())) return false;
        if (!this.ofEye.has(node)) { this.ofEye.add(node); this.eyed = new WeakMap(); }
        return true;
      });
    });
  }

  private eyedOf(drawn: Drawn): Eyed[] {
    const groups = drawn.getBindings();
    let all = this.eyed.get(groups);
    if (!all) this.eyed.set(groups, all = this.ownOf(drawn).flatMap((binding) => {
      const uniforms = (binding.uniforms ?? []).filter((u) => u.nodeUniform?.node && this.ofEye.has(u.nodeUniform.node));
      return uniforms.length ? [{ binding, uniforms }] : [];
    }));
    return all;
  }

  /** One value for all things that are drawn? If it is another for this one, it hangs on the thing: nothing that reads it goes into a bundle again. */
  private oneForAll(eyed: readonly Eyed[], told: Map<object, number[]>): boolean {
    for (const { uniforms } of eyed) for (const u of uniforms) {
      const node = u.nodeUniform!.node!, v = numbersOf(u.getValue!())!, was = told.get(node);
      if (!was) told.set(node, v);
      else if (!list(was, v)) {
        this.ofThing.add(node);
        this.ofEye.delete(node);
        this.eyed = new WeakMap();
        this.known = new WeakMap();
        this.knownThere = new WeakMap();
        return false;
      }
    }
    return true;
  }

  /** three.js takes such a picture for the first thing that needs it: which one that is may change. */
  private readsTaken(drawn: Drawn): boolean {
    return drawn.getBindings().some((g) => g.bindings.some((b) => { const t = b.textureNode?.value; return typeof t === 'object' && !!t && this.taken.has(t); }));
  }

  /** A picture gets another size, and a new buffer for it. The bundles still have the old one, and the graphics card would refuse them. */
  private gone(texture: object): void {
    for (const tape of [...this.tapes, ...[...this.mirrors.values()].map((m) => m.tape)]) {
      if (!tape.broken && tape.drawn.some((d) => d.getBindings().some((g) => g.bindings.some((b) => b.textureNode?.value === texture)))) tape.broken = true;
    }
  }

  private lookAt(drawn: Drawn): Look {
    const own = this.ownOf(drawn);
    return { pipeline: drawn.pipeline, groups: drawn.getBindings().map((g) => this.backend.get(g).group), numbers: own.map(copyOf), own };
  }

  private listen(): void {
    const { backend } = this, self = this, names = ['draw', 'beginRender', 'finishRender', 'updateBinding', 'compute', 'copyFramebufferToTexture', 'destroyTexture'] as const;
    const was = Object.fromEntries(names.map((n) => [n, backend[n]])) as Pick<Backend, (typeof names)[number]>;
    const mine: typeof was = {
      draw(drawn, info) {
        const { now } = self;
        if (self.silent) return;
        was.draw.call(this, drawn, info);
        if (!now || drawn.context !== now.context) return;
        if (now.look) {
          if (self.readsTaken(drawn)) now.busy = true;
          now.look.push(self.lookAt(drawn));
        }
        const { tape } = now, eyed = self.ofEye.size ? self.eyedOf(drawn) : [];
        if (eyed.length && !self.oneForAll(eyed, now.eye ? now.seen : tape.told)) tape.broken = true;
        const { led, leaders } = tape, args = self.leader;
        if (!args || !now.open) return;
        tape.drawn.push(drawn);
        for (const t of self.memories(drawn)) tape.memories.add(t);
        let leads = false;
        const shared: Shared[] = [], add = (of: object, read: Shared['read']): void => { shared.push({ of, read, was: read() }); };
        for (const b of self.sharedBy(drawn)) if (!led.has(b)) {
          led.add(b);
          const nodes = nodesOf(b);
          if (nodes) tape.common.push(b); else add(b, () => shortOf(b));
          nodes?.forEach((n, i) => { if (!led.has(n)) { led.add(n); add(n, () => numbersOf(b.uniforms![i]!.getValue!())); } });
        }
        for (const e of eyed) for (const u of e.uniforms) if (!led.has(u.nodeUniform!.node!)) { led.add(u.nodeUniform!.node!); leads = true; }
        tape.eyed.push(...eyed);
        if (!leads && shared.length) leads = !shared.every(({ of }) => self.settled.has(of)) || self.excused++ === self.again;
        if (leads) tape.tried.push(...shared); else if (shared.length) tape.excused.push({ args, shared });
        if (leads && leaders.at(-1) !== args) leaders.push(args);
      },
      beginRender(context) {
        const { now } = self;
        if (now && !now.context) {
          now.context = context;
          now.lens?.();
        } else if (now) { now.busy = true; now.inner++; }
        was.beginRender.call(this, context);
      },
      finishRender(context) {
        const { now } = self;
        if (now && now.context === context) {
          if (now.eye) self.play(now); else self.close(now);
          now.ended = true; // a page may draw more right before the pass ends: three.js still calls ours for it, and each eye is to have it
          self.renderer.setRenderObjectFunction!(null); // what follows is not the world
        } else if (now) now.inner--;
        was.finishRender.call(this, context);
      },
      updateBinding(binding) {
        if (self.silent && !binding.groupNode?.shared && !binding.uniforms?.some((u) => u.nodeUniform?.node && self.ofEye.has(u.nodeUniform.node))) { // the first eye has set it, and three.js is to set it again next time
          forget(binding);
          return;
        }
        was.updateBinding.call(this, binding);
      },
      compute(...args) {
        if (self.now) self.now.busy = true;
        was.compute.apply(this, args);
      },
      copyFramebufferToTexture(to, ...args) {
        const { now } = self;
        self.taken.add(to);
        if (now) { now.busy = true; self.close(now); }
        was.copyFramebufferToTexture.call(this, to, ...args);
      },
      destroyTexture(texture, ...rest) {
        self.gone(texture);
        was.destroyTexture.call(this, texture, ...rest);
      },
    };
    Object.assign(backend, mine);
    this.restore.push(() => { for (const n of names) if (backend[n] === mine[n]) Object.assign(backend, { [n]: was[n] }); });
  }
}
