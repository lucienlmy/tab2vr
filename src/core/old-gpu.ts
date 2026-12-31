// three.js before r185 draws with WebGPU, but refuses to give that to a headset, and many pages stay with the version they were made with.
// Here such a renderer gets what is missing: its session, and a picture for each eye. The world is drawn for one eye after the other, with
// that eye's camera, as the page draws it for its own canvas: with the shaders it has already, its smooth edges and its colours. three.js
// and all of ours see one target, the headset's; the textures of the eyes behind it go to the headset at the end of a frame.
// The same for a newer one that draws with WebGL in place of WebGPU: it has a way of its own then, but not one that gives each eye its picture.
import { GlEyes, glOf } from './gl-card';
import { GpuEyes } from './gpu-eyes';
import { baseCtor, type PerspectiveCamera, type Scene, type WebGLRenderer, type WebGLRenderTarget } from './three';
import type { GpuRenderer } from './webgpu';

type Win = Window & typeof globalThis;
type Render = WebGLRenderer['render'];
type Target = WebGLRenderTarget;
type EyeCamera = PerspectiveCamera;
interface Loop { start(): void; stop(): void; getContext(): object; setContext(c: object): void }
interface OldXr {
  enabled: boolean; isPresenting: boolean; cameraAutoUpdate: boolean;
  getCamera(): EyeCamera & { cameras: EyeCamera[] };
  updateCamera(camera: PerspectiveCamera): void;
  setSession(session: XRSession | null): Promise<void>;
  getReferenceSpaceType?(): XRReferenceSpaceType;
  dispatchEvent(e: { type: string }): void;
  _session: XRSession | null; _referenceSpace: XRReferenceSpace | null; _xrFrame: XRFrame | null;
  _cameraL: EyeCamera; _cameraR: EyeCamera; _currentDepthNear: number | null; _currentDepthFar: number | null;
}
type OldRenderer = Omit<WebGLRenderer, 'xr'> & {
  xr: OldXr; coordinateSystem: PerspectiveCamera['coordinateSystem']; _animation: Loop; _setXRLayerSize?(w: number, h: number): void;
  backend: { device: GPUDevice; get(of: object): { texture?: GPUTexture } };
};
interface Lamp { castShadow?: boolean; shadow?: { autoUpdate: boolean; needsUpdate: boolean } | null }

const FIELDS = ['_session', '_referenceSpace', '_cameraL', '_cameraR'] as const;

/** Does it have the rest: the cameras of the eyes, and a target in place of the canvas? The first with WebGPU had neither. */
export function canLearn(renderer: GpuRenderer): boolean {
  const r = renderer as unknown as Partial<OldRenderer> & Partial<GpuRenderer>, xr = r.xr as Partial<OldXr> | undefined;
  return !!xr && FIELDS.every((k) => k in xr) && typeof xr.updateCamera === 'function' && typeof xr.getCamera === 'function'
    && typeof r.setOutputRenderTarget === 'function' && typeof r._animation?.setContext === 'function';
}

const known = new WeakMap<object, OldGpu>();
/** The headset's target as everybody knows it, and the two that three.js draws to. */
const behind = new WeakMap<object, readonly Target[]>();

/** Where the picture of eye `i` really lies, for what goes there past three.js. Null: in its layer of `screen`. */
export const eyeBehind = (screen: Target, i: number): Target | null => behind.get(screen)?.[i] ?? null;

/** three.js's own draw. In a session of ours, what goes to the headset is drawn once for each eye. */
export function eyeByEye(render: Render): Render {
  return function (this: WebGLRenderer, scene, camera) {
    const old = known.get(this);
    if (old) old.draw(render, scene as Scene, camera as PerspectiveCamera); else render.call(this, scene, camera);
  };
}

export class OldGpu {
  private readonly r: OldRenderer & GpuRenderer;
  private readonly undo: Array<() => void> = [];
  private eyes: (Pick<GpuEyes, 'width' | 'height' | 'layerName'> & { dispose(): void }) | null = null;
  private show: (i: number, view: XRView) => void = () => {};
  /** what everybody else knows as the headset's */
  private front: Target | null = null;
  private targets: Target[] = [];
  private busy = false;
  private readonly set: { target: WebGLRenderer['setRenderTarget']; output: GpuRenderer['setOutputRenderTarget'] };
  private readonly get: { target: () => Target | null; output: () => Target | null };

  /** `like`: a scene of the page; `render`: three.js's own. From here on `setSession` works, until the session ends. */
  constructor(private readonly win: Win, renderer: WebGLRenderer, private readonly like: Scene, private readonly camera: PerspectiveCamera, private readonly render: Render) {
    const r = this.r = renderer as unknown as OldRenderer & GpuRenderer, { xr } = r;
    this.set = { target: r.setRenderTarget, output: r.setOutputRenderTarget };
    this.get = { target: r.getRenderTarget as () => Target | null, output: r.getOutputRenderTarget };
    this.put(xr, 'setSession', (session: XRSession | null) => (session ? this.connect(session) : Promise.resolve()));
  }

