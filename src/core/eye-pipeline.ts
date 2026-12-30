// WebGPU pages that finish their picture themselves (outlines, glow, colours): the page's whole pipeline runs for each eye.
// The page's own camera stands in for the eye, so every shader stays as the page made it. For three.js's pair of eyes
// the shaders are built anew, and some of the page's do not survive that.
import { EarlyQuads, type Early } from './early-quads';
import { EyeHistory } from './eye-history';
import { OwnPlace, type Drawing } from './own-place';
import { BlurWidth, type Drawing as Blurred } from './blur-width';
import { GpuCanvas, partOf, type Backend } from './gpu-canvas';
import { GpuLens, growOf, reachOf, straightAhead } from './gpu-lens';
import { HeldPicture, type CanvasPicture } from './held-picture';
import { WetStreet } from './wet-street';
import { LightMaps } from './light-maps';
import { quadsAtOnce, type Builder } from './quads-at-once';
import { Resting } from './resting';
import { SecondEye } from './second-eye';
import type { Color, Matrix4, Vector2 } from 'three';
import type { CameraCopies } from './camera-copies';
import { baseCtor, type Material, type Mesh, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer, type WebGLRenderTarget } from './three';
import type { GpuRenderer } from './webgpu';

/** What three.js tells a node before a draw. Nodes that work once a frame look at the frame's number. */
interface NodeFrame { frameId: number }
/** Base class of three.js's nodes. three.js asks every node that has work before a draw when to do it, and names the frame. */
interface NodeClass { updateReference(frame?: NodeFrame): unknown }
interface SizedRenderer {
  getDrawingBufferSize(size: Vector2): Vector2;
  getSize(size: Vector2): Vector2;
  getPixelRatio(): number;
}
export interface Rgb { r: number; g: number; b: number }
export interface Eye { matrixWorld: Matrix4; projectionMatrix: Matrix4 }

/** The colour behind the page's canvas, which is seen where the picture is transparent. Null: nothing solid. */
export function solidColor(css: string): Rgb | null {
  const m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?\s*\)$/.exec(css);
  return m && (m[4] === undefined || Number(m[4]) === 1) ? { r: Number(m[1]) / 255, g: Number(m[2]) / 255, b: Number(m[3]) / 255 } : null;
}

/**
 * The matrices of the camera stay as they are until the returned function is called, whoever wants to make them anew. three.js itself
 * does that in the middle of a draw, if the camera is not yet marked as one for WebGPU: a page that copies one camera to another
 * takes that mark away in every frame, and the first eye would get the lens of the page's window.
 * That function tells whether the lens was to be made anew. `home`: what the camera carries is there, not at the eye.
 */
export function holdMatrices(camera: PerspectiveCamera, home: ArrayLike<number> | null = null): () => boolean {
  const names = ['updateMatrixWorld', 'updateProjectionMatrix'] as const;
  const own = names.map((n) => Object.getOwnPropertyDescriptor(camera, n)), lens = camera.projectionMatrix.clone();
  let asked = false;
  camera.updateMatrixWorld = () => {
    const eye = home && camera.matrixWorld.clone();
    if (home) camera.matrixWorld.fromArray(home);
    for (const c of camera.children) c.updateMatrixWorld(true);
    if (eye) camera.matrixWorld.copy(eye);
  };
  camera.updateProjectionMatrix = () => { asked = true; camera.projectionMatrix.copy(lens); camera.projectionMatrixInverse.copy(lens).invert(); };
  return () => {
    names.forEach((n, i) => { if (own[i]) Object.defineProperty(camera, n, own[i]!); else delete (camera as Partial<PerspectiveCamera>)[n]; });
    return asked;
  };
}

