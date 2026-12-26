import { expect, test } from 'vitest';
import { CanvasSize } from '../../src/core/canvas-size';

class Canvas { private w = 1280; private h = 720; get width() { return this.w; } set width(n) { this.w = n; } get height() { return this.h; } set height(n) { this.h = n; } }
const make = () => { const asked: number[][] = [], canvas = new Canvas(); return { asked, canvas, r: { domElement: canvas, xr: { isPresenting: true }, setSize: (...a: number[]) => { asked.push(a); } } }; };
const until = (s: CanvasSize, world: [number, number], ms: number, from = 0) => { for (let t = from; t <= from + ms; t += 14) if (s.see(world, [2688, 2880], t)) return true; return false; };

test('a page that goes on drawing as large as its canvas finds it as large as the eye, only while it works', () => {
  const { r, canvas, asked } = make(), s = new CanvasSize(r as never);
  expect(until(s, [1280, 720], 1000), 'it may still wait for its window to come to rest').toBe(false);
  expect(until(s, [1280, 720], 2000, 1014)).toBe(true);
  s.during([2688, 2880], () => { expect([canvas.width, canvas.height]).toEqual([2688, 2880]); r.setSize(1280, 720); });
  expect([canvas.width, canvas.height]).toEqual([1280, 720]);
  expect(asked).toEqual([]);
  r.setSize(5, 5);
  expect(asked).toEqual([[5, 5]]);
  expect(until(s, [2688, 2880], 5000, 4000), 'it does what it is told').toBe(false);
});

test('a page that this does not help has its own canvas again, and is left alone', () => {
  const { r, canvas } = make(), s = new CanvasSize(r as never);
  expect(until(s, [1280, 720], 3000)).toBe(true);
  expect(until(s, [1280, 720], 3000, 4000)).toBe(true);
  expect(s.on).toBe(false);
  s.during([2688, 2880], () => { expect(canvas.width).toBe(1280); });
  expect(until(s, [1280, 720], 9000, 8000)).toBe(false);
});

test('a page whose picture has another size than its canvas is none of these', () => {
  const s = new CanvasSize(make().r as never);
  expect(until(s, [2688, 2880], 5000)).toBe(false);
  expect(until(s, [640, 360], 5000, 6000)).toBe(false);
});

test('a canvas as large as both eyes together, as three.js makes it for a headset, is too large for one of them', () => {
  const { r, canvas } = make(), s = new CanvasSize(r as never);
  [canvas.width, canvas.height] = [5376, 2880];
  expect(until(s, [5376, 2880], 3000)).toBe(true);
  s.during([2688, 2880], () => { expect([canvas.width, canvas.height]).toEqual([2688, 2880]); });
  expect([canvas.width, canvas.height]).toEqual([5376, 2880]);
});
