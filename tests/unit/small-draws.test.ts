import { describe, expect, it } from 'vitest';
import { around, copyOf } from '../../src/core/small-draws';

const size = { width: 1280, height: 720 };
describe('small pictures that a page draws on its canvas', () => {
  it('knows the part of the canvas that they take', () => {
    expect(around([{ x: 0, y: 520, w: 200, h: 200 }], size)).toEqual({ x: 0, y: 520, w: 200, h: 200 });
    expect(around([{ x: 0, y: 520, w: 200, h: 200 }, { x: 300, y: 500, w: 100, h: 100 }], size)).toEqual({ x: 0, y: 500, w: 400, h: 220 });
  });
  it('leaves the whole picture alone, and what does not fit', () => {
    expect(around([], size)).toBeNull();
    expect(around([{ x: 0, y: 0, w: 1280, h: 720 }], size)).toBeNull();
    expect(around([{ x: 0, y: 1000, w: 200, h: 200 }], size)).toBeNull();
    expect(around([{ x: 0, y: 0, w: 0, h: 0 }], size)).toBeNull();
  });
  it('copies the part of the larger canvas that the page knows', () => {
    const image = {};
    expect(copyOf([image, 5, 6], size)).toEqual([image, 0, 0, 1280, 720, 5, 6, 1280, 720]);
    expect(copyOf([image, 5, 6, 64, 36], size)).toEqual([image, 0, 0, 1280, 720, 5, 6, 64, 36]);
    expect(copyOf([image, 1, 2, 3, 4, 5, 6, 7, 8], size)).toEqual([image, 1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
