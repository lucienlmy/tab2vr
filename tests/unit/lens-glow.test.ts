import { describe, expect, it } from 'vitest';
import { LensCheck, SPOTS, strengthOf } from '../../src/core/lens-check';

const SIDE = 256, DARK = new Uint8Array(SIDE * SIDE * 4);
/** How far the light of a spot goes, and how much of it. */
const GLOW = [[7, 0.5], [12, 0.6], [24, 1]] as const;

/** Spots as a page shows them: `bend` like a lens, `glow` around everything bright, `split` of the colors in pixels, `open` as an eye in the dark, `cover`: what is left of the light in the lower part of the upper spot, `hand`: how much of the lowest one something hides, from one side. */
function shown({ bend = 0, glow = 0, split = 0, open = 1, cover = 1, hand = 0 }): Uint8Array {
  const out = new Uint8Array(SIDE * SIDE * 4).fill(255);
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) for (let c = 0; c < 3; c++) {
    const x = ((i + 0.5) / SIDE) * 2 - 1, y = ((j + 0.5) / SIDE) * 2 - 1, k = 1 - bend + bend * (x * x + y * y), px = x * k + ((c - 1) * split * 2) / SIDE, py = y * k;
    let light = 0;
    for (const [sx, sy] of SPOTS) {
      const dx = (px - sx) * (SIDE / 2), dy = (py - sy) * (SIDE / 2);
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) light += 1;
      for (const [wide, much] of glow ? GLOW : []) if (dx * dx + dy * dy < 16 * wide * wide) light += (glow * much * 64 * Math.exp(-(dx * dx + dy * dy) / (2 * wide * wide))) / (2 * Math.PI * wide * wide);
    }
    if (Math.abs(x) < 0.1 && y < -0.45 && y > -0.75 && y < -0.65 + hand * 0.2) light = 0;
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
  it('is the same when the hands of the player hide the lowest spot, or a part of it', () => {
    const plain = strengthOf(shown({ bend: 0.06 }), DARK)!;
    for (const hand of [0.4, 0.5, 0.55, 1]) {
      expect(strengthOf(shown({ hand }), DARK), `hidden ${hand}, even`).toBe(0);
      expect(Math.abs(strengthOf(shown({ bend: 0.06, hand }), DARK)! - plain), `hidden ${hand}, bent`).toBeLessThan(0.01);
    }
  });
});

/** What the check says while the page runs: `bend` is what the shader of the page does to the picture in a frame, `value` a number of it. */
function says(frames: number, page: (frame: number) => { bend: number; value: number }): { frame: number; strength: number }[] {
  const pictures = new Map<number, Uint8Array>(), picture = (bend: number) => pictures.get(bend) ?? (pictures.set(bend, shown({ bend })), pictures.get(bend)!);
  const said: { frame: number; strength: number }[] = [], uniform = { value: 0 }, set = { set: () => {} };
  let frame = 0, made = 0, bound: Uint8Array | null = null;
  const gl = {
    fenceSync: () => ({}), deleteSync: () => {}, getSyncParameter: () => 1, SIGNALED: 1, getParameter: () => null, bufferData: () => {}, readPixels: () => {}, deleteBuffer: () => {},
    createBuffer: () => (made++ % 2 ? DARK : picture(page(frame).bend)), bindBuffer: (_: number, b: Uint8Array | null) => { bound = b; }, getBufferSubData: (_: number, __: number, to: Uint8Array) => { to.set(bound!); },
  };
  const target = { clone: () => ({ texture: {}, setSize: () => {}, viewport: set, scissor: set }) };
  const last = { numbers: () => [uniform], hasSteps: () => true, ready: true, someTarget: () => target, through: () => {} };
  const check = new LensCheck({ getContext: () => gl, getRenderTarget: () => null, setRenderTarget: () => {} } as never, (strength) => said.push({ frame, strength }));
  for (; frame < frames; frame++) { uniform.value = page(frame).value; check.fetch(); check.poll(last as never, {} as never, (_, draw) => draw()); }
  return said;
}

describe('a page that bends its picture', () => {
  it('has a lens soon', () => {
    const said = says(200, () => ({ bend: 0.06, value: 0 }));
    expect(said).toHaveLength(1);
    expect(said[0]!.frame).toBeLessThan(30);
  });
  it('has none if that is a blow that runs through the picture, quick or slow', () => {
    for (const long of [20, 48, 70]) {
      const left = (frame: number) => (frame < 200 ? 0 : Math.max(0, 1 - ((frame - 200) % 400) / long));
      expect(says(1800, (frame) => ({ bend: Math.round(left(frame) * 20) / 100, value: left(frame) })), `${long} frames`).toEqual([]);
    }
  });
  it('has none if it warps its picture for a moment, again and again', () => {
    const warp = (frame: number) => (frame > 200 && frame % 200 < 45 ? 0.06 : 0);
    expect(says(1500, (frame) => ({ bend: warp(frame), value: warp(frame) }))).toEqual([]);
  });
  it('is followed when the player moves its slider, and at once the next time', () => {
    const bend = (frame: number) => (frame < 300 ? 0 : frame < 600 ? 0.06 : 0);
    const said = says(900, (frame) => ({ bend: bend(frame), value: bend(frame) }));
    expect(said.map((s) => s.strength > 0)).toEqual([true, false]);
    expect(said[0]!.frame - 300).toBeLessThan(90); // it could be a warp on the way to another world
    expect(said[1]!.frame - 600).toBeLessThan(5);
  });
});

