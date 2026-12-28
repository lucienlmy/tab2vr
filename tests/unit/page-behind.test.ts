import { describe, expect, it } from 'vitest';
import { around, domeOf, isUnder, SIDE } from '../../src/core/page-behind';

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

  for (const lens of [[0.3, 0.17], [1, 0.6], [2.2, 0.9]] as const) it(`a picture fills the window and is not seen a second time: ${lens.join(' x ')}`, () => {
    const { points, uv, index } = domeOf(lens, true), rows = 33, left = SIDE / (1 + 2 * SIDE);
    let inside = 0;
    points.forEach(([x, y, z], i) => {
      const u = uv[i * 2]!, v = uv[i * 2 + 1]!, across = (u - left) / (1 - 2 * left), down = (v - 0.25) * 2;
      expect(Math.hypot(x!, y!, z!)).toBeCloseTo(1, 5);
      if (across < 1e-9 || across > 1 - 1e-9 || down < 0 || down > 1) return;
      inside++;
      expect(x! / -z! / lens[0]).toBeCloseTo(across * 2 - 1, 5);
      expect(y! / -z! / lens[1]).toBeCloseTo(down * 2 - 1, 5);
    });
    expect(inside).toBe(15 * 17);
    // It closes, and no quad with any width has the picture from one end to the other.
    for (let j = 0; j < rows; j++) points[j]!.forEach((n, k) => { expect(points[points.length - rows + j]![k]).toBeCloseTo(n, 5); });
    for (let i = 0; i + rows < points.length; i += rows) if (Math.abs(uv[i * 2]! - uv[(i + rows) * 2]!) > 0.5) points[i + 16]!.forEach((n, k) => { expect(points[i + rows + 16]![k]).toBeCloseTo(n, 5); });
    expect(Math.max(...index)).toBe(points.length - 1);
  });

  it('around a picture its colours melt into one, and at its edges the picture itself is left', () => {
    const cells = Array.from({ length: 256 }, (_, i) => (((i % 16) >> 1) % 2 ? [255, 200, 0, 255] : [0, 0, 80, 255])).flat(), n = 30, out = around(cells, n), at = (x: number, y: number) => [...out.slice((y * 3 * n + x) * 4, (y * 3 * n + x) * 4 + 4)];
    expect(at(45, 45)[3]).toBe(0);
    expect(at(45, 29)[3]).toBeLessThan(40);
    expect(at(45, 24)[3]).toBe(255);
    const row = (y: number) => { const all = Array.from({ length: n }, (_, i) => at(n + i, y)[0]!); return Math.max(...all) - Math.min(...all); };
    expect(row(24)).toBeGreaterThan(row(15));
    expect(row(0)).toBeLessThan(6);
    for (const [x, y] of [[0, 45], [89, 45], [45, 0], [45, 89], [0, 0], [89, 89]] as const) at(x, y).forEach((c, k) => { expect(Math.abs(c - [128, 100, 40, 255][k]!)).toBeLessThan(4); });
  });
});
