// WebGPU pages that put their picture together with calls of their own: the world into several buffers, then the light, smoother
// edges, glow and colours, one full-screen step after another. The page's frame runs once, and its steps are noted. They are drawn for
// the first eye as the page asks for them, and for the other one after the page's frame, each with the numbers it had.
import type { Matrix4, Vector4 } from 'three';
import { BlurWidth, type Drawing } from './blur-width';
import { Left, shared, unround, withAreaLimit, withoutLimits, type Detail } from './detail';
import type { Eye } from './eye-pipeline';
import type { Corners, FlatWorld } from './flat-world';
import { holdMatrices, withSize } from './eye-pipeline';
import { type Backend as Card, type Bent, GpuCanvas, partOf, type Part } from './gpu-canvas';
import { GpuLens, growOf, reachOf, straightAhead } from './gpu-lens';
import { quadsAtOnce, type Builder } from './quads-at-once';
import { boxesOf, withBox, withWindow, standsWith } from './eye-frames';
import { EyeMemory, isSummary, type PageTexture } from './eye-memory';
import { shiftOfLens, type LensMiddle, type Shift } from './lens-middle';
import { eyeLens, EyeNumbers, shiftOf, type Made, type Target, widerBy } from './eye-numbers';
import { InnerViews, seesAsMuch } from './inner-views';
import { OwnPlace, type Updated } from './own-place';
import type { Material, Mesh, Object3D, PerspectiveCamera, Scene, WebGLRenderer, WebGLRenderTarget } from './three';
import type { GpuRenderer } from './webgpu';

type RenderArgs = Parameters<WebGLRenderer['render']>;
/** A number, matrix or texture that a shader of the page reads. */
interface ValueNode { value: unknown; getUpdateType?(): string }
/** What three.js has bound for a draw: a group of numbers, or a texture. */
interface Binding { uniforms?: Array<{ nodeUniform?: { node?: ValueNode } }>; textureNode?: ValueNode & { isStorageTextureNode?: boolean } }
type Bindings = ReadonlyArray<{ bindings: readonly Binding[] }>;
interface Backend {
  draw(object: { getBindings(): Bindings }, info: unknown): void;
  compute(group: unknown, node: unknown, bindings: Bindings, ...rest: unknown[]): void;
}
interface OutputNode { renderOutput?(toneMapping: number, colorSpace: string): OutputNode }
interface FinishedMaterial { fragmentNode?: OutputNode | null; colorNode?: OutputNode | null; outputNode?: object | null; isMeshBasicNodeMaterial?: boolean }
interface Computes { compute(...args: unknown[]): unknown; clear(...args: unknown[]): unknown }
interface Color { r: number; g: number; b: number }
/** `value`: as it was, or how the page made it of its camera's matrices. */
interface Reading { node: ValueNode; /** the page's object with that value */ held: unknown; value: unknown; made: Made | null }
interface Step {
  draw(): void;
  /** the same in every frame of the page */
  by: object | null;
  object: Object3D | null;
  camera: PerspectiveCamera | null;
  /** where the page has its camera then */
  home: ArrayLike<number> | null;
  state: State;
  readings: Reading[] | null;
  /** Its shader works with the page's camera, and is given each eye's. */
  aware?: boolean;
  writes: PageTexture[];
  toScreen: boolean;
  /** The world of a page with a flat camera, see `FlatWorld`. */
  flat?: boolean;
  /** Pictures of what lies behind this world, drawn from inside its draw, see `InnerViews`. */
  inner?: Inner[];
}
interface Inner { draw(): void; object: unknown; camera: PerspectiveCamera; layers: number; state: State; way: Matrix4 }

const STATE = ['toneMapping', 'toneMappingExposure', 'outputColorSpace', 'autoClear', 'autoClearColor', 'autoClearDepth', 'autoClearStencil'] as const;
/** How the page has set up its renderer for a step. */
interface State { own: Record<string, unknown>; color: Color; alpha: number; target: WebGLRenderTarget | null; face: number; level: number; mrt: object | null;
  /** QuadMesh gives its material this one only while it is drawn. */
  quad: { material: { vertexNode?: unknown }; vertexNode: unknown } | null;
  /** Many pages draw all their steps with one and the same quad, and only change its material. */
  look: { object: { material: unknown }; material: unknown } | null }

const INNER = ['contextNode', 'transparent', 'opaque'] as const; // what three.js's own passes set besides
const FEW_DRAWS = 16; // more is a world, not a full-screen step: its numbers stay as they are for the whole frame
const STEADY = 30; // drawn frames in a row: the page skips none
const RETELL = 1000; // ms
const MAX_REPEATS = 5; // more: the page is loading, or the graphics card can't keep up

/** What there is to draw in a world: another number, and there may be things in it whose shaders are not ready. */
export function contentsOf(world: Object3D): number {
  let sum = 0;
  world.traverseVisible((o) => {
    sum = (sum * 31 + o.id) | 0;
    const { material } = o as Mesh;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) sum = (sum * 31 + m.id * 7 + m.version) | 0;
  });
  return sum;
}

interface Copyable { clone(): Copyable; copy(o: Copyable): unknown }
const isTexture = (v: unknown): v is PageTexture => !!(v as PageTexture | null)?.isTexture;
/** drawn on the graphics card, not loaded */
const isPicture = (t: PageTexture & { isRenderTargetTexture?: boolean; isStorageTexture?: boolean }): boolean => !!(t.isRenderTargetTexture || t.isStorageTexture);
const isCopyable = (v: unknown): v is Copyable => typeof v === 'object' && !!v && !isTexture(v) && typeof (v as Copyable).clone === 'function' && typeof (v as Copyable).copy === 'function';

/** Gives a node this value; the returned function takes it back. Vectors and matrices stay the same objects: the page holds on to them. */
export function lend(node: ValueNode, value: unknown): () => void {
  const now = node.value;
  if (isCopyable(now) && isCopyable(value)) {
    const own = now.clone();
    now.copy(value);
    return () => { now.copy(own); };
  }
  node.value = value;
  return () => { node.value = now; };
}

