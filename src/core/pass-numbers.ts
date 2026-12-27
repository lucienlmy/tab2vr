// A page may draw one world several times in a frame, and give the shaders of its things other numbers and pictures for each time: how large
// this picture is, what is behind the glass, whether there is a window into another world yet. Drawn again for the second eye, all of these
// draws would get what the last one has left. So what changes between two draws of a world is noted for each of them.

interface Uniform { value: unknown }
/** `pass`: from here. Not each world that is given it reads it. `own`: the page's own object, where `value` stood. */
export interface Given { uniform: Uniform; value: unknown; own?: unknown; pass?: boolean }
interface Numbers { clone(): Numbers; copy(from: unknown): unknown; x?: number; y?: number; z?: number; w?: number; r?: number; g?: number; b?: number; isTexture?: boolean }
/** `was`: what they were for the last draw. `moving`: those that have ever been another between two draws. `draws`: what is noted for each draw of this frame. */
interface World { uniforms: Uniform[]; was: unknown[]; moving: Set<Uniform>; left: number; frame: number; draws: Given[][] }

const LOOK = 60; // frames: so often it is looked for new things in the world
const LEFT_OUT = Symbol('neither a number nor a picture');

const isShort = (v: object): boolean => { const o = v as Record<string, unknown>; return !!(o['isVector2'] || o['isVector3'] || o['isVector4'] || o['isColor']) && typeof o['clone'] === 'function'; };

function held(v: unknown): unknown {
  if (typeof v !== 'object' || !v || (v as Numbers).isTexture) return v;
  return isShort(v) ? (v as Numbers).clone() : LEFT_OUT; // long ones say where things are and how the camera stands: each eye has its own way to those
}

const isOwn = (v: unknown): boolean => typeof v === 'object' && !!v && isShort(v);
const givenOf = (uniform: Uniform, value: unknown): Given => ({ uniform, value, ...(isOwn(value) && isOwn(uniform.value) && { own: uniform.value }), pass: true });

function same(was: unknown, now: unknown): boolean {
  if (was === now || was === LEFT_OUT) return true;
  if (typeof was !== 'object' || typeof now !== 'object' || !was || !now) return Number.isNaN(was) && Number.isNaN(now);
  const a = was as Numbers, b = now as Numbers;
  return !a.isTexture && !b.isTexture && isShort(b) && a.x === b.x && a.y === b.y && a.z === b.z && a.w === b.w && a.r === b.r && a.g === b.g && a.b === b.b;
}

export class PassNumbers {
  private readonly worlds = new WeakMap<object, World>();
  private now = new Set<World>();
  private frame = 0;

  /** `ours`: this is about the camera, and each eye gets its own one in another way. */
  constructor(private readonly ours: (value: unknown) => boolean) {}

  begin(): void { this.frame++; this.now.clear(); }

  /** The page is about to draw `world`. `given`: takes what this draw has to have. `find`: what the shaders in there are given. */
  note(world: object, given: Given[], find: () => Uniform[]): void {
    let w = this.worlds.get(world);
    if (w?.frame === this.frame) this.compare(w);
    else {
      if (!w || w.left-- <= 0) this.worlds.set(world, (w = { uniforms: find(), was: [], moving: w?.moving ?? new Set(), left: LOOK, frame: 0, draws: [] }));
      w.frame = this.frame;
      w.draws = [];
      for (let i = 0; i < w.uniforms.length; i++) if (!same(w.was[i], w.uniforms[i]!.value) || !(i in w.was) || w.was[i] === LEFT_OUT) w.was[i] = held(w.uniforms[i]!.value);
      this.now.add(w);
    }
    for (const uniform of w.moving) if (!this.ours(uniform.value)) { const value = held(uniform.value); if (value !== LEFT_OUT) given.push(givenOf(uniform, value)); }
    w.draws.push(given);
  }

  /** The page's frame is over, and what it has left behind is what a draw once more would find. */
  end(): void { for (const w of this.now) this.compare(w); this.now.clear(); }

  private compare(w: World): void {
    for (let i = 0; i < w.uniforms.length; i++) {
      const uniform = w.uniforms[i]!, was = w.was[i], { value } = uniform;
      if (same(was, value)) continue;
      w.was[i] = held(value);
      if (w.moving.has(uniform)) continue;
      w.moving.add(uniform);
      if (!this.ours(value)) for (const given of w.draws) given.push(givenOf(uniform, was)); // it was that for all of them so far
    }
  }
}
