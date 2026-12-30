// Shadows under shoes and cars, glows around lamps: a page may work out by itself where such things are before its camera, and draw them over the
// finished world with nothing but the camera's lens. Those numbers are about the eye that the page has drawn for. The other eye saw them where the first
// one does, off by the distance between the two: a black smear beside every shoe. Here they are turned into what the other eye has before it.
// The same for boxes round all that moves by itself: a page that joins its frames writes down for each where it is on the screen, how to find a
// point of the picture in it, and where on the screen it was a frame ago. With the numbers of the first eye, cars and people smear for the other.
import type { Matrix4 } from 'three';
import type { Object3D, PerspectiveCamera } from './three';

interface Data { array: Float32Array; stride: number; needsUpdate: boolean }
interface Attribute { itemSize: number; offset?: number; array?: ArrayLike<number>; data?: Data; isInstancedBufferAttribute?: boolean; needsUpdate: boolean }
interface Made { geometry?: { isInstancedBufferGeometry?: boolean; instanceCount?: number; attributes: Record<string, Attribute | undefined> }; material?: { isShaderMaterial?: boolean; vertexShader?: string; uniforms?: Record<string, { value: unknown } | undefined> }; visible: boolean; children?: Made[] }
interface Names { lens: string; rows: [string, string, string] }

const CAMERA = /\b(?:modelViewMatrix|viewMatrix|modelMatrix|projectionMatrix|instanceMatrix|project_vertex)\b/;

/** Reads out of the shader which numbers of a thing are its three directions, and that the fourth ones of each are its place: `vec3(a.w, b.w, c.w)`. Null: it is not like that. */
export function viewNames(shader: string): Names | null {
  const code = shader.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, '');
  if (CAMERA.test(code)) return null;
  const matrices = [...code.matchAll(/\buniform\s+(?:(?:highp|mediump|lowp)\s+)?mat[234]\s+([^;]+);/g)], lens = matrices[0]?.[1]?.trim();
  if (matrices.length !== 1 || !lens || !/^\w+$/.test(lens) || !new RegExp(`\\bgl_Position\\s*=\\s*${lens}\\s*\\*`).test(code)) return null;
  const given = new Set([...code.matchAll(/\b(?:attribute|in)\s+(?:(?:highp|mediump|lowp)\s+)?vec4\s+([^;]+);/g)].flatMap((m) => m[1]!.split(',').map((n) => n.trim())));
  const at = /\bvec3\s*\(\s*(\w+)\.w\s*,\s*(\w+)\.w\s*,\s*(\w+)\.w\s*\)/.exec(code), rows = at?.slice(1) as [string, string, string] | undefined;
  return rows && new Set(rows).size === 3 && rows.every((n) => given.has(n) && new RegExp(`\\b${n}\\.(?:xyz|rgb)\\b`).test(code)) ? { lens, rows } : null;
}

const names = new WeakMap<object, { of: string; names: Names | null }>();
function namesOf(material: NonNullable<Made['material']>): Names | null {
  const of = material.vertexShader ?? '';
  let known = names.get(material);
  if (known?.of !== of) names.set(material, (known = { of, names: viewNames(of) }));
  return known!.names;
}

/** Where the numbers of these three are, and how many things there are. */
interface Place { owner: { needsUpdate: boolean }; array: Float32Array; stride: number; at: [number, number, number]; count: number }
function placeOf(geometry: NonNullable<Made['geometry']>, rows: readonly string[]): Place | null {
  const all = rows.map((n) => geometry.attributes[n]);
  if (!geometry.isInstancedBufferGeometry || all.some((a) => a?.itemSize !== 4)) return null;
  const data = all[0]!.data;
  if (!data || all.some((a) => a!.data !== data) || !(data.array instanceof Float32Array)) return null;
  const { array, stride } = data, count = Math.min(geometry.instanceCount ?? Infinity, Math.floor(array.length / stride));
  return { owner: data, array, stride, at: all.map((a) => a!.offset ?? 0) as [number, number, number], count };
}

/** Three directions at right angles to each other, each as long as one step. */
function upright(array: Float32Array, from: number, at: readonly number[]): boolean {
  const [a, b, c] = at.map((o) => array.subarray(from + o, from + o + 3)), dot = (p: Float32Array, q: Float32Array) => p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
  return [a!, b!, c!].every((v) => Math.abs(dot(v, v) - 1) < 1e-2) && Math.abs(dot(a!, b!)) < 0.02 && Math.abs(dot(b!, c!)) < 0.02 && Math.abs(dot(a!, c!)) < 0.02;
}

