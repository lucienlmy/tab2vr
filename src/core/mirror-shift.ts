// The world that the water shows, for the other eye. Drawing it once more costs a quarter of the frame in a large scene, and the two pictures differ
// only by how far things have moved aside: so the first one is moved, each point by as much as its depth says. What only the second eye sees is
// filled with what is beside it: a few pixels, behind the edges of near things.
import { kindOf, remember } from './aim-depth';
import { aside } from './aside';
import type { Pose } from './mirror';
import { turnedNow } from './reversed-depth';
import type { WebGLRenderer, WebGLRenderTarget } from './three';

const COMPLETION = 0x91b1; // of KHR_parallel_shader_compile
const SHADER = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D seen, depth; uniform mat4 back, over, turn; uniform vec4 from, to; uniform vec2 size;
out vec4 color;
vec4 ahead(vec2 at, vec4 lens) { return vec4((at * 2.0 - 1.0 + lens.zw) / lens.xy, -1.0, 0.0); }
// Where the other eye has what is there in the first picture. Nothing has been drawn at the far end: that is the sky.
vec2 there(vec2 at) {
  float d = textureLod(depth, at, 0.0).r;
  vec4 c = over * (d < 1.0 ? back * vec4(vec3(at, d) * 2.0 - 1.0, 1.0) : ahead(at, from));
  return c.xy / c.w * 0.5 + 0.5;
}
void main() {
  vec2 want = gl_FragCoord.xy / size;
  vec4 far = turn * ahead(want, to);
  vec2 at = far.xy / far.w * 0.5 + 0.5, best = at;
  float least = 1e9;
  for (int i = 0; i < 6; i++) {
    vec2 off = (want - there(at)) * size;
    float by = dot(off, off);
    if (by < least) { least = by; best = at; }
    if (by < 0.01) break;
    at += off / size;
  }
  color = textureLod(seen, best, 0.0);
}`;
interface Copy { frame: WebGLFramebuffer; texture: WebGLTexture; kind: number; width: number; height: number; fresh: boolean }

export class MirrorShift {
  private readonly gl: WebGL2RenderingContext;
  private program: WebGLProgram | null = null;
  private kit: { vao: WebGLVertexArrayObject; out: WebGLFramebuffer; at: Record<string, WebGLUniformLocation | null> } | null = null;
  private readonly copies = new Map<WebGLRenderTarget, Copy>();
  private failed = false;

  constructor(private readonly renderer: WebGLRenderer) { this.gl = renderer.getContext?.() as WebGL2RenderingContext; }

  private get able(): boolean {
    const { gl, renderer: r } = this, c = r.capabilities as { logarithmicDepthBuffer?: boolean; reversedDepthBuffer?: boolean; reverseDepthBuffer?: boolean };
    return !this.failed && !!gl?.blitFramebuffer && !c.logarithmicDepthBuffer && !c.reversedDepthBuffer && !c.reverseDepthBuffer && !turnedNow(r);
  }

  /** `draw`: the page draws its mirrored world into `target`. How far away everything is there will be needed for the other eye. */
  keep(target: WebGLRenderTarget, draw: () => void): void {
    const old = this.copies.get(target), { gl } = this;
    if (old) old.fresh = false;
    const { x, y, z, w } = target.viewport, many = (target.samples ?? 0) > 0;
    if (!this.able || x || y || z !== target.width || w !== target.height || (many && target.depthTexture)) return draw();
    // The driver takes its time for a shader: until it is ready, that world is drawn again.
    try { this.program ??= this.compile(); } catch { this.failed = true; }
    if (!many) {
      draw();
      return this.try(() => this.copy(target));
    }
    // Smoothed pictures are merged at the end, and their depth may be thrown away then: that is the last moment to look at it.
    const own = Object.getOwnPropertyDescriptor(gl, 'invalidateFramebuffer'), native = gl.invalidateFramebuffer;
    gl.invalidateFramebuffer = (...args) => { if (this.renderer.getRenderTarget() === target) this.try(() => aside(gl, () => this.copy(target))); native.apply(gl, args); };
    try { draw(); } finally { if (own) Object.defineProperty(gl, 'invalidateFramebuffer', own); else delete (gl as Partial<WebGL2RenderingContext>).invalidateFramebuffer; }
    if (!this.copies.get(target)?.fresh) this.try(() => this.copy(target, true)); // on a computer three.js mostly leaves it where it was
  }

  private try(what: () => void): void { try { what(); } catch { this.failed = true; } }

  /** `after`: three.js is done, and has gone back to the buffer that it has drawn into. */
  private copy(target: WebGLRenderTarget, after = false): void {
    const { gl } = this, { width, height } = target, many = (target.samples ?? 0) > 0;
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, source = many && !after ? read : draw;
    if (!source) return;
    let to = this.copies.get(target);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
    if (!to || to.width !== width || to.height !== height) {
      if (to) this.drop(target);
      const kind = kindOf(gl);
      if (!kind) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read); return; }
      const bound = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null, texture = gl.createTexture()!, frame = gl.createFramebuffer()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, kind, width, height);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, bound);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, kind === gl.DEPTH24_STENCIL8 || kind === gl.DEPTH32F_STENCIL8 ? gl.DEPTH_STENCIL_ATTACHMENT : gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
      if (gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) this.failed = true;
      this.copies.set(target, (to = { frame, texture, kind, width, height, fresh: false }));
    }
    if (!this.failed) {
      const cut = gl.isEnabled(gl.SCISSOR_TEST);
      if (cut) gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.frame);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      if (cut) gl.enable(gl.SCISSOR_TEST);
      to.fresh = true;
    }
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
  }

  /** `twin` gets what `target` shows, as seen from `to`. False: that has to be drawn. */
  move(target: WebGLRenderTarget, twin: WebGLRenderTarget, from: Pose, to: Pose): boolean {
    const { gl, program } = this, depth = this.copies.get(target);
    if (!this.able || !depth?.fresh || !program || twin.width !== depth.width || twin.height !== depth.height) return false;
    if (gl.getExtension('KHR_parallel_shader_compile') && !gl.getProgramParameter(program, COMPLETION)) return false;
    const { properties, state } = this.renderer as unknown as { properties: { get(o: object): { __webglTexture?: WebGLTexture } }; state: { buffers: { color: { setMask(on: boolean): void } } } };
    const seen = properties.get(target.texture).__webglTexture, out = properties.get(twin.texture).__webglTexture;
    if (!seen || !out) return false;
    const back = remember(gl);
    try {
      const kit = this.kit ??= this.make(program), { at } = kit, view = to.world.clone().invert().multiply(from.world), way = view.clone().invert();
      for (const i of [12, 13, 14]) way.elements[i] = 0; // the sky is far away
      const lens = ({ lens: { elements: e } }: Pose) => [e[0]!, e[5]!, e[8]!, e[9]!] as const, set = (name: string, m: Pose['world']) => gl.uniformMatrix4fv(at[name]!, false, m.elements as unknown as Float32Array);
      gl.useProgram(program);
      gl.bindVertexArray(kit.vao);
      gl.activeTexture(gl.TEXTURE1);
      const second = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null, sampler = gl.getParameter(gl.SAMPLER_BINDING) as WebGLSampler | null;
      gl.bindTexture(gl.TEXTURE_2D, depth.texture);
      gl.bindSampler(1, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, seen);
      gl.bindSampler(0, null);
      gl.uniform1i(at.seen!, 0);
      gl.uniform1i(at.depth!, 1);
      set('back', from.lens.clone().invert());
      set('over', to.lens.clone().multiply(view));
      set('turn', from.lens.clone().multiply(way));
      gl.uniform4f(at.from!, ...lens(from));
      gl.uniform4f(at.to!, ...lens(to));
      gl.uniform2f(at.size!, depth.width, depth.height);
      for (const c of [gl.DEPTH_TEST, gl.BLEND, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(c);
      state.buffers.color.setMask(true); // three.js sets it for each material
      gl.bindFramebuffer(gl.FRAMEBUFFER, kit.out);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
      gl.viewport(0, 0, depth.width, depth.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      if (target.texture.generateMipmaps) { gl.bindTexture(gl.TEXTURE_2D, out); gl.generateMipmap(gl.TEXTURE_2D); }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, second);
      gl.bindSampler(1, sampler);
      return true;
    } catch { this.failed = true; return false; } finally { back(); }
  }

  private compile(): WebGLProgram {
    const { gl } = this, program = gl.createProgram()!;
    for (const [kind, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, SHADER]] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(program, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(program);
    return program;
  }

  private make(program: WebGLProgram): NonNullable<MirrorShift['kit']> {
    const { gl } = this;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('mirror shift: ' + gl.getProgramInfoLog(program));
    return { vao: gl.createVertexArray()!, out: gl.createFramebuffer()!, at: Object.fromEntries(['seen', 'depth', 'back', 'over', 'turn', 'from', 'to', 'size'].map((n) => [n, gl.getUniformLocation(program, n)])) };
  }

  drop(target: WebGLRenderTarget): void {
    const c = this.copies.get(target);
    if (!c) return;
    this.gl.deleteFramebuffer(c.frame);
    this.gl.deleteTexture(c.texture);
    this.copies.delete(target);
  }

  dispose(): void {
    for (const t of [...this.copies.keys()]) this.drop(t);
    if (this.program) this.gl.deleteProgram(this.program);
    if (this.kit) { this.gl.deleteVertexArray(this.kit.vao); this.gl.deleteFramebuffer(this.kit.out); }
    this.program = this.kit = null;
  }
}
