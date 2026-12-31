// three.js's WebGPURenderer may draw with WebGL 2: some pages ask for that, on others the browser has no WebGPU. Whatever of ours goes to
// the graphics card past three.js there has its other half here: the pictures of the eyes for the headset, copies of a page's pictures, and
// a finished picture put into an eye as a whole, in part, or hung up like a window.
import { aside } from './aside';

type Gl = WebGL2RenderingContext;
/** What three.js's backend is with WebGL. */
interface GlBackend { gl?: Gl | null; isWebGLBackend?: boolean; get(of: object): { texture?: GPUTexture; textureGPU?: WebGLTexture; glTextureType?: number; glInternalFormat?: number } }

/** The context that a WebGPURenderer draws with in place of WebGPU. Null: it draws with WebGPU, or has not begun. */
export const glOf = (backend: object): Gl | null => { const b = backend as GlBackend; return b.isWebGLBackend ? b.gl ?? null : null; };

/** A texture of three.js, with as much of what a GPUTexture tells as we ask for. */
export class GlPicture {
  readonly sampleCount = 1;
  readonly depthOrArrayLayers = 1;
  readonly usage = 3; // it can be copied from and to
  constructor(readonly gl: Gl, readonly raw: WebGLTexture, readonly width: number, readonly height: number, readonly format: number, readonly mipLevelCount: number) {}
  destroy(): void { this.gl.deleteTexture(this.raw); }
}
const pictures = new WeakMap<WebGLTexture, GlPicture>();

/** The texture on the card behind one of three.js's, if it can be copied. */
export function pictureOf(backend: object, t: object): GPUTexture | undefined {
  const gl = glOf(backend), data = (backend as GlBackend).get(t);
  if (!gl) return data.texture && data.texture.usage & 1 && data.texture.usage & 2 ? data.texture : undefined;
  const { textureGPU: raw, glTextureType, glInternalFormat } = data, { width = 0, height = 0 } = (t as { image?: { width?: number; height?: number } | null }).image ?? {};
  if (!raw || glTextureType !== gl.TEXTURE_2D || !glInternalFormat || !(width && height)) return undefined;
  let p = pictures.get(raw);
  if (!p) {
    let levels = 1;
    borrow(gl, () => { gl.bindTexture(gl.TEXTURE_2D, raw); levels = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_IMMUTABLE_LEVELS) as number || 1; });
    pictures.set(raw, p = new GlPicture(gl, raw, width, height, glInternalFormat, levels));
  }
  return p as unknown as GPUTexture;
}

export const isGl = (picture: unknown): picture is GlPicture => picture instanceof GlPicture;

/** What `what` binds, three.js knows nothing of: it is all as before afterwards. */
function borrow(gl: Gl, what: () => void): void {
  aside(gl, () => {
    const get = <T>(n: number): T => gl.getParameter(n) as T, draw = get<WebGLFramebuffer | null>(gl.DRAW_FRAMEBUFFER_BINDING), read = get<WebGLFramebuffer | null>(gl.READ_FRAMEBUFFER_BINDING);
    const unit = get<number>(gl.ACTIVE_TEXTURE);
    gl.activeTexture(gl.TEXTURE0);
    const texture = get<WebGLTexture | null>(gl.TEXTURE_BINDING_2D), cut = gl.isEnabled(gl.SCISSOR_TEST);
    if (cut) gl.disable(gl.SCISSOR_TEST); // it cuts what is copied, too
    try { what(); } finally {
      if (cut) gl.enable(gl.SCISSOR_TEST);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.activeTexture(unit);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    }
  });
}

/** Two framebuffers to copy with, for each context. */
const frames = new WeakMap<Gl, readonly [WebGLFramebuffer, WebGLFramebuffer]>();
function framesOf(gl: Gl): readonly [WebGLFramebuffer, WebGLFramebuffer] {
  let f = frames.get(gl);
  if (!f) frames.set(gl, f = [gl.createFramebuffer()!, gl.createFramebuffer()!]);
  return f;
}

