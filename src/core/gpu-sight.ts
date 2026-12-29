// Pages that draw with WebGPU themselves often take the mathematics from three.js all the same, and leave out what is not in the picture: they ask
// its Frustum, made from their camera. In the headset the player looks around, and past the edges of that picture the world would be empty.
// So a frustum that is made from the page's camera, or from its mirror image, gets what both eyes see instead.
import type { Frustum, Matrix4 } from 'three';
import { add, cross, dot, length, matricesOf, middleOf, readCamera, scale, type PageCamera, type Vec } from './gpu-camera';

const MARGIN = 1.15; // the head turns on before the picture is seen
const SAME = 0.02, TURN = 0.95, LENS = 0.15; // how far the page's camera gets in a frame: the cosine of its turn, and a part of its lens

/** One camera that sees all that these see. */
export function wholeOf(eyes: readonly PageCamera[]): PageCamera {
  const [first] = eyes as [PageCamera], { right, up, forward } = first;
  let x = 0, y = 0;
  for (const e of eyes) for (const i of [-1, 1]) for (const j of [-1, 1]) {
    const ray = add(middleOf(e), scale(e.right, i / e.sx), scale(e.up, j / e.sy)), z = Math.max(dot(ray, forward), 0.1);
    x = Math.max(x, Math.abs(dot(ray, right)) / z);
    y = Math.max(y, Math.abs(dot(ray, up)) / z);
  }
  return { ...first, at: scale(add(...eyes.map((e) => e.at)), 1 / eyes.length), sx: 1 / (x * MARGIN), sy: 1 / (y * MARGIN), ox: 0, oy: 0 };
}

/** Is this the camera of the page's last frame, a frame later? */
function follows(c: PageCamera, last: PageCamera): boolean {
  return dot(c.forward, last.forward) > TURN && dot(c.up, last.up) > TURN && Math.abs(c.sx / last.sx - 1) < LENS && Math.abs(c.sy / last.sy - 1) < LENS;
}

/** What turns directions of the world into those of a mirror, if `image` looks into one where `c` looks into the world. */
function mirrorOf(image: PageCamera, c: PageCamera): ((v: Vec) => Vec) | null {
  if (dot(cross(image.right, image.up), image.forward) * dot(cross(c.right, c.up), c.forward) > 0) return null;
  const turned = (v: Vec): Vec => add(scale(image.right, dot(v, c.right)), scale(image.up, dot(v, c.up)), scale(image.forward, dot(v, c.forward)));
  // A mirror shows its own image as the world.
  const there = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec[]).every((v) => length(add(turned(turned(v)), scale(v, -1))) < SAME);
  return there ? turned : null;
}

/**
 * The view-projection matrix to ask instead of `m`, or null: that one is for something else. `last`: the page's camera in its last frame, `whole`: what
 * the player saw from there. `now`: the page's camera in this frame, once it is known.
 */
export function sightInstead(m: ArrayLike<number>, last: PageCamera, whole: PageCamera, now: PageCamera | null): { matrix: Float64Array; now: PageCamera | null } | null {
  const c = readCamera(m);
  if (!c) return null;
  const { a, b } = c;
  if (follows(c, last)) return { matrix: matricesOf({ ...whole, at: add(whole.at, scale(last.at, -1), c.at), a, b }).viewProjection, now: c };
  const page = now ?? last, mirrored = mirrorOf(c, page);
  if (!mirrored) return null;
  const { right, up, forward, at, sx, sy } = whole, away = add(at, scale(last.at, -1));
  // Pages see a little more in a mirror than in the world: its waves show what is beside it.
  const image: PageCamera = {
    right: mirrored(right), up: mirrored(up), forward: mirrored(forward), at: add(c.at, mirrored(away)),
    sx: sx * Math.min(1, c.sx / page.sx), sy: sy * Math.min(1, c.sy / page.sy), ox: 0, oy: 0, a, b,
  };
  return { matrix: matricesOf(image).viewProjection, now };
}

type Classes = { Frustum?: { prototype: Frustum } };

/** The page's own three.js, if it has one for all its scripts. `sight`: null while the player sees nothing yet. */
export function watchSight(win: Window, sight: () => { last: PageCamera; whole: PageCamera; frame: number } | null): () => void {
  const proto = (win as { THREE?: Classes }).THREE?.Frustum?.prototype, own = proto?.setFromProjectionMatrix;
  if (!proto || !own) return () => {};
  let now: PageCamera | null = null, frame = -1;
  const mine = function (this: Frustum, m: Matrix4, ...rest: never[]) {
    const s = sight();
    if (s && s.frame !== frame) { frame = s.frame; now = null; }
    const other = s && sightInstead(m.elements, s.last, s.whole, now);
    if (!other) return own.call(this, m, ...rest);
    now = other.now;
    return own.call(this, m.clone().fromArray(other.matrix), ...rest);
  };
  proto.setFromProjectionMatrix = mine;
  return () => { if (proto.setFromProjectionMatrix === mine) proto.setFromProjectionMatrix = own; };
}
