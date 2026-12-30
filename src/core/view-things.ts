// Shadows under shoes and cars, glows around lamps: a page may work out by itself where such things are before its camera, and draw them over the
// finished world with nothing but the camera's lens. Those numbers are about the eye that the page has drawn for. The other eye saw them where the first
// one does, off by the distance between the two: a black smear beside every shoe. Here they are turned into what the other eye has before it.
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

export class ViewThings {
  private constructor(private readonly places: ReadonlyArray<{ place: Place; numbers: Float32Array }>, private readonly from: Matrix4) {}

  /** What there is of that in a step which the page is about to draw. `camera`: the player's, where the page has it now. */
  static in(scene: Object3D, camera: PerspectiveCamera): ViewThings | null {
    const found: Array<{ place: Place; numbers: Float32Array }> = [], root = scene as unknown as Made;
    for (const o of [root, ...(root.children && root.children.length < 5 ? root.children : [])]) {
      const { geometry, material } = o, said = o.visible && geometry?.isInstancedBufferGeometry && material?.isShaderMaterial ? namesOf(material) : null;
      const lens = said && (material!.uniforms?.[said.lens]?.value as (Matrix4 & { isMatrix4?: boolean }) | null | undefined);
      if (!said || !lens?.isMatrix4 || !camera.projectionMatrix.equals(lens)) continue;
      const place = placeOf(geometry!, said.rows), numbers = place?.array.slice(0, place.count * place.stride);
      if (place?.count && upright(numbers!, 0, place.at)) found.push({ place, numbers: numbers! });
    }
    return found.length ? new ViewThings(found, camera.matrixWorld.clone()) : null;
  }

  /** While `draw` runs they are what this camera has before it. */
  during(camera: PerspectiveCamera, draw: () => void): void {
    const e = camera.matrixWorld.clone().invert().multiply(this.from).elements, was = this.places.map(({ place, numbers }) => place.array.slice(0, numbers.length));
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
    try { draw(); } finally {
      this.places.forEach(({ place }, i) => { place.array.set(was[i]!); place.owner.needsUpdate = true; });
    }
  }
}
