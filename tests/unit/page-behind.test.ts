import { describe, expect, it } from 'vitest';
import { domeOf, isUnder } from '../../src/core/page-behind';

const placed = (position = 'static', zIndex = 'auto', transform = 'none', opacity = '1') => ({ position, zIndex, transform, opacity });

describe('what is behind the canvas', () => {
  it('goes by z-index, then by what is positioned, then by the order on the page', () => {
    expect(isUnder(placed('fixed', '-1'), placed(), false)).toBe(true);
    expect(isUnder(placed('fixed', '2'), placed('absolute', '1'), true)).toBe(false);
    expect(isUnder(placed(), placed('fixed'), false)).toBe(true);
    expect(isUnder(placed('fixed'), placed(), true)).toBe(false);
    expect(isUnder(placed('fixed'), placed('absolute'), true)).toBe(true);
    expect(isUnder(placed('fixed'), placed('absolute'), false)).toBe(false);
  });

  for (const lens of [[1, 0.6], [0.3, 0.6], [2.2, 0.9]] as const) it(`fills the page's window just as the page does, and closes behind the player: ${lens.join(' x ')}`, () => {
    const { points, uv, index } = domeOf(lens), rows = 33;
    for (let i = 0; i < 17 * rows; i++) {
      const [x, y, z] = points[i]! as [number, number, number], v = uv[i * 2 + 1]!;
      if (v < 0.25 || v > 0.75) continue;
      expect(x / -z / lens[0]).toBeCloseTo(uv[i * 2]! * 2 - 1, 5);
      expect(y / -z / lens[1]).toBeCloseTo((v - 0.25) * 4 - 1, 5);
    }
    const last = points.length - rows;
    for (let j = 0; j < rows; j++) {
      points[j]!.forEach((n, k) => { expect(points[last + j]![k]).toBeCloseTo(n, 5); });
      expect(uv[(last + j) * 2]).toBeCloseTo(uv[j * 2]!, 5);
    }
    for (const p of points) expect(Math.hypot(...p)).toBeCloseTo(1, 5);
    expect(Math.max(...index)).toBe(points.length - 1);
  });
});
