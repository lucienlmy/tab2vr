// WebGPU pages whose last step takes the pixels one by one (it sharpens, or adds grain) believe that the canvas is as large as their picture.
// In the headset the picture may be smaller or larger than the eye: such a step would then fill a corner of the eye, or show a part of the picture.
// So would one that divides the number of a pixel by the size of the picture. It gets a canvas of the size the page has been told, and that is put into the eye as a whole. The same for WebGL: own-size.ts.
import { type GlPicture, glOf, pictureOf, putGl } from './gl-card';
import type { GpuRenderer } from './webgpu';
import type { Material, Mesh, Object3D, WebGLRenderer, WebGLRenderTarget } from './three';
import { baseCtor } from './three';
import type { Bend } from './lens-grid';
import { eyeBehind } from './old-gpu';

interface Drawn { object?: Object3D; getNodeBuilderState?(): { fragmentShader?: string | null } }
export interface Backend { device: GPUDevice; get(of: object): { texture?: GPUTexture }; draw(object: Drawn, ...rest: unknown[]): void }

const CODE = `
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var soft: sampler;
struct Point { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex fn whole(@builtin(vertex_index) i: u32) -> Point {
  let p = vec2f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0);
  return Point(vec4f(p, 0.0, 1.0), vec2f(p.x + 1.0, 1.0 - p.y) / 2.0);
}
struct Shown { part: vec4f, bend: vec4f }
@group(0) @binding(2) var<uniform> shown: Shown;
struct Corners { at: array<vec4f, 4> }
@group(0) @binding(3) var<uniform> corners: Corners;
@vertex fn hung(@builtin(vertex_index) i: u32) -> Point { return Point(corners.at[i], vec2f(f32(i >> 1u), f32(i & 1u))); }
@fragment fn show(p: Point) -> @location(0) vec4f {
  var uv = shown.part.xy + p.uv * shown.part.zw;
  let b = shown.bend;
  if (b.w > 0.0) {
    let want = (uv * 2.0 - 1.0) * b.w;
    let c = dot(b.yz, want * want);
    var t = 1.0 / b.x;
    for (var i = 0; i < 6; i++) { t -= (t * (b.x + c * t * t) - 1.0) / max(b.x + 3.0 * c * t * t, 0.1); }
    uv = want * t * 0.5 + 0.5;
  }
  return textureSampleLevel(picture, soft, uv, 0.0);
}`;

/** Left, top, width and height of the part of a picture that is shown, each from 0 to 1. */
export type Part = readonly [number, number, number, number];
const WHOLE: Part = [0, 0, 1, 1];
/** The page has bent its picture like this, and has drawn its world with a lens `k` times as strong: it is made straight again. */
export interface Bent { bend: Bend; k: number }
const numbersOf = (part: Part, bent: Bent | null): number[] => [...part, ...(bent ? [bent.bend.a, bent.bend.x, bent.bend.y, bent.k] : [0, 0, 0, 0])];

/** Which part of the picture of `evenLens` the uneven lens `eye` shows. */
export function partOf(eye: { elements: ArrayLike<number> }): Part {
  const x = eye.elements[8]!, y = eye.elements[9]!, w = 1 / (1 + Math.abs(x)), h = 1 / (1 + Math.abs(y));
  return [(1 + (x - 1) * w) / 2, (1 - (y + 1) * h) / 2, w, h];
}

const NAME = '[A-Za-z_]\\w*';
/** Divided by, or as a part of something. */
const over = (place: string): RegExp => new RegExp(`\\b${place}(?:\\.xy)?\\s*(?:\\+[^()+*/;]*\\)\\s*)?/\\s*(${NAME}(?:\\.${NAME})*)`, 'g');

/** The parts of `text` between commas, as far as the bracket that closes it. */
function partsOf(text: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const c of text) {
    if (c === ')' && !depth) break;
    depth += /[(<[]/.test(c) ? 1 : /[)>\]]/.test(c) ? -1 : 0;
    if (c === ',' && !depth) parts.push(''); else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim());
}

/** Does it work out where in the picture it is from a size that the page keeps? three.js's own size, among its numbers of the pass, is always that of what it draws into. */
function dividesByOwn(wgsl: string, place: string): boolean {
  for (const [, by] of wgsl.matchAll(over(place))) if (!by!.startsWith('render.')) return true;
  // In a function that the page has written itself: which of its parameters is the place?
  for (const { 1: name, index, 0: start } of wgsl.matchAll(new RegExp(`\\bfn\\s+(${NAME})\\s*\\(`, 'g'))) {
    const params = partsOf(wgsl.slice(index + start.length)).map((p) => p.split(':')[0]!.trim()), body = wgsl.slice(index + start.length).split(/\n?\bfn\s/, 1)[0]!;
    for (const call of wgsl.matchAll(new RegExp(`(fn\\s+)?\\b${name}\\s*\\(`, 'g'))) {
      if (call[1]) continue;
      const given = partsOf(wgsl.slice(call.index + call[0].length)), k = given.findIndex((g) => new RegExp(`^${place}(?:\\.xy)?$`).test(g));
      if (k < 0 || !params[k]) continue;
      for (const [, by] of body.matchAll(over(params[k]!))) {
        const size = given[params.indexOf(by!)];
        if (size && !size.startsWith('render.')) return true;
      }
    }
  }
  return false;
}

