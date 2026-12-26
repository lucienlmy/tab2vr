import { describe, expect, it, vi } from 'vitest';
import { EndListeners, Entry, hideLayers, keepSize, stopLateStart } from '../../src/core/session';
import { GRAPHICS_LOST, isOutOfMemory, OUT_OF_MEMORY } from '../../src/core/trouble';
import { textPlace } from '../../src/core/waiting-room';

const win = { performance, setTimeout, clearTimeout } as unknown as Window;

describe('an attempt to enter VR', () => {
  it('passes on what comes in time', async () => {
    expect(await new Entry(win).wait(Promise.resolve(5), 50, 'late')).toBe(5);
    await expect(new Entry(win).wait(Promise.reject(new Error('refused')), 50, 'late')).rejects.toThrow('refused');
  });
  it('gives up after a while, and what comes later is taken care of', async () => {
    let answer!: (n: number) => void;
    const late = vi.fn();
    await expect(new Entry(win).wait(new Promise<number>((r) => { answer = r; }), 10, 'no answer', late)).rejects.toThrow('no answer');
    answer(7);
    await Promise.resolve();
    expect(late).toHaveBeenCalledWith(7);
  });
  it('does not count the time in which the page was silent', async () => {
    let now = 0, n = 0;
    const timers = new Map<number, { at: number; run: () => void }>();
    const slow = { performance: { now: () => now }, setTimeout: (run: () => void, ms: number) => { timers.set(++n, { at: now + ms, run }); return n; }, clearTimeout: (id: number) => timers.delete(id) } as unknown as Window;
    /** The page does nothing for so long, then everything that is due. */
    const silence = async (ms: number) => { now += ms; for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.run(); } await Promise.resolve(); };
    let answer!: (n: number) => void;
    const waiting = new Entry(slow).wait(new Promise<number>((r) => { answer = r; }), 15_000, 'no answer');
    for (let i = 0; i < 4; i++) await silence(20_000);
    answer(7);
    expect(await waiting).toBe(7);

    const dead = new Entry(slow).wait(new Promise(() => {}), 15_000, 'no answer');
    const gaveUp = expect(dead).rejects.toThrow('no answer');
    for (let i = 0; i < 60 && timers.size; i++) await silence(250);
    expect(timers.size, 'a page that is not silent waits no longer than before').toBe(0);
    await gaveUp;
  });
  it('can be cancelled, also between two steps', async () => {
    const entry = new Entry(win), waiting = entry.wait(new Promise(() => {}), 1000, 'no answer');
    entry.cancel('exit');
    await expect(waiting).rejects.toThrow('exit');
    expect(entry.cancelled).toBe(true);
    await expect(entry.wait(Promise.resolve(1), 1000, 'no answer')).rejects.toThrow('exit');
  });
});

it('three.js is stopped when the session is over before it is ready', async () => {
  class Session { requestReferenceSpace(type: string) { return Promise.resolve(type); } }
  const session = new Session();
  let over = false;
  const release = stopLateStart(session as never, () => over);
  expect(await session.requestReferenceSpace('local')).toBe('local');
  over = true;
  await expect(session.requestReferenceSpace('local')).rejects.toThrow('over');
  release();
  expect(Object.keys(session)).toEqual([]);
});

it('a canvas left without a size gets it back; one that the page has resized stays', () => {
  const r = { w: 800, h: 600, k: 2, getSize(v: { set(x: number, y: number): void }) { v.set(r.w, r.h); }, getPixelRatio: () => r.k, setPixelRatio(k: number) { r.k = k; }, setSize(w: number, h: number) { r.w = w; r.h = h; } };
  const restore = keepSize(r as never);
  r.w = 500;
  restore();
  expect(r.w).toBe(500);
  Object.assign(r, { w: 4300, h: 2304, k: 1 });
  restore({ renderState: { baseLayer: { framebufferWidth: 4300, framebufferHeight: 2304 } } } as never); // three.js has left the size of the headset's picture
  expect(r).toMatchObject({ w: 800, h: 600, k: 2 });
  Object.assign(r, { w: 0, h: 0, k: null });
  restore();
  expect(r).toMatchObject({ w: 800, h: 600, k: 2 });
});

it('knows when the memory has run out', () => {
  class GPUOutOfMemoryError { message = 'createTexture failed'; }
  expect(isOutOfMemory(new GPUOutOfMemoryError())).toBe(true);
  expect(isOutOfMemory('WebGPU device lost: D3D11on12CreateDevice failed with E_OUTOFMEMORY (0x8007000E)')).toBe(true);
  expect(isOutOfMemory(new RangeError('Array buffer allocation failed'))).toBe(true);
  for (const other of [new Error('The specified session configuration is not supported.'), 'VR off', null, undefined, {}]) expect(isOutOfMemory(other)).toBe(false);
  for (const text of [GRAPHICS_LOST, OUT_OF_MEMORY]) expect(text).toContain('paging file');
});

it('a renderer that is thrown away is told that its session is over, the others are not', () => {
  const session = new EventTarget() as unknown as XRSession, heard: string[] = [];
  session.addEventListener('end', () => heard.push('ours'));
  const ends = new EndListeners(session);
  session.addEventListener('end', () => heard.push('three.js'));
  session.addEventListener('select', () => heard.push('select'));
  ends.stop();
  session.addEventListener('end', () => heard.push('later'));
  ends.tell();
  ends.tell();
  expect(heard).toEqual(['three.js']);
  session.dispatchEvent(new Event('end'));
  expect(heard, 'it has heard it already').toEqual(['three.js', 'ours', 'later']);
});

it('the text of the waiting room is straight ahead, and level however the head is tilted', () => {
  const pose = (yaw: number) => [Math.cos(yaw), 0, -Math.sin(yaw), 0, 0, 1, 0, 0, Math.sin(yaw), 0, Math.cos(yaw), 0, 1, 1.6, 3, 1];
  const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));
  near(textPlace(pose(0)).middle, [1, 1.6, 1]);
  near(textPlace(pose(0)).right, [1, 0, 0]);
  near(textPlace(pose(Math.PI / 2)).middle, [-1, 1.6, 3]);
  near(textPlace(pose(Math.PI / 2)).right, [0, 0, -1]);
});

it('WebXR Layers are hidden from every three.js, and come back', () => {
  class XRWebGLBinding { createProjectionLayer() {} }
  class XRRenderState { get layers() { return []; } }
  const state = new XRRenderState(), seen = () => ['createProjectionLayer' in XRWebGLBinding.prototype, state.layers];
  const back = hideLayers({ XRWebGLBinding, XRRenderState } as never, { info: vi.fn() } as never);
  expect(seen()).toEqual([false, undefined]);
  back();
  expect(seen()).toEqual([true, []]);
  expect(() => hideLayers({} as never, { info: vi.fn() } as never)()).not.toThrow();
});
