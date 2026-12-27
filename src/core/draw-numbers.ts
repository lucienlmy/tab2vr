// A page that blurs what moves draws its world once more with one shader for everything, and gives that shader other numbers just before each
// thing is drawn: where it was in the last frame, and how it stood. Right after that draw the page writes down where everything is now, for its
// next frame. Drawn again for the other eye by then, nothing would have moved: that eye would see people sharp that the first one sees blurred.
// So what the shader was given for each thing is noted, and given again.
import type { Material, Object3D } from './three';

interface Uniform { value: unknown }
type Hooked = Omit<Material, 'onBeforeRender'> & { uniforms?: Record<string, Uniform>; uniformsNeedUpdate?: boolean; onBeforeRender?: (...args: unknown[]) => void };
interface Copyable { clone(): unknown; copy(o: unknown): unknown }
/** `live`: the page has made it of its camera, and each eye gets its own. */
interface Given { uniform: Uniform; value: unknown; live: ((eye: number) => unknown) | null }
export type Drawn = Map<object, Given[]>;

const isList = (v: unknown): v is Float32Array => ArrayBuffer.isView(v) && !(v instanceof DataView);
const isCopyable = (v: unknown): v is Copyable => typeof v === 'object' && !!v && !(v as { isTexture?: boolean }).isTexture && typeof (v as Copyable).clone === 'function' && typeof (v as Copyable).copy === 'function';
const kept = (v: unknown): unknown => (isList(v) ? v.slice() : isCopyable(v) ? v.clone() : Array.isArray(v) ? v.map(kept) : v);

/** three.js calls this of the material right after the page's own one of the thing. */
function during(m: Hooked, then: (thing: Object3D) => void, draw: () => void): void {
  const had = Object.getOwnPropertyDescriptor(m, 'onBeforeRender'), before = m.onBeforeRender;
  m.onBeforeRender = function (this: unknown, ...args) {
    before?.apply(this, args);
    const thing = args[4] as Object3D | undefined;
    if (thing && Object.hasOwn(thing, 'onBeforeRender')) then(thing);
  };
  try { draw(); } finally { if (had) Object.defineProperty(m, 'onBeforeRender', had); else delete (m as Partial<Hooked>).onBeforeRender; }
}

/** The one shader for all of a world, if it has numbers of the page's own. */
export function shared(material: unknown): Hooked | null {
  const m = material as Hooked | null | undefined;
  return m?.uniforms && Object.keys(m.uniforms).length ? m : null;
}

/** The page's own draw. `live`: how the page has made this number of its camera, asked in the middle of the draw. */
export function noteNumbers(m: Hooked, live: ((value: unknown) => ((eye: number) => unknown) | null) | null, draw: () => void): Drawn {
  const all: Drawn = new Map(), uniforms = Object.values(m.uniforms!).filter((u) => u && 'value' in u);
  during(m, (thing) => {
    if (!all.has(thing)) all.set(thing, uniforms.map((uniform) => { const { value } = uniform, own = live?.(value) ?? null; return { uniform, live: own, value: own ? null : kept(value) }; }));
  }, draw);
  return all;
}

/** The same draw for another eye. */
export function giveNumbers(m: Hooked, all: Drawn, eye: number, draw: () => void): void {
  const own = Object.values(m.uniforms!).filter((u) => u && 'value' in u).map((u) => [u, u.value] as const);
  try {
    during(m, (thing) => {
      for (const { uniform, value, live } of all.get(thing) ?? []) uniform.value = live ? live(eye) : value;
      m.uniformsNeedUpdate = true;
    }, draw);
  } finally { for (const [u, value] of own) u.value = value; }
}