/** The same eye with a lens `k` times as strong: what it sees now is in the middle of that picture, with the same share to spare on each side. */
const withLens = ({ matrixWorld, projectionMatrix }: Eye, k: number): Eye => {
  const lens = projectionMatrix.clone();
  for (const n of [0, 5, 8, 9]) lens.elements[n]! *= k;
  return { matrixWorld, projectionMatrix: lens };
};

const texturesOf = (target: WebGLRenderTarget | null): PageTexture[] => (target ? [...(target.textures ?? [target.texture]), ...(target.depthTexture ? [target.depthTexture] : [])] as PageTexture[] : []);

export class FrameSteps {
  /** The page's frame is running. */
  running = false;
  private readonly numbers: EyeNumbers;
  private readonly memory: EyeMemory;
  private readonly homes = new OwnPlace();
  private readonly inner = new InnerViews();
  /** Those that three.js draws again for each eye by itself. */
  private readonly eachEye = new WeakSet<PerspectiveCamera>();
  readonly blurs: BlurWidth;
  /** Copies of the page's camera that see more, and how strong their lenses are next to its own. */
  private readonly wider = new Map<PerspectiveCamera, number>();
  private steps: Step[] = [];
  private eyes: readonly Eye[] = [];
  /** The page only knows lenses that look straight ahead: it draws such a picture, a little larger, and each eye shows its part of it. Null: no need. */
  private even: { parts: Part[]; grow: readonly [number, number]; /** the page bends its picture like the lens of a camera */ bent: Bent | null } | null = null;
  private readonly lensOf: GpuLens;
  /** What the page's last step was when its lens was last asked about. */
  private lensFor: unknown = null;
  /** The eyes with the lenses of the headset. */
  private real: readonly Eye[] = [];
  /** The page's picture of white spots. */
  private spots: GPUTexture | null = null;
  /** The page has laid something over its finished picture. */
  private lies = false;
  private target: WebGLRenderTarget | null = null;
  /** The world, or what is seen of it, is being put together. */
  private begun = false;
  private drew = false;
  /** The world has been drawn since the eyes last looked: that view is what the page's memory shows. */
  private saw = false;
  /** Slow pages may draw the world in one frame and only show it in the next one: how they show it. */
  private showing: Step[] = [];
  private skipped = 0;
  /** After many skipped frames: what was in the page's world, and that it is another one now. */
  private contents: string | null = null;
  private dark = false;
  /** Where the page's frame has ended. Between the frames three.js looks at this to prepare the headset's buffer. */
  private left: WebGLRenderTarget | null = null;
  /** the step that is being drawn, for the notes about what it reads */
  private noting: { step: Step; draws: number } | null = null;
  /** textures that the materials of a world read, by scene */
  private readonly ofWorlds = new WeakMap<object, Set<ValueNode>>();
  private readonly known = new WeakSet<object>();
  private readonly finished = new WeakSet<object>();
  /** What the page has been told of its picture. */
  width = 0;
  height = 0;
  /** How sharp the page draws its world. Null: as it does by itself at the size of the eye. */
  detail: Detail | null = null;
  /** The size of an eye, that of the largest picture of the world lately, and of the one in this frame. */
  private eye: readonly [number, number] = [0, 0];
  private seen: readonly [number, number] = [0, 0];
  private shown: readonly [number, number] | null = null;
  /** What the page's limit in pixels leaves of the world, instead of what the page works out. */
  private share = 1;
  /** see `withoutLimits` */
  private readonly shares = new Map<number, number>();
  private readonly limits = new Left();
  private retold = -Infinity;
  /** The page has to be told again. */
  private stale = false;
  /**
   * How large the page has made its canvas since it was told, in pixels. Null: it hasn't said. Pages that look for a size their card can keep up
   * with work it out again in the middle of a frame, from the window on the monitor: that picture has to fill the eye all the same.
   */
  private asked: readonly [number, number] | null = null;
  private telling = false;
  /** What it made of the size of an eye, and when it was last told because it had made something else of its window. */
  private answer: readonly [number, number] | null = null;
  private corrected = -Infinity;
  /** It has made something else of its window, and has not been told since. */
  private astray = false;
  /** What it wanted when it was last told again. It wants the same still: a page that sets its size in every frame, and not when it is told. */
  private wish = '';
  /** The page draws its world smaller than the rest by a limit in pixels. */
  private hasShare = false;
  /** drawn frames since the last skipped one */
  private steady = Infinity;
  private readonly before: HTMLElement[];
  private get boxes(): HTMLElement[] { return boxesOf(this.renderer.domElement, this.before); }
  private readonly restore: Array<() => void> = [];
  private readonly canvas: GpuCanvas;
  /** The page's own lens in this frame. */
  private lens = 1;
  /** With a window: how the eye itself looks. */
  private lensOfEye: Matrix4 | null = null;

  /** `place`: puts the rig where the page's camera is, and tells what the eyes see from there. */
  constructor(
    private readonly win: Window, private readonly renderer: WebGLRenderer, private readonly gpu: GpuRenderer, private readonly render: WebGLRenderer['render'],
    readonly camera: PerspectiveCamera, private readonly world: () => Scene | null, private readonly place: (what?: 'world' | 'again') => readonly Eye[], private readonly scale: () => number,
    /** The page's own lens, see `HeadCamera.ownLens`. */
    private readonly ownLens: () => number,
    private readonly middle: LensMiddle,
    /** The page draws its world with a flat camera: it is seen through a window. */
    readonly window: FlatWorld | null = null,
    /** The page is known to bend its picture, `k` as in `reachOf`; 0: it does not any more. */
    bent: (k: number) => void = () => {},
  ) {
    this.lensOf = new GpuLens(gpu.backend as unknown as Card, (bend) => {
      const { target, real } = this, k = bend ? reachOf(bend) : 1;
      if (!target || this.lies) return;
      this.even = bend ? { parts: [], grow: growOf(real, k, target.width * this.scale(), target.height * this.scale()), bent: { bend, k } } : null;
      bent(bend ? k : 0);
    });
    this.numbers = new EyeNumbers(camera);
    this.numbers.pictures = () => this.sizes();
    this.memory = new EyeMemory(gpu);
    this.canvas = new GpuCanvas(renderer, gpu);
    this.blurs = new BlurWidth(renderer.domElement.height);
    const canvas = renderer.domElement;
    this.before = canvas.parentElement ? [canvas, canvas.parentElement] : [canvas];
    this.watchBackend();
    this.restore.push(quadsAtOnce(gpu.backend as unknown as Builder, () => this.drawing));
    this.watchSize();
    this.keepBuffer();
    middle.start();
    this.restore.push(() => { middle.stop(); });
    this.restore.unshift(this.blurs.listen(gpu.backend as unknown as Drawing)); // the last to listen is the first to stop
  }

