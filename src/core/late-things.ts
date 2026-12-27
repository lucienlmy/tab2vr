// WebGPU: a thing the player sees gets another material (the near moss for the far moss), and the shader of it has to be built. three.js asks for
// that in the middle of the picture, and the browser holds up the whole page until it is done: a fifth of a second, or two, in which the headset
// gets no picture at all. Here the shader is built aside, and until it is there the thing is drawn with the material it had. Only a thing that has
// such a material may wait: a new one would be missing from the picture (the grass around the player), so it is built at once, as before. So is one
// that was out of the picture: a game keeps its enemies and bullets and shows them again as others. The steps of the picture (glow, blur) are one
// sheet that gets a material for each step: the one it had is another step, so what gets two materials in one frame never waits.
interface Drawn { object?: object | null; pipeline?: object | null }
export interface LateBuilder {
  createRenderPipeline?(drawn: Drawn, promises?: Array<Promise<unknown>> | null): unknown;
  draw(drawn: Drawn, info: unknown): void;
}
interface Placed { isBundleGroup?: boolean; parent?: Placed | null }
/** Is it drawn from a recording? What is recorded stays: the earlier material would be there for good. */
const recorded = (object: Placed): boolean => { for (let o: Placed | null | undefined = object; o; o = o.parent) if (o.isBundleGroup) return true; return false; };
interface Coat { addEventListener?(type: 'dispose', f: () => void): void }
type DrawArgs = [object: object, scene: unknown, camera: unknown, geometry: unknown, material: Coat, group: unknown, ...rest: unknown[]];
/** What a thing was drawn with. `asked`, `at`: the material the page last wanted, and the frame. `many`: two of them in one frame. */
interface Worn { coat: Coat | null; asked: Coat; at: number; many: boolean }
/** Frames of the headset a thing may be missing from (the page may draw every other one) and still be the thing the player is looking at. */
const GAP = 2;
/** The renderer of three.js, as far as it is needed here. */
export interface LateRenderer { renderObject?(...args: DrawArgs): void }

export class LateThings {
  /** Pipelines that are being built, and what asked for them. */
  private readonly waiting = new Map<object, Drawn>();
  private readonly worn = new WeakMap<object, Worn>();
  /** Materials that are listened to: false when the page has thrown them away. */
  private readonly alive = new WeakMap<Coat, boolean>();
  /** An earlier material for the thing that is being drawn. Without one nothing waits. */
  private spare: Coat | null = null;
  private drew = false;
  readonly told = { late: 0, longest: 0, before: 0 };
  private readonly back: () => void = () => {};

  /** `ours`: is this drawn for the headset? `frame`: the number of the headset's frame. */
  constructor(backend: LateBuilder, renderer: LateRenderer, private readonly ours: () => boolean, private readonly now: () => number, private readonly frame: () => number) {
    const { createRenderPipeline: build, draw } = backend, one = renderer.renderObject, self = this;
    if (!build || !one) return;
    const own = (['createRenderPipeline', 'draw'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(backend, k)] as const);
    const ownOne = Object.getOwnPropertyDescriptor(renderer, 'renderObject');
    let over = false;
    const atOnce = (): void => { for (const [pipeline, drawn] of [...self.waiting]) { self.waiting.delete(pipeline); build.call(backend, drawn, null); } };
    const mine = {
      createRenderPipeline(this: LateBuilder, drawn: Drawn, promises?: Array<Promise<unknown>> | null): unknown {
        const { pipeline } = drawn;
        if (over || promises || !self.spare || !pipeline) return build.call(this, drawn, promises);
        const all: Array<Promise<unknown>> = [], t = self.now(), done = (): void => {
          self.waiting.delete(pipeline);
          self.told.longest = Math.max(self.told.longest, Math.round(self.now() - t));
        };
        self.waiting.set(pipeline, drawn);
        self.told.late++;
        const result = build.call(this, drawn, all);
        void Promise.all(all).then(done, done);
        return result;
      },
      draw(this: LateBuilder, drawn: Drawn, info: unknown): void {
        if (!over && self.waiting.size && drawn.pipeline && self.waiting.has(drawn.pipeline)) return; // older three.js asks for the draw without looking whether the shader is there
        self.drew = true;
        draw.call(this, drawn, info);
      },
    };
    const drawOne = function (this: LateRenderer, ...args: DrawArgs): void {
      if (over || !self.ours()) { one.apply(this, args); return; }
      const [object, , , , material, group] = args, worn = group || (object as { isQuadMesh?: boolean }).isQuadMesh ? null : self.wants(object, material), had = worn && !worn.many ? worn.coat : null, was = [self.spare, self.drew] as const;
      self.spare = had && had !== material && self.alive.get(had) && !recorded(object) ? had : null;
      self.drew = false;
      try {
        one.apply(this, args);
        if (self.drew) { if (worn && worn.coat !== material) self.wears(worn, material); }
        else if (self.waiting.size) {
          if (self.spare) { args[4] = self.spare; self.spare = null; self.told.before++; }
          else atOnce(); // it takes the shader that another thing waits for
          one.apply(this, args);
        }
      } finally { [self.spare, self.drew] = was; }
    };
    Object.assign(backend, mine);
    renderer.renderObject = drawOne;
    this.back = () => {
      over = true;
      atOnce();
      if (renderer.renderObject === drawOne) { if (ownOne) Object.defineProperty(renderer, 'renderObject', ownOne); else delete renderer.renderObject; }
      for (const [k, d] of own) if (backend[k] === mine[k]) { if (d) Object.defineProperty(backend, k, d); else delete (backend as Partial<LateBuilder>)[k]; }
    };
  }

  dispose(): void { this.back(); }

  /** The page wants the thing drawn with this material, now. */
  private wants(object: object, material: Coat): Worn {
    const at = this.frame(), worn = this.worn.get(object);
    if (!worn) { const fresh = { coat: null, asked: material, at, many: false }; this.worn.set(object, fresh); return fresh; }
    if (worn.at === at) worn.many ||= worn.asked !== material;
    else if (at - worn.at > GAP) worn.coat = null;
    worn.asked = material;
    worn.at = at;
    return worn;
  }

  private wears(worn: Worn, material: Coat): void {
    worn.coat = material;
    if (this.alive.has(material)) return;
    this.alive.set(material, !!material.addEventListener);
    material.addEventListener?.('dispose', () => this.alive.set(material, false));
  }
}
