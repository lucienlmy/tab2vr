// A page may draw the same world more than once in a frame, and change it in between: it takes one part out and puts another one in, moves
// a part away, or shows fewer copies of a thing. The second eye is drawn after all of that, from the world as the page has left it, and would
// see the last of these worlds in the place of the others. So how each draw has found the world is noted, and it is put back for that draw.
import type { InstancedMesh, Matrix4, Object3D, SkinnedMesh } from 'three';

const DEEP = 3; // steps down from the scene: parts of a world are moved and taken out as a whole
const MANY = 500; // so many things side by side are single things; those are only looked at when others hang on them
const MOST = 3000; // things looked at in one world: more are single things again
const NUMBERS = 10; // place, turn, size
const ROUND = 16; // frames: a large world is looked over piece by piece, and is through in so many. What the page changes is looked at in each of them.
const ROUNDS = 4; // so often it is looked for what is in there by now, or sooner if something has come or gone right in the scene

/** How one draw has found what is looked at in this frame. */
export interface Stand { root: Object3D; objects: Object3D[]; numbers: Float64Array; lists: Array<readonly Object3D[]>; counts: Array<readonly [InstancedMesh, number]> }

/** What is known of one world. */
interface World {
  /** outside ones first */
  objects: Object3D[];
  /** how many are right in the scene */
  count: number;
  frame: number; at: number; rounds: number;
  /** which ones the page has changed between two draws, in the last round and in this one, and which are looked at now */
  changing: Set<Object3D>; changed: Set<Object3D>; now: Object3D[];
}

/** Looks at the worlds that the page draws more than once in a frame. */
export class Watch {
  private readonly worlds = new WeakMap<Object3D, World>();
  private frame = 0;

  /** The page's frame starts. */
  begin(): void { this.frame++; }

  /** How the draw that comes now finds that world. `copied`: what it draws many copies of. */
  stand(root: Object3D, copied: readonly InstancedMesh[] = []): Stand {
    let w = this.worlds.get(root);
    if (!w) this.worlds.set(root, (w = { objects: [], count: 0, frame: -1, at: ROUND, rounds: ROUNDS, changing: new Set(), changed: new Set(), now: [] }));
    const next = w.frame !== this.frame, first = w.frame < 0;
    w.frame = this.frame;
    if (next && ++w.at >= ROUND) {
      w.at = 0;
      w.changing = w.changed;
      w.changed = new Set();
      if (++w.rounds >= ROUNDS || w.count !== root.children.length) { w.rounds = 0; w.objects = []; w.count = root.children.length; }
    }
    if (!w.at && !w.rounds) w.objects = together(w.objects, inside(root)); // at each draw of that frame: a part may be there for one of them only
    if (next) {
      const { objects, changing, changed } = w, size = first ? objects.length : Math.ceil(objects.length / ROUND), from = w.at * size;
      if (changing.size + changed.size) w.now = objects.filter((o, i) => !i || (i >= from && i < from + size) || changing.has(o) || changed.has(o));
      else { w.now = objects.slice(from, from + size); if (from) w.now.unshift(root); }
    }
    // What is not there for this draw has no place in it, and three.js leaves it where it was.
    const objects = w.now.filter((o) => isIn(o, root)), numbers = new Float64Array(objects.length * NUMBERS);
    objects.forEach((o, i) => { put(numbers, i * NUMBERS, o); });
    return { root, objects, numbers, lists: objects.map((o) => o.children.slice()), counts: copied.map((m) => [m, m.count] as const) };
  }

  /** The frame is over: has the page changed anything between two of its draws? */
  differ(all: readonly Stand[]): boolean {
    const last = new Map<Object3D, { stand: Stand; i: number }>(), counts = new Map<InstancedMesh, number>();
    let any = false;
    for (const stand of all) {
      stand.objects.forEach((o, i) => {
        const before = last.get(o);
        last.set(o, { stand, i });
        if (!before || before.stand.root !== stand.root) return;
        if (sameList(before.stand.lists[before.i]!, stand.lists[i]!) && sameNumbers(before.stand.numbers, before.i * NUMBERS, stand.numbers, i * NUMBERS)) return;
        any = true;
        this.worlds.get(stand.root)?.changed.add(o);
      });
      for (const [mesh, count] of stand.counts) { any ||= (counts.get(mesh) ?? count) !== count; counts.set(mesh, count); }
    }
    return any;
  }
}

function inside(root: Object3D): Object3D[] {
  const found: Object3D[] = [];
  const add = (o: Object3D, deep: number): void => {
    found.push(o);
    if (!deep) return;
    const single = o.children.length > MANY;
    // What is hidden may be moved, too: three.js puts it in its place all the same.
    for (const c of o.children) if (found.length < MOST && (!single || c.children.length)) add(c, deep - 1);
  };
  add(root, DEEP);
  return found;
}

function together(a: Object3D[], b: Object3D[]): Object3D[] {
  if (!a.length) return b;
  if (sameList(a, b)) return a;
  const known = new Set(a);
  return [...a, ...b.filter((o) => !known.has(o))];
}

function isIn(object: Object3D, root: Object3D): boolean {
  let o: Object3D | null = object;
  while (o && o !== root) o = o.parent;
  return !!o;
}

function put(to: Float64Array, at: number, { position: p, quaternion: q, scale: s }: Object3D): void {
  to[at] = p.x; to[at + 1] = p.y; to[at + 2] = p.z;
  to[at + 3] = q.x; to[at + 4] = q.y; to[at + 5] = q.z; to[at + 6] = q.w;
  to[at + 7] = s.x; to[at + 8] = s.y; to[at + 9] = s.z;
}

function sameNumbers(a: Float64Array, i: number, b: Float64Array, k: number): boolean {
  for (let n = 0; n < NUMBERS; n++) if (a[i + n] !== b[k + n]) return false;
  return true;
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
    if (sameNumbers(numbers, i, now.numbers, now.i) || o.matrixAutoUpdate === false) return false;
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
