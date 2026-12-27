import { describe, expect, it } from 'vitest';
import { ReadPlaces } from '../../src/core/read-places';

function page() {
  class Element { constructor(private readonly box: object) {} getBoundingClientRect() { return this.box; } }
  const own = Element.prototype.getBoundingClientRect;
  return { Element, own, win: { Element, innerHeight: 720 } as unknown as Window };
}
const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, bottom: top + height });

describe('ReadPlaces', () => {
  it('knows the element that a view lies over, wherever the page counts its height from', () => {
    const { Element, win } = page(), places = new ReadPlaces(win, () => true);
    new Element(box(831, 96, 101, 101)).getBoundingClientRect();
    expect(places.under([831, 1185, 101, 101])).toEqual([831, 523, 101, 101]);
    expect(places.under([20, 20, 101, 101])).toBeNull();
  });
  it('listens to the page only, and leaves nothing behind', () => {
    const { Element, own, win } = page(), places = new ReadPlaces(win, () => false);
    new Element(box(831, 96, 101, 101)).getBoundingClientRect();
    expect(places.under([831, 523, 101, 101])).toBeNull();
    places.dispose();
    expect(Element.prototype.getBoundingClientRect).toBe(own);
  });
});
