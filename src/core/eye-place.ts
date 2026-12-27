// Each eye has its half of the headset's buffer. While three.js draws one of them, a thing of the world may need a picture of its own first: a car
// that shines with what is around it makes its reflections ready just before it is drawn. When three.js comes back from there, it turns to the
// whole buffer, and the rest of that eye would lie over both halves. Its own mirrors see to that themselves, other things do not.
import type { WebGLRenderer, WebGLRenderTarget } from './three';

interface Place { x: number; y: number; z: number; w: number }

/** `draw`: a world into `screen`, the headset's buffer, for all eyes. */
export function keepPlaces(r: WebGLRenderer, screen: WebGLRenderTarget | null, draw: () => void): void {
  const gl = r.getContext?.() as WebGL2RenderingContext | undefined, state = r.state as unknown as { viewport?: (place: Place) => void } | undefined;
  if (!screen || !gl || !state?.viewport) return draw();
  const own = Object.getOwnPropertyDescriptor(r, 'setRenderTarget'), { setRenderTarget: turn } = r;
  let left: Place | null = null;
  const mine = function (this: WebGLRenderer, ...args: Parameters<typeof turn>) {
    const there = r.getRenderTarget() === screen, back = args[0] === screen;
    if (there && !back) {
      const [x, y, z, w] = gl.getParameter(gl.VIEWPORT) as Int32Array as unknown as [number, number, number, number]; // the browser knows it without the graphics card
      left = { x, y, z, w };
    }
    turn.apply(this, args);
    if (back && !there && left) { state.viewport!(left); left = null; }
  };
  r.setRenderTarget = mine;
  try { draw(); } finally {
    if (r.setRenderTarget === mine) { if (own) Object.defineProperty(r, 'setRenderTarget', own); else delete (r as Partial<WebGLRenderer>).setRenderTarget; }
  }
}
