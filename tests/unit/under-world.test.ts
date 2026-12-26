import { expect, test } from 'vitest';
import type { Box } from '../../src/core/page-ui';
import { UnderWorld } from '../../src/core/under-world';

const layout = { width: 1280, height: 720 };
const box = (color: string, w = 1280, h = 720): Box => ({ x: 0, y: 0, w, h, kind: 'plate', own: false, color });
const sheet = box('rgb(4, 33, 58)'), panel = box('red', 300, 200), curtain = box('black');

test('the sheet under a world on a flat canvas is left out, and what is on it stays', () => {
  const under = new UnderWorld();
  expect(under.without({ boxes: [sheet, panel], wide: [sheet] }, layout, true)).toEqual({ boxes: [panel], wide: [] });
});

test('a page that closes the canvas while it is read does not hide its world behind the sheet', () => {
  const under = new UnderWorld();
  under.without({ boxes: [sheet, panel] }, layout, true);
  expect(under.without({ boxes: [sheet, panel] }, layout, false).boxes).toEqual([panel]);
  expect(under.without({ boxes: [panel] }, layout, false).boxes).toEqual([panel]);
  expect(under.without({ boxes: [sheet] }, layout, false).boxes, 'a new one is a menu of the page').toEqual([sheet]);
});

test('another sheet of the page hides its world, as on the flat screen', () => {
  const under = new UnderWorld();
  expect(under.without({ boxes: [curtain] }, layout, false).boxes).toEqual([curtain]);
  under.without({ boxes: [sheet] }, layout, true);
  expect(under.without({ boxes: [sheet, curtain] }, layout, false).boxes).toEqual([curtain]);
});
