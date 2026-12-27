// A map or a mirror in a corner of the page's picture: the same world once more, with another camera, straight to the screen.
import type { Color, Vector4 } from 'three';
import type { WebGLRenderer } from './three';

type Four = [number, number, number, number];
const part = (read: (to: Vector4) => unknown): Four => {
  let out: Four = [0, 0, Infinity, Infinity];
  read({ copy: ({ x, y, z, w }: Vector4) => { out = [x, y, z, w]; } } as never);
  return out;
};

/** How large the part is that the page draws to now, as a side of a whole picture, 0–1. By area: a mirror may be as wide as the picture, and flat. */
export function shareOfPicture(r: WebGLRenderer, picture: { width: number; height: number }): number {
  if (!r.getViewport) return 1;
  const share = ([, , w, h]: Four) => Math.sqrt(Math.min(1, w / picture.width) * Math.min(1, h / picture.height));
  const seen = share(part((to) => r.getViewport(to)));
  return r.getScissorTest?.() ? Math.min(seen, share(part((to) => r.getScissor(to)))) : seen;
}

/**
 * What the renderer was told when the page drew its world. By the end of the page's frame that is often what the map wants: another
 * background, and a small picture, for which lines are made thicker. The world drawn again for a frame that the page left out needs its own.
 */
export class WorldSettings {
  private view: Four | null = null;
  private readonly color = { r: 0, g: 0, b: 0 };
  private alpha = 1;

  note(r: WebGLRenderer): void {
    if (!r.getViewport || !r.getClearColor) return;
    this.view = part((to) => r.getViewport(to));
    this.alpha = readColor(r, this.color);
  }

  during(r: WebGLRenderer, draw: () => void): void {
    const { view } = this;
    if (!view) return draw();
    const color = { r: 0, g: 0, b: 0 }, alpha = readColor(r, color), was = part((to) => r.getViewport(to));
    set(r, this.color, this.alpha, view);
    try { draw(); } finally { set(r, color, alpha, was); }
  }

  forget(): void { this.view = null; }
}

type Rgb = { r: number; g: number; b: number };
function readColor(r: WebGLRenderer, into: Rgb): number {
  r.getClearColor({ copy: ({ r, g, b }: Color) => Object.assign(into, { r, g, b }) } as never);
  return r.getClearAlpha();
}
function set(r: WebGLRenderer, color: Rgb, alpha: number, view: Four): void {
  r.setClearColor({ isColor: true, ...color } as never, alpha);
  r.setViewport(...view);
}
