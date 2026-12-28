import { describe, expect, it } from 'vitest';
import { arrowOf } from '../../src/core/page-drawings';

const style = (sides: Record<string, [number, string]>) => Object.fromEntries(['Top', 'Right', 'Bottom', 'Left'].flatMap((n) => [[`border${n}Width`, `${sides[n]?.[0] ?? 0}px`], [`border${n}Style`, 'solid'], [`border${n}Color`, sides[n]?.[1] ?? 'rgb(0, 0, 0)']])) as unknown as CSSStyleDeclaration;
const box = (w: number, h: number, inside = 0) => ({ clientWidth: inside, clientHeight: inside, offsetWidth: w, offsetHeight: h, firstChild: null }) as unknown as HTMLElement;
const none = 'rgba(0, 0, 0, 0)', white = 'rgb(255, 255, 255)';

describe('arrows made of borders', () => {
  it('one side that is seen is a triangle, with its tip where the others meet', () => {
    expect(arrowOf(box(12, 9), style({ Top: [9, white], Left: [6, none], Right: [6, none] }))).toEqual([{ d: 'M-6 -4.5L6 -4.5L0 4.5Z', fill: white }]);
  });
  it('a box with a size, and a square whose sides are all seen, are none', () => {
    expect(arrowOf(box(32, 29, 20), style({ Top: [9, white], Left: [6, none], Right: [6, none] }))).toBeNull();
    expect(arrowOf(box(12, 12), style({ Top: [6, white], Bottom: [6, white], Left: [6, white], Right: [6, white] }))).toBeNull();
  });
});