/** The matrix that puts a box on the screen by itself, where the shader knows of no camera: `gl_Position = aClip * vec4(…)`. */
export function clipName(shader: string): string | null {
  const code = shader.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, '');
  if (CAMERA.test(code) || /\buniform\s+(?:(?:highp|mediump|lowp)\s+)?mat4\b/.test(code)) return null;
  const given = [...code.matchAll(/\b(?:attribute|in)\s+(?:(?:highp|mediump|lowp)\s+)?mat4\s+(\w+)\s*;/g)].map((m) => m[1]!);
  return given.length === 1 && new RegExp(`\\bgl_Position\\s*=[^;]*\\b${given[0]}\\s*\\*\\s*vec4\\s*\\(`).test(code) ? given[0]! : null;
}
const clips = new WeakMap<object, { of: string; name: string | null }>();
function clipOf(material: NonNullable<Made['material']>): string | null {
  const of = material.vertexShader ?? '';
  let known = clips.get(material);
  if (known?.of !== of) clips.set(material, (known = { of, name: clipName(of) }));
  return known!.name;
}

/** How an eye sees the world: its lens, without the part of a pixel that the page moves it by, and where it is. */
export interface Eye { lens: Matrix4; world: Matrix4 }
/** What each eye has seen in this frame and in the one before. */
export class EyePasts {
  private readonly all = new Map<number, { frame: number; now: Eye; was: Eye | null }>();
  frame = 0;
  see(eye: number, now: Eye): void {
    const e = this.all.get(eye);
    if (e?.frame === this.frame) e.now = now; else this.all.set(eye, { frame: this.frame, now, was: e ? e.now : null });
  }
  /** Null: it has seen nothing before. */
  was(eye: number): Eye | null { return this.all.get(eye)?.was ?? null; }
}

/** Boxes on the screen. The numbers of each are from 0: `clip` by columns, `into` three rows from the view into the box, `old` the rows 0, 1 and 3 of where it was. */
interface Boxes { place: Place; numbers: Float32Array; clip: number; into: readonly number[] | null; old: readonly number[] | null }

const EPS = 1e-3;
function boxesIn(geometry: NonNullable<Made['geometry']>, name: string, lens: Matrix4, was: Eye | null): Boxes | null {
  const clip = geometry.attributes[name], data = clip?.data;
  if (!geometry.isInstancedBufferGeometry || clip?.itemSize !== 16 || !data || !(data.array instanceof Float32Array)) return null;
  const { array, stride } = data, count = Math.min(geometry.instanceCount ?? Infinity, Math.floor(array.length / stride)), c = clip.offset ?? 0;
  if (!count) return null;
  const place: Place = { owner: data, array, stride, at: [0, 0, 0], count }, numbers = array.slice(0, count * stride);
  const rows = Object.values(geometry.attributes).filter((a) => a?.data === data && a.itemSize === 4).map((a) => a!.offset ?? 0).sort((a, b) => a - b);
  // The box in the view, by columns.
  const box = lens.clone().invert().multiply(lens.clone().fromArray(numbers, c)), e = box.elements;
  if (![e[3]!, e[7]!, e[11]!].every((n) => Math.abs(n) < EPS) || Math.abs(e[15]! - 1) > 0.01) return null; // it is no thing in this view
  const back = box.clone().invert().elements, like = (at: number, row: number): boolean => [0, 1, 2, 3].every((k) => Math.abs(numbers[at + k]! - back[k * 4 + row]!) < EPS + 0.01 * Math.abs(back[k * 4 + row]!));
  const into = [0, 1, 2].map((row) => rows.find((at) => like(at, row)) ?? -1), left = rows.filter((at) => !into.includes(at));
  // Things keep their size, whatever way they have gone since.
  const long = (m: ArrayLike<number>, k: number): number => Math.hypot(m[k * 4]!, m[k * 4 + 1]!, m[k * 4 + 2]!);
  let old: readonly number[] | null = null;
  if (was && left.length >= 3) {
    const o = left.slice(0, 3), then = was.lens.clone().invert().multiply(fromRows(was.lens.clone(), numbers, 0, o)).elements;
    if ([0, 1, 2].every((k) => Math.abs(long(then, k) / long(e, k) - 1) < 0.05)) old = o;
  }
  return { place, numbers, clip: c, into: into.includes(-1) ? null : into, old };
}

/** Where a thing was on the screen: the third row follows from the last one, as each lens makes both of how far away it is. */
function fromRows(lens: Matrix4, n: Float32Array, o: number, [a, b, d]: readonly number[]): Matrix4 {
  const p = lens.elements, z = p[10]!, near = p[14]!, row = (at: number, k: number): number => n[o + at + k]!;
  return lens.set(row(a!, 0), row(a!, 1), row(a!, 2), row(a!, 3), row(b!, 0), row(b!, 1), row(b!, 2), row(b!, 3),
    -z * row(d!, 0), -z * row(d!, 1), -z * row(d!, 2), -z * row(d!, 3) + near, row(d!, 0), row(d!, 1), row(d!, 2), row(d!, 3));
}