/** The camera looks through an eye until the returned function is called. Scenes may update its matrices meanwhile: they stay. */
export function lookThrough(camera: PerspectiveCamera, eye: Eye): () => void {
  const matrices = ['matrixWorld', 'matrixWorldInverse', 'projectionMatrix', 'projectionMatrixInverse'] as const;
  const saved = matrices.map((k) => camera[k].clone());
  camera.matrixWorld.copy(eye.matrixWorld);
  camera.matrixWorldInverse.copy(eye.matrixWorld).invert();
  camera.projectionMatrix.copy(eye.projectionMatrix);
  camera.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
  const letGo = holdMatrices(camera);
  return () => {
    const asked = letGo();
    matrices.forEach((k, i) => camera[k].copy(saved[i]!));
    if (asked) camera.updateProjectionMatrix();
  };
}

/**
 * Where everything in the world stands was worked out for the first eye. For the second one only what hangs on the camera is worked out
 * again, until the returned function is called. The camera already looks through that eye.
 */
export function standStill(world: Scene | null, camera: PerspectiveCamera): (() => void) | null {
  if (!world?.matrixWorldAutoUpdate) return null;
  if (camera.children.length) camera.updateMatrixWorld();
  world.matrixWorldAutoUpdate = false;
  return () => { world.matrixWorldAutoUpdate = true; };
}

/** Everything that asks the renderer how big the picture is gets the size of one eye. */
export function withSize(r: SizedRenderer, width: number, height: number, draw: () => void, hear?: (size: Vector2) => void): void {
  const names = ['getDrawingBufferSize', 'getSize', 'getPixelRatio'] as const;
  const own = names.map((n) => Object.getOwnPropertyDescriptor(r, n));
  r.getDrawingBufferSize = r.getSize = (size) => { hear?.(size); return size.set(width, height); };
  r.getPixelRatio = () => 1;
  try { draw(); } finally {
    names.forEach((n, i) => { if (own[i]) Object.defineProperty(r, n, own[i]!); else delete (r as Partial<SizedRenderer>)[n]; });
  }
}

/**
 * three.js makes the canvas's own depth (and MSAA) buffer anew after every resize, and asks the backend for its size.
 * Inside withSize that would be the size of an eye, which doesn't fit the canvas: WebGPU refuses the whole draw.
 */
export function withCanvasBuffers(gpu: GpuRenderer, canvas: () => { width: number; height: number }, draw: () => void): void {
  const { backend } = gpu;
  const own = Object.getOwnPropertyDescriptor(backend, 'getDrawingBufferSize');
  backend.getDrawingBufferSize = () => { const { width, height } = canvas(); return { width, height, x: width, y: height }; };
  try { draw(); } finally {
    if (own) Object.defineProperty(backend, 'getDrawingBufferSize', own);
    else delete backend.getDrawingBufferSize;
  }
}

type QuadCamera = Parameters<WebGLRenderer['render']>[1];
const MAX_REPEATS = 5;

export class EyePipeline {
  private frame: NodeFrame | null = null;
  private readonly watched = new WeakSet<object>();
  private last: { quad: Object3D; camera: QuadCamera; early: readonly Early[] } | null = null;
  /** An eye is being drawn. */
  private drawing = false;
  /** frames in a row that the page has not drawn */
  private skipped = 0;
  private readonly resting = new Resting();
  private readonly restore: Array<() => void> = [];
  private readonly homes = new OwnPlace();
  private readonly lights = new LightMaps();
  private readonly history: EyeHistory;
  readonly blurs: BlurWidth;
  private readonly blursBack: () => void;
  private readonly second: SecondEye;
  /** What the page draws before its pipeline. */
  readonly early: EarlyQuads;
  private readonly wet: WetStreet;
  /** three.js wipes the picture before anything that is not in a scene. */
  private readonly stage: Scene;
  private readonly canvas: GpuCanvas;
  /** Does the page bend its picture? */
  private readonly lensOf: GpuLens;
  /** The page's last step as it was then. */
  private lensFor: { output: unknown; version: number } | null = null;
  /** How many times as large as the eye's its picture is then. */
  private grow: readonly [number, number] = [1, 1];
  private held: HeldPicture;
  /** What the last picture was drawn with as `held` was taken. */
  private heldBy: { output: unknown; version: number } | null = null;

