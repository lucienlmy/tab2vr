// The shape of a thing is told to the card once, and stays there: which numbers are its corners, and which say where each of a row of it stands.
// But two rows of houses with the same corners share one shape in three.js up to r17x, and it tells anew only what is another one than for the
// last row drawn. If that was the first of them already, nothing is said before it: said again, it would find the places of the second row there.
// So what a shape was when it was first drawn in a tape is kept, and put back before the tape is said again.
type Call = (...args: unknown[]) => unknown;
/** One thing that a shape says. `buffer`: the one that was on when it was said, undefined: it does not matter. */
interface Said { name: string; args: unknown[]; buffer: unknown }
interface Part { shape: Shape; key: number; now: Said | null; stamp: number }
interface Shape { /** null: the one that is there without any */ id: object | null; /** made since we listen: what we have not heard has not been said */ fresh: boolean; gone: boolean; drawn: number; parts: Map<number, Part> }

const ARRAY_BUFFER = 0x8892, ELEMENTS = 0x8893, INDEX = -1;
/** What of a corner's number a call says: the place it is read from, how often the next one is taken, whether it is read at all. */
const PLACE = 0, STEP = 1, READ = 2, WHAT: Record<string, number> = { vertexAttribPointer: PLACE, vertexAttribIPointer: PLACE, vertexAttribDivisor: STEP, enableVertexAttribArray: READ, disableVertexAttribArray: READ };

/** Nothing is read by a shape that has just been made. */
const asMade = (key: number): Said | null => {
  if (key === INDEX) return { name: 'bindBuffer', args: [ELEMENTS, null], buffer: undefined };
  const at = key >> 2, what = key & 3;
  return what === READ ? { name: 'disableVertexAttribArray', args: [at], buffer: undefined } : what === STEP ? { name: 'vertexAttribDivisor', args: [at, 0], buffer: undefined } : null;
};

export class ShapesKept {
  private readonly shapes = new WeakMap<object, Shape>();
  private readonly bare: Shape = { id: null, fresh: false, gone: false, drawn: 0, parts: new Map() };
  private on: Shape = this.bare;
  private buffer: unknown;
  private stamp = 0;
  private state: 'idle' | 'tape' | 'after' = 'idle';
  private readonly before: Array<[Part, Said]> = [];
  private readonly later = new Set<Part>();

  /** `own`: the card itself, by the name of the call. */
  constructor(private readonly gl: WebGL2RenderingContext, private readonly own: (name: string) => Call) {
    this.buffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
    this.bind(gl.getParameter(gl.VERTEX_ARRAY_BINDING) as object | null);
  }

  /** A new tape begins. */
  start(): void { this.stamp++; this.state = 'tape'; this.before.length = 0; this.later.clear(); }
  /** It has ended, and others go on. */
  end(): void { this.state = 'after'; }

  made(id: object | null): void { if (id) this.shapes.set(id, { id, fresh: true, gone: false, drawn: 0, parts: new Map() }); }
  deleted(id: object | null): void { const s = id && this.shapes.get(id); if (s) { s.gone = true; if (this.on === s) this.on = this.bare; } }
  bind(id: object | null): void {
    let s = id ? this.shapes.get(id) : this.bare;
    if (!s) this.shapes.set(id!, s = { id, fresh: false, gone: false, drawn: 0, parts: new Map() });
    this.on = s;
  }

  draw(): void { this.on.drawn = this.stamp; }

  /** Before the card hears it. */
  bindBuffer(target: number, buffer: unknown): void {
    if (target === ARRAY_BUFFER) this.buffer = buffer;
    else if (target === ELEMENTS) this.tell(INDEX, { name: 'bindBuffer', args: [ELEMENTS, buffer], buffer: undefined });
  }

  /** Before the card hears it. */
  say(name: string, args: unknown[]): void {
    const what = WHAT[name];
    if (what !== undefined) this.tell((args[0] as number) * 4 + what, { name, args, buffer: what === PLACE ? this.buffer : undefined });
  }

  private tell(key: number, now: Said): void {
    const { on, state } = this;
    let part = on.parts.get(key);
    if (!part) on.parts.set(key, part = { shape: on, key, now: null, stamp: 0 });
    if (state !== 'idle') {
      if (part.stamp !== this.stamp) {
        part.stamp = this.stamp;
        if (on.drawn === this.stamp) { const was = part.now ?? (on.fresh ? asMade(key) : this.ask(key)); if (was) this.before.push([part, was]); }
      }
      if (state === 'after') this.later.add(part);
    }
    part.now = now;
  }

  /** Said before anybody listened: the card knows. The shape is on. */
  private ask(key: number): Said | null {
    const { gl } = this;
    if (key === INDEX) return { name: 'bindBuffer', args: [ELEMENTS, gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING)], buffer: undefined };
    const at = key >> 2, get = (n: number): unknown => gl.getVertexAttrib(at, n);
    if ((key & 3) === STEP) return { name: 'vertexAttribDivisor', args: [at, get(gl.VERTEX_ATTRIB_ARRAY_DIVISOR)], buffer: undefined };
    if ((key & 3) === READ) return { name: get(gl.VERTEX_ATTRIB_ARRAY_ENABLED) ? 'enableVertexAttribArray' : 'disableVertexAttribArray', args: [at], buffer: undefined };
    const buffer = get(gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING), size = get(gl.VERTEX_ATTRIB_ARRAY_SIZE), type = get(gl.VERTEX_ATTRIB_ARRAY_TYPE), stride = get(gl.VERTEX_ATTRIB_ARRAY_STRIDE), from = gl.getVertexAttribOffset(at, gl.VERTEX_ATTRIB_ARRAY_POINTER);
    if (!buffer) return null; // nothing was read from there
    return get(gl.VERTEX_ATTRIB_ARRAY_INTEGER) ? { name: 'vertexAttribIPointer', args: [at, size, type, stride, from], buffer } : { name: 'vertexAttribPointer', args: [at, size, type, get(gl.VERTEX_ATTRIB_ARRAY_NORMALIZED), stride, from], buffer };
  }

  /** As it was when the tape's first draws were made. */
  back(): void { this.put(this.before); }
  /** What has been said since the tape ended. */
  again(): void { if (this.later.size) this.put([...this.later].map((p) => [p, p.now!])); }

  /** Leaves the shape and the buffer on that three.js believes to be. */
  private put(all: ReadonlyArray<readonly [Part, Said]>): void {
    if (!all.length) return;
    const { own } = this, bind = own('bindVertexArray'), buffer = own('bindBuffer');
    let on: Shape | null = null, from: unknown; // which one is on here is not known: a tape has just been said
    for (const [{ shape }, said] of all) {
      if (shape.gone) continue;
      if (shape !== on) bind((on = shape).id);
      if (said.buffer !== undefined && said.buffer !== from) buffer(ARRAY_BUFFER, from = said.buffer);
      own(said.name)(...said.args);
    }
    if (on && on !== this.on) bind(this.on.id);
    if (from !== undefined && from !== this.buffer) buffer(ARRAY_BUFFER, this.buffer);
  }
}