const screenOf = ({ lens, world }: Eye): Matrix4 => lens.clone().multiply(world.clone().invert());

export class ViewThings {
  private constructor(private readonly places: ReadonlyArray<{ place: Place; numbers: Float32Array }>, private readonly boxes: readonly Boxes[], private readonly from: Eye, private readonly was: Eye | null) {}

  /** What there is of that in a step which the page is about to draw. `camera`: the player's, where the page has it now. `was`: that eye in the last frame. */
  static in(scene: Object3D, camera: PerspectiveCamera, was: Eye | null = null): ViewThings | null {
    const found: Array<{ place: Place; numbers: Float32Array }> = [], boxes: Boxes[] = [], root = scene as unknown as Made;
    for (const o of [root, ...(root.children && root.children.length < 5 ? root.children : [])]) {
      const { geometry, material } = o;
      if (!o.visible || !geometry?.isInstancedBufferGeometry || !material?.isShaderMaterial) continue;
      const clip = clipOf(material), box = clip && boxesIn(geometry, clip, camera.projectionMatrix, was);
      if (box) { boxes.push(box); continue; }
      const said = namesOf(material), lens = said && (material.uniforms?.[said.lens]?.value as (Matrix4 & { isMatrix4?: boolean }) | null | undefined);
      if (!said || !lens?.isMatrix4 || !camera.projectionMatrix.equals(lens)) continue;
      const place = placeOf(geometry, said.rows), numbers = place?.array.slice(0, place.count * place.stride);
      if (place?.count && upright(numbers!, 0, place.at)) found.push({ place, numbers: numbers! });
    }
    return found.length || boxes.length ? new ViewThings(found, boxes, { lens: camera.projectionMatrix.clone(), world: camera.matrixWorld.clone() }, was) : null;
  }

  /** While `draw` runs they are what this camera has before it. `was`: the same eye in the last frame. */
  during(camera: PerspectiveCamera, draw: () => void, was: Eye | null = null): void {
    const all = [...this.places, ...this.boxes], before = all.map(({ place, numbers }) => place.array.slice(0, numbers.length));
    const e = camera.matrixWorld.clone().invert().multiply(this.from.world).elements;
    for (const { place: { owner, array, stride, at: [a, b, c], count }, numbers } of this.places) {
      array.set(numbers);
      for (let i = 0; i < count; i++) {
        const o = i * stride;
        for (const r of [a, b, c]) {
          const x = numbers[o + r]!, y = numbers[o + r + 1]!, z = numbers[o + r + 2]!;
          for (let k = 0; k < 3; k++) array[o + r + k] = e[k]! * x + e[4 + k]! * y + e[8 + k]! * z;
        }
        const x = numbers[o + a + 3]!, y = numbers[o + b + 3]!, z = numbers[o + c + 3]!;
        [a, b, c].forEach((r, k) => { array[o + r + 3] = e[k]! * x + e[4 + k]! * y + e[8 + k]! * z + e[12 + k]!; });
      }
      owner.needsUpdate = true;
    }
    if (this.boxes.length) this.turnBoxes(camera, was);
    try { draw(); } finally {
      all.forEach(({ place }, i) => { place.array.set(before[i]!); place.owner.needsUpdate = true; });
    }
  }

  private turnBoxes(camera: PerspectiveCamera, was: Eye | null): void {
    const { from } = this, here: Eye = { lens: camera.projectionMatrix, world: camera.matrixWorld };
    const screen = screenOf(here).multiply(screenOf(from).invert()), view = from.world.clone().invert().multiply(here.world).elements;
    const then = this.was && was && screenOf(was).multiply(screenOf(this.was).invert()), one = from.lens.clone();
    for (const { place: { owner, array, stride, count }, numbers, clip, into, old } of this.boxes) {
      array.set(numbers);
      for (let i = 0; i < count; i++) {
        const o = i * stride;
        one.fromArray(numbers, o + clip).premultiply(screen).toArray(array, o + clip);
        for (const r of into ?? []) for (let k = 0; k < 4; k++) array[o + r + k] = numbers[o + r]! * view[k * 4]! + numbers[o + r + 1]! * view[k * 4 + 1]! + numbers[o + r + 2]! * view[k * 4 + 2]! + numbers[o + r + 3]! * view[k * 4 + 3]!;
        if (!old || !then) continue;
        const m = fromRows(one.copy(this.was!.lens), numbers, o, old).premultiply(then).elements;
        old.forEach((r, n) => { for (let k = 0; k < 4; k++) array[o + r + k] = m[k * 4 + (n === 2 ? 3 : n)]!; });
      }
      owner.needsUpdate = true;
    }
  }
}
