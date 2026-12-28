// A page may stop its loop to build its whole picture anew, with other shaders (a change of its quality): on a flat screen the last picture stays
// for as long as that takes. In the headset nothing stays by itself, and what the page has by then can't be drawn: its shaders are not ready.
// So the last picture is drawn once more as the loop stops, into a buffer of ours, and shown until the page draws again: it stays where it is
// in the world while the head turns.
// The player may also put the headset on in the middle of that. Then the last picture of the canvas is all there is: taken as the loop stops, it
// stands in the world where the page's camera looked, the same for both eyes.
import type { Backend } from './gpu-canvas';
import type { Eye } from './eye-pipeline';
import { eyeBehind } from './old-gpu';
import { baseCtor, type PerspectiveCamera, type WebGLRenderTarget } from './three';

const CODE = `
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var soft: sampler;
@group(0) @binding(2) var<uniform> turn: mat3x3f;
struct Point { @builtin(position) at: vec4f, @location(0) p: vec2f }
@vertex fn whole(@builtin(vertex_index) i: u32) -> Point {
  let p = vec2f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0);
  return Point(vec4f(p, 0.0, 1.0), p);
}
@fragment fn show(p: Point) -> @location(0) vec4f {
  let q = turn * vec3f(p.p, 1.0);
  let at = q.xy / q.z;
  let color = textureSampleLevel(picture, soft, vec2f(at.x + 1.0, 1.0 - at.y) / 2.0, 0.0);
  return select(vec4f(0.0, 0.0, 0.0, 1.0), color, q.z > 0.0 && all(abs(at) <= vec2f(1.0)));
}`;

interface Look { matrixWorld: { elements: ArrayLike<number> }; projectionMatrix: { elements: ArrayLike<number> } }

/** Where in the picture of the eye `then` that is, what the eye `now` sees at (x, y, 1), from -1 to 1: (X, Y, W), by columns. Only the turn counts. */
export function turnTo(then: Look, now: Look): number[] {
  const [a, b, p, q] = [then.matrixWorld.elements, now.matrixWorld.elements, then.projectionMatrix.elements, now.projectionMatrix.elements];
  const axis = (m: ArrayLike<number>, i: number): number[] => { const v = [m[i * 4]!, m[i * 4 + 1]!, m[i * 4 + 2]!], n = Math.hypot(...v); return v.map((x) => x / n); };
  const from = [0, 1, 2].map((i) => axis(a, i)), to = [0, 1, 2].map((i) => axis(b, i));
  const seen = (x: number, y: number, z: number): number[] => {
    const world = [0, 1, 2].map((k) => to[0]![k]! * x + to[1]![k]! * y + to[2]![k]! * z);
    const [u, v, w] = from.map((e) => e[0]! * world[0]! + e[1]! * world[1]! + e[2]! * world[2]!) as [number, number, number];
    return [p[0]! * u + p[8]! * w, p[5]! * v + p[9]! * w, -w];
  };
  return [...seen(1 / q[0]!, 0, 0), ...seen(0, 1 / q[5]!, 0), ...seen(q[8]! / q[0]!, q[9]! / q[5]!, -1)];
}

/** The last picture of a canvas, and the camera it was drawn with. */
export class CanvasPicture {
  private constructor(readonly texture: GPUTexture, readonly look: Look) {}

  static of(canvas: HTMLCanvasElement | OffscreenCanvas, device: GPUDevice, camera: PerspectiveCamera): CanvasPicture | null {
    const { width, height } = canvas;
    if (!width || !height) return null;
    // As the canvas shows it: the buffer of the headset takes the same finished colours, see `HeldPicture.draw`.
    const texture = device.createTexture({ size: [width, height], format: 'rgba8unorm', viewFormats: ['rgba8unorm-srgb'], usage: 0x4 | 0x2 | 0x10 }); // TEXTURE_BINDING | COPY_DST | RENDER_ATTACHMENT
    try { device.queue.copyExternalImageToTexture({ source: canvas }, { texture }, [width, height]); } catch (e) { texture.destroy(); throw e; }
    return new CanvasPicture(texture, { matrixWorld: camera.matrixWorld.clone(), projectionMatrix: camera.projectionMatrix.clone() });
  }

  dispose(): void { this.texture.destroy(); }
}