  private watchSize(): void {
    const r = this.renderer as unknown as Record<string, unknown>;
    let ratio = 1, depth = 0; // of before the session: there it is told one pixel to a px
    const watch = (name: string, note: (...args: number[]) => void) => {
      const own = Object.getOwnPropertyDescriptor(r, name), run = r[name] as ((...args: unknown[]) => unknown) | undefined;
      if (!run) return;
      const mine = r[name] = function (this: unknown, ...args: unknown[]) {
        if (!depth) note(...(args as number[]));
        depth++; // it calls the others itself
        try { return run.apply(this, args); } finally { depth--; }
      };
      this.restore.push(() => { if (r[name] !== mine) return; if (own) Object.defineProperty(r, name, own); else delete r[name]; });
    };
    const size = (w: number, h: number) => {
      const [x, y] = [Math.floor(w * ratio), Math.floor(h * ratio)];
      // Between two frames as well: a page that has a sharpness of its own for its menu changes it when a button is pressed. Not one that always answers
      // late, when its window is the monitor's again: to tell it once more would bring the same.
      if (!this.telling && !this.running && !this.answer) return;
      this.asked = x > 1 && y > 1 ? [x, y] : null;
      if (this.telling) { this.answer = this.asked; this.wish = ''; return; }
      const { asked, answer } = this;
      this.astray = !!asked && !(answer && asked[0] === answer[0] && asked[1] === answer[1]);
    };
    watch('setPixelRatio', (n) => { if (n) ratio = n; });
    watch('setSize', size);
    watch('setDrawingBufferSize', (w, h, n) => { if (n) ratio = n; size(w!, h!); });
  }

  /** Of the page's pictures in this frame, and of its canvas. */
  private *sizes(): Iterable<readonly [number, number]> {
    const known = new Set<string>(), of = this.steps.flatMap(({ state: { target: t } }) => (t ? [[t.width, t.height] as const] : []));
    for (const size of [[this.width, this.height] as const, ...(this.asked ? [this.asked] : []), ...of]) if (!known.has(size.join())) { known.add(size.join()); yield size; }
  }

  /** How large the page believes its canvas to be: as large as it has made it, when its pictures in this frame are of that size and none is of the size it was told. */
  private get canvasSize(): readonly [number, number] {
    const { asked, width, height } = this, told = [width, height] as const;
    if (!asked) return told;
    const made = (w: number, h: number) => this.steps.some(({ state: { target: t } }) => t && Math.abs(t.width - w) < 3 && Math.abs(t.height - h) < 3);
    return made(...asked) && !made(...told) ? asked : told;
  }

  /** Runs the page's frame. Returns what `page` returns. */
  run(target: WebGLRenderTarget, page: () => number): number {
    this.target = target;
    this.fit(target);
    this.numbers.watch(this.saw);
    this.begun = this.drew = this.saw = false;
    this.lens = this.ownLens();
    this.memory.frame();
    const last = this.steps;
    this.steps = [];
    this.running = true;
    const { renderer: r } = this, ratio = r.getPixelRatio();
    r.setRenderTarget(this.left);
    let ran = 0;
    try {
      withSize(this.renderer as never, this.width, this.height, () => {
        this.asOnScreen(target, ratio, () => { try { ran = page(); } finally { this.numbers.pause(); this.running = false; } });
        this.showAtOnce(last);
        if (this.drew) { this.others(); if (!this.window) { this.seeEven(); this.seeLens(); } }
      });
    } finally {
      if (this.drew) { this.skipped = 0; this.dark = false; this.steady++; } else { this.steps = last; this.steady = 0; }
      this.left = r.getRenderTarget() as WebGLRenderTarget | null;
      r.setRenderTarget(null);
    }
    return ran;
  }

  get drawn(): boolean { return this.drew; }

  /**
   * Some pages draw their world into the buffer that three.js itself has for the picture of the canvas, and finish that picture with steps of their
   * own. In a session three.js would hand them the headset's one instead, and their steps would read the other: its last picture, of before the session.
   */
  private asOnScreen(target: WebGLRenderTarget, ratio: number, page: () => void): void {
    const { gpu, renderer: r } = this, was = [0, 0, 0, 0];
    r.getViewport({ copy: ({ x, y, z, w }: Vector4) => { was.splice(0, 4, x, y, z, w); } } as never);
    r.setViewport(0, 0, this.width / ratio, this.height / ratio); // that buffer takes it over
    gpu.setOutputRenderTarget(null);
    try { page(); } finally {
      gpu.setOutputRenderTarget(target);
      r.setViewport(...(was as [number, number, number, number]));
    }
  }

  /** In the middle of the page's frame, for what goes straight to the headset. */
  toHeadset<T>(draw: () => T): T {
    if (!this.running) return draw();
    if (this.window) return undefined as T; // what the page wipes is its own picture: it is wiped anyway
    this.gpu.setOutputRenderTarget(this.target);
    try { return draw(); } finally { this.gpu.setOutputRenderTarget(null); }
  }

  /** When a session ends three.js throws away the buffer of the canvas too, and would give the page another one: its steps go on reading the first. */
  private keepBuffer(): void {
    const canvas = this.gpu.getCanvasTarget?.();
    if (!canvas) return;
    const own = Object.getOwnPropertyDescriptor(canvas, 'dispose'), mine = canvas.dispose = () => {};
    // three.js may hear of the end after us
    this.restore.push(() => { this.win.setTimeout(() => { if (canvas.dispose !== mine) return; if (own) Object.defineProperty(canvas, 'dispose', own); else delete (canvas as Partial<typeof canvas>).dispose; }); });
  }

