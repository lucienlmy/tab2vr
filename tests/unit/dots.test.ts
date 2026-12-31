import { describe, expect, it } from 'vitest';
import { aboutDots, Dots, isEyes, opened, partOf, type Sight } from '../../src/core/dots';

const shader = (size: string, head = '') => `uniform mat4 projectionMatrix;\n${head}\nvoid main() {\n  vec4 mvPosition = vec4(1.0);\n  ${size}\n  gl_Position = projectionMatrix * mvPosition;\n}\n`;
const page: Sight = { height: 1080, density: 1, lens: 1.28 }, eye: Sight = { height: 2304, density: 2, lens: 1 };

describe('points of a page', () => {
  it('finds the numbers a size is made of, through other words too', () => {
    const about = aboutDots(shader('float s = uSize * uScale; gl_PointSize = clamp(s / -mvPosition.z, 1.0, 20.0);', 'uniform float uSize, uScale;\nuniform float uTime;'));
    expect(about?.numbers.sort()).toEqual(['uScale', 'uSize']);
    expect(about?.three).toBeNull();
  });
  it('sees that a size goes by the lens already', () => {
    expect(aboutDots(shader('gl_PointSize = 9.0 * projectionMatrix[1][1] / -mvPosition.z;'))?.lens).toBe(true);
    expect(aboutDots(shader('gl_PointSize = 9.0 / -mvPosition.z;'))?.lens).toBe(false);
  });
  it('leaves alone points of one pixel, points without a world, and words in a comment', () => {
    expect(aboutDots(shader('gl_PointSize = 1.0;'))).toBeNull();
    expect(aboutDots('void main() { gl_PointSize = 5.0; gl_Position = vec4(0.0); }')).toBeNull();
    expect(aboutDots(shader('// gl_PointSize = 5.0;'))).toBeNull();
  });
});

it('takes a lens that the page opens for a narrow picture for the one it had on the monitor', () => {
  const shapes = { page: 1920 / 1080, eye: 2150 / 2304 };
  expect(1.036 * opened(1.732, 1.036, shapes)).toBeCloseTo(1.732); // What the water keeps
  expect(opened(1.28, 1.28, shapes)).toBe(1);
  expect(opened(1.28, 2.4, shapes)).toBe(1); // it aims
  expect(opened(4, 1, shapes)).toBe(1); // another camera
  expect(opened(0, 1, shapes)).toBe(1);
});

it('tells the picture of an eye, whole or smaller, from a map and from a picture of the shape of the window', () => {
  const its = { width: 2150, height: 2304 };
  expect(isEyes(2150, 2304, its)).toBe(true);
  expect(isEyes(1075, 1152, its)).toBe(true);
  expect(isEyes(537, 576, its)).toBe(true);
  expect(isEyes(512, 512, its)).toBe(false);
  expect(isEyes(1920, 1080, its)).toBe(false);
});

describe('a number that may follow the picture', () => {
  it('knows the height, half of it, and one pixel of it', () => {
    const by = 2304 / 1080;
    expect(partOf(2304, 1080, page, eye)).toBeCloseTo(by);
    expect(partOf(1152, 540, page, eye)).toBeCloseTo(by);
    expect(partOf(1 / 2304, 1 / 1080, page, eye)).toBeCloseTo(by);
  });
  it('knows the density', () => expect(partOf(2, 1, page, eye)).toBe(2));
  it('sees a height that is still the one of the window', () => expect(partOf(1080, 1080, page, eye)).toBe('old'));
  it('takes a small number for one of the page, and does not guess about a large one', () => {
    expect(partOf(3.2, 3.2, page, eye)).toBe(1);
    expect(partOf(3.5, 3.2, page, eye)).toBe(1);
    expect(partOf(777, 500, page, eye)).toBeNull();
  });
});

describe('a page that hears of its new size only after many frames', () => {
  /** As much of WebGL as it takes: one program of three.js with points, whose shader has `scale`. */
  function run(hearsAt: number, frames: number, late = (_: number): number => 1): number[] {
    let now = 0;
    const set: number[] = [], none = () => {}, gl = {
      drawingBufferWidth: 1280, drawingBufferHeight: 720, shaderSource: none, attachShader: none, useProgram: none, deleteProgram: none, viewport: none, drawArrays: none, drawElements: none, drawArraysInstanced: none, drawElementsInstanced: none,
      uniform1f: (_: unknown, v: number) => { set.push(v); }, getUniformLocation: (_: unknown, name: string) => ({ name }), getUniform: () => 360,
    } as unknown as WebGL2RenderingContext;
    const dots = new Dots(gl, () => now), program = {} as WebGLProgram, sh = {} as WebGLShader;
    gl.shaderSource(sh, shader('gl_PointSize = size * scale / -mvPosition.z;', '#define USE_SIZEATTENUATION\nuniform float size;\nuniform float scale;'));
    gl.attachShader(program, sh);
    gl.useProgram(program);
    dots.before(1, 1.7);
    for (let i = 0; i < frames; i++, now += 1000 / 72) dots.sees(640, 720, 1, 1.2, i < hearsAt ? 1.7 : 1.3 * late(i));
    return set;
  }
  const right = Math.round((1.2 / 1.7) * 200) / 200;
  it('has the right size in the end, early or late', () => {
    expect(run(3, 400).at(-1)).toBeCloseTo(right);
    expect(run(100, 400).at(-1), 'after 1.4 seconds').toBeCloseTo(right);
  });
  it('is not misled when it aims in the meantime', () => {
    expect(run(100, 400, (i) => (i > 200 && i < 240 ? 2 : 1)).at(-1)).toBeCloseTo(right);
  });
});