  constructor(private readonly renderer: WebGLRenderer, private readonly gpu: GpuRenderer, private readonly render: WebGLRenderer['render'], private readonly world: () => Scene | null, private readonly copies: CameraCopies, private readonly scale: () => number,
    /** The page's own lens, see `HeadCamera.ownLens`. */
    private readonly lens: (camera: PerspectiveCamera) => number,
    bent: (strength: number) => void = () => {}) {
    // Scene → Object3D → EventDispatcher → Object
    this.stage = new (baseCtor(world()!, 3) as new () => Scene)();
    this.homes.listen(gpu.backend as unknown as Drawing);
    this.restore.push(quadsAtOnce(gpu.backend as unknown as Builder, () => this.drawing));
    this.history = new EyeHistory(gpu);
    this.canvas = new GpuCanvas(renderer, gpu);
    this.lensOf = new GpuLens(gpu.backend as unknown as Backend, (bend) => { bent(bend ? reachOf(bend) : 0); });
    this.held = new HeldPicture(gpu.backend as unknown as Backend);
    this.blurs = new BlurWidth(renderer.domElement.height);
    this.blursBack = this.blurs.listen(gpu.backend as unknown as Blurred);
    this.second = new SecondEye(gpu, (drawn) => this.history.memories(drawn), (picture) => { this.history.bring(picture); });
    this.early = new EarlyQuads(renderer, (m) => copies.ofView(m));
    this.history.outside = (object) => { this.early.drawn(object); };
    this.wet = new WetStreet(gpu);
  }

  /** Can this full-screen quad be drawn for each eye? */
  takes(quad: Object3D): boolean {
    const output = ((quad as Mesh).material as unknown as { fragmentNode?: object | null } | undefined)?.fragmentNode;
    if (!output) return false;
    if (!this.watched.has(output)) {
      this.watched.add(output);
      this.showBehind(quad as Mesh);
      if (!this.frame) this.watchFrame(output);
    }
    return true;
  }

  draw(quad: Object3D, quadCamera: QuadCamera, camera: PerspectiveCamera, eyes: readonly Eye[], target: WebGLRenderTarget): void {
    this.last = { quad, camera: quadCamera, early: this.early.take() };
    if (this.skipped >= MAX_REPEATS || this.heldBy) this.resting.forget();
    if (this.held.ready) this.release();
    this.skipped = 0;
    this.drawQuad(quad, quadCamera, camera, eyes, target);
    const made = this.madeOf(quad);
    if (made.output !== this.lensFor?.output || made.version !== this.lensFor?.version) { this.lensFor = made; this.lensOf.news.changed(); }
    if (this.lensOf.news.due()) this.lookAtLens(quad, quadCamera, camera, eyes, target);
  }

  /** The page may have been set otherwise in its menu. */
  lensAgain(): void { this.lensOf.news.again(); }

  /** After the picture of a frame: the page's pipeline runs again for white spots in the place of its world, and nobody sees that. */
  private lookAtLens(quad: Object3D, quadCamera: QuadCamera, camera: PerspectiveCamera, eyes: readonly Eye[], target: WebGLRenderTarget): void {
    const r = this.renderer, { autoClear } = r, [width, height] = this.size(target), last = eyes.length - 1;
    this.toEyes(eyes.slice(last), target, (eye) => {
      const back = lookThrough(camera, eye);
      try {
        this.lensOf.look(() => {
          if (this.frame) this.frame.frameId++;
          return this.canvas.picture(target, last, width, height, () => {
            this.clear(null);
            r.autoClear = false;
            this.stage.children = [quad];
            this.render.call(r, this.stage, quadCamera);
          });
        });
      } finally { r.autoClear = autoClear; back(); }
    });
  }