  /**
   * The page has only shown what it drew before (some move it a little, to seem faster). The head has moved too: this frame counts as skipped,
   * and the world is drawn anew. And a world that would be shown in the next frame is shown now.
   */
  private showAtOnce(last: readonly Step[]): void {
    if (!this.saw) {
      if (!this.drew || !last.some((s) => s.camera)) return;
      this.showing = this.steps.filter((s) => s.toScreen);
      this.drew = false;
    } else if (this.showing.length && !this.steps[this.steps.length - 1]!.toScreen) {
      this.steps = [...this.steps.filter((s) => !s.toScreen), ...this.showing];
      const undo = this.numbers.toEye(0, this.world()), now = this.stateNow(null, this.renderer.getRenderTarget() as WebGLRenderTarget | null);
      try { for (const s of this.showing) this.redraw(0, s); } finally { this.setState(now); undo(); }
      this.drew = true;
    }
  }

  /** A call of the page's renderer. False: it is not a step of the player's picture. */
  takes(args: RenderArgs, toScreen: boolean): boolean {
    const camera = args[1] as PerspectiveCamera;
    if (camera.isPerspectiveCamera && !this.isPlayers(camera)) return false;
    if (!this.saw && !camera.isPerspectiveCamera && !toScreen) return false; // before the world: simulations, and pictures for its materials
    // A page may show its last picture first and then draw the next one in the same frame, from a place further on.
    if (camera.isPerspectiveCamera && !this.saw) this.begun = false;
    const [object] = args, { renderer: r } = this;
    const target = r.getRenderTarget() as WebGLRenderTarget | null;
    if (camera.isPerspectiveCamera && camera !== this.camera && !this.window) this.seeWider(camera, target && !toScreen && object !== this.world() ? this.widerBy(camera) : null);
    this.begin(camera.isPerspectiveCamera ? 'world' : undefined);
    if (toScreen) this.finish(object);
    const state = this.stateNow(object, target);
    const step: Step = {
      draw: () => { this.render.apply(r, args); }, by: state.quad?.material ?? object, object, camera: camera.isPerspectiveCamera ? camera : null, home: camera.isPerspectiveCamera ? camera.matrixWorld.elements.slice() : null, state, readings: [],
      writes: toScreen ? [] : texturesOf(target), toScreen,
    };
    if (toScreen && this.window && args[1] as unknown === this.window.camera) step.flat = true;
    this.live(step);
    if (toScreen) this.drew = true;
    if (step.camera) this.saw = true;
    if (this.window?.camera ? step.flat : step.camera) { // behind a window the deep world may be a blur, of a size that nobody can change
      const [w, h] = target ? [target.width, target.height] : [this.width, this.height];
      if (!this.shown || w * h > this.shown[0] * this.shown[1]) this.shown = [w, h];
    }
    return true;
  }

  /**
   * The page has skipped a frame: its last steps again, from where the head is now. Darkness when there are none yet: it is still loading.
   * A page that skips many may be loading. As soon as its world is another one, there is only darkness until the page draws again:
   * all the new shaders would be prepared at once.
   */
  repeat(target: WebGLRenderTarget, clear: () => void): boolean {
    this.target = target;
    const dark = () => { this.eyes = this.place(); this.eyes.forEach((_, i) => this.toScreen(i, clear)); };
    if (!this.steps.length) { dark(); return true; }
    this.numbers.skipped();
    if (++this.skipped >= MAX_REPEATS) {
      const contents = this.dark ? null : this.steps.filter((s) => s.camera && s.object).map((s) => contentsOf(s.object!)).join();
      if (this.skipped === MAX_REPEATS) this.contents = contents;
      else if (contents !== this.contents) this.dark = true;
      if (this.dark) { dark(); return true; }
    }
    this.begun = false;
    this.memory.again(!this.saw);
    if (this.saw) this.numbers.again(); else this.numbers.same();
    this.begin('again');
    this.saw = this.steps.some((s) => s.camera);
    withSize(this.renderer as never, this.width, this.height, () => { this.eyes.forEach((_, i) => this.again(i)); });
    return true;
  }

  dispose(): void {
    this.renderer.setRenderTarget(this.left);
    for (const f of this.restore.splice(0)) f();
    this.numbers.dispose();
    this.memory.dispose();
    this.homes.dispose();
    this.canvas.dispose();
    this.lensOf.dispose();
    this.steps = [];
  }

  /** After the session, when three.js has its canvas back: the page takes the size of its window again. */
  leave(): void { this.win.dispatchEvent(new (this.win as Window & typeof globalThis).Event('resize')); }

  /** On its way to the screen three.js turns the page's light into the colours of a screen. The headset's buffer takes the numbers as they are. */
  private finish(object: Object3D): void {
    const { toneMapping, outputColorSpace } = this.gpu, material = (object as Mesh).material as unknown as FinishedMaterial | undefined;
    if (!material) return;
    // A square with a colour and no light on it is finished by its colour.
    const slot = !material.fragmentNode && !material.outputNode && material.isMeshBasicNodeMaterial && (object as { isQuadMesh?: boolean }).isQuadMesh ? 'colorNode' : 'fragmentNode', own = material[slot];
    if (!own?.renderOutput || this.finished.has(own) || (toneMapping === 0 && outputColorSpace === 'srgb-linear')) return;
    const done = own.renderOutput(toneMapping, outputColorSpace);
    this.finished.add(done);
    Object.assign(material, { [slot]: done, needsUpdate: true });
    this.restore.push(() => { if (material[slot] === done) Object.assign(material, { [slot]: own, needsUpdate: true }); });
  }

  /**
   * Some pages first draw what is behind water or glass with a copy of their camera that sees more: what comes through is bent, and would else end
   * before the edge of the picture. For an eye that copy sees as much more than the eye, and the page's way into that picture is made for that.
   */
  private seeWider(camera: PerspectiveCamera, k: number | null): void {
    const { wider } = this, known = wider.get(camera);
    if (k) wider.set(camera, k); else if (!wider.delete(camera)) return;
    if (!known || !k) this.numbers.sides = [...wider.keys()];
  }

