// A page may draw the same world more than once in a frame, and change it in between: it takes one part out and puts another one in, moves
// a part away, or shows fewer copies of a thing. The second eye is drawn after all of that, from the world as the page has left it, and would
// see the last of these worlds in the place of the others. So how each draw has found the world is noted, and it is put back for that draw.
import type { InstancedMesh, Matrix4, Object3D, SkinnedMesh } from 'three';

const DEEP = 3; // steps down from the scene: parts of a world are moved and taken out as a whole
const MANY = 500; // so many things side by side are single things; those are only looked at when others hang on them
const MOST = 3000; // things looked at in one world: more are single things again
const NUMBERS = 10; // place, turn, size

/** How one draw has found the world. */
export interface Stand { root: Object3D; objects: Object3D[]; numbers: Float64Array; lists: Array<readonly Object3D[]>; counts: Array<readonly [InstancedMesh, number]> }

export function standOf(root: Object3D): Stand {
  const objects: Object3D[] = [], lists: Array<readonly Object3D[]> = [];
  const add = (o: Object3D, deep: number): void => {
    objects.push(o);
    lists.push(o.children.slice());
    const single = o.children.length > MANY;
    // What is hidden may be moved, too: three.js puts it in its place all the same.
    if (deep) for (const c of o.children) if (objects.length < MOST && (!single || c.children.length)) add(c, deep - 1);
  };
  add(root, DEEP);
  const numbers = new Float64Array(objects.length * NUMBERS);
  objects.forEach((o, i) => { put(numbers, i * NUMBERS, o); });
  return { root, objects, numbers, lists, counts: countsIn(root) };
}

function put(to: Float64Array, at: number, { position: p, quaternion: q, scale: s }: Object3D): void {
  to[at] = p.x; to[at + 1] = p.y; to[at + 2] = p.z;
  to[at + 3] = q.x; to[at + 4] = q.y; to[at + 5] = q.z; to[at + 6] = q.w;
  to[at + 7] = s.x; to[at + 8] = s.y; to[at + 9] = s.z;
}

function countsIn(o: Object3D, found: Stand['counts'] = []): Stand['counts'] {
  if (!o.visible) return found;
  if ((o as InstancedMesh).isInstancedMesh) found.push([o as InstancedMesh, (o as InstancedMesh).count]);
  for (const c of o.children) countsIn(c, found);
  return found;
}

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The draws of one frame, for the eye that comes second. */
export class Stands {
  /** where each thing was put last, and so where three.js has it now */
  private at = new Map<Object3D, { numbers: Float64Array; i: number }>();
  private readonly undo: Array<() => void> = [];

  /** `all`: how the draws have found the worlds, in the order of the frame. `moved`: how people stand has to be worked out again. */
  constructor(all: readonly Stand[], private readonly moved: () => void) {
    for (const { objects, numbers } of all) objects.forEach((o, i) => { this.at.set(o, { numbers, i: i * NUMBERS }); });
  }

  /** Puts everything where it was for that draw. Gives back what puts the page's own lists back. */
  set({ objects, numbers, lists, counts }: Stand): () => void {
    const back: Array<() => void> = [];
    objects.forEach((o, i) => {
      const { children } = o, then = lists[i]!;
      if (!sameList(children, then)) { o.children = then as Object3D[]; back.push(() => { o.children = children; }); }
    });
    for (const [mesh, then] of counts) { const { count } = mesh; if (count !== then) { mesh.count = then; back.push(() => { mesh.count = count; }); } }
    let any = false;
    objects.forEach((o, i) => { any = this.move(o, numbers, i * NUMBERS) || any; });
    if (any) this.moved();
    return () => { for (const f of back.reverse()) f(); };
  }

  /** After the last draw: everything stands where three.js has had it before. */
  end(): void {
    if (!this.undo.length) return;
    for (const f of this.undo.reverse()) f();
    this.undo.length = 0;
    this.moved();
  }

  private move(o: Object3D, numbers: Float64Array, i: number): boolean {
    const now = this.at.get(o)!;
    if (now.numbers === numbers) return false;
    let same = true;
    for (let k = 0; k < NUMBERS && same; k++) same = numbers[i + k] === now.numbers[now.i + k];
    if (same || o.matrixAutoUpdate === false) return false;
    const { matrixWorld: world } = o, there = local(world, numbers, i), here = local(world, now.numbers, now.i);
    if (!here.determinant() || !there.determinant()) return false;
    // From the outside in: what it hangs on is in its place already. three.js has `parent * here` for it, and it has to be `parent * there`.
    const by = world.clone().multiply(here.clone().invert()).multiply(there).multiply(world.clone().invert());
    if (!Number.isFinite(by.elements[0]!)) return false;
    const kept: Array<[Object3D, Matrix4]> = [];
    carry(o, by, kept);
    this.at.set(o, { numbers, i });
    this.undo.push(() => { for (const [c, m] of kept) { c.matrixWorld.copy(m); bind(c); } });
    return true;
  }
}

function local(like: Matrix4, n: Float64Array, i: number): Matrix4 {
  const [x, y, z, w] = [n[i + 3]!, n[i + 4]!, n[i + 5]!, n[i + 6]!], [a, b, c] = [n[i + 7]!, n[i + 8]!, n[i + 9]!];
  return like.clone().set(
    (1 - 2 * (y * y + z * z)) * a, 2 * (x * y - w * z) * b, 2 * (x * z + w * y) * c, n[i]!,
    2 * (x * y + w * z) * a, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z - w * x) * c, n[i + 1]!,
    2 * (x * z - w * y) * a, 2 * (y * z + w * x) * b, (1 - 2 * (x * x + y * y)) * c, n[i + 2]!,
    0, 0, 0, 1,
  );
}

function carry(o: Object3D, by: Matrix4, kept: Array<[Object3D, Matrix4]>): void {
  kept.push([o, o.matrixWorld.clone()]);
  o.matrixWorld.premultiply(by);
  bind(o);
  for (const c of o.children) carry(c, by, kept);
}

/** A body that hangs on its own place keeps the way back from there. */
function bind(o: Object3D): void {
  const { isSkinnedMesh, bindMode, bindMatrixInverse } = o as SkinnedMesh;
  if (isSkinnedMesh && bindMode === 'attached') bindMatrixInverse.copy(o.matrixWorld).invert();
}

/** Has the page changed anything between two of these? */
export function differ(all: readonly Stand[]): boolean {
  const last = new Map<Object3D, Stand>();
  for (const s of all) {
    const before = last.get(s.root);
    last.set(s.root, s);
    if (!before) continue;
    if (!sameList(before.objects, s.objects) || !before.lists.every((l, i) => sameList(l, s.lists[i]!)) || before.numbers.some((n, i) => n !== s.numbers[i])) return true;
    if (!sameList(before.counts.flat(), s.counts.flat())) return true;
  }
  return false;
}