/** Spots at these places in a picture that is out of focus: each becomes a round one with a soft edge, `blur` pixels wide to each side at half of its light. */
function unfocused(spots: readonly (readonly number[])[], blur: number, bend = 0): Uint8Array {
  const out = new Uint8Array(SIDE * SIDE * 4).fill(255);
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    const x = ((i + 0.5) / SIDE) * 2 - 1, y = ((j + 0.5) / SIDE) * 2 - 1, k = 1 - bend + bend * (x * x + y * y);
    let light = 0;
    for (const [sx, sy] of spots) {
      const d = Math.hypot((x * k - sx!) * (SIDE / 2), (y * k - sy!) * (SIDE / 2));
      light += Math.max(0, Math.min(1, (blur - d) / 16 + 0.5));
    }
    out.fill(Math.round(255 * Math.min(1, light) ** (1 / 2.2)), (j * SIDE + i) * 4, (j * SIDE + i) * 4 + 3);
  }
  return out;
}

/** What the check says about a page that is out of focus, more and less, and how many pictures each look has taken. */
function saysUnfocused(frames: number, blur: (frame: number) => number, bend = 0): { said: number[]; looks: number[] } {
  const known = new Map<string, Uint8Array>(), said: number[] = [], looks: number[] = [], set = { set: () => {} };
  let frame = 0, painted: number[][] = [], bound: Uint8Array | null = null, inLook = 0;
  const picture = () => { const key = JSON.stringify([painted, blur(frame)]); return known.get(key) ?? (known.set(key, unfocused(painted, blur(frame), bend)), known.get(key)!); };
  const gl = {
    fenceSync: () => { looks.push(inLook); inLook = 0; return {}; }, deleteSync: () => {}, getSyncParameter: () => 1, SIGNALED: 1, getParameter: () => null, bufferData: () => {}, readPixels: () => {}, deleteBuffer: () => {}, clear: () => {},
    createBuffer: () => { inLook++; return picture(); }, bindBuffer: (_: number, b: Uint8Array | null) => { bound = b; }, getBufferSubData: (_: number, __: number, to: Uint8Array) => { to.set(bound!); },
  };
  const target = { viewport: { x: 0, y: 0, z: SIDE, w: SIDE }, clone: () => ({ texture: {}, setSize: () => {}, viewport: set, scissor: set }) };
  const state = {
    setScissorTest: () => {}, buffers: { color: { setMask: () => {}, setClear: () => {} }, depth: { setMask: () => {} } },
    scissor: ({ x, y, z, w }: { x: number; y: number; z: number; w: number }) => { painted.push([((x + z / 2) / SIDE) * 2 - 1, ((y + w / 2) / SIDE) * 2 - 1]); },
  };
  const last = { numbers: () => [], hasSteps: () => true, ready: true, someTarget: () => target, through: (paint: (world: boolean) => void) => { painted = []; paint(true); } };
  const renderer = { getContext: () => gl, getRenderTarget: () => target, setRenderTarget: () => {}, getClearAlpha: () => 1, setClearAlpha: () => {}, state };
  const check = new LensCheck(renderer as never, (strength) => said.push(strength));
  for (; frame < frames; frame++) { if (frame % 60 === 59) check.again(); check.fetch(); check.poll(last as never, {} as never, (_, draw) => draw()); }
  return { said, looks };
}

describe('a page that is out of focus', () => {
  it('runs the spots into each other, which looks like a lens', () => { expect(strengthOf(unfocused(SPOTS, 17), DARK)).toBeGreaterThan(1.02); });
  it('has no lens, however much that changes', () => {
    const { said, looks } = saysUnfocused(600, (frame) => 14 + (Math.floor(frame / 60) % 5));
    expect(said).toEqual([]);
    expect(looks[0]).toBe(2);
    expect(looks.at(-1)).toBe(3);
  });
  it('has the lens that it has', () => {
    const { said } = saysUnfocused(400, () => 17, 0.06);
    expect(said).toHaveLength(1);
    expect(said[0]).toBeCloseTo(strengthOf(shown({ bend: 0.06 }), DARK)!, 1);
  });
  it('a sharp page takes no more pictures than before', () => { expect(new Set(saysUnfocused(300, () => 5).looks)).toEqual(new Set([2])); });
});
