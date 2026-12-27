// WebGPU pages whose whole pipeline runs once for each eye, and which draw what their water or wet street shows by themselves before that: the
// world from below, into a picture that lies on the street as it lies on the screen. There is one of it in a frame, from where the page's own
// camera stands. For both eyes it would be the same: a sticker on the glass, not something that is as far away as what it shows.
// So the page's draw runs for each eye, and what the page makes of that picture (blurred, with streaks) as well. The page has one buffer for
// each of them: those of the eye that is drawn are put there.
import { copyPicture, type PageTexture } from './eye-memory';
import { Mirrors, type Mirror, type Seen } from './mirror';
import type { Matrix4 } from 'three';
import type { Mesh, Object3D, PerspectiveCamera, WebGLRenderTarget } from './three';
import type { GpuRenderer } from './webgpu';

interface ValueNode { value?: unknown; getUpdateType?(): string }
interface Drawn { object?: Object3D; getBindings(): ReadonlyArray<{ bindings: ReadonlyArray<{ uniforms?: ReadonlyArray<{ nodeUniform?: { node?: ValueNode } }>; textureNode?: ValueNode }> }> }
interface Backend { draw(drawn: Drawn, info: unknown): void; get(of: object): { texture?: GPUTexture }; device?: GPUDevice }
interface Kept { from: GPUTexture; copies: Array<GPUTexture | undefined>; mirror: Mirror }
/** A thing that shows such a picture, and the page's own matrices in its shader: one of them may say where on it a point lies. */
interface Water { thing: Mesh; matrices: Array<{ value: Matrix4 }> }

/**
 * The page takes a point of its picture from the same place on the screen, left for right. That fits a lens as wide to the left as to the right;
 * those of a headset are not, and the picture has to be as wide to the left as the eye sees to the right.
 */
function turned({ matrixWorld, projectionMatrix }: PerspectiveCamera): Seen {
  const lens = projectionMatrix.clone();
  lens.elements[8] = -lens.elements[8]!;
  return { matrixWorld, projectionMatrix: lens };
}

export class WetStreet {
  private readonly mirrors = new Mirrors();
  private readonly kept = new Map<PageTexture, Kept>();
  private readonly waters = new Map<Mirror, Map<object, Water>>();
  /** Nobody can tell how their pictures get to the water: they stay as the page draws them. */
  private readonly unclear = new WeakSet<Mirror>();
  /** Whose pictures are in the page's buffers. */
  private eye = 0;
  /** What has been read of ours since then. */
  private read = null as Mirror | null;
  private looking = false;
  private readonly pictures = new WeakMap<object, ValueNode[]>();
  private readonly backend: Backend;
  private readonly stop: () => void;
  private back: Array<() => void> = [];

  constructor(gpu: GpuRenderer) {
    const backend = this.backend = gpu.backend as unknown as Backend, { draw } = backend, self = this;
    const mine = backend.draw = function (this: Backend, drawn, info) {
      if (self.looking) self.look(drawn);
      draw.call(this, drawn, info);
    };
    this.stop = () => { this.looking = false; if (backend.draw === mine) backend.draw = draw; };
  }

  /** The page draws something into a buffer of its own before its pipeline runs. `world`: it is the one the player is in. */
  beside(world: boolean, camera: PerspectiveCamera, page: PerspectiveCamera, target: WebGLRenderTarget, eyes: () => readonly PerspectiveCamera[], draw: () => void): void {
    const mirror = world && camera !== page && camera.isPerspectiveCamera ? this.mirrors.of(camera, page) : null;
    if (mirror) {
      const both = this.unclear.has(mirror) ? [] : eyes();
      if (both.length !== 2) return draw();
      both.forEach((eye, i) => { mirror.during(turned(eye), draw, !i); this.keep(target, i, mirror); });
      this.eye = 1;
      return;
    }
    if (camera.isPerspectiveCamera || !this.kept.size) return draw();
    this.read = null;
    this.looking = true;
    try { draw(); } finally { this.looking = false; }
    const from = this.read as Mirror | null, first = this.eye;
    if (!from) return;
    this.keep(target, first, from);
    this.put(1 - first);
    draw();
    this.keep(target, 1 - first, from);
  }

