import type { Matrix4, PerspectiveCamera } from 'three';

type Seer = Pick<PerspectiveCamera, 'matrixWorld' | 'projectionMatrix'>;
const NEAR = 1e-3;

/** Does `mirrored` stand where a flat mirror shows `camera`? Its picture is the wrong way round then: a camera can't be turned inside out, so its right is the other's left. */
export function isMirrored({ elements: a }: Matrix4, { elements: b }: Matrix4): boolean {
  const n = [0, 1, 2].map((i) => b[12 + i]! - a[12 + i]!), far = Math.hypot(...n);
  if (far < NEAR) return false;
  return [-1, 1, 1].every((side, k) => {
    const [from, to] = [a, b].map((m) => { const c = [0, 1, 2].map((i) => m[4 * k + i]!), long = Math.hypot(...c) || 1; return c.map((x) => x / long); }) as [number[], number[]];
    const along = from.reduce((sum, x, i) => sum + x * n[i]! / far, 0);
    return from.every((x, i) => Math.abs(side * (x - 2 * along * n[i]! / far) - to[i]!) < NEAR);
  });
}

/**
 * Up to r186, the mirrors of three.js for WebGPU take the lens of the camera as it is, and read their picture from right to left. With a lens that
 * looks as far to the left as to the right that is the same. Those of a headset don't: what is seen in the water stood aside, and to the other side for
 * the other eye. Later ones turn the lens round themselves. Such a mirror is drawn from inside the draw that shows it.
 */
export class GpuMirrors {
  private readonly within: Seer[] = [];

  draw(camera: Seer | undefined, draw: () => void): void {
    if (!camera?.projectionMatrix) return draw();
    const lens = camera.projectionMatrix.elements, outer = this.within.at(-1), side = lens[8]!;
    const turn = !!outer && outer !== camera && this.isUnturned(outer, camera);
    if (turn) lens[8] = -side;
    this.within.push(camera);
    try { draw(); } finally {
      this.within.pop();
      if (turn && lens[8] === -side) lens[8] = side;
    }
  }

  private isUnturned(outer: Seer, camera: Seer): boolean {
    const a = outer.projectionMatrix.elements, b = camera.projectionMatrix.elements;
    return Math.abs(b[8]!) > NEAR && b[11] === -1 && [0, 5, 8].every((i) => Math.abs(a[i]! - b[i]!) < 1e-6) && isMirrored(outer.matrixWorld, camera.matrixWorld);
  }
}