  /** The player's camera sees as much as the headset by now. The page makes its copy from the angle it has given that camera, unless it has copied the zoom as well. */
  private widerBy({ projectionMatrix, zoom }: PerspectiveCamera): number | null {
    const { camera: c } = this;
    return widerBy(projectionMatrix, c.projectionMatrix, zoom === c.zoom ? undefined : this.ownLens());
  }

  private isPlayers(camera: PerspectiveCamera): boolean { return camera === this.camera || standsWith(camera, this.camera); }

  /**
   * The page is told its size. Its buffers are empty then, and if it skips the frame there is nothing to show: a page that
   * skips some gets another size right after one of those.
   */
  private fit(target: WebGLRenderTarget): void {
    // Some set it in every frame: they are not told every time, or they would make their buffers anew all the time. Others set it once, and wait to be told.
    const now = this.win.performance.now();
    if (this.astray && now - this.corrected >= RETELL) {
      const wish = String([this.asked, this.width, this.height]);
      this.astray = false;
      if (wish !== this.wish) { this.corrected = now; this.stale = true; }
      this.wish = wish;
    }
    if (this.window && !this.eyes.length) this.eyes = this.look();
    const whole = (this.window && this.window.sizeIn(target.width, target.height, this.lensOfEye!)) ?? [target.width, target.height];
    const eye = whole.map((n, k) => Math.round(n * this.scale() * (this.even?.grow[k] ?? 1))) as [number, number], { scale = 1, free = false } = this.detail?.told ?? {};
    const { size, share } = free && this.hasShare ? shared(scale, this.detail!.own) : { size: scale, share: 1 };
    const [width, height] = eye.map((n) => (free ? unround(n * size) : Math.round(n * size))) as [number, number], other = eye.some((n, i) => n !== this.eye[i]);
    if (!other && width === this.width && height === this.height && share === this.share && !this.stale) return;
    if (!other && this.steady > 0 && this.steady < STEADY) return;
    this.eye = eye;
    this.share = share;
    this.stale = false;
    this.resize(width, height, free, other);
  }

  private resize(width: number, height: number, free: boolean, anew: boolean): void {
    this.width = width;
    this.height = height;
    this.steps = []; // the buffers they were for are gone
    if (anew) this.showing = [];
    const { Math: math } = this.win as Window & typeof globalThis, tell = () => this.leave();
    // A world in a window is as large on the page as it was. It may be laid out by the px of its buttons, and those have not moved: it only has more pixels to a px.
    const { innerWidth, innerHeight } = this.win, [w, h, ratio] = this.window ? [innerWidth, innerHeight, width / innerWidth] : [width, height, 1];
    if (this.window) this.keepRatio(ratio);
    this.asked = this.answer = null;
    this.astray = false;
    this.telling = true;
    try { withBox(this.boxes, w, h, () => withWindow(this.win, w, h, ratio, () => withSize(this.renderer as never, width, height, () => {
      if (free) withoutLimits(math, [width, height], tell, this.share, this.shares, this.limits); else this.hasShare = withAreaLimit(math, width * height, null, tell, this.limits) || (this.hasShare && !anew);
    }))); } finally { this.telling = false; }
  }

  /** Not only while it is told: a page asks again for each small picture that it draws, and copies that by the size it has worked out before. */
  private keepRatio(ratio: number): void {
    const { win } = this;
    if (!this.ratioOf) {
      const own = Object.getOwnPropertyDescriptor(win, 'devicePixelRatio');
      if (own && !own.configurable) return;
      this.restore.push(() => { if (own) Object.defineProperty(win, 'devicePixelRatio', own); else delete (win as { devicePixelRatio?: number }).devicePixelRatio; });
    }
    this.ratioOf = ratio;
    Object.defineProperty(win, 'devicePixelRatio', { configurable: true, get: () => this.ratioOf, set: () => {} });
  }
  private ratioOf = 0;

  /** After a frame: the page may have to draw larger or smaller from the next one on. */
  tune(period: number, now: number): void {
    const { shown, eye: [width, height] } = this;
    this.shown = null;
    if (this.stale) return; // a picture for the monitor's window tells nothing about the eye's
    if (shown) this.seen = shown;
    const { detail, seen: [w, h] } = this, sharp = Math.sqrt((w * h) / (width * height));
    if (!detail) return;
    // Pages work out their size again for reasons of their own, and nobody has lifted their limit then.
    if (shown && this.hasShare && detail.told.free && this.share > detail.own * 1.05 && Math.abs(w / (this.width * detail.own) - 1) < 0.02) {
      if (now - this.retold < RETELL) return;
      this.retold = now;
      this.stale = true;
      return;
    }
    detail.frame(sharp, h && (w / h) * (height / width), period, now);
  }

  private begin(what?: 'world' | 'again'): void {
    if (this.begun) return;
    this.begun = true;
    this.eyes = this.look(what);
    const { wider } = this;
    this.eyes.forEach((e, i) => this.numbers.look(i, e.matrixWorld, e.projectionMatrix, [...wider.values()].map((k) => { const v = withLens(e, k); return { world: v.matrixWorld, projection: v.projectionMatrix }; })));
    this.memory.begin(0);
  }

  private look(what?: 'world' | 'again'): readonly Eye[] {
    const eyes = this.place(what), { even } = this;
    if (this.window) { this.lensOfEye = eyes[0]!.projectionMatrix.clone(); return this.window.look(eyes); }
    this.real = eyes;
    if (!even) return eyes;
    even.parts = eyes.map((e) => partOf(e.projectionMatrix));
    return eyes.map((e) => straightAhead(e, even.bent?.k ?? 1));
  }

  /** From the next frame on. What the page lays over its finished picture would not go through the part: such a page keeps its lenses. */
  private seeEven(): void {
    const shown = this.steps.filter((s) => s.toScreen).length;
    if (shown > 1) { this.lies = true; this.even = null; }
    if (this.even || this.lies || !this.numbers.evenOnly || !this.eyes.length || shown !== 1) return;
    const off = [8, 9].map((k) => 1 + Math.max(...this.eyes.map((e) => Math.abs(e.projectionMatrix.elements[k]!)))) as [number, number];
    if (off[0] > 1.001 || off[1] > 1.001) this.even = { parts: [], grow: off, bent: null };
  }

