import { describe, expect, it } from 'vitest';
import { applyFinish, distance, findFinish, findFinishOf, lightAround, looksOf, lookAt, swatches, type Swatch } from '../../src/core/page-finish';

const page = (change: (c: number[]) => number[], top = 1): Swatch[] => {
  const list: Swatch[] = [];
  for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) {
    const raw = [r, g, b].map((n) => (n / 5) ** 2 * top);
    list.push({ raw, seen: change(raw), count: 1 + (r === g && g === b ? 50 : 0) });
  }
  return list;
};
const far = (a: readonly number[], b: readonly number[]) => Math.max(...a.map((n, i) => Math.abs(n - b[i]!)));

describe('what a page does with its colours on another canvas', () => {
  it('a dark picture made bright is found, also for colours in between', () => {
    const bright = (c: number[]) => c.map((n) => n ** 0.5), f = findFinish(page(bright))!;
    for (const c of [[0.02, 0.02, 0.02], [0.1, 0.3, 0.2], [0.7, 0.1, 0.5]]) expect(far(applyFinish(f, c), bright(c))).toBeLessThan(0.06);
  });
  it('a picture without colours', () => {
    const gray = (c: number[]) => { const l = 0.3 * c[0]! + 0.6 * c[1]! + 0.1 * c[2]!; return [l, l, l]; }, f = findFinish(page(gray))!;
    const [r, g, b] = applyFinish(f, [0.8, 0.1, 0.1]) as [number, number, number];
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.15);
  });
  it('colours it has never seen go on evenly: brighter raw ones do not come out darker, and white stays white', () => {
    const f = findFinish(page((c) => c.map((n) => Math.min(1, n * 3)), 0.2))!;
    let last = 0;
    for (let n = 0; n <= 1; n += 0.05) { const v = applyFinish(f, [n, n, n])[1]!; expect(v).toBeGreaterThanOrEqual(last - 1e-9); last = v; }
    expect(last).toBeGreaterThan(0.9);
  });
  it('nothing is done where the canvases show the same, or two different things', () => {
    expect(findFinish(page((c) => c))).toBeNull();
    let n = 1;
    expect(findFinish(page(() => [0, 0, 0].map(() => (n = (n * 16807) % 2147483647) / 2147483647)))).toBeNull();
    expect(findFinish([])).toBeNull();
  });
  it('a few bright lamps in a dark picture get the colours of the page, though it treats the dark ones another way', () => {
    const W = 480, H = 270, raw = new Uint8Array(W * H * 4), seen = new Uint8Array(W * H * 4), lamp = [175, 84, 31], shown = [242, 200, 149];
    for (let i = 0; i < W * H; i++) {
      const x = Math.floor(i % W / 3), y = Math.floor(i / W / 3), dark = [x % 24, (x + y) % 28, y % 26], lit = i % W % 120 < 7 && Math.floor(i / W) % 90 < 7;
      raw.set(lit ? lamp : dark, i * 4);
      seen.set(lit ? shown : dark.map((_, c) => 2.2 * (0.6 * dark[c]! + 0.4 * dark[1]!)), i * 4);
    }
    const f = findFinish(swatches(raw, seen, W, H))!;
    expect(far(applyFinish(f, lamp.map((n) => n / 255)), shown.map((n) => n / 255))).toBeLessThan(0.03);
    expect(far(applyFinish(f, [0.05, 0.05, 0.05]), [0.11, 0.11, 0.11])).toBeLessThan(0.02);
  });
  it('grain in the pictures does not make the dark places brighter and flat', () => {
    const W = 480, H = 270, raw = new Uint8Array(W * H * 4), seen = new Uint8Array(W * H * 4);
    let n = 1;
    const some = () => (n = (n * 16807) % 2147483647) / 2147483647 - 0.5;
    for (let i = 0; i < W * H; i++) {
      const plain = 34 + 90 * (Math.floor(i % W / 12) / 39) ** 2;
      raw.set([0, 0, 0].map(() => plain + 50 * some()), i * 4);
      seen.set([0, 0, 0].map(() => plain * 1.6 - 30 + 50 * some()), i * 4);
    }
    const f = findFinish(swatches(raw, seen, W, H))!, at = (n: number) => applyFinish(f, [n, n, n].map((v) => v / 255))[1]! * 255;
    expect(at(36), 'dark stays dark').toBeLessThan(33);
    expect(at(60) - at(36), 'and what is on it can be seen').toBeGreaterThan(30);
  });
  const lamps = (glow: number) => { // lamps in a dark hall, with the light around them that the page adds
    const W = 480, H = 270, raw = new Uint8Array(W * H * 4), seen = new Uint8Array(W * H * 4), at = (x: number, y: number, c: number) => (x % 120 < 12 && y % 90 < 12 ? 240 : 6 + (Math.floor(x / 9) * (c + 3) + Math.floor(y / 9) * 7) % 80);
    for (let i = 0; i < W * H; i++) raw.set([0, 1, 2].map((c) => at(i % W, Math.floor(i / W), c)), i * 4);
    const light = lightAround(lookAt(raw, raw, W, H).bright, 160, 90)[1]!;
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = Math.floor(i / W), g = glow * light[(Math.floor(y / 3) * 160 + Math.floor(x / 3)) * 3]!;
      seen.set([0, 1, 2].map((c) => { const plain = Math.sqrt(at(x, y, c) / 255); return 255 * (plain + g * (1 - plain)); }), i * 4);
    }
    return lookAt(raw, seen, W, H);
  };
  it('a blur with looks between the pixels is the same as one that looks at every pixel', () => {
    for (const wide of [0.3, 1.2, 2.5]) {
      const { looks, middle } = looksOf(wide), share = Array.from({ length: 7 }, (_, i) => Math.exp(-((i / wide) ** 2) / 2)), all = share.reduce((s, v, i) => s + (i ? 2 : 1) * v, 0);
      expect(middle).toBeCloseTo(1 / all, 6);
      for (let i = 0; i < 3; i++) {
        const far = looks[2 * i]! - (2 * i + 1), much = looks[2 * i + 1]!;
        expect(much * (1 - far)).toBeCloseTo(share[2 * i + 1]! / all, 6);
        expect(much * far).toBeCloseTo(share[2 * i + 2]! / all, 6);
      }
    }
  });

  it('the light around lamps is found, and the dark places keep their own colours', () => {
    const f = findFinishOf([lamps(1.5)])!;
    for (const c of [0, 1, 2]) expect(f.glow!.reduce((s, w) => s + w[c]!, 0)).toBeGreaterThan(1);
    for (const c of [0, 1, 2]) expect(f.glow!.reduce((s, w) => s + w[c]!, 0)).toBeLessThan(2);
    expect(far(applyFinish(f, [0.1, 0.1, 0.1]), [0.316, 0.316, 0.316])).toBeLessThan(0.02);
  });
  it('a page without light around its lamps gets none', () => {
    const f = findFinishOf([lamps(0)])!;
    expect((f.glow ?? []).flat().every((n) => n < 0.1)).toBe(true);
  });
  it('colours are taken from two pictures place by place', () => {
    const raw = new Uint8Array(6 * 6 * 4).fill(51), seen = new Uint8Array(6 * 6 * 4).fill(102), [s, ...more] = swatches(raw, seen, 6, 6);
    expect(more).toEqual([]);
    expect([s!.raw[0], s!.seen[2], s!.count].map((v) => +v!.toFixed(3))).toEqual([0.2, 0.4, 2]);
    expect(distance([s!])).toBeCloseTo(0.2);
  });
});
