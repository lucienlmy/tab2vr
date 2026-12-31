// A page that looks down on its world never shows what is above the horizon, and many paint nothing there: on the screen nobody can know. In the
// headset the horizon is level, and over a bright town half of all the player saw was black. So a calm sky goes there, in the colours that the
// world itself has at the horizon: day and night, haze and evening light come along with the page.
//
// Black may be meant, too: a board or a dungeon in the dark. The sky comes only where the ground goes all the way to the horizon and
// there is nothing above it, and only as long as the page's own picture has never reached up to there.
import { kindOf, remember } from './aim-depth';
import { aside } from './aside';
import { turnedNow } from './reversed-depth';
import type { PerspectiveCamera, WebGLRenderer, WebGLRenderTarget } from './three';
import type { V3 } from './orbit';

/** Degrees over the horizon, and under it. */
const ABOVE = [0.1, 3, 8, 18], BELOW = [-0.1, -0.3, -0.5, -0.7, -0.9, -1.1, -1.3, -1.5, -1.7, -2];
const SURE = 6; // rows under the horizon: a world may end a little before it, but not that far
const WIDE = 64, HIGH = ABOVE.length + BELOW.length, BYTES = WIDE * HIGH * 4;
const EVERY = 20, SELDOM = 240; // frames
const LOOKS = 3; // that all say so
const PATIENT = 40; // looks: a page that has shown nothing of the kind by then hardly will
const ENOUGH = 64; // places of a half that have to be in the picture
const EMPTY = 0.4, GROUND = 0.85; // of those
const FEW = 6; // columns with a free horizon
const NEAR = 8; // of 255: our own sky, which may have changed a little since
const DARK = 24; // of 255: a page that clears with a colour means it
const MARGIN = Math.sin(Math.PI / 90);
const SOON = 0.7; // seconds
const SHEET = 'void main() { vec2 at = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);';
const LOOK = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D picture; uniform mat4 toPicture; uniform vec3 ahead, side, up; uniform vec4 view; uniform float heights[${HIGH}];
out vec4 color;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy); float a = ((float(cell.x) + 0.5) / ${WIDE}.0 - 0.5) * 1.4, h = radians(heights[cell.y]);
  vec4 c = toPicture * vec4((ahead * cos(a) + side * sin(a)) * cos(h) + up * sin(h), 0.0);
  if (c.w <= 0.0 || any(greaterThan(abs(c.xy), vec2(0.98 * c.w)))) { color = vec4(0.0); return; }
  vec3 seen = max(texelFetch(picture, ivec2(view.xy + (c.xy / c.w * 0.5 + 0.5) * view.zw), 0).rgb, 0.0);
  color = vec4(sqrt(seen / (1.0 + seen)), 1.0);
}`;
const SKY = `#version 300 es
precision highp float;
uniform vec3 horizon, zenith, up; in vec3 way; layout(location = 0) out vec4 color;
void main() {
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color = vec4(max(mix(horizon, zenith, smoothstep(0.0, 1.0, sqrt(max(dot(normalize(way), up), 0.0)))) + grain / 255.0, 0.0), 1.0);
}`;

export type Rgb = [number, number, number];
/** What the bytes of a look say. `empty`: the ground goes up to the horizon, and nothing is above it. Null: too little of either is in the picture.
 *  `color`: where nothing is right above the horizon, what is right under it. A house that stands before it says nothing about the sky: null when there are only such.
 *  `sky`: what we have painted above the horizon ourselves, which is as good as nothing. */
export function lookedAt(bytes: ArrayLike<number>, sky: Rgb | null = null): Look | null {
  const halves: [number[], number[]] = [[], []], times = new Map<number, number>(), parts = (n: number): Rgb => [n >> 16, (n >> 8) & 255, n & 255];
  const cell = (row: number, column: number): number | null => { const i = (row * WIDE + column) * 4; return bytes[i + 3] ? (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]! : null; };
  for (let i = 0; i < WIDE * HIGH; i++) {
    const above = i < WIDE * ABOVE.length, what = cell(Math.floor(i / WIDE), i % WIDE);
    if (what === null) continue;
    if (above || i >= WIDE * (ABOVE.length + SURE)) halves[above ? 0 : 1].push(what);
    if (above) times.set(what, (times.get(what) ?? 0) + 1);
  }
  const [above, below] = halves;
  if (above.length < ENOUGH || below.length < ENOUGH) return null;
  const [most, count] = [...times].reduce((a, b) => (b[1] > a[1] ? b : a));
  const ground = below.filter((n) => n !== most), empty = Math.max(...parts(most)) <= DARK && count >= above.length * EMPTY && ground.length >= below.length * GROUND;
  const painted = sky?.map((v) => 255 * Math.sqrt(v / (1 + v))), open = (n: number | null) => n !== null && (painted ? parts(n).every((v, i) => Math.abs(v - painted[i]!) <= NEAR) : n === most);
  // From above, what comes first in each column. The world itself ends where it comes last: whatever comes sooner stands before that and sticks out.
  const firsts = BELOW.map((): Rgb[] => []);
  for (let x = 0; x < WIDE; x++) {
    if (!open(cell(0, x))) continue;
    const row = BELOW.findIndex((_, i) => !open(cell(ABOVE.length + i, x))), what = row < 0 ? null : cell(ABOVE.length + row, x);
    if (what !== null) firsts[row]!.push(parts(what));
  }
  const edge = firsts.reverse().find((all) => all.length >= FEW) ?? [], color = edge.length ? middleOf([...edge]) : null;
  const sum = ground.reduce((all, n) => parts(n).map((v, i) => all[i]! + lightOf(v)) as Rgb, [0, 0, 0] as Rgb);
  return { empty, color, edge, around: ground.length ? sum.map((v) => v / ground.length) as Rgb : null };
}

/** `edge`: the bytes of what the world ends with, column by column. `around`: the light of all that is under the horizon. */
export interface Look { empty: boolean; color: Rgb | null; edge: Rgb[]; around: Rgb | null }
const KEEPS = 10; // looks: about three seconds
const LIKE = 10; // of 255: the same thing, a little nearer
const OTHER = 1.6; // times as light or as dark all around: no other street, another hour
const BLIND = 8; // looks without an edge, until the ground itself has to do

/**
 * The colour at the end of the world, out of several looks. A house at the edge is another one a moment later; the sea or the haze behind them
 * all is the same in every direction, so what comes most often is it. While houses hide it, the light all around tells that evening has come.
 */
export class WorldsEnd {
  private readonly kept: Rgb[][] = [];
  private known: { color: Rgb; around: Rgb | null } | null = null;
  private blind = 0;

  take(look: Look): Rgb | null {
    const { edge, around } = look;
    if (edge.length) {
      const change = this.changed(around);
      if (change) this.kept.length = 0; // what was there by day says nothing of the night
      this.blind = 0;
      this.kept.push(edge);
      if (this.kept.length > KEEPS) this.kept.shift();
      const all = this.kept.flat(), near = (a: Rgb) => all.filter((b) => a.every((v, i) => Math.abs(v - b[i]!) <= LIKE));
      const most = all.reduce((best, a) => { const n = near(a); return n.length > best.length ? n : best; }, [] as Rgb[]), color = middleOf(most);
      if (color) this.known = { color, around };
      return color;
    }
    this.blind++;
    if (this.known) { const by = this.changed(around); return by ? this.known.color.map((v, i) => v * by[i]!) as Rgb : this.known.color; }
    return this.blind >= BLIND ? around : null;
  }

  /** How much lighter it is than when the edge was last seen. Null: about the same. */
  private changed(around: Rgb | null): Rgb | null {
    const was = this.known?.around;
    if (!was || !around) return null;
    const by = around.map((v, i) => (v + 0.005) / (was[i]! + 0.005)) as Rgb;
    return by.some((v) => v > OTHER || v < 1 / OTHER) ? by : null;
  }
}

const lightOf = (byte: number): number => { const v = Math.min(0.99, (byte / 255) ** 2); return v / (1 - v); };

/** The one in the middle by its light: a lamp or a roof in front of the horizon counts for nothing. */
function middleOf(all: Rgb[]): Rgb | null {
  const light = ([r, g, b]: Rgb) => 0.3 * r + 0.6 * g + 0.1 * b, one = all.sort((a, b) => light(a) - light(b))[all.length >> 1];
  return one ? one.map(lightOf) as Rgb : null;
}

/** A sky is lighter where it meets the ground, but no lamp. */
export function skyOf(ground: Rgb): { horizon: Rgb; zenith: Rgb } {
  const lift = Math.max(1, Math.min(1.25, 0.97 / Math.max(0.01, ...ground)));
  return { horizon: ground.map((n) => n * lift) as Rgb, zenith: ground.map((n) => n * 0.85) as Rgb };
}

/** Does the picture of the page end below the horizon? `down`: the sine of how far down it looks; `half`: from its middle to its upper edge, radians. */
export const endsBelow = (down: number, half: number): boolean => Math.sin(Math.asin(Math.max(-1, Math.min(1, down))) - half) > MARGIN;

interface Kit { look: WebGLProgram; sky: WebGLProgram; vao: WebGLVertexArrayObject; out: WebGLFramebuffer; color: WebGLTexture; pack: WebGLBuffer; at: Record<string, WebGLUniformLocation | null> }
type Many = WebGLRenderTarget & { textures?: unknown[] };

export class FarSky {
  /** What the world has at the horizon. Null: there is no sky of ours. */
  private ground: Rgb | null = null;
  private seen: Rgb | null = null;
  private readonly end = new WorldsEnd();
  private kit: Kit | null = null;
  private readonly gl: WebGL2RenderingContext;
  private waits: WebGLSync | null = null;
  /** Our sky in the picture that is on its way. */
  private had: Rgb | null = null;
  private frames = 0;
  private looks = 0;
  private yes = 0;
  private over = false;
  private at = 0;

  constructor(private readonly renderer: WebGLRenderer, private readonly say: (what: string) => void) { this.gl = renderer.getContext() as WebGL2RenderingContext; }

  get shown(): boolean { return !!this.ground; }

  /** Once per frame. `below`: does the page's own picture end below the horizon? Null: nobody knows yet. */
  read(now: number, below: boolean | null): void {
    const dt = Math.min(0.1, (now - this.at) / 1000);
    this.at = now;
    this.frames++;
    if (this.over || below === null) return;
    if (!below) { // it looks up there itself: what is black there is meant so
      this.over = true;
      if (this.ground) this.say('the page shows its horizon itself: no sky of ours');
      this.ground = null;
      return;
    }
    if (this.waits && this.kit) this.fetch(this.kit);
    if (this.ground && this.seen) { const k = 1 - Math.exp(-dt / SOON); this.ground = this.ground.map((n, i) => n + (this.seen![i]! - n) * k) as Rgb; }
  }

  private fetch({ pack }: Kit): void {
    const { gl } = this;
    if (gl.getSyncParameter(this.waits!, gl.SYNC_STATUS) !== gl.SIGNALED) return;
    const bytes = new Uint8Array(BYTES), bound = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, bound);
    gl.deleteSync(this.waits);
    this.waits = null;
    const said = lookedAt(bytes, this.had);
    if (!said) return;
    this.looks++;
    const color = this.end.take(said);
    if (color) this.seen = color;
    if (this.ground) return;
    this.yes = said.empty ? this.yes + 1 : Math.max(0, this.yes - 0.5); // towers in front of the emptiness, for one street
    if (this.yes < LOOKS || !this.seen) return;
    this.ground = this.seen;
    this.say('the ground goes to the horizon, and the page has nothing above it: a sky in its colours goes there');
  }

  /** `draw` draws the world for an eye with `camera` into `target`. `up`: away from the ground. `own`: the page has a sky there. */
  watch(target: WebGLRenderTarget, camera: PerspectiveCamera, up: V3, own: boolean, draw: () => void): void {
    if (this.over || own) return draw();
    const { gl, renderer: r } = this, many = target.samples > 0;
    let done = !this.ground;
    const paint = () => { if (!done) { done = true; this.paint(target, camera, up); } };
    // Of a smoothed picture the samples are there until it is merged: the edges against the sky have to be smooth, too.
    const was = Object.getOwnPropertyDescriptor(gl, 'blitFramebuffer'), native = gl.blitFramebuffer;
    if (many && !done) gl.blitFramebuffer = (...args) => {
      if (!done && r.getRenderTarget() === target) aside(gl, () => { try { this.onto(gl.READ_FRAMEBUFFER_BINDING, paint); } catch (e) { this.fail(e); } });
      native.apply(gl, args);
    };
    try { draw(); } finally { if (many && gl.blitFramebuffer !== native) { if (was) Object.defineProperty(gl, 'blitFramebuffer', was); else delete (gl as Partial<WebGL2RenderingContext>).blitFramebuffer; } }
    try {
      if (!many) paint();
      const often = this.ground || this.looks < PATIENT ? EVERY : SELDOM;
      if (!this.waits && this.frames % often === 0) this.look(target, camera, up);
    } catch (e) { this.fail(e); }
  }

  private fail(e: unknown): void { this.over = true; this.ground = null; this.say(`no sky of ours: ${String(e)}`); }

  /** three.js has bound the picture's samples for reading: they are drawn to for a moment. */
  private onto(binding: number, what: () => void): void {
    const { gl } = this, drawn = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, from = gl.getParameter(binding) as WebGLFramebuffer | null;
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, from);
    try { if (kindOf(gl)) what(); } finally { gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawn); }
  }

  private paint(target: Many, camera: PerspectiveCamera, up: V3): void {
    const { gl, renderer: r } = this, back = remember(gl), kit = this.kit ??= this.make(), { at } = kit, { horizon, zenith } = skyOf(this.ground!), { depth, color } = r.state.buffers;
    const { x, y, z, w } = target.viewport, p = camera.projectionMatrix.elements, e = camera.matrixWorld.elements, all = target.textures?.length ?? 1;
    const caps = r.capabilities as { reversedDepthBuffer?: boolean; reverseDepthBuffer?: boolean };
    gl.useProgram(kit.sky);
    gl.bindVertexArray(kit.vao);
    gl.uniform4f(at.lens!, p[0]!, p[5]!, p[8]!, p[9]!);
    gl.uniformMatrix3fv(at.turn!, false, [e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!, e[8]!, e[9]!, e[10]!]);
    gl.uniform1f(at.far!, caps.reversedDepthBuffer || caps.reverseDepthBuffer || turnedNow(r) ? 0 : 1);
    gl.uniform3f(at.over!, ...up);
    gl.uniform3f(at.horizon!, ...horizon);
    gl.uniform3f(at.zenith!, ...zenith);
    for (const c of [gl.BLEND, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(c);
    // By way of three.js, which has to know: the depth stays as far as it was, and what else the page notes for each pixel stays as it cleared it.
    depth.setTest(true);
    depth.setFunc(3 as Parameters<typeof depth.setFunc>[0]);
    depth.setMask(false);
    color.setMask(true);
    if (all > 1) gl.drawBuffers([gl.COLOR_ATTACHMENT0, ...Array<number>(all - 1).fill(gl.NONE)]);
    gl.viewport(x, y, z, w);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (all > 1) gl.drawBuffers(Array.from({ length: all }, (_, i) => gl.COLOR_ATTACHMENT0 + i));
    depth.setMask(true);
    back();
  }

  private look(target: Many, camera: PerspectiveCamera, up: V3): void {
    const { gl, renderer: r } = this, source = target.textures?.[0] ?? target.texture, picture = (r.properties.get(source) as { __webglTexture?: WebGLTexture }).__webglTexture;
    const e = camera.matrixWorld.elements, dot = -(e[8]! * up[0] + e[9]! * up[1] + e[10]! * up[2]), flat = [0, 1, 2].map((i) => -e[8 + i]! - up[i]! * dot) as V3, long = Math.hypot(...flat);
    if (!picture || long < 0.3 * Math.hypot(e[8]!, e[9]!, e[10]!)) return; // he looks at his feet, or at the sky
    const [a, b, c] = flat.map((n) => n / long) as V3, { x, y, z, w } = target.viewport, back = remember(gl), kit = this.kit ??= this.make(), { at } = kit;
    gl.useProgram(kit.look);
    gl.bindVertexArray(kit.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.bindSampler(0, null);
    gl.uniformMatrix4fv(at.toPicture!, false, camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements as unknown as Float32Array);
    gl.uniform3f(at.ahead!, a, b, c);
    gl.uniform3f(at.side!, b * up[2] - c * up[1], c * up[0] - a * up[2], a * up[1] - b * up[0]);
    gl.uniform3f(at.up!, ...up);
    gl.uniform4f(at.view!, x, y, z, w);
    gl.uniform1fv(at['heights[0]']!, [...ABOVE, ...BELOW]);
    for (const what of [gl.DEPTH_TEST, gl.BLEND, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(what);
    r.state.buffers.color.setMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, kit.out);
    gl.viewport(0, 0, WIDE, HIGH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pack = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, kit.pack);
    gl.readPixels(0, 0, WIDE, HIGH, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
    this.had = this.ground && skyOf(this.ground).horizon;
    this.waits = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    back();
  }

  private program(vertex: string, fragment: string): WebGLProgram {
    const { gl } = this, program = gl.createProgram()!;
    for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(program, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('far sky: ' + gl.getProgramInfoLog(program));
    return program;
  }

  /** Called between `remember` and what it gives back. */
  private make(): Kit {
    const { gl } = this, look = this.program(`#version 300 es\n${SHEET} gl_Position = vec4(at, 0.0, 1.0); }`, LOOK);
    const sky = this.program(`#version 300 es\nuniform vec4 lens; uniform mat3 turn; uniform float far; out vec3 way;\n${SHEET} way = turn * vec3((at + lens.zw) / lens.xy, -1.0); gl_Position = vec4(at, far, 1.0); }`, SKY);
    const color = gl.createTexture()!, out = gl.createFramebuffer()!, pack = gl.createBuffer()!, vao = gl.createVertexArray()!, drawn = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, color);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, WIDE, HIGH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawn);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    const bound = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, BYTES, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, bound);
    const at = { ...Object.fromEntries(['toPicture', 'ahead', 'side', 'up', 'view', 'heights[0]'].map((n) => [n, gl.getUniformLocation(look, n)])),
      ...Object.fromEntries([['lens', 'lens'], ['turn', 'turn'], ['far', 'far'], ['horizon', 'horizon'], ['zenith', 'zenith'], ['over', 'up']].map(([n, own]) => [n!, gl.getUniformLocation(sky, own!)])) };
    return { look, sky, vao, out, color, pack, at };
  }

  dispose(): void {
    const { gl, kit } = this;
    if (this.waits) gl.deleteSync(this.waits);
    this.waits = this.ground = null;
    this.over = true;
    if (kit) { gl.deleteProgram(kit.look); gl.deleteProgram(kit.sky); gl.deleteFramebuffer(kit.out); gl.deleteTexture(kit.color); gl.deleteBuffer(kit.pack); gl.deleteVertexArray(kit.vao); }
    this.kit = null;
  }
}