/** Depth is copied through another place of a framebuffer than colours. */
function placeOf(gl: Gl, format: number): readonly [number, number] {
  if (format === gl.DEPTH24_STENCIL8 || format === gl.DEPTH32F_STENCIL8) return [gl.DEPTH_STENCIL_ATTACHMENT, gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT];
  if (format === gl.DEPTH_COMPONENT16 || format === gl.DEPTH_COMPONENT24 || format === gl.DEPTH_COMPONENT32F) return [gl.DEPTH_ATTACHMENT, gl.DEPTH_BUFFER_BIT];
  return [gl.COLOR_ATTACHMENT0, gl.COLOR_BUFFER_BIT];
}

/** No `to`: into a new one. */
export function copyGl(from: GlPicture, to?: GlPicture): GlPicture {
  const { gl, width, height, format, mipLevelCount } = from, [place, bits] = placeOf(gl, format), [source, target] = framesOf(gl);
  borrow(gl, () => {
    if (!to) {
      const raw = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, raw);
      gl.texStorage2D(gl.TEXTURE_2D, mipLevelCount, format, width, height);
      to = new GlPicture(gl, raw, width, height, format, mipLevelCount);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target);
    for (let level = 0; level < mipLevelCount; level++) {
      const w = Math.max(1, width >> level), h = Math.max(1, height >> level);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, place, gl.TEXTURE_2D, from.raw, level);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, place, gl.TEXTURE_2D, to.raw, level);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, bits, gl.NEAREST);
    }
    // the next copy may be of the other kind
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, place, gl.TEXTURE_2D, null, 0);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, place, gl.TEXTURE_2D, null, 0);
  });
  return to!;
}

