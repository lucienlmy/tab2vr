// The page hears that its window has the size of an eye, so that it draws as much as an eye shows. Its words and gauges stay in the real window, though.
// Many pages lay these out in a listener of their own, a moment after the size has changed. Told the size of an eye, which is higher than it is wide, such
// a page takes the headset for a phone: large buttons for the thumbs, fewer gauges, and those stretched. So what a page has put off is watched as it runs.
// If it has touched nothing that a picture is made with, it was about the look of the page, and it runs once more with the window as it is.
import type { PerspectiveCamera } from 'three';
import type { WebGLRenderer, WebGLRenderTarget } from './three';

/** The one of its prototypes that has this method. */
function homeOf(o: object, name: string): object | null {
  for (let p = Object.getPrototypeOf(o) as object | null; p; p = Object.getPrototypeOf(p) as object | null) if (Object.prototype.hasOwnProperty.call(p, name)) return p;
  return null;
}

/** Has `run` given a size to the renderer or to one of its pictures, or a lens to a camera? */
export function sizesPicture(renderer: WebGLRenderer, target: WebGLRenderTarget | null, camera: PerspectiveCamera, run: () => void): boolean {
  const undo: Array<() => void> = [];
  let yes = false;
  const watch = (o: object | null, name: string) => {
    const own = o && Object.getOwnPropertyDescriptor(o, name), before = o && (o as Record<string, unknown>)[name];
    if (!o || typeof before !== 'function' || (own && !own.configurable)) return;
    const mine = function (this: unknown, ...args: unknown[]): unknown { yes = true; return before.apply(this, args); };
    Object.defineProperty(o, name, { value: mine, configurable: true, writable: true, enumerable: own?.enumerable ?? true });
    undo.push(() => {
      if ((o as Record<string, unknown>)[name] !== mine) return;
      if (own) Object.defineProperty(o, name, own); else delete (o as Record<string, unknown>)[name];
    });
  };
  for (const name of ['setSize', 'setPixelRatio', 'setDrawingBufferSize', 'setViewport']) watch(renderer, name);
  if (target) for (const name of ['setSize', 'dispose']) watch(homeOf(target, name), name);
  watch(camera, 'updateProjectionMatrix'); // the player's camera may have one of its own by now
  watch(homeOf(camera, 'updateProjectionMatrix'), 'updateProjectionMatrix');
  try { run(); } finally { for (const back of undo.reverse()) back(); }
  return yes;
}