  private put(on: object, key: string, value: unknown): void {
    const own = Object.getOwnPropertyDescriptor(on, key);
    Object.defineProperty(on, key, { value, configurable: true, writable: true });
    this.undo.push(() => {
      if ((on as Record<string, unknown>)[key] !== value) return; // somebody has built upon it
      if (own) Object.defineProperty(on, key, own); else delete (on as Record<string, unknown>)[key];
    });
  }

  /** The page's class of targets, from the one that three.js makes for the canvas. */
  private targetClass(): new (w: number, h: number, o: object) => Target {
    const { r } = this, SceneC = baseCtor(this.like, 3) as (new () => Scene) | null, scene = SceneC && new SceneC();
    let found: Target | null = null;
    if (scene) {
      scene.onBeforeRender = ((_r: unknown, _s: unknown, _c: unknown, target: Target | null) => { found = target; }) as never;
      const { autoClear, toneMapping, outputColorSpace } = r, { enabled } = r.xr, before = this.get.target.call(r), output = this.get.output.call(r);
      Object.assign(r, { autoClear: false, toneMapping: 0, outputColorSpace: 'srgb' }); // it has none if there is nothing to be done to the colours
      r.xr.enabled = false;
      this.set.output.call(r, null);
      this.set.target.call(r as never, null);
      try { this.render.call(r as never, scene, this.camera); } finally {
        Object.assign(r, { autoClear, toneMapping, outputColorSpace });
        r.xr.enabled = enabled;
        this.set.output.call(r, output);
        this.set.target.call(r as never, before);
      }
    }
    if (!found) throw new Error('no picture of three.js to copy the class from');
    return (found as Target).constructor as never;
  }

  private async connect(session: XRSession): Promise<void> {
    const { r, win } = this, { xr } = r, loop = r._animation, TargetC = this.targetClass();
    const size = r.getSize({ set(x: number, y: number) { return Object.assign(this, { x, y }); } } as never) as unknown as { x: number; y: number }, ratio = r.getPixelRatio(), context = loop.getContext();
    xr._session = session;
    const over = () => {
      session.removeEventListener('end', over);
      if (known.get(r) !== this) return;
      known.delete(r);
      loop.stop();
      loop.setContext(context);
      xr.isPresenting = false;
      Object.assign(xr, { _session: null, _xrFrame: null, _currentDepthNear: null, _currentDepthFar: null });
      this.set.output.call(r, null);
      this.set.target.call(r as never, null);
      for (const back of this.undo.splice(0).reverse()) back();
      for (const t of [...this.targets, this.front]) t?.dispose();
      this.eyes?.dispose();
      this.eyes = null;
      loop.start();
      r.setPixelRatio(ratio);
      r.setSize(size.x, size.y, false);
      xr.dispatchEvent({ type: 'sessionend' });
    };
    session.addEventListener('end', over);
    try { xr._referenceSpace = await session.requestReferenceSpace(xr.getReferenceSpaceType?.() ?? 'local'); } catch (e) { session.removeEventListener('end', over); xr._session = null; throw e; }

    const gl = glOf(r.backend);
    if (gl) {
      const eyes = this.eyes = new GlEyes(win, session, r.backend, gl, 1);
      this.show = (i, view) => { eyes.show(this.targets[i]!, view); };
    } else {
      const eyes = this.eyes = new GpuEyes(win, session, r.backend.device);
      this.show = (i, view) => { if (!i) eyes.begin(1); eyes.show(r.backend.get(this.targets[i]!.texture).texture ?? null, view, []); };
    }
    const { width, height, layerName } = this.eyes!;
    const make = () => { const t = new TargetC(width, height, { depthBuffer: true, samples: 0, generateMipmaps: false }); t.texture.name = 'headset'; return t; };
    this.front = make();
    this.targets = [make(), make()];
    behind.set(this.front, this.targets);
    this.put(xr, 'getBaseLayer', () => ({ textureWidth: width, textureHeight: height, constructor: { name: layerName } }));
    this.stand();
    loop.stop();
    r.setPixelRatio(1);
    if (r._setXRLayerSize) r._setXRLayerSize(width, height); else r.setSize(width, height, false);
    known.set(r, this);
    xr.isPresenting = true;
    r.setOutputRenderTarget(this.front);
    // three.js counts its frames in its own loop, which goes on with the headset's.
    const ask = session.requestAnimationFrame.bind(session);
    loop.setContext({ requestAnimationFrame: (f: XRFrameRequestCallback) => ask((t, frame) => { this.frame(frame, () => { f(t, frame); }); }), cancelAnimationFrame: (id: number) => { session.cancelAnimationFrame(id); } });
    loop.start();
    xr.dispatchEvent({ type: 'sessionstart' });
  }