const VERTEX = `#version 300 es
uniform bool hangs;
uniform vec4 corners[4];
out vec2 uv;
void main() {
  if (hangs) { gl_Position = corners[gl_VertexID]; uv = vec2(gl_VertexID >> 1, gl_VertexID & 1); return; }
  vec2 p = vec2(float(gl_VertexID & 1) * 4.0 - 1.0, float(gl_VertexID >> 1) * 4.0 - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
  uv = vec2(p.x + 1.0, 1.0 - p.y) / 2.0;
}`;
// As in gpu-canvas.ts: `uv` begins at the top. A texture of WebGL begins at the bottom.
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform vec4 part, bend;
in vec2 uv;
out vec4 color;
void main() {
  vec2 at = part.xy + uv * part.zw;
  if (bend.w > 0.0) {
    vec2 want = (at * 2.0 - 1.0) * bend.w;
    float c = dot(bend.yz, want * want), t = 1.0 / bend.x;
    for (int i = 0; i < 6; i++) t -= (t * (bend.x + c * t * t) - 1.0) / max(bend.x + 3.0 * c * t * t, 0.1);
    at = want * t * 0.5 + 0.5;
  }
  color = textureLod(picture, vec2(at.x, 1.0 - at.y), 0.0);
}`;

interface Program { program: WebGLProgram; vao: WebGLVertexArrayObject; soft: WebGLSampler; at: Record<'hangs' | 'corners' | 'part' | 'bend' | 'picture', WebGLUniformLocation | null> }
const programs = new WeakMap<Gl, Program>();
function programOf(gl: Gl): Program {
  let p = programs.get(gl);
  if (p) return p;
  const program = gl.createProgram()!;
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, code);
    gl.compileShader(s);
    gl.attachShader(program, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('putting a picture into an eye: ' + gl.getProgramInfoLog(program));
  const at = (name: string) => gl.getUniformLocation(program, name), soft = gl.createSampler()!;
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.samplerParameteri(soft, k, v);
  p = { program, vao: gl.createVertexArray()!, soft, at: { hangs: at('hangs'), corners: at('corners[0]'), part: at('part'), bend: at('bend'), picture: at('picture') } };
  programs.set(gl, p);
  return p;
}

const SWITCHES = ['BLEND', 'DEPTH_TEST', 'STENCIL_TEST', 'CULL_FACE', 'POLYGON_OFFSET_FILL', 'SAMPLE_ALPHA_TO_COVERAGE', 'RASTERIZER_DISCARD'] as const;

/** Fills `to` with `from`. `numbers`: the part of it that is shown, and how it is bent; with `corners` it hangs there, and all around it is dark. */
export function putGl(from: GlPicture, to: GlPicture, numbers: readonly number[], corners: readonly number[] | null): void {
  const { gl } = from, { program, vao, soft, at } = programOf(gl);
  borrow(gl, () => {
    const get = <T>(n: number): T => gl.getParameter(n) as T, [, target] = framesOf(gl);
    const was = { program: get<WebGLProgram | null>(gl.CURRENT_PROGRAM), vao: get<WebGLVertexArrayObject | null>(gl.VERTEX_ARRAY_BINDING), sampler: get<WebGLSampler | null>(gl.SAMPLER_BINDING) };
    const view = get<Int32Array>(gl.VIEWPORT), mask = get<boolean[]>(gl.COLOR_WRITEMASK), clear = get<Float32Array>(gl.COLOR_CLEAR_VALUE), on = SWITCHES.filter((k) => gl.isEnabled(gl[k]));
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to.raw, 0);
    for (const k of on) gl.disable(gl[k]);
    gl.colorMask(true, true, true, true);
    gl.viewport(0, 0, to.width, to.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.bindTexture(gl.TEXTURE_2D, from.raw);
    gl.bindSampler(0, soft);
    gl.uniform1i(at.picture, 0);
    gl.uniform1i(at.hangs, corners ? 1 : 0);
    if (corners) gl.uniform4fv(at.corners, new Float32Array(corners));
    gl.uniform4fv(at.part, new Float32Array(numbers.slice(0, 4)));
    gl.uniform4fv(at.bend, new Float32Array(numbers.slice(4, 8)));
    gl.drawArrays(corners ? gl.TRIANGLE_STRIP : gl.TRIANGLES, 0, corners ? 4 : 3);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindSampler(0, was.sampler);
    gl.bindVertexArray(was.vao);
    gl.useProgram(was.program);
    gl.clearColor(clear[0]!, clear[1]!, clear[2]!, clear[3]!);
    gl.colorMask(mask[0]!, mask[1]!, mask[2]!, mask[3]!);
    gl.viewport(view[0]!, view[1]!, view[2]!, view[3]!);
    for (const k of on) gl.enable(gl[k]);
  });
}

/** Hands the finished pictures of the eyes to the headset with WebGL. The same as `GpuEyes` with WebGPU. */
export class GlEyes {
  readonly width: number;
  readonly height: number;
  readonly layerName: string;
  private readonly layer: XRWebGLLayer;

  constructor(win: Window & typeof globalThis, session: XRSession, private readonly backend: object, private readonly gl: Gl, scale: number) {
    const Layer = (win as unknown as { XRWebGLLayer: typeof XRWebGLLayer }).XRWebGLLayer;
    this.layer = new Layer(session, gl, { antialias: false, depth: false, stencil: false, alpha: false, framebufferScaleFactor: scale }); // a finished picture is copied into it
    void session.updateRenderState({ baseLayer: this.layer });
    const { framebufferWidth, framebufferHeight } = this.layer;
    this.width = Math.max(1, framebufferWidth >> 1); // side by side; the eyes have the same size in every headset we know
    this.height = Math.max(1, framebufferHeight);
    this.layerName = this.layer.constructor.name;
  }

  begin(_brightness: number): void {}

  /** `target`: what three.js has drawn for this eye. */
  show(target: { texture: object }, view: XRView): void {
    const { gl } = this, v = this.layer.getViewport(view), from = pictureOf(this.backend, target.texture) as unknown as GlPicture | undefined;
    if (!v) return;
    borrow(gl, () => {
      const [source] = framesOf(gl);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.layer.framebuffer);
      if (!from) return;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, from.raw, 0);
      gl.blitFramebuffer(0, 0, from.width, from.height, v.x, v.y, v.x + v.width, v.y + v.height, gl.COLOR_BUFFER_BIT, from.width === v.width && from.height === v.height ? gl.NEAREST : gl.LINEAR);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    });
  }

  dispose(): void {}
}
