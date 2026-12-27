// Where is the ground? Some WebGPU pages keep it flat in memory, and only the card lifts it to its hills: no ray of ours meets it. The page has just
// drawn its world for an eye, so the answer is in the depth of that picture: the card is asked for a few places of it, and tells some frames later.
import type { Matrix4 } from 'three';
import type { PerspectiveCamera } from './three';

type Vec = [number, number, number];
const ACROSS = [-0.5, -0.25, 0, 0.25, 0.5], DOWN = [-0.25, -0.45, -0.65, -0.85]; // of half the picture
const PLACES = DOWN.flatMap((y) => ACROSS.map((x) => [x, y] as const));
const EVERY = 400; // ms
const shader = (many: boolean) => `@group(0) @binding(0) var depth: texture_depth_${many ? 'multisampled_' : ''}2d;
@group(0) @binding(1) var<storage, read_write> found: array<f32, ${PLACES.length}>;
@compute @workgroup_size(1) fn main() {
  let size = vec2f(textureDimensions(depth)); let at = array<vec2f, ${PLACES.length}>(${PLACES.map(([x, y]) => `vec2f(${x / 2 + 0.5}, ${0.5 - y / 2})`).join(', ')});
  for (var i = 0u; i < ${PLACES.length}u; i++) { found[i] = textureLoad(depth, vec2i(at[i] * size), 0); }
}`;

export class GpuGround {
  /** Somebody wants to know. */
  wanted = false;
  /** Places of what was seen there, in the page's world. */
  seen: Vec[] = [];
  private busy = false;
  private last = -Infinity;
  private readonly lines: Array<GPUComputePipeline | undefined> = [];
  private found: GPUBuffer | null = null;
  private read: GPUBuffer | null = null;

  constructor(private readonly device: GPUDevice) {}

  /** `camera`: as the picture has just been drawn through it. */
  look(depth: GPUTexture | undefined, camera: PerspectiveCamera, now: number): void {
    const { device } = this;
    if (!this.wanted || this.busy || now - this.last < EVERY || !depth || !(depth.usage & 4) /* TEXTURE_BINDING */ || !/^depth/.test(depth.format)) return;
    this.busy = true;
    this.last = now;
    const many = depth.sampleCount > 1, size = PLACES.length * 4;
    const line = this.lines[+many] ??= device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: shader(many) }) } });
    this.found ??= device.createBuffer({ size, usage: 0x80 | 0x4 }); // STORAGE, COPY_SRC
    const read = this.read ??= device.createBuffer({ size, usage: 0x8 | 0x1 }); // COPY_DST, MAP_READ
    const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(line);
    pass.setBindGroup(0, device.createBindGroup({ layout: line.getBindGroupLayout(0), entries: [{ binding: 0, resource: depth.createView({ aspect: 'depth-only', dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1, baseMipLevel: 0, mipLevelCount: 1 }) }, { binding: 1, resource: { buffer: this.found } }] }));
    pass.dispatchWorkgroups(1);
    pass.end();
    encoder.copyBufferToBuffer(this.found, 0, read, 0, size);
    device.queue.submit([encoder.finish()]);
    const back = camera.projectionMatrix.clone().invert().premultiply(camera.matrixWorld);
    read.mapAsync(1).then(() => {
      this.seen = placesOf(new Float32Array(read.getMappedRange().slice(0)), back);
      read.unmap();
      this.busy = false;
    }, () => { /* the device is lost: nobody asks again */ });
  }
}

/** The places in the world of these depths. The sky has none. `back`: from the picture into the world. */
export function placesOf(depths: ArrayLike<number>, back: Matrix4): Vec[] {
  const e = back.elements;
  return PLACES.flatMap(([x, y], i) => {
    const z = depths[i]!;
    if (!(z > 0 && z < 1)) return [];
    const at = (k: number) => e[k]! * x + e[4 + k]! * y + e[8 + k]! * z + e[12 + k]!, w = at(3);
    return [[at(0) / w, at(1) / w, at(2) / w] as Vec];
  });
}

const NEAREST = 5;
/** How far along the look of the page's camera the ground is, on a planet round `middle` whose ground was seen at these places. */
export function groundAlong(pos: Readonly<Vec>, dir: Readonly<Vec>, middle: Readonly<Vec>, seen: readonly Vec[]): number | null {
  const dot = (a: Readonly<Vec>, b: Readonly<Vec>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], less = (a: Readonly<Vec>, b: Readonly<Vec>): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const from = less(pos, middle), high = Math.hypot(...from), along = dot(from, dir);
  const near = seen.map((p) => { const to = less(p, pos), t = dot(to, dir); return { aside: Math.sqrt(Math.max(0, dot(to, to) - t * t)), r: Math.hypot(...less(p, middle)) }; }).filter(({ r }) => r < high);
  const some = near.sort((a, b) => a.aside - b.aside).slice(0, NEAREST).map(({ r }) => r).sort((a, b) => a - b);
  if (some.length < 3) return null;
  const r = some[some.length >> 1]!, inside = along * along - high * high + r * r;
  return along < 0 && inside > 0 ? -along - Math.sqrt(inside) : null;
}
