// Pages with WebGL that draw a small picture in a corner of their own canvas before the world, such as the portrait for a button, and copy it from there
// into a flat canvas. In VR what they draw goes to the headset, and the copy had a part of an eye's picture instead, or black. When such a
// page copies its canvas, its small draws are done once more, for the canvas itself. See canvas-copies.ts for WebGPU.
import { asScreen } from './lens-check';
import { forgetState } from './three';
import type { WebGLRenderer, WebGLRenderTarget } from './three';

type RenderArgs = Parameters<WebGLRenderer['render']>;
export interface Part { x: number; y: number; w: number; h: number }
interface Draw { args: RenderArgs; at: Part; clears: boolean }

const MOST = 8; // draws that make up one picture
const SMALL = 0.8; // of the canvas: more is the page's whole picture
const FINER = 2; // times as many pixels each way: its edges are as smooth as on the canvas

/** All that was drawn, whole pixels. Null: not a small picture on this canvas. */
export function around(parts: readonly Part[], size: { width: number; height: number }): Part | null {
  if (!parts.length) return null;
  const x = Math.floor(Math.min(...parts.map((p) => p.x))), y = Math.floor(Math.min(...parts.map((p) => p.y)));
  const w = Math.ceil(Math.max(...parts.map((p) => p.x + p.w))) - x, h = Math.ceil(Math.max(...parts.map((p) => p.y + p.h))) - y;
  if (!(w > 0 && h > 0) || x < 0 || y < 0 || x + w > size.width || y + h > size.height) return null;
  return w * h < SMALL * size.width * size.height ? { x, y, w, h } : null;
}

/** What to copy of a canvas that is larger in VR than the page believes: its picture is in the upper left corner. `args`: of `drawImage`. */
export function copyOf(args: readonly unknown[], { width, height }: { width: number; height: number }): unknown[] {
  if (args.length > 5) return [...args];
  const [image, x, y, w = width, h = height] = args;
  return [image, 0, 0, width, height, x, y, w, h];
}

const VERTEX = `#version 300 es
out vec2 at;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D picture;
in vec2 at;
out vec4 color;
void main() { color = texture(picture, at); }`;

export class SmallDraws {
  private readonly gl: WebGL2RenderingContext;
  private draws: Draw[] = [];
  private frame = -1;
  private copied = false;
  /** The page's own world is among them: that picture is the eye's. */
  private world = false;
  private target: WebGLRenderTarget | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private failed = false;

  /** `size`: of the canvas in pixels before the session, three.js may change it for the headset. */
  constructor(private readonly renderer: WebGLRenderer, private readonly render: WebGLRenderer['render'], private readonly size: { width: number; height: number; ratio: number }, private readonly screen: () => WebGLRenderTarget | null, private readonly onFail: (e: unknown) => void) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.failed = !this.gl.createVertexArray || !renderer.resetState;
  }

  /** The page has drawn for its screen, in its frame. */
  drew(args: RenderArgs, world: boolean, frame: number): void {
    if (this.failed) return;
    const { renderer: r, size: { ratio } } = this;
    if (r.autoClear || this.copied || frame !== this.frame || this.draws.length >= MOST) { this.draws = []; this.world = this.copied = false; }
    this.frame = frame;
    if (world) this.world = true;
    if (this.world) return;
    let at: Part = { x: 0, y: 0, w: 0, h: 0 };
    r.getViewport({ copy: ({ x, y, z, w }: Record<'x' | 'y' | 'z' | 'w', number>) => { at = { x: x * ratio, y: y * ratio, w: z * ratio, h: w * ratio }; } } as never);
    this.draws.push({ args: [...args], at, clears: r.autoClear });
  }

  /** The page copies its canvas. Puts its small picture there. Returns what to copy, null when there is none. */
  copy(args: readonly unknown[], frame: number): unknown[] | null {
    if (this.failed || this.world || frame !== this.frame) return null;
    const { canvas } = this.gl, { size, screen } = this, box = around(this.draws.map((d) => d.at), size), like = screen();
    if (!box || !like || size.width > canvas.width || size.height > canvas.height) return null;
    try {
      if (!this.copied) this.draw(box, like);
      this.copied = true;
      return copyOf(args, size);
    } catch (e) {
      this.failed = true;
      this.onFail(e);
      return null;
    }
  }

  private draw(box: Part, like: WebGLRenderTarget): void {
    const { renderer: r, gl, size } = this, { autoClear } = r, { enabled } = r.xr, before = r.getRenderTarget(), W = box.w * FINER, H = box.h * FINER;
    const to = this.target ??= new (like.constructor as new (w: number, h: number, o: object) => WebGLRenderTarget)(W, H, { depthBuffer: true, stencilBuffer: true, generateMipmaps: false });
    to.texture.type = 1009; // UnsignedByteType
    if (to.width !== W || to.height !== H) to.setSize(W, H);
    asScreen(to, like);
    r.xr.enabled = false;
    try {
      to.viewport.set(0, 0, W, H);
      forgetState(r); // and the color that the page clears with is known to the card again
      r.setRenderTarget(to);
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      forgetState(r);
      for (const { args, at, clears } of this.draws) {
        to.viewport.set((at.x - box.x) * FINER, (at.y - box.y) * FINER, at.w * FINER, at.h * FINER);
        r.setRenderTarget(to);
        r.autoClear = clears;
        this.render.apply(r, args);
      }
      r.setRenderTarget(to);
      this.print(box, gl.canvas.height - size.height);
    } finally {
      r.autoClear = autoClear;
      r.xr.enabled = enabled;
      forgetState(r);
      r.setRenderTarget(before);
    }
  }

  /** `up`: pixels of the canvas under the page's picture. */
  private print(box: Part, up: number): void {
    const { gl } = this, { width, height } = gl.canvas;
    const picture = gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME) as WebGLTexture;
    this.program ?? this.prepare();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const what of [gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.BLEND, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.RASTERIZER_DISCARD]) gl.disable(what);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.clearColor(0, 0, 0, 0);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.viewport(box.x, box.y + up, box.w, box.h);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.bindSampler(0, null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private prepare(): void {
    const { gl } = this, program = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(program, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('small draws: ' + gl.getProgramInfoLog(program));
    this.program = program;
    this.vao = gl.createVertexArray();
  }

  dispose(): void {
    const { gl } = this;
    this.target?.dispose();
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    this.target = this.program = this.vao = null;
    this.draws = [];
  }
}
