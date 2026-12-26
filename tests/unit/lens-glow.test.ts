import { describe, expect, it } from 'vitest';
import { SPOTS, strengthOf } from '../../src/core/lens-check';

const SIDE = 256, DARK = new Uint8Array(SIDE * SIDE * 4);
/** How far the light of a spot goes, and how much of it. */
const GLOW = [[7, 0.5], [12, 0.6], [24, 1]] as const;

/** Spots as a page shows them: `bend` like a lens, `glow` around everything bright, `split` of the colors in pixels, `open` as an eye in the dark, `cover`: what is left of the light in the lower part of the upper spot. */
function shown({ bend = 0, glow = 0, split = 0, open = 1, cover = 1 }): Uint8Array {
  const out = new Uint8Array(SIDE * SIDE * 4).fill(255);
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) for (let c = 0; c < 3; c++) {
    const x = ((i + 0.5) / SIDE) * 2 - 1, y = ((j + 0.5) / SIDE) * 2 - 1, k = 1 - bend + bend * (x * x + y * y), px = x * k + ((c - 1) * split * 2) / SIDE, py = y * k;
    let light = 0;
    for (const [sx, sy] of SPOTS) {
      const dx = (px - sx) * (SIDE / 2), dy = (py - sy) * (SIDE / 2);
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) light += 1;
      for (const [wide, much] of glow ? GLOW : []) if (dx * dx + dy * dy < 16 * wide * wide) light += (glow * much * 64 * Math.exp(-(dx * dx + dy * dy) / (2 * wide * wide))) / (2 * Math.PI * wide * wide);
    }
    out[(j * SIDE + i) * 4 + c] = Math.round(255 * Math.min(1, light * open * (1 - 0.1 * (x * x + y * y))) ** (1 / 2.2) * (Math.abs(x) < 0.1 && y > 0.1 && y < 0.19 ? cover : 1));
  }
  return out;
}

describe('the lens of a page', () => {
  it('is not seen in a glow around what is bright', () => {
    for (const [glow, open] of [[0.5, 1], [1, 1], [1, 1.7], [1, 2.4]] as const) expect(strengthOf(shown({ glow, open }), DARK), `glow ${glow}, open ${open}`).toBe(0);
  });
  it('is as strong with a glow as without one', () => {
    const plain = strengthOf(shown({ bend: 0.06 }), DARK)!;
    expect(plain).toBeLessThan(0.97);
    for (const open of [1, 2.4]) expect(strengthOf(shown({ bend: 0.06, glow: 1, open }), DARK)).toBeCloseTo(plain, 2);
  });
  it('is found when the colors are split', () => {
    const plain = strengthOf(shown({ bend: 0.06 }), DARK)!;
    for (const split of [1, 3]) expect(strengthOf(shown({ bend: 0.06, split }), DARK), `split ${split}`).toBeCloseTo(plain, 2);
    expect(strengthOf(shown({ split: 3 }), DARK)).toBe(0);
  });
  it('is as strong when something covers a part of a spot', () => {
    const plain = strengthOf(shown({ bend: 0.06 }), DARK)!;
    for (const cover of [0.75, 0.5]) expect(Math.abs(strengthOf(shown({ bend: 0.06, cover }), DARK)! - plain), `left ${cover}`).toBeLessThan(0.01);
  });
});
