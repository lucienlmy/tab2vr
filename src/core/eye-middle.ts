// The last touches of a page (dark corners, drops on a visor, a haze towards the sun) are often worked out about the middle of the picture.
// On a monitor the player looks there. The headset's lenses look outwards, each to its own side, so the middle of a picture is another direction
// for each eye: one of them sees a side of the world darker than the other does. Here such a shader counts from where the eye looks straight
// ahead. What it reads from the page's pictures stays where it is.
import { onlyCovers } from './headset-layer';
import type { FlatCamera } from './overlays';
import type { Matrix4, Mesh, Object3D, Vector2, WebGLRenderTarget } from 'three';

export const MIDDLE = 'tab2vrMiddle';
const HALF = String.raw`(?:0?\.50*|vec2\s*\(\s*0?\.50*\s*(?:,\s*0?\.50*\s*)?\))(?![\w.]|\s*[*/])`, ONE = String.raw`(?:1\.0*|vec2\s*\(\s*1\.0*\s*(?:,\s*1\.0*\s*)?\))(?![\w.]|\s*[*/])`, TWO = String.raw`2\.0*(?![\w.])`;
const READ = /\btexture\w*\s*\(\s*\w+\s*,\s*(\w+)\b/g;

interface Fn { name: string; params: string[]; from: number; body: number; to: number }

/** Where the bracket that opens at `from` closes, and what is between its commas. */
function inside(code: string, from: number): { parts: string[]; end: number } | null {
  const parts: string[] = [];
  for (let i = from, depth = 0, last = from + 1; i < code.length; i++) {
    const c = code[i]!;
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (--depth === 0) { parts.push(code.slice(last, i)); return { parts, end: i }; } } else if (c === ',' && depth === 1) { parts.push(code.slice(last, i)); last = i + 1; }
  }
  return null;
}

