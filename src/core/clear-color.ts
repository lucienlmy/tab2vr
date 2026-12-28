// What the graphics card clears with. To ask makes the page wait for the card, and it is needed on every clear of a frame: so it is asked once, and heard from then on.
export type Cleared = readonly [number, number, number, number];

export class ClearColor {
  /** Null: the card has to be asked. */
  private known: Cleared | null = null;
  private hears = false;
  private readonly restore: () => void = () => {};

  constructor(private readonly gl: WebGL2RenderingContext | undefined) {
    const clearColor = gl?.clearColor;
    if (!gl || !clearColor) return;
    const own = Object.getOwnPropertyDescriptor(gl, 'clearColor'), self = this;
    const mine: typeof clearColor = function (this: WebGL2RenderingContext, r, g, b, a) {
      clearColor.call(this, r, g, b, a);
      if (this === gl) self.known = [+r, +g, +b, +a];
    };
    gl.clearColor = mine;
    this.hears = true;
    // A context that comes back has forgotten its color, and three.js names a new one before or after we are told: what we have heard counts no more.
    const canvas = gl.canvas as Partial<HTMLCanvasElement> | undefined, forget = () => { this.known = null; };
    canvas?.addEventListener?.('webglcontextrestored', forget, true);
    this.restore = () => {
      canvas?.removeEventListener?.('webglcontextrestored', forget, true);
      if (gl.clearColor !== mine) return;
      if (own) Object.defineProperty(gl, 'clearColor', own); else delete (gl as Partial<WebGL2RenderingContext>).clearColor;
    };
  }

  now(): Cleared | null {
    if (this.known && this.hears) return this.known;
    const { gl } = this, now = gl?.getParameter?.(gl.COLOR_CLEAR_VALUE) as ArrayLike<number> | null | undefined;
    return this.known = now?.length === 4 ? [now[0]!, now[1]!, now[2]!, now[3]!] : null; // a lost context says nothing
  }

  dispose(): void { this.hears = false; this.restore(); }
}