  /** After the picture of a frame: now and then the page's steps run once more for white spots in the place of its world, and nobody sees that. */
  private seeLens(): void {
    const { steps, lensOf: { news } } = this, last = steps.filter((s) => s.toScreen), world = this.world();
    // What the page remembers of its last pictures, and what it measures in them, would be the spots.
    if (last.length !== 1 || !last[0]!.object || this.lies || this.memory.remembers || steps.some((s) => !s.object && s.readings?.length)) return;
    if (!steps.some((s) => s.camera && s.object === world && !s.toScreen)) return;
    const made = last[0]!.state.look?.material ?? null;
    if (made !== this.lensFor) { this.lensFor = made; news.changed(); }
    if (!news.due()) return;
    const i = this.eyes.length - 1, back = this.numbers.toEye(i, world), now = this.stateNow(null, this.renderer.getRenderTarget() as WebGLRenderTarget | null);
    try {
      this.lensOf.look(() => {
        this.spots = null;
        for (const step of steps) if (!step.writes.length || !step.writes.every(isSummary)) this.redraw(i, step);
        return this.spots;
      });
    } finally { this.spots = null; this.setState(now); back(); }
  }

  /** The page may have been set otherwise in its menu. */
  lensAgain(): void { this.lensOf.news.again(); }

  /** Draws it for the first eye, in the middle of the page's frame. */
  private live(step: Step): void {
    this.readsOfWorld(step);
    const outer = this.noting;
    this.noting = { step, draws: 0 };
    const back = this.numbers.toEye(0, this.world());
    this.blurs.look(this.height, this.eyes[0]!.projectionMatrix, this.lens);
    // For the other eye the width of a blur is among the numbers that the step had.
    try { this.blurs.during(step.object, () => { this.drawFor(0, step); }); } finally {
      back();
      if (step.readings && this.noting.draws > FEW_DRAWS) step.readings = null;
      this.noting = outer;
    }
    this.memory.wrote(step.writes, step.by);
    this.steps.push(step);
  }

  private others(): void {
    this.memory.end();
    for (let i = 1; i < this.eyes.length; i++) this.again(i);
  }

  /** All steps for eye `i`. */
  private again(i: number): void {
    this.memory.begin(i);
    const back = this.numbers.toEye(i, this.world());
    const now = this.stateNow(null, this.renderer.getRenderTarget() as WebGLRenderTarget | null);
    try {
      for (const step of this.steps) {
        if (i && step.writes.length && step.writes.every(isSummary)) continue;
        this.redraw(i, step);
        this.memory.wrote(step.writes, step.by);
      }
    } finally {
      this.setState(now);
      back();
    }
    this.memory.end();
  }

  /** With the numbers it had when the page asked for it. */
  private redraw(i: number, step: Step): void {
    if (!this.lensOf.looking) {
      this.readsOfWorld(step);
      for (const { value } of step.readings ?? []) if (isTexture(value)) this.memory.reads(value);
    }
    this.setState(step.state);
    const undo = (step.readings ?? []).map(({ node, held, value, made }) => {
      const { value: now } = node;
      node.value = held; // some nodes hold another object by now, which is not ours to write to
      const back = made ? this.numbers.lend(held as Target, this.numbers.valueFor(made, i)) : lend(node, value);
      return () => { back(); node.value = now; };
    });
    try { this.drawFor(i, step); } finally { for (const f of undo.reverse()) f(); }
  }

  /** Told when the world has been drawn into a picture of the page's own for the first eye, while the camera still looks through that. */
  onWorld: ((target: WebGLRenderTarget | null, camera: PerspectiveCamera) => void) | null = null;

  /** Is this drawn for the headset? */
  private drawing = false;

  private drawFor(i: number, step: Step): void {
    const outer = this.drawing, { at } = this;
    this.drawing = true;
    this.at = { i, step };
    try { this.drawThrough(i, step); } finally { this.drawing = outer; this.at = at; }
  }

  /** What is being drawn, and for which eye. */
  private at: { i: number; step: Step } | null = null;

  /** The page or three.js draws something while a step is being drawn. `draw`: as it is. */
  inside(args: RenderArgs, draw: () => void): void {
    const { at } = this, [object] = args, camera = args[1] as PerspectiveCamera, outer = at?.step.camera;
    if (!outer || this.window || this.lensOf.looking || !seesAsMuch(camera, outer)) return draw();
    const target = this.renderer.getRenderTarget() as WebGLRenderTarget | null, way = target && this.inner.way(camera, outer, at.step.home);
    if (!way) return draw();
    const { i, step } = at, live = this.noting?.step === step;
    if (!live) this.eachEye.add(camera);
    const state = this.stateNow(object, target), r = this.renderer as unknown as Record<string, unknown>;
    for (const k of INNER) if (k in r) state.own[k] = r[k];
    const inner: Inner = { draw: () => { this.render.apply(this.renderer, args); }, object, camera, layers: camera.layers.mask, state, way };
    if (live) (step.inner ??= []).push(inner);
    this.innerFor(i, inner, draw);
  }

  private innerFor(i: number, { camera, way }: Inner, draw: () => void): void {
    const { matrixWorld, projectionMatrix } = this.eyes[i]!, at = this.at;
    const back = this.through(camera, { matrixWorld: way.clone().multiply(matrixWorld), projectionMatrix }, null);
    this.at = null; // what is drawn from inside of that is not the player's view
    try { this.apart(draw); } finally { this.at = at; back(); }
  }

  /** The step is drawn once more: three.js would show it what lies behind the world as the first eye has seen it. */
  private behind(i: number, step: Step): void {
    const again = step.inner?.filter((v) => !this.eachEye.has(v.camera));
    if (!again?.length) return;
    const now = this.stateNow(null, this.renderer.getRenderTarget() as WebGLRenderTarget | null), r = this.renderer as unknown as Record<string, unknown>;
    for (const k of INNER) if (k in r) now.own[k] = r[k];
    try {
      for (const v of again) {
        const { layers } = v.camera, { mask } = layers;
        this.setState(v.state);
        layers.mask = v.layers;
        try { this.innerFor(i, v, v.draw); } finally { layers.mask = mask; }
      }
    } finally { this.setState(now); }
  }

