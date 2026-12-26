import { describe, expect, it, vi } from 'vitest';
import { forgetState } from '../../src/core/three';

const names = ['UNPACK_ROW_LENGTH', 'UNPACK_IMAGE_HEIGHT', 'UNPACK_SKIP_PIXELS', 'UNPACK_SKIP_ROWS', 'UNPACK_SKIP_IMAGES'] as const;

/** Keeps what it has set like the state of three.js r183. */
function renderer(keeps: boolean) {
  let known: Record<number, unknown> = {};
  const gl = { ...Object.fromEntries(names.map((n, i) => [n, 100 + i])), pixelStorei: vi.fn(), getParameter: vi.fn(() => 0) } as Record<string, any>;
  const pixelStorei = (what: number, value: unknown) => { if (known[what] !== value) { gl.pixelStorei(what, value); known[what] = value; } };
  const state = keeps ? { pixelStorei, getParameter: (what: number) => known[what] ?? gl.getParameter(what) } : {};
  return { gl, state, getContext: () => gl, resetState: vi.fn(() => { known = {}; }), getClearAlpha: () => 0.5, setClearAlpha: vi.fn() } as any;
}

describe('forgetState', () => {
  it('leaves three.js nothing about unpacking to ask the browser for', () => {
    const r = renderer(true);
    r.state.pixelStorei(r.gl.UNPACK_ROW_LENGTH, 64);
    forgetState(r);
    expect(r.resetState).toHaveBeenCalledOnce();
    for (const n of names) expect(r.state.getParameter(r.gl[n])).toBe(0);
    expect(r.gl.getParameter).not.toHaveBeenCalled();
  });

  it('gets along with a three.js that does not keep these', () => {
    const r = renderer(false);
    forgetState(r);
    expect(r.gl.pixelStorei).not.toHaveBeenCalled();
    expect(r.setClearAlpha).toHaveBeenCalledWith(0.5);
  });
});