function functions(code: string): Fn[] {
  return [...code.matchAll(/\b(?:void|float|int|bool|[iub]?vec[234]|mat[234]|[A-Z]\w*)\s+(\w+)\s*(\()[^(){};]*\)\s*\{/g)].flatMap((m) => {
    const open = m.index + m[0].indexOf('('), given = inside(code, open), body = m.index + m[0].length - 1, all = inside(code, body);
    return given && all ? [{ name: m[1]!, params: given.parts.map((p) => /\bvec2\s+(\w+)\s*$/.exec(p)?.[1] ?? ''), from: open, body, to: all.end }] : [];
  });
}

/** Steps on a smaller picture often have no place handed to them, and work it out of the pixel they draw: which uniform makes a share of the picture of it. */
function ofPixel(code: string, value: string): number | null {
  const by = /^[\s(]*(?:floor\s*\(\s*)?gl_FragCoord\s*\.\s*xy(?:[\s\d.()+*-]|\bfloor\b|\bvec2\b)*[*/]\s*([A-Za-z_]\w*)(?:\s*\.\s*xy)?\s*$/.exec(value)?.[1];
  const given = by && new RegExp(`\\buniform\\b[^;{}]*\\b${by}\\b[^;{}]*;`).exec(code);
  return given ? given.index + given[0].length : null;
}

/** No `#if` is open there: every branch of the shader has what is declared. */
const always = (code: string, at: number): boolean => { let open = 0; for (const [, end] of code.slice(0, at).matchAll(/^[ \t]*#[ \t]*(?:if|(endif))/gm)) open += end ? -1 : 1; return !open; };

/** The first line of the shader that is no instruction to the compiler and stands in every branch: whatever counts from the middle comes after it. */
function firstLine(code: string): number | null {
  let on = false;
  for (const { 0: line, index } of code.matchAll(/[^\n]+/g)) {
    const told: boolean = on || /^\s*#/.test(line);
    on = told && /\\\s*$/.test(line);
    if (!told && line.trim() && always(code, index)) return index;
  }
  return null;
}

/** What runs when `main` does: three.js puts many functions into every shader that nothing there calls. */
function running(code: string, fns: Fn[], main: Fn): string {
  const reached = new Set([main]);
  for (const f of reached) for (const [, name] of code.slice(f.body, f.to).matchAll(/\b(\w+)\s*\(/g)) for (const g of fns) if (g.name === name) reached.add(g);
  return [...reached].map((f) => code.slice(f.body, f.to)).join('\n');
}

/** The code without calls that make one number of a place: that is no place any more. */
function placesOnly(text: string): string {
  for (let m; (m = /\b(?:length|dot|distance)\s*\(/.exec(text));) {
    const end = inside(text, m.index + m[0].length - 1)?.end;
    if (end === undefined) break;
    text = text.slice(0, m.index) + ' 0 ' + text.slice(end + 1);
  }
  return text;
}

/** The uniforms with two numbers. */
const pairs = (code: string): Set<string> => new Set([...code.matchAll(/\buniform\s+(?:(?:highp|mediump|lowp)\s+)?vec2\s+([^;]+);/g)].flatMap((m) => m[1]!.split(',').map((n) => n.trim())));

/**
 * A thing that sits on the player's head, such as the slit of a helmet: its corners are given as directions, and the page makes places in the picture of
 * them with the reach of its lens alone, as if that looked straight ahead. The same `source`: it does something else.
 */
export function aboutAhead(source: string): string {
  if (source.includes(MIDDLE)) return source;
  const code = source.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ' ')), reach = pairs(code);
  const all = [...code.matchAll(/\bgl_Position\s*=\s*vec4\s*\(\s*\w+\s*\/\s*(\w+)(?=\s*,)/g)], main = /\bvoid\s+main\s*\(/.exec(code), first = firstLine(code);
  if (all.length !== 1 || !reach.has(all[0]![1]!) || [...code.matchAll(/\bgl_Position\b/g)].length !== 1 || !main || first === null || first > main.index) return source;
  const at = all[0]!.index + all[0]![0].length;
  return `${source.slice(0, first)} uniform highp vec2 ${MIDDLE};${source.slice(first, at)} + 2.0*${MIDDLE}${source.slice(at)}`;
}

const CAMERA = /\b(?:modelViewMatrix|viewMatrix|modelMatrix|normalMatrix|projectionMatrix|instanceMatrix|cameraPosition|project_vertex)\b/;

/**
 * Many small things on the glass before the player, such as drops of rain: the page keeps their places in the picture, and no camera has a say in them.
 * At the same place of both pictures they would be seen double. The same `source`: it is something else.
 */
export function aboutGlass(source: string): string {
  if (source.includes(MIDDLE)) return source;
  const code = source.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ' ')), fns = functions(code), main = fns.find((f) => f.name === 'main'), first = firstLine(code);
  const put = [...code.matchAll(/\bgl_Position\s*=\s*vec4\s*\([^;]*\)\s*;/g)], [only] = put;
  if (!only || !main || first === null || first > main.from || [...code.matchAll(/\bgl_Position\b/g)].length !== 1 || only.index < main.body || only.index > main.to) return source;
  const run = running(code, fns, main), used = (names: string): boolean => names.split(',').some((n) => new RegExp(String.raw`(?<![\w.])${/\w+/.exec(n)?.[0]}\b`).test(run));
  const declared = (kind: string) => [...code.matchAll(new RegExp(String.raw`\b${kind}\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;{}()]+);`, 'g'))].map(([, type, names]) => ({ type: type!, names: names! }));
  // More than plain numbers from the page: that may be the place of something in the world.
  if (CAMERA.test(run) || declared('uniform').some(({ type, names }) => !/^(?:float|int|bool)$/.test(type) && used(names))) return source;
  if (!declared('(?:attribute|in)').some(({ type, names }) => /^vec[234]$/.test(type) && !/^\s*(?:position|normal|uv\d?|color)\s*$/.test(names) && used(names))) return source;
  const to = only.index + only[0].length;
  return `${source.slice(0, first)} uniform highp vec2 ${MIDDLE};${source.slice(first, only.index)}{ ${source.slice(only.index, to)} gl_Position.xy += 2.0*${MIDDLE}*gl_Position.w; }${source.slice(to)}`;
}

const glassy = new Map<string, boolean>();
/** Is there nothing else in it than such things, each with a place of its own? */
export function isOnGlass(scene: Object3D): boolean {
  let some = false, all = true;
  scene.traverseVisible?.((o) => {
    const { geometry, material, isPoints } = o as Partial<Mesh> & { isPoints?: boolean };
    if (!material || !all) return;
    some = true;
    const own = [material].flat()[0] as { isShaderMaterial?: boolean; vertexShader?: string };
    all = !!own?.isShaderMaterial && !!own.vertexShader && !!(isPoints || (geometry as { isInstancedBufferGeometry?: boolean } | undefined)?.isInstancedBufferGeometry);
    if (!all) return;
    let is = glassy.get(own.vertexShader!);
    if (is === undefined) glassy.set(own.vertexShader!, is = aboutGlass(own.vertexShader!) !== own.vertexShader);
    all = is;
  });
  return some && all;
}

/** The numbers of a lens that hardly bends the picture, as a visor does: `lens-check` can't tell it from the pixels, but the eyes see it half a degree apart. */
const WEAK = { size: 0.04, bend: 0.1 };

/**
 * A step that bends the picture a little about its middle, and may have frost or drops on that glass. The page reads its picture at the bent place, so what
 * it does with the place itself is on the glass: all of that counts from where the eye looks, and the bent place is one of the picture again.
 */
function aboutLens(source: string, code: string, main: Fn, varyings: string[]): string | null {
  const body = code.slice(main.body, main.to), number = String.raw`(\d*\.?\d+)`, word = (n: string) => new RegExp(String.raw`(?<![\w.])${n}\b`, 'g'), has = (t: string, n: string) => word(n).test(t);
  for (const v of varyings) {
    const off = new RegExp(String.raw`\bvec2\s+(\w+)\s*=\s*${v}\s*-\s*${HALF}\s*;`).exec(body)?.[1];
    if (!off || new RegExp(String.raw`(?<![\w.])(?:${v}|${off})(?:\.\w+)?\s*[-+*/]=`).test(body)) continue;
    const square = String.raw`dot\s*\(\s*${off}\s*,\s*${off}\s*\)`, short = new RegExp(String.raw`\bfloat\s+(\w+)\s*=\s*${square}\s*;`).exec(body)?.[1], r2 = short ? `(?:${square}|${short}\\b)` : square;
    const by = String.raw`${off}\s*\*\s*\(\s*${number}\s*[-+]\s*(?:${number}\s*\*\s*${r2}|${r2}\s*\*\s*${number})\s*\)`;
    const found = [...body.matchAll(new RegExp(String.raw`\bvec2\s+(\w+)\s*=\s*(?:(${HALF})\s*\+\s*${by}|${by}\s*\+\s*(${HALF}))\s*;`, 'g'))], [lens] = found;
    if (found.length !== 1 || !lens) continue;
    const place = lens[1]!, size = +(lens[3] ?? lens[6])!, bend = +(lens[4] ?? lens[5] ?? lens[7] ?? lens[8])!;
    if (!(Math.abs(size - 1) <= WEAK.size && bend <= WEAK.bend)) continue;
    const glass = new Set([v, off]), pictures = new Set<string>(), onGlass = new Set<string>();
    for (const line of body.split(/[;{}]/)) {
      if (has(line, v) && /\bvec4\s*\(|\bmat[234]\b/.test(line)) return null; // a direction of the camera
      for (const part of inside(`(${line})`, 0)?.parts ?? [line]) {
        const set = /^\s*(?:(?:const\s+)?\w+\s+)?(\w+)\s*=(?!=)([^]*)$/.exec(part);
        if (set && set[1] !== place && !has(set[2]!, place) && [...glass].some((g) => has(set[2]!, g))) glass.add(set[1]!);
      }
    }
    for (const m of body.matchAll(/\btexture\w*\s*\(/g)) {
      const [picture = '', at = ''] = inside(body, m.index + m[0].length - 1)?.parts ?? [];
      if (has(at, place)) pictures.add(picture.trim()); else if ([...glass].some((g) => has(at, g))) onGlass.add(picture.trim());
    }
    if (!pictures.size || [...onGlass].some((p) => pictures.has(p))) return null;
    const half = lens[2] ?? lens[9]!, at = main.body + lens.index + (lens[2] ? lens[0].indexOf(half, lens[0].indexOf('=')) : lens[0].lastIndexOf(half));
    const puts = [...[...body.matchAll(word(v))].map((m) => ({ at: main.body + m.index, long: v.length, put: `(${v}-${MIDDLE})` })), { at, long: half.length, put: `(${half}+${MIDDLE})` }];
    return puts.sort((a, b) => b.at - a.at).reduce((out, p) => out.slice(0, p.at) + p.put + out.slice(p.at + p.long), source);
  }
  return null;
}

/**
 * The shader takes how far the middle lies aside out of the page's own lens: with `(uv * 2 - 1) * Q[0][0] + Q[3][0]` its directions are right as they are, and
 * the middle must not be taken off twice. A lens has nothing where a turned camera has its other numbers, so a matrix read there as well is no lens.
 */
function ownLens(code: string): boolean {
  const read = new Map<string, Set<string>>();
  for (const [, name, column, row, names] of code.matchAll(/(?<![\w.])(\w+)\s*\[\s*([0-3])\s*\]\s*(?:\[\s*([0-3])\s*\]|\.([xyzwrgba]+)(?!\w))/g)) {
    const at = read.get(name!) ?? new Set<string>();
    read.set(name!, at);
    for (const r of row ?? names!) at.add(column! + (names ? 'xyzwrgba'.indexOf(r) % 4 : r));
  }
  return [...read.values()].some((at) => at.has('00') && (at.has('20') || at.has('30')) && !at.has('10') && !at.has('01'));
}

/** The shader `source` of a step over the whole picture, counting from `MIDDLE`. The same `source`: it does not count from there, or uses that in a way that has to stay. */
export function aboutMiddle(source: string): string {
  if (source.includes(MIDDLE) || !/\btexture/.test(source)) return source;
  const code = source.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ' ')); // every letter stays where it is
  const declared = [...code.matchAll(/\b(?:varying|in)\s+(?:(?:highp|mediump|lowp)\s+)?vec2\s+(\w+)\s*;/g)], varyings = declared.map((m) => m[1]!);
  const fns = functions(code), main = fns.find((f) => f.name === 'main');
  if (!main) return source;
  const lens = declared[0] && aboutLens(source, code, main, varyings), first = lens && firstLine(code);
  if (lens && typeof first === 'number' && first < main.from && always(code, main.body) && !fns.some((f) => f !== main && varyings.some((v) => !f.params.includes(v) && new RegExp(`(?<![\\w.])${v}\\b`).test(code.slice(f.body, f.to))))) return `${lens.slice(0, first)} uniform highp vec2 ${MIDDLE};${lens.slice(first)}`;
  // The names of the pixel's place in each function.
  const names = new Map(fns.map((f) => [f, new Set(varyings.filter((v) => !f.params.includes(v)))]));
  let declare = declared[0] && declared[0].index + declared[0][0].length;
  for (const f of fns) for (const [, name, value] of code.slice(f.body, f.to).matchAll(/\bvec2\s+(\w+)\s*=\s*([^;]*\bgl_FragCoord\b[^;]*);/g)) {
    const at = ofPixel(code, value!);
    if (at !== null) { names.get(f)!.add(name!); declare ??= at; }
  }
  if (declare === undefined) return source;
  for (let more = true; more;) {
    more = false;
    for (const f of fns) {
      const mine = names.get(f)!, body = code.slice(f.body, f.to);
      for (const [, to, from] of body.matchAll(/\bvec2\s+(\w+)\s*=\s*(\w+)\s*[;,]/g)) if (mine.has(from!) && !mine.has(to!)) { mine.add(to!); more = true; }
      f.params.forEach((p, i) => {
        if (!p || mine.has(p)) return;
        const calls = fns.flatMap((g) => [...code.slice(g.body, g.to).matchAll(new RegExp(`\\b${f.name}\\s*\\(`, 'g'))].map((m) => ({ g, arg: inside(code, g.body + m.index + m[0].length - 1)?.parts[i]?.trim() })));
        // Its neighbours are places of the picture as well.
        if (calls.length && calls.every(({ g, arg }) => arg && names.get(g)!.has(/^(\w+)\s*[-+]/.exec(arg)?.[1] ?? arg) && !new RegExp(`[-+]\\s*${HALF}\\s*$`).test(arg))) { mine.add(p); more = true; }
      });
    }
  }
  if (!fns.some((f) => [...code.slice(f.body, f.to).matchAll(READ)].some((m) => names.get(f)!.has(m[1]!)))) return source; // no step of the picture
  const found: Array<{ at: number; put: string }> = [], given = pairs(code);
  let rays = false;
  // Times the reach of the lens it is a direction, and by that very number the page makes a place of a direction again: there the middle is added.
  const reach = [...given].filter((u) => fns.some((f) => names.get(f)!.size && new RegExp(String.raw`(?<![\w.])(?:${[...names.get(f)!].join('|')})\s*\*\s*${TWO}\s*-\s*${ONE}\s*\)\s*\*\s*${u}\b(?!\s*[.*/])`).test(code.slice(f.body, f.to))));
  const again = new RegExp(String.raw`/\s*(?:${reach.join('|')})\s*\*\s*0?\.50*\s*\+\s*${HALF}`, 'g'), without = (t: string): string => { const u = reach.length ? t.replace(again, ' ') : t; return turns ? u.replace(back, ' ') : u; };
  // The same with the whole reach: `(uv - .5) * reach` is a direction and `.5 - p.xy / (p.z * reach)` a place again, as where shadows in corners look for what is
  // near. Were only one of the two about the middle, everything would be found beside its place, and one eye would have a black spot on a wall close by.
  const all = [...new Set([...names.values()].flatMap((n) => [...n]))].join('|');
  const spans = [...given].filter((u) => new RegExp(String.raw`(?<![\w.])(?:${all})\s*-\s*${HALF}\s*\)\s*\*\s*${u}\b(?!\s*[.*/])`).test(code)), U = `(?:${spans.join('|')})`;
  const over = String.raw`(?<![\w.])[\w.]+(?:\s*/\s*-?[\w.]+)?\s*/\s*(?:\(\s*-?(?:[\w.]+\s*\*\s*${U}|${U}\s*\*\s*-?[\w.]+)\s*\)|${U}(?![\w.]))`;
  const back = new RegExp(String.raw`(?<![\w.*/-]\s*)(${HALF})\s*[-+]\s*${over}|${over}\s*\+\s*${HALF}`, 'g'), turns = spans.length > 0 && back.test(code);
  if (spans.length && new RegExp(String.raw`${HALF}\s*[-+][^;]*/[^;]*\b${U}\b|/[^;]*\b${U}\b[^;]*\+\s*${HALF}`).test(code.replace(back, ' '))) return source; // in another way, which is not known here
  for (const f of fns) {
    const mine = [...names.get(f)!], body = code.slice(f.body, f.to);
    if (turns) {
      for (const m of body.matchAll(back)) found.push({ at: f.body + m.index + (m[1] ?? m[0]).length, put: `+${MIDDLE}` });
      for (const m of body.matchAll(new RegExp(String.raw`(?<![\w.])(\w+)(?:\.xy)?(?=\s*-\s*${HALF}\s*\)\s*\*\s*${U}\b)`, 'g'))) if (!mine.includes(m[1]!)) found.push({ at: f.body + m.index + m[0].length, put: `-${MIDDLE}` });
    }
    if (!mine.length) continue;
    const N = String.raw`(?<![\w.])(?:${mine.join('|')})(?:\.(xy|x|y))?(?![\w.])`, free = String.raw`(?<![*/-]\s*)`, here: typeof found = [];
    const add = (re: string, make: (m: RegExpExecArray, one: string) => [number, string]) => {
      for (const m of body.matchAll(new RegExp(re, 'g'))) { const one = m[1] === 'x' || m[1] === 'y' ? `${MIDDLE}.${m[1]}` : MIDDLE, [at, put] = make(m, one); here.push({ at: m.index + at, put }); }
    };
    add(`${free}(?:${N})(?=\\s*-\\s*${HALF})`, (m, one) => [m[0].length, `-${one}`]);
    add(`${free}${HALF}\\s*-\\s*${N}(?!\\s*[*/])`, (m, one) => [m[0].indexOf('-'), `+${one}`]);
    add(`\\bdistance\\s*\\(\\s*${N}(?=\\s*,\\s*${HALF})`, (m, one) => [m[0].length, `-${one}`]);
    const before = here.length;
    add(`${free}${N}\\s*\\*\\s*${TWO}(?=\\s*-\\s*${ONE})`, (m, one) => [m[0].length, `-2.0*${one}`]);
    add(`${free}(?<![\\w.])${TWO}\\s*\\*\\s*${N}(?=\\s*-\\s*${ONE})`, (m, one) => [m[0].length, `-2.0*${one}`]);
    rays ||= here.length > before;
    // Followed through the function: is it made a place in the picture again, or one for the camera's matrices? Then it has to stay.
    const places = new Set<string>(), holds = (t: string) => [...places].some((p) => new RegExp(`(?<![\\w.])${p}\\b`).test(t));
    let start = 0;
    for (const line of body.split(/[;{}]/)) {
      const own = here.some((h) => h.at >= start && h.at <= start + line.length), text = placesOnly(without(line));
      start += line.length + 1;
      if (!own && !holds(line)) continue;
      if (own && /\babs\s*\(/.test(line)) return source; // how far the edge is
      if ((own || holds(text)) && (/\bvec4\s*\(/.test(text) || new RegExp(`\\+\\s*${HALF}|(?<![\\w.])${HALF}\\s*\\+`).test(text))) return source;
      const set = /\bvec2\s+(\w+)\s*=/.exec(line) ?? /^\s*(\w+)\s*[-+*/]?=(?!=)/.exec(line);
      if (set && !mine.includes(set[1]!) && (own || holds(text)) && (/\bvec2\s+\w+\s*=/.test(line) || new RegExp(`\\bvec2\\s+${set[1]}\\b`).test(body))) places.add(set[1]!);
    }
    if (reach.length) for (const m of body.matchAll(again)) here.push({ at: m.index + m[0].length, put: `+${MIDDLE}` });
    found.push(...here.map(({ at, put }) => ({ at: f.body + at, put })));
  }
  if (rays && ownLens(running(code, fns, main))) return source;
  if (!found.length || (rays && new RegExp(String.raw`\*\s*0?\.50*\s*\+\s*${HALF}`).test(without(running(code, fns, main))))) return source; // it looks for places in the picture by itself
  // The page may have the first of its places only for some of its pictures, inside an `#ifdef`.
  if (!always(code, declare) || found.some((f) => f.at < declare!)) {
    const first = firstLine(code);
    if (first === null || found.some((f) => f.at < first)) return source;
    declare = first;
  }
  let out = source;
  for (const { at, put } of [...found, { at: declare, put: ` uniform highp vec2 ${MIDDLE};` }].sort((a, b) => b.at - a.at)) out = out.slice(0, at) + put + out.slice(at);
  return out;
}

type Gl = WebGL2RenderingContext;
interface Counted { place: WebGLUniformLocation | null; x: number; y: number }

/** The page's programs that count from the middle, and where that is now. */
class Middles {
  private readonly shaders = new WeakSet<WebGLShader>();
  /** Those of them that are no steps over the whole picture, but things on the player's head. */
  private readonly worn = new WeakSet<WebGLShader | WebGLProgram>();
  /** … or many small things on the glass. */
  private readonly glass = new WeakSet<WebGLShader | WebGLProgram>();
  private readonly programs = new WeakMap<WebGLProgram, Counted | null>();
  private readonly use: Gl['useProgram'];
  private now: WebGLProgram | null = null;
  private x = 0;
  private y = 0;
  private steps = false;
  private drops = false;
  /** The page has a shader for something on the player's head. */
  wears = false;

  constructor(private readonly gl: Gl) {
    const { shaderSource, attachShader, useProgram } = gl;
    this.use = useProgram;
    gl.shaderSource = (shader, source) => {
      const worn = typeof source === 'string' && source.includes('gl_Position'), ahead = worn ? aboutAhead(source) : source;
      const text = typeof source !== 'string' ? source : !worn ? aboutMiddle(source) : ahead !== source ? ahead : aboutGlass(source);
      if (text !== source) { this.shaders.add(shader); if (ahead !== source) { this.worn.add(shader); this.wears = true; } else if (worn) this.glass.add(shader); }
      shaderSource.call(gl, shader, text);
    };
    gl.attachShader = (program, shader) => {
      if (this.shaders.has(shader)) this.programs.set(program, null);
      if (this.worn.has(shader)) this.worn.add(program);
      if (this.glass.has(shader)) this.glass.add(program);
      attachShader.call(gl, program, shader);
    };
    gl.useProgram = (program) => {
      useProgram.call(gl, program);
      this.now = program;
      this.tell();
    };
  }

  /** While `draw` runs, the eye looks straight ahead this far from the middle of the picture, in shares of it. `steps`: it draws steps over the whole picture. `drops`: things on the glass. */
  during(x: number, y: number, steps: boolean, drops: boolean, draw: () => void): void {
    const { x: a, y: b, steps: c, drops: d } = this;
    [this.x, this.y, this.steps, this.drops] = [x, y, steps, drops];
    this.tell();
    try { draw(); } finally {
      [this.x, this.y, this.steps, this.drops] = [a, b, c, d];
      this.tell();
    }
  }

  private tell(): void {
    const { gl, now, steps, drops } = this;
    if (!now) return;
    let its = this.programs.get(now);
    if (its === undefined) return;
    const on = this.glass.has(now) ? drops : steps || this.worn.has(now), x = on ? this.x : 0, y = on ? this.y : 0;
    if (!its && !x && !y) return;
    if (!its) this.programs.set(now, its = { place: gl.getUniformLocation(now, MIDDLE), x: 0, y: 0 });
    if (its.x === x && its.y === y) return;
    gl.uniform2f(its.place, x, y);
    [its.x, its.y] = [x, y];
  }
}

const watched = new WeakMap<object, Middles>();

/** Every shader the page hands to this context from now on. */
export function watchMiddles(gl: RenderingContext | null): void {
  if (gl && 'texStorage2D' in gl && !watched.has(gl)) watched.set(gl, new Middles(gl as Gl));
}

/** As large as the page's picture, or the same made smaller: glow, haze and shadows in corners are often worked out at half its size. */
function ofPicture({ width, height }: { width: number; height: number }, [w, h]: readonly [number, number]): boolean {
  const share = width / w;
  return share > 0.12 && width <= w + 1 && Math.abs(height - h * share) <= 1 + h / w;
}

/** Three or six corners that the shader makes out of nothing but their number, though the shape has some of its own that it leaves alone. */
export function ownCorners(scene: Object3D): boolean {
  let some = false, all = true;
  scene.traverseVisible((o) => {
    const { geometry, material } = o as Partial<Mesh>;
    if (!material) return;
    some = true;
    const own = [material].flat()[0] as { isShaderMaterial?: boolean; vertexShader?: string }, code = own.isShaderMaterial ? (own.vertexShader ?? '').replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, '') : '';
    const corners = Math.min(geometry?.drawRange.count ?? Infinity, geometry?.index?.count ?? geometry?.attributes['position']?.count ?? Infinity);
    all &&= !!(o as Mesh).isMesh && corners <= 6 && /\bgl_VertexID\b/.test(code) && !/\b(?:uniform|attribute|position|modelViewMatrix|projectionMatrix)\b/.test(code);
  });
  return some && all;
}

/** Something in there is given how far this lens reaches: half its height and width, one step ahead. */
function knowsReach(scene: Object3D, e: ArrayLike<number>): boolean {
  let some = false;
  scene.traverseVisible((o) => {
    const { uniforms } = ((o as Mesh).material ?? {}) as { uniforms?: Record<string, { value: unknown } | undefined> };
    for (const k in uniforms) { const v = uniforms[k]?.value as Vector2 | null | undefined; if (v?.isVector2 && Math.abs(v.x * e[0]! - 1) < 1e-3 && Math.abs(v.y * e[5]! - 1) < 1e-3) some = true; }
  });
  return some;
}

/** The camera has no say in where its corners are: some pages draw their steps with the camera of the world, only because they have to name one. */
function needsNoCamera(scene: Object3D): boolean {
  let none = true;
  scene.traverseVisible((o) => {
    for (const m of [(o as Partial<Mesh>).material ?? []].flat() as Array<{ isShaderMaterial?: boolean; vertexShader?: string }>) none &&= !!m.isShaderMaterial && !/\b(?:projectionMatrix|modelViewMatrix|viewMatrix|modelMatrix|project_vertex)\b/.test(m.vertexShader ?? '');
  });
  return none;
}

/** `draw` is a step of the page for an eye with this lens. `size`: of the page's picture. */
export function aheadOf(gl: object, lens: Matrix4, size: readonly [number, number], step: { scene: Object3D; camera: FlatCamera; target: WebGLRenderTarget | null; toScreen: boolean }, draw: () => void): void {
  const m = watched.get(gl), { scene, camera, target, toScreen } = step, e = lens.elements;
  const whole = toScreen || (!!target && ofPicture(target, size));
  if (!m || (!whole && !m.wears) || (!e[8] && !e[9])) return draw();
  // A buffer without depth has no world in it. The shape of one drop may well be a sheet as large as the picture, which the shader makes small.
  const drops = !toScreen && whole && !target!.depthBuffer && isOnGlass(scene);
  // What is worn may be drawn with the camera of the world: its corners do not ask that. A step over the whole picture is so only where its shader leaves that camera alone. What is worn sits
  // where it does in a picture of any size, too: for a moment the page may draw at the size of its canvas.
  const steps = !drops && whole && (!(camera as { isPerspectiveCamera?: boolean }).isPerspectiveCamera || needsNoCamera(scene)) && (onlyCovers(scene, camera) || ownCorners(scene));
  if (!steps && !drops && !(m.wears && knowsReach(scene, e))) return draw();
  m.during(-e[8]! / 2, -e[9]! / 2, steps, drops, draw);
}