  private drawThrough(i: number, step: Step): void {
    if (this.lensOf.looking && step.camera && !step.toScreen && step.object === this.world()) return this.lensOf.paint(step.state.target);
    const { camera } = step, more = camera && this.wider.get(camera), eye = more && this.numbers.looksUp(camera) ? withLens(this.eyes[i]!, more) : this.eyes[i]!;
    if (step.inner && this.noting?.step !== step) this.behind(i, step);
    const back = camera ? this.through(camera, eye, this.window ? step.home : null) : null;
    const { quad: sheet, look } = step.state, quad = sheet?.material, own = quad?.vertexNode, worn = look?.object.material;
    const draw = camera || !step.object ? step.draw : () => { this.middle.during(() => this.shiftOf(i, step), step.draw); };
    if (look) look.object.material = look.material;
    if (quad) quad.vertexNode = step.state.quad!.vertexNode;
    try { if (step.toScreen) this.toScreen(i, draw, step); else if (camera) { this.homes.during(camera, step.home!, () => { this.apart(step.draw); }); if (!i) this.onWorld?.(step.state.target, camera); } else this.apart(draw); } finally { if (quad) quad.vertexNode = own; if (look) look.object.material = worn; back?.(); }
  }

  /** For a finishing touch on the whole picture: drops, dark corners. Asked when its shader is about to run, and what it reads is known. */
  private shiftOf(i: number, step: Step): Shift | null {
    if (step.aware || !step.readings || this.window) return null;
    const { target } = step.state, { width, height } = target && !step.toScreen ? target : this.painted ?? this;
    // Pages that make a small picture and enlarge it at the end may put these on the small one.
    return width >= 256 && Math.abs(width * this.height - height * this.width) <= this.width + this.height + width + height ? shiftOfLens(this.eyes[i]!.projectionMatrix.elements, width, height) : null;
  }

  /** The camera looks through an eye, with the page's depth and its shift by a part of a pixel. `home`: what it carries stays where the page has the camera. */
  private through(camera: PerspectiveCamera, eye: Eye, home: ArrayLike<number> | null): () => void {
    const { matrixWorld, matrixWorldInverse, projectionMatrix, projectionMatrixInverse } = camera;
    const all = [matrixWorld, matrixWorldInverse, projectionMatrix, projectionMatrixInverse], saved = all.map((m) => m.elements.slice());
    const set = (m: Matrix4, from: ArrayLike<number>) => { for (let k = 0; k < 16; k++) m.elements[k] = from[k]!; };
    const lens = eyeLens(eye.projectionMatrix.clone(), eye.projectionMatrix, projectionMatrix, shiftOf(projectionMatrix));
    set(matrixWorld, eye.matrixWorld.elements);
    set(matrixWorldInverse, eye.matrixWorld.clone().invert().elements);
    set(projectionMatrix, lens.elements);
    set(projectionMatrixInverse, lens.invert().elements);
    const letGo = holdMatrices(camera, home);
    return () => {
      const asked = letGo();
      all.forEach((m, k) => set(m, saved[k]!));
      if (asked) camera.updateProjectionMatrix();
    };
  }

  /** Draws with the headset itself out of three.js's sight. */
  private apart(draw: () => void): void {
    const { gpu, renderer: r } = this, { enabled } = r.xr, output = gpu.getOutputRenderTarget();
    r.xr.enabled = false;
    gpu.setOutputRenderTarget(null);
    try { draw(); } finally {
      gpu.setOutputRenderTarget(output);
      r.xr.enabled = enabled;
    }
  }

  /** What the last step for the screen is drawn into: the eye itself, or a canvas as large as the page believes. */
  private painted: { width: number; height: number } | null = null;

  private toScreen(i: number, draw: () => void, step?: Step): void {
    const r = this.renderer, target = this.target!, { depthBuffer } = target, previous = r.getRenderTarget();
    const corners = this.window?.cornersOf(i);
    if (corners && step) return this.throughWindow(i, step.flat ? () => { this.window!.through(i, draw); } : draw, corners);
    Object.assign(target, { samples: 0, depthBuffer: false }); // no samples until the end of the frame, as in EyePipeline
    r.setRenderTarget(target, i);
    // Only the first one: what follows lies over the picture that is in the eye by then.
    const { canvas } = this, [width, height] = this.canvasSize, object = step?.object, first = object && (this.steps.find((s) => s.toScreen) ?? step) === step;
    const paint = () => { this.apart(object ? () => canvas.watch(object, draw) : draw); };
    try {
      const part = first ? this.even?.parts[i] : undefined, own = !!part || (first && (width !== target.width || height !== target.height) && canvas.wanted(object));
      this.painted = own ? { width, height } : target;
      if (this.lensOf.looking) this.spots = canvas.picture(target, i, width, height, paint);
      else if (own) canvas.draw(target, i, width, height, paint, part, null, this.even?.bent ?? null); else paint();
    } finally {
      target.depthBuffer = depthBuffer;
      r.setRenderTarget(previous);
    }
  }

  /** The page draws its whole picture as for its own canvas, with its colours and smooth edges; the eye sees it in the window. */
  private throughWindow(i: number, draw: () => void, corners: Corners): void {
    const { renderer: r, gpu, width, height } = this, previous = r.getRenderTarget(), { enabled } = r.xr, output = gpu.getOutputRenderTarget(), ratio = r.getPixelRatio(), was = [0, 0, 0, 0];
    r.getViewport({ copy: ({ x, y, z, w }: Vector4) => { was.splice(0, 4, x, y, z, w); } } as never);
    r.xr.enabled = false;
    try {
      this.canvas.draw(this.target!, i, width, height, (canvas) => {
        r.setRenderTarget(null);
        r.setViewport(0, 0, width / ratio, height / ratio);
        gpu.setOutputRenderTarget(canvas);
        draw();
      }, undefined, corners);
    } finally {
      gpu.setOutputRenderTarget(output);
      r.setViewport(...(was as [number, number, number, number]));
      r.xr.enabled = enabled;
      r.setRenderTarget(previous);
    }
  }