/** Does this shader read pixels by their number, at the place it draws, or find its place by a size of the page's own? */
export function readsPixels(wgsl: string): boolean {
  const place = new RegExp(`@builtin\\(\\s*position\\s*\\)\\s*(${NAME})`).exec(wgsl)?.[1];
  return !!place && (/\btextureLoad\s*\(/.test(wgsl) || dividesByOwn(wgsl, place));
}

export class GpuCanvas {
  private readonly backend: Backend;
  private readonly known = new WeakMap<object, { version: number; reads: boolean }>();
  private canvas: WebGLRenderTarget | null = null;
  private pipeline: { format: GPUTextureFormat; show: GPURenderPipeline } | null = null;
  private sampler: GPUSampler | null = null;
  private hang: { show: GPURenderPipeline; buffers: GPUBuffer[] } | null = null;
  private source: { texture: GPUTexture; groups: Map<string, GPUBindGroup> } | null = null;
  private readonly parts = new Map<string, GPUBuffer>();

  constructor(private readonly renderer: WebGLRenderer, gpu: GpuRenderer) { this.backend = gpu.backend as unknown as Backend; }

  /** As long as its shader has not been seen: yes. What has none of its own, a scene, draws no picture pixel by pixel. */
  wanted(quad: Object3D): boolean {
    const m = (quad as Mesh).material as Material | undefined;
    if (!m) return false;
    const seen = this.known.get(m);
    return seen?.version === m.version ? seen.reads : true;
  }

  /** `paint` draws the quad. What its shader does is looked at once. */
  watch(quad: Object3D, paint: () => void): void {
    const m = (quad as Mesh).material as Material | undefined, { backend, known } = this;
    if (!m || known.get(m)?.version === m.version) return paint();
    const own = Object.getOwnPropertyDescriptor(backend, 'draw'), { draw } = backend;
    backend.draw = function (this: Backend, object, ...rest) {
      if (object.object === quad) {
        const wgsl = object.getNodeBuilderState?.().fragmentShader;
        // GLSL says less about where a size comes from: whatever asks for the number of a pixel gets the canvas it believes in.
        if (wgsl) known.set(m, { version: m.version, reads: glOf(backend) ? /\bgl_FragCoord\b/.test(wgsl) : readsPixels(wgsl) });
      }
      draw.call(this, object, ...rest);
    };
    try { paint(); } finally { if (own) Object.defineProperty(backend, 'draw', own); else delete (backend as Partial<Backend>).draw; }
  }

  /** What `paint` draws, and nothing on the screen. */
  picture(screen: WebGLRenderTarget, i: number, width: number, height: number, paint: (canvas: WebGLRenderTarget) => void): GPUTexture | null {
    const { renderer: r, backend } = this, canvas = this.fit(screen, width, height);
    r.setRenderTarget(canvas);
    try { paint(canvas); } finally { r.setRenderTarget(screen, i); }
    return backend.get(canvas.texture).texture ?? null;
  }

  /** `paint` draws the whole picture, `width` x `height`; it, or a part of it, then fills layer `i` of `screen`. With `corners` it hangs there, and all around it is dark. */
  draw(screen: WebGLRenderTarget, i: number, width: number, height: number, paint: (canvas: WebGLRenderTarget) => void, part: Part = WHOLE, corners: readonly number[] | null = null, bent: Bent | null = null): void {
    const { renderer: r, backend } = this, from = this.picture(screen, i, width, height, paint), alone = eyeBehind(screen, i), canvasOf = (t: WebGLRenderTarget) => pictureOf(backend, t.texture) as unknown as GlPicture | undefined;
    if (glOf(backend)) {
      if (!alone) return;
      r.clear();
      const [source, eye] = [canvasOf(this.canvas!), canvasOf(alone)] as Array<GlPicture | undefined>;
      if (source && eye) putGl(source, eye, numbersOf(part, bent), corners);
      return;
    }
    if (alone) r.clear(); // three.js makes its texture only when it draws there itself, and here only the card does
    const to = backend.get((alone ?? screen).texture).texture;
    if (!from || !to) return;
    const { device } = backend, encoder = device.createCommandEncoder();
    const view = to.createView({ dimension: '2d', baseArrayLayer: alone ? 0 : i, arrayLayerCount: 1, baseMipLevel: 0, mipLevelCount: 1 });
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    if (corners) {
      const hang = this.hang ??= this.hanging(device, to.format), buffer = hang.buffers[i] ??= device.createBuffer({ size: 64, usage: 0x40 | 0x8 });
      device.queue.writeBuffer(buffer, 0, new Float32Array(corners));
      pass.setPipeline(hang.show);
      pass.setBindGroup(0, device.createBindGroup({ layout: hang.show.getBindGroupLayout(0), entries: [{ binding: 0, resource: from.createView() }, { binding: 1, resource: this.sampler! }, { binding: 2, resource: { buffer: this.whole(device) } }, { binding: 3, resource: { buffer } }] }));
      pass.draw(4);
      pass.end();
      device.queue.submit([encoder.finish()]);
      return;
    }
    const show = this.prepare(device, to.format);
    pass.setPipeline(show);
    pass.setBindGroup(0, this.groupOf(device, show, from, numbersOf(part, bent)));
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  private hanging(device: GPUDevice, format: GPUTextureFormat): NonNullable<GpuCanvas['hang']> {
    const module = device.createShaderModule({ code: CODE });
    this.sampler ??= device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    return { buffers: [], show: device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'hung' }, fragment: { module, entryPoint: 'show', targets: [{ format }] }, primitive: { topology: 'triangle-strip' } }) };
  }

  private whole(device: GPUDevice): GPUBuffer {
    const all = numbersOf(WHOLE, null), key = all.join();
    let buffer = this.parts.get(key);
    if (!buffer) {
      this.parts.set(key, buffer = device.createBuffer({ size: 32, usage: 0x40 | 0x8 }));
      device.queue.writeBuffer(buffer, 0, new Float32Array(all));
    }
    return buffer;
  }

  dispose(): void {
    for (const b of this.hang?.buffers ?? []) b.destroy();
    this.hang = null;
    this.canvas?.dispose();
    for (const b of this.parts.values()) b.destroy();
    this.parts.clear();
    this.canvas = this.pipeline = this.source = null;
  }

  /**
   * Of the headset's own format, which three.js's names do not tell apart: to it both are one kind of target, and the quads of the page are drawn
   * into either. A page that shows a thing as it was before, while its new shader is built, would do so with the shader of the other.
   */
  private fit(screen: WebGLRenderTarget, width: number, height: number): WebGLRenderTarget {
    const internalFormat = this.backend.get(screen.texture).texture?.format ?? null;
    if (this.canvas && internalFormat && (this.canvas.texture.internalFormat as string | null) !== internalFormat) { this.canvas.dispose(); this.canvas = null; }
    if (!this.canvas) {
      // XRRenderTarget → RenderTarget → EventDispatcher → Object
      const TargetC = baseCtor(screen, 2) as new (w: number, h: number, o: object) => WebGLRenderTarget, { type, format, colorSpace } = screen.texture;
      this.canvas = new TargetC(width, height, { type, format, colorSpace, depthBuffer: false, generateMipmaps: false });
      Object.assign(this.canvas.texture, { internalFormat });
    }
    this.canvas.setSize(width, height);
    return this.canvas;
  }

  private prepare(device: GPUDevice, format: GPUTextureFormat): GPURenderPipeline {
    if (this.pipeline?.format !== format) {
      const module = device.createShaderModule({ code: CODE });
      this.pipeline = { format, show: device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'whole' }, fragment: { module, entryPoint: 'show', targets: [{ format }] }, primitive: { topology: 'triangle-list' } }) };
      this.source = null;
    }
    return this.pipeline.show;
  }

  private groupOf(device: GPUDevice, show: GPURenderPipeline, texture: GPUTexture, shown: readonly number[]): GPUBindGroup {
    if (this.source?.texture !== texture) this.source = { texture, groups: new Map() };
    const { groups } = this.source, key = shown.join();
    let group = groups.get(key);
    if (!group) {
      this.sampler ??= device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
      let buffer = this.parts.get(key);
      if (!buffer) {
        this.parts.set(key, buffer = device.createBuffer({ size: 32, usage: 0x40 | 0x8 })); // UNIFORM | COPY_DST
        device.queue.writeBuffer(buffer, 0, new Float32Array(shown));
      }
      group = device.createBindGroup({ layout: show.getBindGroupLayout(0), entries: [{ binding: 0, resource: texture.createView() }, { binding: 1, resource: this.sampler }, { binding: 2, resource: { buffer } }] });
      groups.set(key, group);
    }
    return group;
  }
}