  /** From here on the pipeline draws for eye `i`. */
  begin(i: number): void {
    if (!this.kept.size) return;
    if (i === 0) this.settle();
    this.put(i);
    this.looking = i === 0;
    for (const [mirror, all] of this.waters) for (const { thing, matrices } of all.values()) for (const { uniform, first, second } of mirror.numbersOf(matrices, thing) ?? []) {
      const m = uniform.value as Matrix4, to = i ? second() : first(), was = m.clone();
      if (!to) continue;
      m.copy(to);
      this.back.push(() => { m.copy(was); });
    }
  }

  end(): void {
    this.looking = false;
    for (const f of this.back.splice(0)) f();
  }

  dispose(): void {
    this.end();
    this.stop();
    for (const t of [...this.kept.keys()]) this.free(t);
    this.waters.clear();
  }

  /** Has the page numbers for its water that are none of those we know? Then only its own picture fits them. */
  private settle(): void {
    for (const [mirror, all] of this.waters) for (const { thing, matrices } of all.values()) {
      if (mirror.numbersOf(matrices, thing)) continue;
      this.put(0);
      this.unclear.add(mirror);
      this.waters.delete(mirror);
      for (const [t, k] of this.kept) if (k.mirror === mirror) this.free(t);
      break;
    }
  }

  private look(drawn: Drawn): void {
    let nodes = this.pictures.get(drawn);
    if (!nodes) this.pictures.set(drawn, nodes = drawn.getBindings().flatMap((g) => g.bindings.flatMap(({ textureNode }) => textureNode ?? [])));
    for (const { value } of nodes) {
      const mirror = value ? this.kept.get(value)?.mirror : undefined;
      if (!mirror) continue;
      this.read = mirror;
      const thing = drawn.object as Mesh | undefined;
      let all = this.waters.get(mirror);
      if (!all) this.waters.set(mirror, all = new Map());
      if (!thing || all.has(thing)) continue;
      const own = drawn.getBindings().flatMap((g) => g.bindings.flatMap(({ uniforms }) => (uniforms ?? []).flatMap(({ nodeUniform }) => nodeUniform?.node ?? [])));
      // Where the thing itself stands looks like a number of the page as well: three.js fills it in from outside.
      all.set(thing, { thing, matrices: own.filter((n): n is { value: Matrix4 } => !!(n.value as { isMatrix4?: boolean } | undefined)?.isMatrix4 && n.value !== thing.matrixWorld && (n.getUpdateType?.() ?? 'none') === 'none') });
    }
  }

  private keep(target: WebGLRenderTarget, eye: number, mirror: Mirror): void {
    for (const t of (target.textures ?? [target.texture]) as PageTexture[]) {
      const from = this.textureOf(t);
      let kept = this.kept.get(t);
      if (kept && kept.from !== from) { this.free(t); kept = undefined; }
      if (!from) continue;
      if (!kept) this.kept.set(t, kept = { from, copies: [], mirror });
      kept.mirror = mirror;
      kept.copies[eye] = copyPicture(this.backend.device!, from, kept.copies[eye]);
    }
  }

  private put(eye: number): void {
    if (this.eye === eye) return;
    this.eye = eye;
    for (const [t, { from, copies }] of this.kept) if (copies[eye] && this.textureOf(t) === from) copyPicture(this.backend.device!, copies[eye]!, from);
  }

  private free(t: PageTexture): void {
    for (const c of this.kept.get(t)?.copies ?? []) c?.destroy();
    this.kept.delete(t);
  }

  private textureOf(t: PageTexture): GPUTexture | undefined {
    const { texture } = this.backend.get(t);
    return texture && texture.usage & 1 && texture.usage & 2 ? texture : undefined;
  }
}