  /** The page stops its loop: what it does to its world and its pipeline from here on may be only half done for a long time. */
  hold(camera: PerspectiveCamera, eyes: readonly Eye[], target: WebGLRenderTarget): void {
    const { last } = this, world = this.world();
    if (!last || !world || this.heldBy || this.skipped > MAX_REPEATS) return;
    this.held.take(eyes, target, (all, into) => {
      this.toEyes(all, into, () => this.clear(null)); // so that three.js creates the buffer: `GpuCanvas` only copies into one that is there
      this.drawQuad(last.quad, last.camera, camera, all, into);
    });
    this.heldBy = this.madeOf(last.quad);
    this.resting.note(world);
  }

  /** VR begins while the page's loop stands still: this is what its canvas shows. */
  begin(still: CanvasPicture | HeldPicture): void {
    if (still instanceof HeldPicture) { this.held.dispose(); this.held = still; } else this.held.begin(still);
  }

  /** VR ends while the page's loop stands still: its canvas may show nothing by now, so the picture is kept for the next time. */
  leave(): HeldPicture | null {
    const { held } = this;
    if (!held.ready) return null;
    this.held = new HeldPicture(this.gpu.backend as unknown as Backend);
    this.heldBy = null;
    return held;
  }

  private release(): void { this.held.drop(); this.heldBy = null; }

  private madeOf(quad: Object3D): { output: unknown; version: number } {
    const m = (quad as Mesh).material as Material & { fragmentNode?: unknown };
    return { output: m.fragmentNode, version: m.version };
  }

  private drawQuad(quad: Object3D, quadCamera: QuadCamera, camera: PerspectiveCamera, real: readonly Eye[], target: WebGLRenderTarget): void {
    const { bend } = this.lensOf.news, k = bend ? reachOf(bend) : 1, eyes = bend ? real.map((e) => straightAhead(e, k)) : real;
    this.grow = bend ? growOf(real, k, target.width * this.scale(), target.height * this.scale()) : [1, 1];
    const r = this.renderer, { autoClear } = r;
    const background = this.background();
    const home = camera.matrixWorld.elements.slice(), early = this.last?.early ?? [];
    const [width, height] = this.size(target), other = width !== target.width || height !== target.height;
    if (eyes[0]) this.blurs.look(height, eyes[0].projectionMatrix, this.lens(camera));
    this.toEyes(eyes, target, (eye, i) => {
      if (this.frame) this.frame.frameId++; // what the page draws once a frame is drawn for every eye
      this.history.begin(i, this.frame?.frameId ?? 0);
      const shadows = this.lights.keep(this.world(), i, (t) => this.history.drewFor(0, t));
      this.history.share(shadows.maps);
      const back = lookThrough(camera, eye), copiesBack = this.copies.toEye(camera, this.world(), i);
      const still = i ? standStill(this.world(), camera) : null;
      this.second.begin(i, eyes, camera);
      this.wet.begin(i);
      const paint = () => {
        this.clear(background, background ? 1 : 0); // what else the page has behind its canvas comes under the picture later
        r.autoClear = false;
        this.stage.children = [quad]; // not add(): the quad stays the page's
        this.canvas.watch(quad, () => { this.homes.during(camera, home, () => { this.render.call(r, this.stage, quadCamera); }); });
      };
      try {
        for (const step of early) this.homes.during(camera, home, () => { this.early.draw(step); });
        if (bend) this.canvas.draw(target, i, width, height, paint, partOf(real[i]!.projectionMatrix), null, { bend, k });
        else if (other && this.canvas.wanted(quad)) this.canvas.draw(target, i, width, height, paint); else paint();
      } finally { r.autoClear = autoClear; still?.(); shadows.back(); copiesBack(); back(); this.history.end(); this.second.end(); this.wet.end(); }
    });
  }