  private stateNow(object: Object3D | null, target: WebGLRenderTarget | null): State {
    const r = this.renderer as unknown as Record<string, unknown>, m = (object as Mesh | null)?.material as (Material & { vertexNode?: unknown }) | undefined;
    const color: Color = { r: 0, g: 0, b: 0 };
    this.renderer.getClearColor({ copy: ({ r, g, b }: Color) => Object.assign(color, { r, g, b }) } as never);
    return {
      color, alpha: this.renderer.getClearAlpha(), own: Object.fromEntries(STATE.map((k) => [k, r[k]])), target, face: this.renderer.getActiveCubeFace(), level: this.renderer.getActiveMipmapLevel(), mrt: this.gpu.getMRT(),
      quad: m && !Array.isArray(m) && 'vertexNode' in m ? { material: m, vertexNode: m.vertexNode } : null,
      look: m ? { object: object as unknown as { material: unknown }, material: m } : null,
    };
  }

  private setState({ own, color, alpha, target, face, level, mrt }: State): void {
    Object.assign(this.renderer, own);
    this.renderer.setClearColor({ isColor: true, ...color } as never, alpha);
    this.renderer.setRenderTarget(target, face, level);
    this.gpu.setMRT(mrt);
  }

  /** Reflections in the world may come from the picture of the frame before. */
  private readsOfWorld(step: Step): void { if (step.camera && step.object) for (const n of this.ofWorlds.get(step.object) ?? []) this.reads(n); }

  private reads(node: ValueNode): void { if (isTexture(node.value)) this.memory.reads(node.value); }

  /** Everything that is drawn passes here, with what its shader reads. */
  private watchBackend(): void {
    const backend = this.gpu.backend as unknown as Backend, r = this.renderer as unknown as Computes;
    const { draw, compute } = backend, own = (['compute', 'clear'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(r, k)] as const), { compute: original, clear } = r;
    let over = false;
    const self = this;
    backend.draw = function (this: Backend, object, info) {
      if (!over && self.noting) self.noteDraw(object);
      draw.call(this, object, info);
    };
    backend.compute = function (this: Backend, group, node, bindings, ...rest) {
      if (!over && self.noting) self.noteBindings(bindings);
      compute.call(this, group, node, bindings, ...rest);
    };
    const mine = [backend.draw, backend.compute] as const;
    r.compute = function (this: Computes, ...args: unknown[]) {
      return !over && self.running && self.saw && !self.noting ? self.computes(() => original.apply(r, args), args[0] as object) : original.apply(this, args);
    };
    r.clear = function (this: Computes, ...args: unknown[]) {
      const target = self.renderer.getRenderTarget() as WebGLRenderTarget | null;
      if (over || !self.running || !self.saw || self.noting || !target) return over || target ? clear.apply(this, args) : self.toHeadset(() => clear.apply(this, args));
      self.live({ draw: () => { clear.apply(r, args); }, by: null, object: null, camera: null, home: null, state: self.stateNow(null, target), readings: [], writes: texturesOf(target), toScreen: false });
    };
    this.restore.push(() => {
      over = true; // the page may have put a function of its own over ours meanwhile
      if (backend.draw === mine[0]) backend.draw = draw;
      if (backend.compute === mine[1]) backend.compute = compute;
      for (const [k, d] of own) if (d) Object.defineProperty(r, k, d); else delete (r as Partial<Computes>)[k];
    });
  }

  /** Work on the picture (glow) is a step like the others; a simulation is only done once. */
  private computes(run: () => unknown, by: object): unknown {
    let result: unknown;
    const step: Step = { draw: () => { result = run(); }, by, object: null, camera: null, home: null, state: this.stateNow(null, this.renderer.getRenderTarget() as WebGLRenderTarget | null), readings: [], writes: [], toScreen: false };
    this.live(step);
    if (!step.readings?.some(({ value }) => isTexture(value) && this.memory.draws(value))) this.steps.pop();
    return result;
  }

  private noteDraw(object: { getBindings(): Bindings }): void {
    const { step, draws } = this.noting!;
    this.noting!.draws++;
    if (step.camera) { // a world: only its textures, once for each object
      if (draws <= FEW_DRAWS) this.noteBindings(object.getBindings());
      if (this.known.has(object)) return;
      this.known.add(object);
      const scene = (object as unknown as { scene: object }).scene;
      let all = this.ofWorlds.get(scene);
      if (!all) this.ofWorlds.set(scene, all = new Set());
      for (const g of object.getBindings()) for (const { textureNode, uniforms } of g.bindings) {
        if (textureNode && isTexture(textureNode.value) && isPicture(textureNode.value)) all.add(textureNode);
        for (const { nodeUniform } of uniforms ?? []) if (nodeUniform?.node) { this.numbers.seen(nodeUniform.node.value); this.homes.watch(nodeUniform.node as Updated); }
      }
    } else if (draws <= FEW_DRAWS) this.noteBindings(object.getBindings());
  }

  private noteBindings(groups: Bindings): void {
    const { step } = this.noting!;
    for (const { bindings } of groups) for (const { uniforms, textureNode } of bindings) {
      if (textureNode) {
        this.reads(textureNode);
        this.note(textureNode);
        if (textureNode.isStorageTextureNode && isTexture(textureNode.value) && !step.writes.includes(textureNode.value)) step.writes.push(textureNode.value);
      }
      for (const { nodeUniform } of uniforms ?? []) if (nodeUniform?.node) { this.numbers.seen(nodeUniform.node.value, !step.camera); this.note(nodeUniform.node); }
    }
  }

  private note(node: ValueNode): void {
    const { step } = this.noting!, { value } = node;
    step.aware ||= this.numbers.owns(value) || !!this.numbers.madeOf(value);
    if (!step.readings || value === undefined || value === null || step.readings.some((r) => r.node === node)) return;
    // three.js or the page sets it for each draw (with a texture it is only how that lies)
    if ((!isTexture(value) && (node.getUpdateType?.() ?? 'none') !== 'none') || this.numbers.owns(value)) return;
    if (typeof value === 'object' && !isTexture(value) && !isCopyable(value)) return; // buffers
    step.readings.push({ node, held: value, value: isCopyable(value) ? value.clone() : value, made: this.numbers.madeOf(value) });
  }
}
