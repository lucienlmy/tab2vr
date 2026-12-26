import { expect, it } from 'vitest';
import { gaugeIn } from '../../src/core/gauges';

const of = (backgroundImage: string, w = 200, h = 10, maskImage = 'none', backgroundSize = 'auto') => gaugeIn({ backgroundImage, backgroundSize, maskImage }, w, h);
const at = (g: ReturnType<typeof of>) => g?.stops.map((s) => Math.round(s.at * 1000) / 1000);

it('a bar that is filled up to a hard edge says where that is', () => {
  const gold = 'rgb(255, 200, 0)', grey = 'rgba(255, 255, 255, 0.2)';
  expect(of(`linear-gradient(90deg, ${gold} 40%, ${grey} 0px)`)).toEqual({ w: 200, h: 10, turn: 90, stops: [{ at: 0.4, color: gold }, { at: 0.4, color: grey }] });
  expect(at(of(`linear-gradient(to right, ${gold} 0px, ${gold} 50px, ${grey} 50px, ${grey} 100%)`))).toEqual([0, 0.25, 0.25, 1]);
  expect(at(of(`linear-gradient(90deg, ${gold} 0px 30%, ${grey} 30% 100%)`))).toEqual([0, 0.3, 0.3, 1]);
  expect(at(of(`linear-gradient(90deg, ${gold} calc(50% - 20px), ${grey} calc(50% - 20px))`))).toEqual([0.4, 0.4]);
  expect(at(of(`linear-gradient(${gold} 70%, rgba(0, 0, 0, 0) 70%)`, 10, 200)), 'downwards where it says nothing').toEqual([0.7, 0.7]);
  expect(at(of(`linear-gradient(90deg, ${gold} 0%, ${grey} 0px)`)), 'empty').toEqual([0, 0]);
});

it('a ring that loads: how far round, from where, and what is free in the middle', () => {
  const ring = 'conic-gradient(rgb(0, 200, 255) 90deg, rgb(40, 40, 40) 0deg)';
  expect(of(ring, 60, 60)).toMatchObject({ turn: 0, middle: [0.5, 0.5], stops: [{ at: 0.25 }, { at: 0.25 }] });
  expect(of('conic-gradient(from -45deg at 50% 100%, rgb(0, 200, 255) 25%, rgb(40, 40, 40) 0deg)', 60, 60)).toMatchObject({ turn: -45, middle: [0.5, 1] });
  expect(of(ring, 60, 60, 'radial-gradient(circle, rgba(0, 0, 0, 0) 17px, rgb(0, 0, 0) 18px)')!.hole).toBe(18);
  expect(of(ring, 60, 60, 'radial-gradient(closest-side, rgba(0, 0, 0, 0) calc(100% - 4px), rgb(0, 0, 0) calc(100% - 3px))')!.hole).toBe(27);
  expect(of(ring, 60, 60, 'radial-gradient(circle, rgb(0, 0, 0) 8%, rgba(0, 0, 0, 0) 58%)')!.hole).toBeUndefined();
});

it('what has no hard edge, or is a pattern, is no gauge', () => {
  for (const image of ['none', 'url("a.webp")', 'linear-gradient(90deg, rgb(20, 110, 80), rgb(40, 170, 120))', 'linear-gradient(rgb(0, 0, 0) 30%, rgba(0, 0, 0, 0) 80%)', 'radial-gradient(rgba(0, 0, 0, 0) 40%, rgb(0, 0, 0) 40%)',
    'repeating-linear-gradient(120deg, rgb(15, 60, 92) 0px, rgb(15, 60, 92) 4px, rgb(127, 209, 232) 4px, rgb(127, 209, 232) 6px)', 'linear-gradient(90deg, rgb(1, 1, 1) 50%, rgb(1, 1, 1) 50%)']) expect(of(image), image).toBeNull();
  expect(of('linear-gradient(rgba(255, 255, 255, 0.1) 1px, rgba(0, 0, 0, 0) 1px)', 200, 200, 'none', '40px 40px'), 'a grid').toBeNull();
});
