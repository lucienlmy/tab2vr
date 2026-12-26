import { describe, expect, it } from 'vitest';
import { cutFor, ScreenReads, type Shown } from '../../src/core/screen-reads';

const FRAME = {}, eye: Shown = { frame: FRAME as WebGLFramebuffer, at: { x: 1000, y: 0, w: 1000, h: 1200 }, middle: [0, 0] };

/** Knows what is bound, and where each copy came from. */
function card(scissor = false) {
  const bound: Record<string, unknown> = { READ: null, DRAW: null, STORE: null }, log: unknown[] = [];
  const gl = {
    canvas: { width: 1600, height: 900 }, READ_FRAMEBUFFER: 'READ', DRAW_FRAMEBUFFER: 'DRAW', RENDERBUFFER: 'STORE', SCISSOR_TEST: 'cut', COLOR_BUFFER_BIT: 16384,
    READ_FRAMEBUFFER_BINDING: 'READ', DRAW_FRAMEBUFFER_BINDING: 'DRAW', RENDERBUFFER_BINDING: 'STORE', scissor,
    getParameter: (n: string) => bound[n], isEnabled: () => gl.scissor, enable: () => { gl.scissor = true; }, disable: () => { gl.scissor = false; },
    bindFramebuffer: (to: string, f: unknown) => { bound[to] = f; }, bindRenderbuffer: (to: string, f: unknown) => { bound[to] = f; },
    createFramebuffer: () => ({ own: true }), createRenderbuffer: () => ({}), renderbufferStorage: () => {}, framebufferRenderbuffer: () => {}, deleteFramebuffer: () => {}, deleteRenderbuffer: () => {},
    blitFramebuffer: (...a: unknown[]) => { log.push([bound['READ'], ...a.slice(0, 8)]); },
    readPixels: () => { log.push(['pixels', bound['READ']]); }, copyTexImage2D: () => {}, copyTexSubImage2D: () => {}, copyTexSubImage3D: () => {},
  };
  return { gl, bound, log, as: gl as unknown as WebGL2RenderingContext };
}

describe('a page that reads its own screen', () => {
  it('gets a cut in the shape of the canvas, around the middle of the lens', () => {
    expect(cutFor(eye, 1600, 900)).toEqual({ x: 1000, y: 319, w: 1000, h: 563 });
    expect(cutFor({ ...eye, middle: [0, 0.2] }, 1600, 900).y).toBe(439);
    expect(cutFor({ ...eye, middle: [0, 1] }, 1600, 900), 'never past the edge').toEqual({ x: 1000, y: 637, w: 1000, h: 563 });
  });
  it('gets the picture of the eye while its frame runs, and everything is bound as it was', () => {
    const { gl, bound, log, as } = card(true), page = { page: true };
    new ScreenReads(as, () => eye);
    bound['DRAW'] = page;
    gl.blitFramebuffer(0, 0, 1600, 900, 0, 0, 320, 180, 16384);
    expect(log[0]).toEqual([FRAME, 1000, 319, 2000, 882, 0, 0, 1000, 563]);
    expect(log.at(-1)).toEqual([{ own: true }, 0, 0, 1600, 900, 0, 0, 320, 180]);
    expect(bound).toEqual({ READ: null, DRAW: page, STORE: null });
    expect(gl.scissor).toBe(true);
  });
  it('takes samples from where they are, as the card asks for', () => {
    const { gl, bound, log, as } = card(), get = gl.getParameter;
    Object.assign(gl, { SAMPLES: 'samples', getParameter: (n: string) => (n === 'samples' ? (bound['DRAW'] === FRAME ? 4 : 0) : get(n)) });
    new ScreenReads(as, () => eye);
    gl.blitFramebuffer(0, 0, 1600, 900, 0, 0, 320, 180, 16384);
    expect(log[0]).toEqual([FRAME, 1000, 319, 2000, 882, 1000, 319, 2000, 882]);
    expect(log[1]).toEqual([{ own: true }, 1000, 319, 2000, 882, 0, 0, 1600, 900]);
    expect(bound).toEqual({ READ: null, DRAW: null, STORE: null });
  });
  it('reads the canvas itself when the picture is there', () => {
    const { gl, log, as } = card();
    new ScreenReads(as, () => ({ ...eye, frame: null }));
    gl.blitFramebuffer(0, 0, 1600, 900, 0, 0, 320, 180, 16384);
    expect(log).toEqual([[null, 0, 0, 1600, 900, 0, 0, 320, 180]]);
  });
  it('gives the colours only: the depth is copied from where the page asks for it', () => {
    const { gl, log, as } = card(), copy = (mask: number) => (gl.blitFramebuffer as (...a: unknown[]) => void)(0, 0, 8, 8, 0, 0, 8, 8, mask, 1);
    new ScreenReads(as, () => eye);
    copy(256);
    expect(log.splice(0)).toEqual([[null, 0, 0, 8, 8, 0, 0, 8, 8]]);
    copy(16384 | 256);
    expect(log[0]).toEqual([null, 0, 0, 8, 8, 0, 0, 8, 8]);
    expect(log.at(-1)).toEqual([{ own: true }, 0, 0, 8, 8, 0, 0, 8, 8]);
  });
  it('is left alone outside its frame, with a buffer of its own, and after VR', () => {
    const { gl, bound, log, as } = card(), { readPixels } = gl;
    let shown: Shown | null = null;
    const reads = new ScreenReads(as, () => shown);
    gl.readPixels();
    shown = eye;
    const own = (bound['READ'] = {});
    gl.readPixels();
    expect(log).toEqual([['pixels', null], ['pixels', own]]);
    reads.dispose();
    expect(gl.readPixels).toBe(readPixels);
  });
});
