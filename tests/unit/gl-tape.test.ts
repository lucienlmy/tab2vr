import { BoxGeometry, Frustum, Matrix4, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Scene, Sphere, Vector3, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { forBoth, GlTape } from '../../src/core/gl-tape';
import { rowsOn } from './rows';

const FB = 0x8d40, READ_FB = 0x8ca8, DRAW_FB = 0x8ca9, TEX = 0x0de1, TEXTURE0 = 0x84c0;
interface Drawn { into: unknown; program: unknown; view: unknown; numbers: Record<string, number[]>; picture: unknown }

/** A graphics card that remembers what it is told, and with what each thing is drawn. */
class Card {
  [name: string]: unknown;
  drawn: Drawn[] = [];
  /** what a test wants to know of */
  under: Record<string, (...a: unknown[]) => unknown> = {};
  /** the lists of each call that draws many things */
  listed: number[][] = [];
  many = { multiDrawElementsWEBGL: (_: number, counts: Int32Array, from: number, _t: number, _o: Int32Array, _f: number, n: number) => { this.listed.push(Array.from(counts.slice(from, from + n))); } };
  /** from which buffer to which one */
  copied: unknown[][] = [];
  now = { into: null as unknown, from: null as unknown, program: null as { numbers: Map<object, number[]>; names: Map<object, string> } | null, view: [0, 0, 1, 1] as unknown[], unit: 0, pictures: new Map<number, unknown>(), on: new Set<number>() };
  constructor() {
    const all = 'vertexAttribPointer createVertexArray deleteVertexArray getVertexAttrib getVertexAttribOffset deleteTexture uniform1i beginQuery endQuery texImage2D generateMipmap drawArrays drawArraysInstanced drawElementsInstanced drawRangeElements clear clearBufferfv blitFramebuffer disable enable depthMask depthFunc colorMask clearColor blendEquation blendEquationSeparate blendColor stencilFunc stencilMask stencilOp cullFace frontFace bindVertexArray bindBuffer bindRenderbuffer bufferData bufferSubData texImage2D texSubImage2D texSubImage3D scissor uniform1i readPixels';
    for (const n of all.split(' ')) this[n] = (...a: unknown[]) => this.under[n]?.(...a);
    this.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING = 0x889f;
    const { now } = this;
    this.enable = (n: number) => { now.on.add(n); };
    this.disable = (n: number) => { now.on.delete(n); };
    this.activeTexture = (u: number) => { now.unit = u - TEXTURE0; };
    this.bindTexture = (_: number, t: unknown) => { now.pictures.set(now.unit, t); };
    this.bindFramebuffer = (t: number, f: unknown) => { if (t !== READ_FB) now.into = f; if (t !== DRAW_FB) now.from = f; };
    this.blitFramebuffer = () => { this.copied.push([now.from, now.into]); };
    this.viewport = (...v: number[]) => { now.view = v; };
    this.useProgram = (p: typeof now.program) => { now.program = p; };
    this.uniformMatrix4fv = this.uniform3fv = (loc: object, a: unknown, b?: ArrayLike<number>) => { now.program!.numbers.set(loc, Array.from(b ?? a as ArrayLike<number>)); };
    this.blended = '770,771,1,771';
    this.blendFunc = (a: number, b: number) => { this.blended = [a, b, a, b].join(); };
    this.blendFuncSeparate = (...v: number[]) => { this.blended = v.join(); };
    this.uniform1f = (loc: object, x: number) => { now.program!.numbers.set(loc, [x]); };
    this.drawElements = () => {
      const p = now.program!;
      (this.onDraw as (() => void) | undefined)?.();
      this.drawn.push({ into: now.into, program: p, view: [...now.view], numbers: Object.fromEntries([...p.numbers].map(([l, v]) => [p.names.get(l)!, v])), picture: now.pictures.get(0) ?? null });
    };
    const asked: Record<number, unknown> = { 0x84e0: TEXTURE0, 0x8b4d: 2, 0xba2: [0, 0, 1, 1], 0xc10: [0, 0, 1, 1], 0xb70: [0, 1], 0xc23: [true, true, true, true], 0xc22: [0, 0, 0, 0], 0x8005: [0, 0, 0, 0], 0x80c9: 770, 0x80c8: 771, 0x80cb: 1, 0x80ca: 771 };
    Object.assign(this, { ACTIVE_TEXTURE: 0x84e0, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 0x8b4d, VIEWPORT: 0xba2, SCISSOR_BOX: 0xc10, DEPTH_RANGE: 0xb70, COLOR_WRITEMASK: 0xc23, COLOR_CLEAR_VALUE: 0xc22, BLEND_COLOR: 0x8005, BLEND_SRC_RGB: 0x80c9, BLEND_DST_RGB: 0x80c8, BLEND_SRC_ALPHA: 0x80cb, BLEND_DST_ALPHA: 0x80ca, TEXTURE_2D: TEX });
    this.getParameter = (n: number) => asked[n] ?? null;
    this.isEnabled = () => false;
    this.getExtension = (n: string) => (n === 'WEBGL_multi_draw' ? this.many : null);
  }
}

/** As three.js draws: it sends the numbers that hang on the camera, and leaves out what the card has already. `odd`: a number that each eye has its own of. */
function world({ own = -1, things = 3, odd = () => 0, smooth = false, batch = false, live = false, wood, mirror, spot, forest, seen, looks, lenses, before, rows }: { /** draws rows of things of its own */ rows?: (gl: Card) => void;  /** three.js has drawn this before the tape listens; what a thing glows with is told only when it is not what the card has */ before?: (thing: number) => number; /** three.js looks what is in the picture */ looks?: (camera: PerspectiveCamera) => void; lenses?: Matrix4[]; /** where a point of the water is in that picture */ spot?: { value: Matrix4 }; /** what a mirror in the world shows the eye */ mirror?: (eye: number) => object; forest?: Object3D; seen?: { value: number }; /** a program that three.js knows nothing of, with so many numbers, draws last */ own?: number; wood?: (draw: number) => number; live?: boolean; batch?: boolean;  things?: number; odd?: (draw: number) => number; smooth?: boolean } = {}) {
  const gl = new Card(), names = ['modelViewMatrix', 'projectionMatrix', 'cameraPosition', 'glow'], locs = names.map(() => ({}));
  const program = { numbers: new Map<object, number[]>(), names: new Map(locs.map((l, i) => [l, names[i]!])) };
  const call = (n: string, ...a: unknown[]): unknown => (gl[n] as (...a: unknown[]) => unknown)(...a);
  const shade = { numbers: new Map<object, number[]>(), names: new Map<object, string>() }, map = {}; // the shadows: drawn once, for both eyes
  const alien = { numbers: new Map<object, number[]>(), names: new Map<object, string>() };
  gl.ACTIVE_UNIFORMS = 0x8b86; gl.getProgramParameter = (p: unknown, what: number) => (p === alien && what === 0x8b86 ? own : 1);
  const glass = { numbers: new Map<object, number[]>(), names: new Map<object, string>() }, shows = {}, where = {};
  const kept: number[] = [];
  let first = true, home: unknown = null, hung = false, glows = before;
  const glow = (x: number): void => { if (kept[0] !== x) { kept[0] = x; call('uniform1f', locs[3], x); } };
  const put = new Matrix4();
  glass.names.set(where, 'textureMatrix');
  const picture = {}, places = Array.from({ length: things }, (_, i) => new Matrix4().makeTranslation(i, 1, -5 - i));
  const buffers = [{}, {}, {}], smoothed = new Map<object, object>(buffers.map((b) => [b, {}]));
  const page = {}; // the page draws on it, and it is sent anew for each frame
  let on: unknown = null, turns = 0;
  const renderer = {
    getContext: () => gl, state: { useProgram: (p: unknown) => { if (on !== p) { call('useProgram', p); on = p; } } },
    info: { autoReset: true, render: { calls: 0 }, programs: [{ program, getUniforms: () => ({ seq: locs.map((addr, i) => ({ id: names[i], addr, type: 0x8b5c, ...(i === 3 && { cache: kept }) })) }) }, { program: shade, getUniforms: () => ({ seq: [] }) }, { program: glass, getUniforms: () => ({ seq: [{ id: 'tReflect', addr: shows, type: 0x8b5e }, { id: 'textureMatrix', addr: where, type: 0x8b5c }] }) }] },
  };
  const camera = new PerspectiveCamera(70, 1, 0.1, 100), scene = new Scene(), done: string[] = [];
  // It takes along what its camera sees: by the eye's own lens and place each eye would find something else.
  const counts = new Int32Array(8), batched = new Object3D() as Object3D & { isBatchedMesh?: boolean };
  batched.isBatchedMesh = batch;
  batched.onBeforeRender = (_r, _s, c) => { counts[0] = Math.round(c.projectionMatrix.elements[8]! * 1e6); counts[1] = Math.round(c.matrixWorld.elements[12]! * 1e6); };
  if (batch) scene.add(batched);
  if (forest) scene.add(forest);
  const draw = (): void => {
    turns++;
    looks?.(camera);
    if (first) {
      call('bindFramebuffer', FB, map); renderer.state.useProgram(shade);
      renderer.info.render.calls++; call('drawElements', 4, 3, 5123, 0);
      call('bindFramebuffer', FB, home);
    }
    if (renderer.info.autoReset) renderer.info.render.calls = 0;
    call('viewport', 0, 0, 64, 64);
    renderer.state.useProgram(program);
    call('uniformMatrix4fv', locs[1], false, camera.projectionMatrix.elements);
    call('uniform3fv', locs[2], [camera.matrixWorld.elements[12], camera.matrixWorld.elements[13], camera.matrixWorld.elements[14]]);
    if (!glows) call('uniform1f', locs[3], odd(turns));
    call('activeTexture', TEXTURE0); call('bindTexture', TEX, picture);
    for (const [i, p] of places.entries()) { if (glows) glow(glows(i)); call('uniformMatrix4fv', locs[0], false, new Matrix4().multiplyMatrices(camera.matrixWorldInverse, p).elements); renderer.info.render.calls++; call('drawElements', 4, 3, 5123, 0); }
    if (forest) forest.onBeforeRender(renderer as never, scene, camera, null as never, { uniforms: { seen } } as never, null as never);
    if (wood) { call('beginQuery', 0x8d6a, {}); renderer.info.render.calls++; call('drawElementsInstanced', 4, 6, 5123, 0, wood(turns)); call('endQuery', 0x8d6a); }
    if (live && first) { call('bindTexture', TEX, page); call('texImage2D', TEX, 0, 0, 0, 0, 0); call('generateMipmap', TEX); }
    if (rows) { gl.count = () => { renderer.info.render.calls++; }; rows(gl); }
    if (batch) {
      batched.onBeforeRender(renderer as never, scene, camera, null as never, null as never, null as never);
      renderer.info.render.calls++; gl.many.multiDrawElementsWEBGL(4, counts, 0, 5123, new Int32Array(8), 0, 2);
      counts.fill(99); // three.js writes the next ones into the same list
    }
    if (mirror) { renderer.state.useProgram(glass); if (!hung) { hung = true; call('uniform1i', shows, 0); } if (spot && !spot.value.equals(put)) { put.copy(spot.value); call('uniformMatrix4fv', where, false, spot.value.elements); } call('bindTexture', TEX, mirror(first ? 0 : 1)); renderer.info.render.calls++; call('drawElements', 4, 3, 5123, 0); }
    if (own >= 0) { renderer.state.useProgram(alien); call('drawElements', 4, 3, 5123, 0); }
    if (smooth) {
      call('bindFramebuffer', READ_FB, home); call('bindFramebuffer', DRAW_FB, smoothed.get(home as object)); call('blitFramebuffer', 0, 0, 64, 64, 0, 0, 64, 64, 0x4000, 0x2600);
      call('bindFramebuffer', READ_FB, null); call('bindFramebuffer', DRAW_FB, home);
    }
  };
  if (before) draw();
  const tape = new GlTape(renderer as unknown as WebGLRenderer, (t) => done.push(t));
  const eyes = [-0.03, 0.03].map((x) => ({ matrixWorld: new Matrix4().makeTranslation(x, 0, 0), projectionMatrix: lenses?.[+(x > 0)] ?? new PerspectiveCamera(80, 1 + x, 0.1, 100).projectionMatrix.clone() }));
  /** One picture for the headset. What the card has drawn for the second eye, and how often three.js was asked. */
  const frame = (t: number, change?: (i: number) => void, second = 1, parted = 0): { second: Drawn[]; turns: number } => {
    const before = turns;
    for (const i of [0, 1]) {
      call('bindFramebuffer', FB, home = buffers[i && second]); first = !i;
      camera.position.set(t + eyes[i]!.matrixWorld.elements[12]!, 0, 0); camera.projectionMatrix.copy(eyes[i]!.projectionMatrix); camera.updateMatrixWorld();
      change?.(i);
      gl.drawn = []; gl.copied = []; gl.listed = [];
      if (i) tape.second(scene, camera, draw, parted); else tape.record(scene, camera, () => forBoth(camera, eyes), draw, spot ? [spot] : []);
      if (!i) renderer.state.useProgram(shade); // the page's own step between them
    }
    return { second: gl.drawn, turns: turns - before };
  };
  /** What three.js itself says for the second eye, at the same moment. */
  const truth = (): Drawn[] => { gl.drawn = []; draw(); return gl.drawn; };
  return { glow: (f: (thing: number) => number) => { glows = f; }, believed: () => on, gl, tape, frame, truth, buffers, smoothed, done, picture, places, renderer };
}

/** The numbers go through 32 bits on the way, as on a real card. */
const alike = (a: Drawn[], b: Drawn[]): void => {
  expect(a.length).toBe(b.length);
  a.forEach((x, i) => {
    const y = b[i]!;
    expect([x.into, x.program, x.picture, x.view]).toEqual([y.into, y.program, y.picture, y.view]);
    for (const [name, v] of Object.entries(y.numbers)) v.forEach((n, k) => expect(x.numbers[name]![k], `${name}[${k}] of ${i}`).toBeCloseTo(n, 4));
  });
};

describe('the second eye on WebGL', () => {
  it('is drawn by three.js until the two have shown the same, then said again with its own numbers', () => {
    const w = world();
    for (let t = 0; t < 3; t++) expect(w.frame(t).turns, 'compared').toBe(2);
    const { second, turns } = w.frame(3.5);
    expect(turns, 'only the first eye').toBe(1);
    expect(w.tape.stats.played).toBe(1);
    expect(second[0]!.numbers.modelViewMatrix![12], 'its own place').toBeCloseTo(-3.53, 4);
    expect(second.every((d) => d.into === w.buffers[1])).toBe(true);
    alike(second, w.truth());
  });

  it('each eye has a buffer of its own for the smoothed picture: the copy goes to that of the second eye', () => {
    const w = world({ smooth: true });
    for (let t = 0; t < 3; t++) w.frame(t);
    expect(w.frame(3.5).turns, 'said again').toBe(1);
    expect(w.gl.copied).toHaveLength(1);
    expect(w.gl.copied[0]![0], 'from what this eye has drawn').toBe(w.buffers[1]);
    expect(w.gl.copied[0]![1], 'to its own').toBe(w.smoothed.get(w.buffers[1]!));
    expect(w.gl.now.into, 'as three.js left it').toBe(w.buffers[1]);
    // The page draws the second eye to another buffer: where that one is copied to must be seen first.
    expect(w.frame(4, undefined, 2).turns, 'not known yet').toBe(2);
    expect(w.frame(4.1, undefined, 2).turns, 'compared').toBe(2);
    expect(w.frame(4.2, undefined, 2).turns, 'said again').toBe(1);
    expect(w.gl.copied).toEqual([[w.buffers[2], w.smoothed.get(w.buffers[2]!)]]);
    expect(w.gl.copied[0]![1]).toBe(w.smoothed.get(w.buffers[2]!));
  });

  it('a program that three.js knows nothing of is said again if it asks for nothing, like the step that cleans the smoothed picture', () => {
    const w = world({ smooth: true, own: 0 });
    for (let t = 0; t < 3; t++) w.frame(t);
    const { second, turns } = w.frame(3.5);
    expect(turns, 'said again').toBe(1);
    expect(second, 'with that step').toHaveLength(4);
    alike(second, w.truth());
    const other = world({ smooth: true, own: 1 });
    for (let t = 0; t < 6; t++) expect(other.frame(t).turns, 'nobody knows its number').toBe(2);
  });

  it('many things drawn with one call: both eyes take the same ones, from a list that three.js has written over since', () => {
    const w = world({ batch: true });
    for (let t = 0; t < 8; t++) w.frame(t);
    const { turns } = w.frame(8.5);
    expect(w.tape.stats.why).toBe('');
    expect(turns, 'said again').toBe(1);
    expect(w.gl.listed).toHaveLength(1);
    expect(w.gl.listed[0]![1], 'the place of the first eye').toBe(Math.round((8.5 - 0.03) * 1e6));
  });

  it('a picture that the page sends anew for each frame is there for both eyes', () => {
    const w = world({ live: true });
    for (let t = 0; t < 4; t++) w.frame(t);
    expect(w.frame(4.5).turns, 'said again').toBe(1);
  });

  it('a mirror shows each eye a picture of its own: the second eye gets the one that it has', () => {
    const w = world({ mirror: (eye) => glasses[eye]! }), old = [{}, {}];
    let glasses = old;
    for (let t = 0; t < 5; t++) w.frame(t);
    const { second, turns } = w.frame(5.5);
    expect(turns, 'said again').toBe(1);
    expect(second.at(-1)!.picture).toBe(old[1]);
    alike(second, w.truth());
    // Its size changes: other pictures, and three.js draws them until they have been seen.
    glasses = [{}, {}];
    (w.gl.deleteTexture as (t: object) => void)(old[0]!); (w.gl.deleteTexture as (t: object) => void)(old[1]!);
    for (let t = 6; t < 12; t++) expect(w.frame(t).second.at(-1)!.picture).toBe(glasses[1]);
    expect(w.frame(12).turns, 'said again').toBe(1);
    // Only the second eye's has become another one.
    (w.gl.deleteTexture as (t: object) => void)(glasses[1]!);
    glasses = [glasses[0]!, {}];
    for (let t = 13; t < 20; t++) expect(w.frame(t).second.at(-1)!.picture).toBe(glasses[1]);
    expect(w.frame(20).turns, 'said again').toBe(1);
  });

  it('and the matrix that says where in it, which we make for each eye, is the second one', () => {
    const spot = { value: new Matrix4() }, glasses = [{}, {}], w = world({ mirror: (eye) => glasses[eye]!, spot }), set = (t: number) => (i: number) => { spot.value = new Matrix4().makeRotationX(t + i * 0.3); };
    for (let t = 0; t < 5; t++) w.frame(t, set(t));
    for (const at of [5.5, 6.5, 6.5]) { // the last time three.js has told the card nothing new
      const { second, turns } = w.frame(at, set(at));
      expect(turns, 'said again').toBe(1);
      expect(second.at(-1)!.picture).toBe(glasses[1]);
      second.at(-1)!.numbers.textureMatrix!.forEach((n, k) => expect(n).toBeCloseTo(new Matrix4().makeRotationX(at + 0.3).elements[k]!, 5));
    }
    const still = w.frame(7.5, () => { spot.value = new Matrix4().makeRotationX(9); }); // one for both, now
    expect(still.second.at(-1)!.numbers.textureMatrix![5]).toBeCloseTo(Math.cos(9), 5);
  });

  it('a picture that is for one eye in one place and for both in another: three.js goes on drawing both', () => {
    const w = world({ mirror: (eye) => (eye ? {} : w.picture) });
    for (let t = 0; t < 8; t++) expect(w.frame(t).turns).toBe(2);
    expect(w.tape.stats.why).toMatch(/^each eye has a picture of its own/);
  });

  it('a number that nobody can tell from the first eye: three.js goes on drawing both', () => {
    const w = world({ odd: (n) => n * 0.37 });
    for (let t = 0; t < 8; t++) expect(w.frame(t).turns).toBe(2);
    expect(w.tape.stats).toMatchObject({ played: 0, why: 'glow: another number for each eye, no telling how' });
  });

  it('is compared again now and then, and given up when it no longer fits', () => {
    let off = 0;
    const w = world({ odd: (n) => off * n });
    for (let t = 0; t < 10; t++) w.frame(t);
    off = 1;
    let drawn = 0;
    for (let t = 0; t < 260; t++) drawn = w.frame(t).turns;
    expect(w.tape.stats.why).toMatch(/^glow/);
    expect(drawn).toBe(2);
  });

  it('a number of the page that becomes another for each eye, like the place of its sun, is compared at once', () => {
    let off = 0;
    const w = world({ odd: (n) => off * n });
    for (let t = 0; t < 10; t++) w.frame(t);
    expect(w.frame(10).turns, 'said again').toBe(1);
    off = 1;
    for (let t = 11; t < 30; t++) expect(w.frame(t, undefined, 1, 1).turns, 'both by three.js').toBe(2);
    expect(w.tape.stats.why).toMatch(/^glow/);
  });

  it('a thing that only one eye has met once does not end it', () => {
    const w = world();
    for (let t = 0; t < 260; t++) w.frame(t * 0.01, (i) => { if (t > 238 && t < 248) { if (i) w.places.pop(); else w.places[2] = new Matrix4(); } });
    expect(w.tape.stats.given, 'it was met').toBeGreaterThan(0);
    expect(w.frame(3).turns, 'said again').toBe(1);
  });

  it.each(['a map of shadows', 'a thing'])('%s that is drawn in every other picture does not keep the eyes being compared for ever', (what) => {
    const home = 0x8d40, maps = [{}, {}], blinks = { numbers: new Map<object, number[]>(), names: new Map<object, string>() };
    let t = 0, eye = 0;
    const w = world({ rows: (gl) => {
      const call = (n: string, ...a: unknown[]): unknown => (gl[n] as (...a: unknown[]) => unknown)(...a);
      if (what === 'a thing') { if (t % 2) return; w.renderer.state.useProgram(blinks); } else if (eye) return; else call('bindFramebuffer', home, maps[t % 2]);
      (gl.count as () => void)(); call('drawElements', 4, 3, 5123, 0);
      if (what !== 'a thing') call('bindFramebuffer', home, w.buffers[0]);
    } });
    w.renderer.info.programs.push({ program: blinks, getUniforms: () => ({ seq: [] }) } as never);
    for (; t < 100; t++) w.frame(t * 0.01, (i) => { eye = i; });
    expect(w.tape.stats.why).toBe('');
    expect(w.tape.stats.played).toBeGreaterThan(80);
    for (; t < 102; t++) { const { second, turns } = w.frame(t * 0.01, (i) => { eye = i; }); expect(turns, 'said again').toBe(1); alike(second, w.truth()); }
  });

  it('numbers that become others for each eye in every picture leave the second eye to three.js, and it is not compared for nothing', () => {
    const w = world();
    let t = 0;
    for (; t < 500; t++) w.frame(t * 0.01, undefined, 1, t);
    expect(w.tape.stats.played).toBe(0);
    expect(w.tape.stats.compared).toBeLessThan(30);
    expect(w.tape.stats.why).toContain('all the time');
    for (; t < 700; t++) w.frame(t * 0.01, undefined, 1, 500);
    expect(w.frame(7, undefined, 1, 500).turns, 'they no longer do: said again').toBe(1);
  });

  it('nor do things that have come in another order for one eye, but always another order does', () => {
    const shapes = [{}, {}], run = (from: number, to: number): ReturnType<typeof world> => {
      const w = world();
      for (let t = 0; t < 260; t++) w.frame(t * 0.01, (i) => (w.gl.bindVertexArray as (v: object) => void)(shapes[t > from && t < to ? i : 0]!));
      return w;
    };
    const once = run(238, 244), always = run(-1, 999);
    expect(once.tape.stats.why).toBe('');
    expect(once.tape.stats.given, 'it was met').toBeGreaterThan(0);
    expect(once.frame(3).turns, 'said again').toBe(1);
    expect(always.tape.stats.played).toBe(0);
    expect(always.tape.stats.why).toMatch(/is another one/);
  });

  it.each([[true, 1], [false, 2]])('solid things (%s) may come in another order for each eye: the picture is the same', (solid, turns) => {
    const w = world({ things: 5 }), call = (n: string, ...a: unknown[]): unknown => (w.gl[n] as (...a: unknown[]) => unknown)(...a);
    for (let t = 0; t < 12; t++) w.frame(t, (i) => {
      call('enable', 0xb71); call('depthMask', true); call('depthFunc', 0x203); call(solid ? 'disable' : 'enable', 0xbe2);
      w.places.splice(1, 3, ...(i ? [w.places[2]!, w.places[3]!, w.places[1]!] : [w.places[3]!, w.places[1]!, w.places[2]!])); // back again for the first one
    });
    const { second, turns: n } = w.frame(12), where = (all: Drawn[]): number[] => all.map((d) => Math.round(d.numbers.modelViewMatrix![12]! * 1e4)).sort((a, b) => a - b);
    expect(n).toBe(turns);
    expect(where(second)).toEqual(where(w.truth()));
  });

  it('nor does a part of a wood that is near enough for one eye only, or a question whether the sun is in view', () => {
    let more = 0;
    const w = world({ wood: (n) => 4096 + (n % 2) * more });
    for (let t = 0; t < 260; t++) { more = t > 238 && t < 244 ? 1024 : 0; w.frame(t * 0.01); }
    expect(w.tape.stats.why).toBe('');
    expect(w.tape.stats.given, 'it was met').toBeGreaterThan(0);
    expect(w.frame(3).turns, 'said again').toBe(1);
  });

  it.each([[false, 1], [true, 2]])('a wood that picks its parts by the camera picks once for both eyes, unless it tells its shader about the camera (%s)', (tells, turns) => {
    const seen = { value: 0 }, wood = new Object3D(), w = world({ wood: () => count, forest: wood, seen });
    let count = 0;
    wood.onBeforeRender = (_r, _s, c) => { count = 4096 + Math.round((c.position.x + c.matrixWorld.elements[12]! + c.projectionMatrix.elements[8]!) * 1000); if (tells) seen.value = c.position.x; };
    for (let t = 0; t < 12; t++) w.frame(t);
    expect(w.frame(13).turns).toBe(turns);
  });

  it('but always another part for each eye does', () => {
    const w = world({ wood: (n) => 4096 + (n % 2) * 1024 });
    for (let t = 0; t < 30; t++) w.frame(t);
    expect(w.tape.stats.played).toBe(0);
    expect(w.tape.stats.why).toMatch(/has more for one eye/);
  });

  it('a row of houses that only the second eye shows, by a ball that is an old one, is in what is said again', () => {
    const row = new Mesh(new BoxGeometry(), new MeshBasicMaterial()), shown: boolean[] = [];
    row.geometry.boundingSphere = new Sphere(new Vector3(-20, 0, 40), 42.5);
    const wide = (l: number, r: number): Matrix4 => new Matrix4().makePerspective(l * 0.1, r * 0.1, 0.1, -0.14, 0.1, 100), lenses = [wide(-1.38, 0.84), wide(-0.84, 1.38)];
    const looks = (c: PerspectiveCamera): void => { shown.push(!row.frustumCulled || new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)).intersectsObject(row)); };
    const w = world({ forest: row, looks, lenses });
    for (let t = 0; t < 6; t++) w.frame(0);
    expect(shown.every(Boolean)).toBe(true);
    shown.length = 0; w.truth();
    expect(shown).toEqual([true]);
    expect(row.frustumCulled).toBe(true);
  });

  it('three.js puts things in the order that the first eye has by itself: also a floor whose middle is just behind it', () => {
    const orders = [false, true].map((alone) => {
      const order: boolean[] = [];
      const depth = (c: PerspectiveCamera, z: number): number => new Vector3(0, -1, z).applyMatrix4(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)).z;
      const w = world({ looks: (c) => { order.push(depth(c, 0.02) > depth(c, -5)); } });
      for (let t = 0; t < 6; t++) { if (alone) w.truth(); else w.frame(0); }
      return order;
    });
    expect(new Set(orders[0])).toEqual(new Set(orders[1]));
  });

  it('a number that three.js has sent before anybody listened, and tells anew in the middle of a picture', () => {
    const w = world({ before: () => 0.5 });
    for (let t = 0; t < 4; t++) w.frame(t);
    expect(w.tape.stats.played).toBe(1);
    w.glow((i) => (i ? 0.2 : 0.5)); // something else comes into view
    const { second, turns } = w.frame(4);
    expect(turns).toBe(1);
    expect(second.map((d) => d.numbers.glow![0])).toEqual([0.5, 0.2, 0.2]);
    alike(second, w.truth());
  });

  it('a way of blending that was there before anybody listened, and changes in the middle of a picture', () => {
    const w = world({ before: () => 0.5 }), blends: unknown[] = [];
    for (let t = 0; t < 4; t++) w.frame(t);
    w.glow((i) => { if (i === 1) (w.gl.blendFunc as (a: number, b: number) => void)(1, 1); return 0.5; });
    w.gl.onDraw = () => blends.push(w.gl.blended);
    w.frame(4);
    expect(blends.slice(-3)).toEqual(['770,771,1,771', '1,1,1,1', '1,1,1,1']);
  });

  it('two rows of houses that share one shape: the first of them stands where it stood, also if three.js had nothing to say about it', () => {
    for (const heard of [true, false]) {
      let rows: ReturnType<typeof rowsOn> | null = null;
      const w = world({ rows: (gl) => (rows ??= rowsOn(gl, heard)).draw() });
      for (let t = 0; t < 4; t++) w.frame(t);
      expect(w.tape.stats.played).toBe(1);
      const r = rows!;
      // As a rule the second row is the last one that was drawn. Now it is the first, as after a picture with the first one only.
      r.order = [0]; r.draw(); r.order = [0, 1];
      const from = r.stood.length;
      expect(w.frame(4).turns).toBe(1);
      expect(r.stood.slice(from), heard ? 'heard' : 'asked').toEqual(['row 0', 'row 1', 'row 0', 'row 1']);
      r.order = [1, 0]; // and three.js finds the shape as it believes it to be
      const next = r.stood.length;
      w.truth();
      expect(r.stood.slice(next)).toEqual(['row 1', 'row 0']);
    }
  });

  it('what is said about a shape after the first eye stays said', () => {
    let rows: ReturnType<typeof rowsOn> | null = null;
    const w = world({ rows: (gl) => (rows ??= rowsOn(gl, true)).draw() });
    for (let t = 0; t < 4; t++) w.frame(t);
    const r = rows!, from = r.stood.length;
    w.frame(4, (i) => { if (i) { r.order = [0]; r.draw(); r.order = [0, 1]; } }); // the page's own picture between the eyes
    expect(r.stood.slice(from)).toEqual(['row 0', 'row 1', 'row 0', 'row 0', 'row 1']);
    expect(r.now()).toBe('row 0');
  });

  it('three.js finds the card as it believes it to be', () => {
    const w = world();
    for (let t = 0; t < 5; t++) w.frame(t);
    expect(w.tape.stats.played).toBeGreaterThan(0);
    expect(w.gl.now.into).toBe(w.buffers[1]);
    expect(w.gl.now.program).toBe(w.believed());
    expect(w.gl.now.pictures.get(0)).toBe(w.picture);
    w.tape.dispose();
    expect(w.frame(6).turns, 'after its end').toBe(2);
  });
});
