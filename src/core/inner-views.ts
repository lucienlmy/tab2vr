// Some pages show a second world behind the first one: a far city or a sky, drawn from inside the draw of the world with a camera of its own.
// That camera is put together anew from the place, the turn and the angle of the page's one, and three.js draws such a picture once a frame.
// For the headset each eye needs its own, with the eye's lens: else what is far away stands right in front of the player.
// A screen on a wall is drawn the same way, but its camera does not go along with the player's: such a one stays as it is.
import type { Matrix4 } from 'three';
import { cutsAway } from './eye-frames';
import type { PerspectiveCamera } from './three';

type Base = 'eye' | 'home';
/** `was`: where the player's camera stood when `way` led from it to the other one. */
interface Known { way: Matrix4; was: Matrix4; same: number }

const SURE = 2; // times in a row that both have moved alike
const alike = (a: Matrix4, b: Matrix4): boolean => {
  const far = Math.max(1, ...[12, 13, 14].map((k) => Math.abs(b.elements[k]!)));
  return a.elements.every((n, k) => Math.abs(n - b.elements[k]!) < (k < 12 ? 1e-5 : 1e-5 * far));
};

/** Does this camera see as much as the player's, straight ahead? `outer` may look through an eye at the moment: its angle is still the page's. */
export function seesAsMuch(camera: PerspectiveCamera, outer: PerspectiveCamera): boolean {
  if (!camera.isPerspectiveCamera || camera === outer || cutsAway(camera)) return false;
  const a = camera.projectionMatrix.elements, b = outer.projectionMatrix.elements;
  return (Math.abs(camera.fov - outer.fov) < 1e-3 && Math.abs(camera.aspect - outer.aspect) < 1e-3) || [0, 5, 8, 9].every((k) => Math.abs(a[k]! - b[k]!) < 1e-6);
}

export class InnerViews {
  private readonly known = new WeakMap<PerspectiveCamera, Partial<Record<Base, Known>>>();

  /**
   * How to get from a view of the player's to that of this camera (to be multiplied from the left). Null: it does not go along, or nobody knows yet.
   * `outer`: the player's camera as it is, at an eye. `home`: where the page has it. The page may have used either.
   */
  way(camera: PerspectiveCamera, outer: PerspectiveCamera, home: ArrayLike<number> | null): Matrix4 | null {
    let all = this.known.get(camera);
    if (!all) this.known.set(camera, all = {});
    const from: Array<[Base, Matrix4]> = [['eye', outer.matrixWorld.clone()]];
    if (home) from.push(['home', outer.matrixWorld.clone().fromArray(home as number[])]);
    let found: Matrix4 | null = null;
    for (const [base, now] of from) {
      const way = now.clone().invert().premultiply(camera.matrixWorld), last = all[base];
      if (!last) { all[base] = { way, was: now, same: 0 }; continue; }
      if (alike(now, last.was)) { if (!alike(way, last.way)) last.same = 0; } else { last.same = alike(way, last.way) ? last.same + 1 : 0; last.was = now; }
      last.way = way;
      if (last.same >= SURE) found ??= way;
    }
    return found;
  }
}