export class HeldPicture {
  private picture: WebGLRenderTarget | null = null;
  private flat: CanvasPicture | null = null;
  private eyes: Look[] = [];
  private show: { format: GPUTextureFormat; pipeline: GPURenderPipeline; groups: GPUBindGroup[]; turns: GPUBuffer[] } | null = null;

  constructor(private readonly backend: Backend) {}

  get ready(): boolean { return !!(this.picture || this.flat); }

  /** VR begins while the page's loop stands still. The picture is ours from here on. */
  begin(flat: CanvasPicture): void {
    this.drop();
    this.flat = flat;
    this.eyes = [flat.look, flat.look];
  }

  /** `draw` draws the picture for these eyes into a buffer like that of the headset. */
  take(eyes: readonly Eye[], like: WebGLRenderTarget, draw: (eyes: readonly Eye[], target: WebGLRenderTarget) => void): void {
    this.drop();
    // XRRenderTarget → RenderTarget → EventDispatcher → Object
    const TargetC = baseCtor(like, 2) as new (w: number, h: number, o: object) => WebGLRenderTarget, { type, format, colorSpace } = like.texture;
    const picture = new TargetC(like.width, like.height, { type, format, colorSpace, depth: eyes.length, depthBuffer: false, generateMipmaps: false });
    const then = eyes.map(({ matrixWorld, projectionMatrix }) => ({ matrixWorld: matrixWorld.clone(), projectionMatrix: projectionMatrix.clone() }));
    try { draw(eyes, picture); } catch (e) { picture.dispose(); throw e; }
    this.picture = picture;
    this.eyes = then;
  }

  /** Is it there? Then it fills the picture of each eye in `screen`. `clear`: three.js clears them, and makes a texture that it hasn't made yet. */
  draw(screen: WebGLRenderTarget, eyes: readonly Eye[], clear: () => void): boolean {
    const { backend, picture, flat } = this, { device } = backend;
    const from = picture ? backend.get(picture.texture).texture : flat?.texture;
    if (!from) return false;
    const own = this.eyes.map((_, i) => eyeBehind(screen, i)), find = () => own.map((t) => backend.get((t ?? screen).texture).texture);
    let all = find();
    if (all.includes(undefined)) { clear(); all = find(); }
    const [to] = all;
    if (!to || all.includes(undefined)) return false;
    const { pipeline, groups, turns } = this.prepare(device, from, to.format), encoder = device.createCommandEncoder();
    this.eyes.forEach((then, i) => {
      const now = eyes[i];
      if (!now) return;
      const m = turnTo(then, now);
      device.queue.writeBuffer(turns[i]!, 0, new Float32Array([m[0]!, m[1]!, m[2]!, 0, m[3]!, m[4]!, m[5]!, 0, m[6]!, m[7]!, m[8]!, 0]));
      const view = all[i]!.createView({ dimension: '2d', baseArrayLayer: own[i] ? 0 : i, arrayLayerCount: 1, baseMipLevel: 0, mipLevelCount: 1 });
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, groups[i]!);
      pass.draw(3);
      pass.end();
    });
    device.queue.submit([encoder.finish()]);
    return true;
  }

  dispose(): void { this.drop(); }

  /** The page draws again: a picture as large as both eyes is not kept for nothing. */
  drop(): void {
    this.picture?.dispose();
    this.flat?.dispose();
    for (const b of this.show?.turns ?? []) b.destroy();
    this.picture = this.flat = this.show = null;
    this.eyes = [];
  }

  private prepare(device: GPUDevice, picture: GPUTexture, format: GPUTextureFormat): NonNullable<HeldPicture['show']> {
    if (this.show?.format === format) return this.show;
    for (const b of this.show?.turns ?? []) b.destroy();
    const module = device.createShaderModule({ code: CODE }), soft = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const pipeline = device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'whole' }, fragment: { module, entryPoint: 'show', targets: [{ format }] }, primitive: { topology: 'triangle-list' } });
    const turns = this.eyes.map(() => device.createBuffer({ size: 48, usage: 0x40 | 0x8 })); // UNIFORM | COPY_DST
    const view = (i: number): GPUTextureView => picture === this.flat?.texture
      ? picture.createView({ format: format.endsWith('-srgb') ? 'rgba8unorm-srgb' : 'rgba8unorm' })
      : picture.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 });
    const groups = turns.map((buffer, i) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: view(i) }, { binding: 1, resource: soft }, { binding: 2, resource: { buffer } }] }));
    return this.show = { format, pipeline, groups, turns };
  }
}
