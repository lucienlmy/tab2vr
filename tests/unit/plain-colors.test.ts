import { expect, it } from 'vitest';
import { denseSide, gradientColor, solidOf } from '../../src/core/page-art';
import { isWhole } from '../../src/core/page-ui';
import { plainColors } from '../../src/core/plain-colors';

it('colours of today become rgb', () => {
  for (const [css, rgb] of [
    ['oklch(0.627955 0.257683 29.2339)', 'rgb(255, 0, 0)'], ['oklab(0 0 0 / 0.6)', 'rgba(0, 0, 0, 0.6)'], ['oklch(1 0 none)', 'rgb(255, 255, 255)'], ['color(srgb 0.5 0.25 0 / 0.8)', 'rgba(128, 64, 0, 0.8)'],
    ['lab(100 0 0)', 'rgb(255, 255, 255)'], ['lch(54.29 106.84 40.85)', 'rgb(255, 0, 0)'], ['oklch(0.208 0.042 265.755)', 'rgb(15, 23, 43)'], ['rgba(1, 2, 3, 0.5)', 'rgba(1, 2, 3, 0.5)'], ['color(xyz 0.1 0.2 0.3)', 'color(xyz 0.1 0.2 0.3)'],
  ] as const) expect(plainColors(css), css).toBe(rgb);
});

it('a gradient of them is a plate, a pane and a sheet like any other', () => {
  expect(gradientColor('linear-gradient(to right in oklab, oklab(0 0 0 / 0.8), color(srgb 0 0 0 / 0.4))')).toBe('rgba(0, 0, 0, 0.6)');
  expect(denseSide('linear-gradient(to right in oklab, oklab(0 0 0) 30%, oklab(0 0 0 / 0) 80%)', 1000, 500)).toMatchObject({ x: 0, w: 500, h: 500 });
  expect(denseSide('linear-gradient(in oklab, oklab(0 0 0 / 0) 50%, oklab(0 0 0))', 1000, 500)).toMatchObject({ x: 0, y: 400, w: 1000, h: 100 });
  expect(isWhole({ backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'linear-gradient(in oklab, oklch(0.2 0.04 265 / 0.9), oklch(0.1 0.02 265 / 0.7))', maskImage: 'none' })).toBe(true);
  const shine = 'linear-gradient(in oklab, oklab(1 0 0 / 0.2), oklab(0 0 0 / 0) 50%)', bar = 'linear-gradient(in oklab, oklch(0.627955 0.257683 29.2339), color(srgb 1 0 0))';
  expect(solidOf({ backgroundImage: `${shine}, ${bar}`, backgroundSize: 'auto', backgroundRepeat: 'repeat' })).toMatch(/^rgba\(255, \d+, \d+, 1\)$/);
});
