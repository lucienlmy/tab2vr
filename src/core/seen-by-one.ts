// three.js draws a thing if the ball around it touches what its camera sees. What is said again for the second eye is what was drawn for the
// first one, so that has to have in it what the second eye alone sees. A wider lens for the first eye is not the same: a big ball behind the
// camera can touch all sides of a narrow picture, and still be next to a wider one that has the narrow one in it. Mostly nothing is lost by
// that, but the ball may be an old one: a page has put more houses into its row since. So each thing is asked for by the second eye's own lens.
import type { BufferGeometry, Matrix4 } from 'three';
import type { Object3D } from './three';
import { cornersGone } from './shape-size';

type Ball = { center: { x: number; y: number; z: number }; radius: number };
type Thing = Object3D & { frustumCulled: boolean; isSprite?: boolean; center?: { x: number; y: number }; boundingSphere?: Ball | null; computeBoundingSphere?(): void; geometry?: Round };
interface Round { boundingSphere?: Ball | null; computeBoundingSphere?(): void }
/** The six sides of what a camera sees, four numbers each: inside they are above zero. */
export type Sides = readonly number[];

/** `seen`: from the world to the picture. */
export function sidesOf(seen: Matrix4): Sides {
  const m = seen.elements, out: number[] = [];
  for (const row of [0, 1, 2]) for (const s of [1, -1]) {
    const [x, y, z, w] = [0, 4, 8, 12].map((c) => m[c + 3]! + s * m[c + row]!) as [number, number, number, number], long = Math.hypot(x, y, z) || 1; // a far side at no end has no direction
    out.push(x / long, y / long, z / long, w / long);
  }
  return out;
}

const touches = (s: Sides, x: number, y: number, z: number, r: number): boolean => {
  for (let i = 0; i < 24; i += 4) if (s[i]! * x + s[i + 1]! * y + s[i + 2]! * z + s[i + 3]! < -r) return false;
  return true;
};
/** As three.js takes it: that of the thing if it has one, like a row of houses, else that of its shape. One that is new has none until three.js looks. */
const ballOf = (o: Thing): Ball | null => {
  const of: Round | undefined = o.boundingSphere !== undefined ? o : o.geometry;
  if (of?.boundingSphere === null) { if (of === o || !cornersGone(of as BufferGeometry)) of.computeBoundingSphere?.(); }
  return of?.boundingSphere ?? null;
};
const flat: Ball = { center: { x: 0, y: 0, z: 0 }, radius: 0 };

/** Until the returned function is called, three.js draws with the lens of the `first` eye also what only the `second` one sees. */
export function keepSeen(scene: Object3D, first: Sides, second: Sides): () => void {
  const kept: Thing[] = [];
  const look = (o: Thing): void => {
    if (!o.visible) return;
    let ball = o.frustumCulled ? ballOf(o) : null;
    if (o.isSprite && o.frustumCulled) { flat.radius = Math.SQRT1_2 + Math.hypot((o.center?.x ?? 0.5) - 0.5, (o.center?.y ?? 0.5) - 0.5); ball = flat; }
    if (ball) {
      const e = o.matrixWorld.elements, { x: a, y: b, z: c } = ball.center;
      const x = e[0]! * a + e[4]! * b + e[8]! * c + e[12]!, y = e[1]! * a + e[5]! * b + e[9]! * c + e[13]!, z = e[2]! * a + e[6]! * b + e[10]! * c + e[14]!;
      const r = ball.radius * Math.sqrt(Math.max(e[0]! * e[0]! + e[1]! * e[1]! + e[2]! * e[2]!, e[4]! * e[4]! + e[5]! * e[5]! + e[6]! * e[6]!, e[8]! * e[8]! + e[9]! * e[9]! + e[10]! * e[10]!));
      // at the very edge three.js may round the other way
      if (touches(second, x, y, z, r) && !touches(first, x, y, z, r * 0.9999 - 1e-4)) { kept.push(o); o.frustumCulled = false; }
    }
    const { children } = o;
    for (let i = 0; i < children.length; i++) look(children[i] as Thing);
  };
  look(scene as Thing);
  return () => { for (const o of kept) o.frustumCulled = true; };
}