  /** The two targets stand behind the one that all others know. */
  private stand(): void {
    const { r, set, get } = this, self = this;
    // They keep their depth buffer, whatever the front one is told: three.js here doesn't get over a change of that.
    const real = (t: Target | null, face: number): Target | null => (t && t === self.front ? self.targets[face] ?? self.targets[0]! : t);
    const shown = (t: Target | null): Target | null => (t && self.targets.includes(t) ? self.front : t);
    this.put(r, 'setRenderTarget', function (this: WebGLRenderer, t: Target | null, face = 0, level = 0) {
      if (t && t === self.front) set.target.call(this, real(t, face), 0, level); else set.target.call(this, t, face, level);
    });
    this.put(r, 'getRenderTarget', function (this: WebGLRenderer) { return shown(get.target.call(this)); });
    const { getActiveCubeFace, clear } = r;
    let clears = false; // three.js asks for the side there itself, and each of ours has only one
    this.put(r, 'getActiveCubeFace', function (this: WebGLRenderer) { const i = clears ? -1 : self.targets.indexOf(get.target.call(this)!); return i < 0 ? getActiveCubeFace.call(this) : i; });
    this.put(r, 'clear', function (this: WebGLRenderer, ...args: Parameters<typeof clear>) { clears = true; try { return clear.apply(this, args); } finally { clears = false; } });
    this.put(r, 'setOutputRenderTarget', function (this: GpuRenderer, t: Target | null) { set.output.call(this, real(t, 0)); });
    this.put(r, 'getOutputRenderTarget', function (this: GpuRenderer) { return shown(get.output.call(this)); });
  }

  private frame(frame: XRFrame, page: () => void): void {
    const { r, eyes } = this, { xr } = r, pose = xr._referenceSpace && frame.getViewerPose(xr._referenceSpace);
    xr._xrFrame = frame;
    if (pose && eyes) {
      const all = xr.getCamera(), cameras = [xr._cameraL, xr._cameraR];
      pose.views.slice(0, 2).forEach((view, i) => {
        const c = cameras[i]!;
        c.matrix.fromArray(view.transform.matrix);
        c.matrix.decompose(c.position, c.quaternion, c.scale);
        c.projectionMatrix.fromArray(view.projectionMatrix);
        c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
        (c.viewport as { set(...a: number[]): void } | undefined)?.set(0, 0, eyes.width, eyes.height);
        c.coordinateSystem = r.coordinateSystem;
      });
      all.coordinateSystem = r.coordinateSystem;
      all.matrix.copy(cameras[0]!.matrix);
      all.matrix.decompose(all.position, all.quaternion, all.scale);
      all.cameras.splice(0, all.cameras.length, ...cameras.slice(0, pose.views.length));
      r.setOutputRenderTarget(this.front);
    }
    page();
    if (!pose || !this.eyes) return; // the page's frame may end the session
    pose.views.slice(0, 2).forEach((view, i) => { this.show(i, view); });
  }

  /** Something is drawn: to the headset, or to a picture of the page. */
  draw(render: Render, scene: Scene, camera: PerspectiveCamera): void {
    const { r, set, get, targets } = this, { xr } = r, target = get.target.call(r), output = get.output.call(r);
    const toFront = target ? targets.includes(target) : !!output && targets.includes(output), eyes = xr.enabled && xr.isPresenting;
    if (this.busy || !toFront || !eyes) return render.call(r as never, scene, camera);
    if (xr.cameraAutoUpdate) {
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld(); // the camera may be in it
      if (!camera.parent && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      xr.updateCamera(camera);
    }
    const { cameras } = xr.getCamera();
    this.busy = true;
    xr.enabled = false; // or three.js takes the camera of both eyes
    let still = () => {};
    try {
      cameras.forEach((eye, i) => {
        const { matrixWorldAutoUpdate } = eye, to = targets[i]!;
        eye.matrixWorldAutoUpdate = false; // it is in its place
        set.output.call(r, to);
        set.target.call(r as never, target ? to : null);
        if (i === 1) still = holdShadows(scene);
        try { render.call(r as never, scene, eye); } finally { eye.matrixWorldAutoUpdate = matrixWorldAutoUpdate; }
      });
    } finally {
      still();
      xr.enabled = true;
      this.busy = false;
      set.output.call(r, output);
      set.target.call(r as never, target);
    }
  }
}

/** The lamps have drawn their shadows for the first eye. */
function holdShadows(scene: Scene): () => void {
  const held: Array<NonNullable<Lamp['shadow']>> = [];
  scene.traverseVisible((o) => {
    const { castShadow, shadow } = o as Lamp;
    if (castShadow && shadow?.autoUpdate) { shadow.autoUpdate = false; held.push(shadow); }
  });
  return () => { for (const s of held) s.autoUpdate = true; };
}
