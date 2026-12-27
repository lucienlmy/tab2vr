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
 * A mirror leaves out what is behind it: its lens begins at the mirror and ends in that corner of the picture that is farthest from there. Which
 * corner that is, and where, hangs on the lens (Lengyel, "Oblique View Frustum Depth Projection and Clipping"). Else, things far away would be cut off.
 */
function reach(lens: number[], whole: readonly number[]): void {
  const same = [2, 6, 10, 14].every((i) => Math.abs(lens[i]! - whole[i]!) < 1e-9);
  if (same) return; // nothing is left out
  // From 0 to 1 the row is the plane itself; from -1 to 1 it is one less in the depth.
  const row = (more: number): number[] => [lens[2]!, lens[6]!, lens[10]! - more, lens[14]!];
  const corner = ([x, y]: number[], side: number): number[] => [(Math.sign(x!) + side) / lens[0]!, (Math.sign(y!) + lens[9]!) / lens[5]!, -1, (1 + whole[10]!) / whole[14]!];
  const dot = (a: number[], b: number[]): number => a.reduce((sum, x, i) => sum + x * b[i]!, 0);
  for (const more of [0, 1]) {
    const plane = row(more), was = dot(plane, corner(plane, -lens[8]!)), is = dot(plane, corner(plane, lens[8]!));
    if (Math.abs(was - 1) > 1e-3) continue; // not made that way
    if (!(is > 0)) return;
    const k = was / is;
    [lens[2], lens[6], lens[10], lens[14]] = [plane[0]! * k, plane[1]! * k, plane[2]! * k + more, plane[3]! * k];
    return;
  }
}

/** Is this the camera of a mirror whose lens is that of `outer` as it is, not turned round? */
function isUnturned(outer: Seer, camera: Seer): boolean {
  const a = outer.projectionMatrix.elements, b = camera.projectionMatrix.elements;
  return Math.abs(b[8]!) > NEAR && b[11] === -1 && [0, 5, 8].every((i) => Math.abs(a[i]! - b[i]!) < 1e-6) && isMirrored(outer.matrixWorld, camera.matrixWorld);
}

/** Turns the lens of a mirror round, if three.js has not: `outer` looks into it. Returns what puts it back; null: nothing was to be done. */
export function turnLens(outer: Seer, camera: Seer): (() => void) | null {
  if (outer === camera || !isUnturned(outer, camera)) return null;
  const lens = camera.projectionMatrix.elements, before = [...lens];
  lens[8] = -lens[8]!;
  reach(lens, outer.projectionMatrix.elements);
  return () => { camera.projectionMatrix.fromArray(before); };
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
    const outer = this.within.at(-1), back = outer ? turnLens(outer, camera) : null;
    this.within.push(camera);
    try { draw(); } finally {
      this.within.pop();
      back?.();
    }
  }
}

/** three.js's own draw, with this done. Not the page's way to it: the second eye may get the page's draws once more without that. */
export function turnedMirrors<R extends (...args: never[]) => void>(render: R): R {
  const mirrors = new GpuMirrors();
  return function (this: unknown, ...args: never[]) { mirrors.draw(args[1] as Seer | undefined, () => render.apply(this, args)); } as R;
}
