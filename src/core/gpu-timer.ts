// How long the graphics card works on a frame. The script and the card work side by side, and the slower of them sets the pace:
// without this number a slow card and a slow script look the same in the report.
type Gl = WebGL2RenderingContext;
const TIME_ELAPSED = 0x88bf, DISJOINT = 0x8fbb, CURRENT = 0x8865, RESULT = 0x8866, AVAILABLE = 0x8867;
const READS = ['readPixels', 'getBufferSubData', 'finish'] as const; // the script stands still in these until the card is done
const EVERY = 8, OFTEN = 3; // frames: a sample now and then is enough

export class GpuTimer {
  private readonly on: boolean;
  private query: WebGLQuery | null = null;
  private running = false;
  private menu = false;
  private frame = 0;
  private asked = 0;
  /** ms from `begin` to `end`, without those in which the script stood still for the card. */
  private handing = 0;
  private stood = 0;
  private readonly undo: Array<() => void> = [];

  /** `note`: gets the ms of a frame, whether it showed a menu, how many ms after the start of that frame the card was done with it, and how many the script took to hand it over. */
  constructor(private readonly gl: Gl, private readonly note: (ms: number, menu: boolean, after: number, handing: number) => void) {
    // Browsers that hide the card may not have it.
    this.on = typeof gl.createQuery === 'function' && !!gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (this.on) for (const name of READS) this.watch(name);
  }

  /** `eager`: somebody is waiting for the number. */
  begin(menu: boolean, eager = false): void {
    if (!this.on) return;
    this.read();
    // Only one can run at a time, and the page's own comes first.
    if (this.query || ++this.frame % (eager ? OFTEN : EVERY) || this.gl.getQuery(TIME_ELAPSED, CURRENT)) return;
    this.query = this.gl.createQuery();
    if (!this.query) return;
    this.menu = menu;
    this.asked = performance.now();
    this.stood = 0;
    this.gl.beginQuery(TIME_ELAPSED, this.query);
    this.running = true;
  }

  end(): void {
    if (!this.running) return;
    this.running = false;
    this.gl.endQuery(TIME_ELAPSED);
    this.handing = performance.now() - this.asked - this.stood;
  }

  dispose(): void {
    this.end();
    if (this.query) this.gl.deleteQuery(this.query);
    this.query = null;
    for (const undo of this.undo.splice(0)) undo();
  }

  private watch(name: (typeof READS)[number]): void {
    const all = this.gl as unknown as Record<string, (...args: unknown[]) => unknown>, was = all[name], own = Object.getOwnPropertyDescriptor(all, name);
    if (typeof was !== 'function') return;
    const mine = all[name] = (...args) => {
      if (!this.running) return was.apply(this.gl, args);
      const from = performance.now();
      try { return was.apply(this.gl, args); } finally { this.stood += performance.now() - from; }
    };
    this.undo.push(() => {
      if (all[name] !== mine) return; // someone else has wrapped it since
      if (own) Object.defineProperty(all, name, own); else delete all[name];
    });
  }

  private read(): void {
    const { gl, query } = this;
    if (!query || !gl.getQueryParameter(query, AVAILABLE)) return;
    // The card has changed its pace meanwhile: the number means nothing.
    if (!gl.getParameter(DISJOINT)) this.note((gl.getQueryParameter(query, RESULT) as number) / 1e6, this.menu, performance.now() - this.asked, this.handing);
    gl.deleteQuery(query);
    this.query = null;
  }
}
