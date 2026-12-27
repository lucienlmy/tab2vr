// What a page lets its draws change: colours, depth, stencil. For a mask it draws a shape into the stencil only, and then what is to be seen
// inside of it. It tells the renderer so between two draws, and locks that, so that no material takes it back. The other eye needs the same.
import type { WebGLRenderer } from './three';

type Args = readonly number[];
interface Buffer { setLocked(on: boolean): void; setMask(mask: boolean | number): void; reset?(): void }
interface Stencil extends Buffer { setTest(on: boolean): void; setFunc(...a: Args): void; setOp(...a: Args): void; setClear(n: number): void }
interface Buffers { color: Buffer; depth: Buffer; stencil: Stencil }
/** Only what is locked: the rest is set anew by each material. */
export interface Locks { color?: boolean; depth?: boolean; stencil?: { test: boolean; mask: number; func: Args | null; op: Args | null; clear: number } }

const ALL = 0xffffffff;

export class BufferLocks {
  private readonly buffers: Buffers | undefined;
  private readonly gl: WebGL2RenderingContext;
  private readonly undo: Array<() => void> = [];
  private locks: Locks = {};
  private func: Args | null = null;
  private op: Args | null = null;
  private clear = 0;
  /** We set it ourselves. */
  private ours = false;

  constructor(renderer: WebGLRenderer) {
    this.gl = renderer.getContext?.() as WebGL2RenderingContext;
    const buffers = (renderer as unknown as { state?: { buffers?: Buffers } }).state?.buffers;
    if (!this.gl || !buffers?.color?.setLocked || !buffers.depth?.setLocked || !buffers.stencil?.setLocked) return;
    this.buffers = buffers;
    const { gl } = this, { color, depth, stencil } = buffers;
    // Read once for a lock, not for a draw; the browser knows these without the graphics card.
    this.watch(color, 'setLocked', (on) => { this.lock('color', !!on && !!(gl.getParameter(gl.COLOR_WRITEMASK) as boolean[])[0]!, !!on); });
    this.watch(depth, 'setLocked', (on) => { this.lock('depth', !!on && !!gl.getParameter(gl.DEPTH_WRITEMASK), !!on); });
    this.watch(stencil, 'setLocked', (on) => {
      this.lock('stencil', { test: !!on && gl.isEnabled(gl.STENCIL_TEST), mask: on ? gl.getParameter(gl.STENCIL_WRITEMASK) as number : ALL, func: this.func, op: this.op, clear: this.clear }, !!on);
    });
    this.watch(stencil, 'setFunc', (...a) => { this.func = a as number[]; this.change({ func: this.func }); });
    this.watch(stencil, 'setOp', (...a) => { this.op = a as number[]; this.change({ op: this.op }); });
    this.watch(stencil, 'setClear', (n) => { this.clear = n as number; this.change({ clear: this.clear }); });
    for (const k of ['color', 'depth', 'stencil'] as const) if (buffers[k].reset) this.watch(buffers[k], 'reset', () => { this.lock(k, false, false); });
  }

  /** Never changed later. Null: nothing is locked. */
  get now(): Locks | null { return Object.keys(this.locks).length ? this.locks : null; }

  /** As it was for a draw of the page's. */
  set(to: Locks | null): void {
    const { buffers, now } = this;
    if (!buffers || to === now) return;
    const { color, depth, stencil } = buffers, s = to?.stencil;
    this.ours = true;
    try {
      for (const b of [color, depth, stencil]) b.setLocked(false);
      color.setMask(to?.color ?? true);
      depth.setMask(to?.depth ?? true);
      stencil.setTest(s?.test ?? false);
      stencil.setMask(s?.mask ?? ALL);
      if (s?.func) stencil.setFunc(...s.func);
      if (s?.op) stencil.setOp(...s.op);
      stencil.setClear(s?.clear ?? 0);
      if (to?.color !== undefined) color.setLocked(true);
      if (to?.depth !== undefined) depth.setLocked(true);
      if (s) stencil.setLocked(true);
    } finally { this.ours = false; }
    this.locks = to ?? {};
  }

  dispose(): void { for (const f of this.undo.splice(0)) f(); }

  private lock<K extends keyof Locks>(what: K, as: Locks[K], on: boolean): void {
    const { [what]: _, ...rest } = this.locks;
    this.locks = on ? { ...rest, [what]: as } : rest;
  }

  /** The page changes it while it is locked: the next step is to draw outside of the mask. */
  private change(how: Partial<NonNullable<Locks['stencil']>>): void {
    if (this.locks.stencil) this.locks = { ...this.locks, stencil: { ...this.locks.stencil, ...how } };
  }

  private watch<T extends object>(of: T, name: keyof T & string, told: (...args: unknown[]) => void): void {
    const all = of as Record<string, unknown>, was = all[name] as (...args: unknown[]) => unknown, self = this;
    const mine = all[name] = function (this: unknown, ...args: unknown[]) {
      const out = was.apply(this, args);
      if (!self.ours) told(...args);
      return out;
    };
    this.undo.push(() => { if (all[name] === mine) all[name] = was; });
  }
}