  /** The page draws something while its pipeline runs for an eye. */
  inside(scene: Object3D, camera: QuadCamera, page: QuadCamera | null, draw: () => void): void {
    if (this.lensOf.looking) {
      if (scene !== this.world()) draw(); else if (camera === page) this.lensOf.paint(this.renderer.getRenderTarget() as WebGLRenderTarget | null);
      return;
    }
    if (scene !== this.world()) this.second.apart(draw);
    else if (camera === page) this.second.world(scene as Scene, camera as PerspectiveCamera, draw);
    else this.second.apart(draw, scene as Scene, camera as PerspectiveCamera);
  }

  /** Before its pipeline runs, the page draws something into a buffer of its own: what a wet street shows is another picture for each eye. */
  beside(scene: Object3D, camera: QuadCamera, page: PerspectiveCamera, target: WebGLRenderTarget, eyes: () => readonly PerspectiveCamera[], draw: () => void): void {
    if (this.drawing) return draw(); // it has waited for this eye, whose pictures are in place
    this.wet.beside(scene === this.world(), camera as PerspectiveCamera, page, target, eyes, draw);
  }

  /** The page's own buffers may be smaller than the headset's, which always has its full size; the last step stretches the picture. */
  private size(target: WebGLRenderTarget): [width: number, height: number] {
    const k = this.scale(), [x, y] = this.grow;
    return [Math.round(target.width * k * x), Math.round(target.height * k * y)];
  }

  /** Draws into each eye's layer of the headset's buffer, with the headset itself out of three.js's sight. */
  private toEyes(eyes: readonly Eye[], target: WebGLRenderTarget, draw: (eye: Eye, i: number) => void): void {
    const r = this.renderer, { gpu } = this, hear = (size: Vector2): void => this.copies.hear(size);
    const { enabled } = r.xr, { depthBuffer } = target;
    const previous = r.getRenderTarget(), output = gpu.getOutputRenderTarget();
    r.xr.enabled = false;
    gpu.setOutputRenderTarget(null); // or the page's scene passes would take the headset's cameras
    // No samples until the end of the frame, three.js sets them for each: every change makes it create its buffers anew.
    Object.assign(target, { samples: 0, depthBuffer: false });
    this.drawing = true;
    try {
      withSize(r as unknown as SizedRenderer, ...this.size(target), () => eyes.forEach((eye, i) => {
        r.setRenderTarget(target, i);
        draw(eye, i);
      }), hear);
    } finally {
      this.drawing = false;
      target.depthBuffer = depthBuffer;
      gpu.setOutputRenderTarget(output);
      r.setRenderTarget(previous);
      r.xr.enabled = enabled;
    }
  }

  /**
   * The page draws between the headset's frames: it is preparing (three.js may only list what to compile, and draw nothing).
   * That must run as it does outside VR, at the size of an eye. Skipped, the shaders would all be compiled at once
   * in the first frame that needs them, with the headset waiting.
   */
  prepare(target: WebGLRenderTarget, toScreen: boolean, draw: () => void): void {
    const r = this.renderer, { gpu } = this, hear = (size: Vector2): void => this.copies.hear(size);
    const { enabled } = r.xr, previous = r.getRenderTarget(), output = gpu.getOutputRenderTarget();
    r.xr.enabled = false;
    gpu.setOutputRenderTarget(null);
    if (toScreen) r.setRenderTarget(null);
    try {
      withCanvasBuffers(gpu, () => r.domElement, () => withSize(r as unknown as SizedRenderer, ...this.size(target), draw, hear));
    } finally {
      gpu.setOutputRenderTarget(output);
      r.setRenderTarget(previous);
      r.xr.enabled = enabled;
    }
  }

