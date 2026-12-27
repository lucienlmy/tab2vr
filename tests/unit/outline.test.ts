import { expect, test } from 'vitest';
import { linearOf, outlineOf, polygonOf, slantOf, STRAIGHT, traceOutline } from '../../src/core/outline';

const lean = 'matrix(1, 0, -0.2, 1, 0, 0)', back = 'matrix(1, 0, 0.2, 1, 0, 0)';

test('a slant is counted together with what the element stands in; what is turned round has none', () => {
  expect(slantOf(linearOf(STRAIGHT, lean))).toBe(-0.2);
  expect(slantOf(linearOf(linearOf(STRAIGHT, lean), back))).toBe(0);
  expect(slantOf(linearOf(linearOf(STRAIGHT, 'matrix(2, 0, 0, 2, 5, 5)'), lean))).toBe(-0.2);
  expect(slantOf(linearOf(STRAIGHT, 'matrix(0.9, 0.4, -0.4, 0.9, 0, 0)'))).toBe(0);
  expect(slantOf(linearOf(STRAIGHT, 'none'))).toBe(0);
});

test('the corners of a slanted box are where the page has them, and a straight one has no outline', () => {
  const place = { left: 90, top: 50, width: 120, height: 100 }; // 100 x 100, 20 px of slant
  expect(outlineOf({ w: 100, h: 100 }, place, -0.2, null)).toEqual([0.1667, 0, 1, 0, 0.8333, 1, 0, 1]);
  expect(outlineOf({ w: 100, h: 100 }, place, 0, null)).toBeNull();
  expect(outlineOf({ w: 50, h: 50 }, place, -0.2, null), 'shown twice as large').toEqual([0.1667, 0, 1, 0, 0.8333, 1, 0, 1]);
});

test('a box that is cut out keeps its corners, and only what is shown of it when a list scrolls', () => {
  const cut = polygonOf('polygon(0px 0px, 100% 0px, 100% 50%, calc(100% - 20px) 100%, 0px 100%)', 100, 40), place = { left: 0, top: 0, width: 100, height: 40 };
  expect(outlineOf({ w: 100, h: 40 }, place, 0, cut)).toEqual([0, 0, 1, 0, 1, 0.5, 0.8, 1, 0, 1]);
  const half = outlineOf({ w: 100, h: 40 }, place, 0, cut, { ...place, height: 20 })!;
  expect(Math.max(...half)).toBe(1);
  expect(outlineOf({ w: 100, h: 40 }, place, 0, cut, { ...place, top: 80 })).toBeNull();
});

test('it is drawn from corner to corner', () => {
  const seen: unknown[] = [], note = (name: string) => (...a: number[]) => void seen.push([name, ...a.map(Math.round)]);
  const ctx = { beginPath: note('begin'), moveTo: note('move'), lineTo: note('line'), arcTo: note('arc'), closePath: note('close') };
  traceOutline(ctx, [0.2, 0, 1, 0, 0.8, 1, 0, 1], 10, 20, 100, 50, 0);
  expect(seen).toEqual([['begin'], ['move', 30, 20], ['line', 110, 20], ['line', 90, 70], ['line', 10, 70], ['close']]);
});
