import { expect, it } from 'vitest';
import type { WebGLRenderer } from 'three';
import { BufferLocks } from '../../src/core/buffer-locks';

/** The buffers of three.js, as far as a mask needs them: what is locked stays, but for the function and the operation of the stencil. */
function made() {
  const is = { color: true, depth: true, test: false, mask: 0xffffffff, func: [] as number[], op: [] as number[], clear: 0 }, locked = { color: false, depth: false, stencil: false };
  const one = (k: 'color' | 'depth') => ({ setLocked(on: boolean) { locked[k] = on; }, setMask(on: boolean) { if (!locked[k]) is[k] = on; }, reset() { locked[k] = false; } });
  const buffers = { color: one('color'), depth: one('depth'), stencil: {
    setLocked(on: boolean) { locked.stencil = on; }, setMask(n: number) { if (!locked.stencil) is.mask = n; }, setTest(on: boolean) { if (!locked.stencil) is.test = on; },
    setFunc(...a: number[]) { is.func = a; }, setOp(...a: number[]) { is.op = a; }, setClear(n: number) { is.clear = n; }, reset() { locked.stencil = false; },
  } };
  const gl = { COLOR_WRITEMASK: 1, DEPTH_WRITEMASK: 2, STENCIL_WRITEMASK: 3, STENCIL_TEST: 4, isEnabled: () => is.test, getParameter: (n: number) => [[is.color, is.color, is.color, is.color], is.depth, is.mask][n - 1] };
  return { is, locked, buffers, renderer: { state: { buffers }, getContext: () => gl } as unknown as WebGLRenderer };
}

it('a mask, what is drawn inside of it and what comes after: each as the page had it', () => {
  const { is, locked, buffers: { color, depth, stencil }, renderer } = made(), locks = new BufferLocks(renderer), all = () => JSON.stringify([is, locked]);
  const plain = locks.now;
  expect(plain).toBeNull();
  // as MaskPass does it
  color.setMask(false); depth.setMask(false); color.setLocked(true); depth.setLocked(true);
  stencil.setTest(true); stencil.setOp(7681, 7681, 7681); stencil.setFunc(519, 1, 255); stencil.setClear(0); stencil.setLocked(true);
  const shape = locks.now, shaped = all();
  color.setLocked(false); depth.setLocked(false); color.setMask(true); depth.setMask(true);
  stencil.setLocked(false); stencil.setFunc(514, 1, 255); stencil.setOp(7680, 7680, 7680); stencil.setLocked(true);
  const inside = locks.now, within = all();
  stencil.setFunc(517, 1, 255); // as EffectComposer does it: the rest of the picture is copied
  const outside = locks.now, beyond = all();
  stencil.setLocked(false); stencil.setTest(false);
  expect(locks.now).toBeNull();
  for (const [state, looks] of [[shape, shaped], [inside, within], [outside, beyond], [shape, shaped]] as const) { locks.set(state); expect(all()).toBe(looks); }
  locks.set(plain);
  expect([is.color, is.depth, is.test, ...Object.values(locked)]).toEqual([true, true, false, false, false, false]);
});

it('all that is locked is let go when the page starts anew, and nothing of ours stays in the renderer', () => {
  const { buffers, renderer } = made(), { setLocked } = buffers.color, locks = new BufferLocks(renderer);
  buffers.color.setLocked(true);
  expect(locks.now).toEqual({ color: true });
  buffers.color.reset();
  expect(locks.now).toBeNull();
  locks.dispose();
  expect(buffers.color.setLocked).toBe(setLocked);
});

it('a renderer without them is left alone', () => {
  const locks = new BufferLocks({} as WebGLRenderer);
  locks.set({ color: false });
  expect(locks.now).toBeNull();
});
