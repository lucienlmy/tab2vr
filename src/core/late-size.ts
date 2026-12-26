// Pages that only take note of a new window, and work their size out at the start of a later frame of their own. By then their window is the
// monitor's again, and each eye would get a picture as small as that. They are told once more, and their next frame sees the size of an eye.
import type { WebGLRenderer } from './three';

const LASTS = 1000; // ms: a page that has gone back to another size sooner than that works it out in every frame
const TRIES = 3; // so often in a row

export class LateSize {
  private depth = 0;
  private telling = 0;
  /** The page has set a size while it was told one. */
  private answered = false;
  private wrong = false;
  private told = -Infinity;
  private tries = 0;
  private late = false;
  private readonly restore: Array<() => void> = [];

  constructor(renderer: WebGLRenderer, private readonly now: () => number) {
    const r = renderer as unknown as Record<string, unknown>;
    for (const name of ['setSize', 'setDrawingBufferSize']) {
      const own = Object.getOwnPropertyDescriptor(r, name), run = r[name] as ((...args: unknown[]) => unknown) | undefined;
      if (!run) continue;
      const self = this, mine = r[name] = function (this: unknown, ...args: unknown[]) {
        if (!self.depth) self.heard();
        self.depth++; // one calls the other
        try { return run.apply(this, args); } finally { self.depth--; }
      };
      this.restore.push(() => { if (r[name] !== mine) return; if (own) Object.defineProperty(r, name, own); else delete r[name]; });
    }
  }

  private heard(): void {
    if (this.telling) { this.answered = true; return; }
    if (this.tries >= TRIES || (this.answered && !this.late)) return; // one that answers at once has reasons of its own for another size later
    this.tries = this.late && this.now() - this.told < LASTS ? this.tries + 1 : 0;
    this.late = this.tries < TRIES;
    this.wrong = this.late;
  }

  /** `run` tells the page a size, or lets it work on one that it has been told. */
  tell(run: () => void): void {
    this.telling++;
    try { run(); } finally { this.telling--; }
  }

  /** Before the page is told anew. */
  begin(): void { this.answered = this.wrong = false; this.told = this.now(); }

  /** It has been told, but will answer in its next frame. */
  get waits(): boolean { return this.late && !this.answered; }

  /** Its size is that of its window: it has to be told once more. */
  get astray(): boolean { return this.wrong; }

  dispose(): void { for (const back of this.restore.splice(0)) back(); }
}