  /**
   * The page has skipped a frame.
   * It may have drawn none so far, because it was still loading when the player entered VR: darkness too, and in front of it what the page says about that.
   * A page that skips many rests, or it is loading: its scene may already hold the next level, whose shaders are not ready.
   * Drawing that would compile them all at once, so there is only darkness (and the menu screen) until the page draws again.
   */
  repeat(camera: PerspectiveCamera, eyes: readonly Eye[], target: WebGLRenderTarget): boolean {
    this.early.take();
    const dark = () => { this.toEyes(eyes, target, () => this.clear(null)); };
    if (!this.last) { if (!this.held.draw(target, eyes, dark)) dark(); return true; }
    const { quad, camera: quadCamera } = this.last, world = this.world();
    if (this.heldBy) {
      const { output, version } = this.madeOf(quad);
      // Nothing has changed: a pause. Drawn anew, its world has its depth also for a head that moves.
      if (output === this.heldBy.output && version === this.heldBy.version && world && this.resting.same(world)) this.drawQuad(quad, quadCamera, camera, eyes, target);
      else if (!this.held.draw(target, eyes, dark)) dark();
      return true;
    }
    // All there is by then has been drawn: by the page, or by the repeats before this one.
    if (++this.skipped === MAX_REPEATS && world) this.resting.note(world);
    if (this.skipped > MAX_REPEATS && !(world && this.resting.same(world))) dark();
    else this.drawQuad(quad, quadCamera, camera, eyes, target);
    return true;
  }

  dispose(): void {
    for (const f of this.restore.splice(0)) f();
    this.wet.dispose();
    this.second.dispose(); // first: it lies over what the history has put there
    this.blursBack();
    this.history.dispose();
    this.homes.dispose();
    this.canvas.dispose();
    this.lensOf.dispose();
    this.release();
    this.last = this.frame = null;
    this.resting.forget();
  }

  /** Gets hold of three.js's frame as soon as any node is asked, and lets go of the class at once. Up to r185 three.js names its frame in no earlier question than this one. */
  private watchFrame(node: object): void {
    let base: NodeClass | null = null;
    for (let p = node as object | null; p; p = Object.getPrototypeOf(p) as object | null) if (Object.hasOwn(p, 'updateReference')) base = p as NodeClass; // the class of all nodes: some have an answer of their own
    if (!base) return;
    const of = base, original = of.updateReference, self = this;
    const mine = of.updateReference = function (this: NodeClass, frame) {
      if (typeof frame?.frameId === 'number') { self.frame = frame; release(); }
      return original.call(this, frame);
    };
    const release = () => { if (of.updateReference === mine) of.updateReference = original; };
    this.restore.push(release);
  }

  private background(): Rgb | null {
    const { domElement } = this.renderer;
    const view = domElement.ownerDocument.defaultView;
    return view && solidColor(view.getComputedStyle(domElement).backgroundColor);
  }

  /** The buffer holds finished colours, so the numbers go there as they are, past three.js's conversion of CSS colours. */
  private clear(color: Rgb | null, seen = 1): void {
    const r = this.renderer;
    const alpha = r.getClearAlpha();
    const before = { isColor: true, r: 0, g: 0, b: 0, copy(c: Rgb) { this.r = c.r; this.g = c.g; this.b = c.b; return this; } };
    r.getClearColor(before as unknown as Color);
    r.setClearColor({ isColor: true, r: 0, g: 0, b: 0, ...color } as unknown as Color, seen);
    try { r.clear(); } finally { r.setClearColor(before as unknown as Color, alpha); }
  }

  /** The headset ignores transparency: the picture is blended with the page's background here, as the browser does it. */
  private showBehind(quad: Mesh): void {
    const m = quad.material as Material;
    const { transparent, premultipliedAlpha, blending, blendSrc, blendDst, blendEquation } = m;
    // The browser takes the colours as already multiplied by alpha: custom blending, one + (1 - alpha).
    Object.assign(m, { transparent: true, premultipliedAlpha: false, blending: 5, blendEquation: 100, blendSrc: 201, blendDst: 205, needsUpdate: true });
    this.restore.push(() => { Object.assign(m, { transparent, premultipliedAlpha, blending, blendSrc, blendDst, blendEquation, needsUpdate: true }); });
  }
}
