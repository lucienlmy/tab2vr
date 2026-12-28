import { expect, it, vi } from 'vitest';
import { Detail } from '../../src/core/detail';
import { GpuClock, watchSubmits } from '../../src/core/gpu-clock';

/** A card that begins at once with what it gets, and works on each list for as many ms as the list says. */
function card() {
  let now = 0, free = 0;
  const marks = new BigUint64Array(64), given: unknown[][] = [], told: Array<{ at: number; ok: () => void }> = [];
  let slow = false;
  class Pass { constructor(readonly to: { list: unknown[]; w: Record<string, number> }) {} end() { this.to.list.push(this.to.w); } }
  class Encoder {
    list: unknown[] = [];
    beginComputePass(d: { timestampWrites: Record<string, number> }) { return new Pass({ list: this.list, w: d.timestampWrites }); }
    resolveQuerySet() {} copyBufferToBuffer() {}
    finish() { return { list: this.list }; }
  }
  class Queue {
    submit(buffers: Iterable<{ list?: Array<Record<string, number>>; ms?: number }>) {
      const all = [...buffers];
      given.push(all);
      free = Math.max(free, now);
      for (const { list, ms } of all) {
        free += ms ?? 0;
        for (const w of list ?? []) { const i = w['beginningOfPassWriteIndex'] ?? w['endOfPassWriteIndex']; if (i !== undefined) marks[i] = BigInt(Math.round(free * 1e6)); }
      }
    }
  }
  class Device {
    features = new Set(['timestamp-query']); queue = new Queue();
    createCommandEncoder() { return new Encoder(); }
    createQuerySet() { return { destroy() {} }; }
    createBuffer() { return { destroy() {}, unmap() {}, mapAsync: () => (slow ? new Promise<void>((ok) => told.push({ at: free, ok })) : Promise.resolve()), getMappedRange: () => marks.buffer.slice(0) }; }
  }
  const win = { GPUQueue: Queue, GPUDevice: Device, GPUCommandEncoder: Encoder, GPUComputePassEncoder: Pass } as unknown as Window & typeof globalThis;
  vi.stubGlobal('GPUBufferUsage', {}); vi.stubGlobal('GPUMapMode', {});
  watchSubmits(win);
  const device = new Device(), seen: number[] = [], heard: Array<(ms: number, after: number) => void> = [], clock = new GpuClock(win, device as unknown as GPUDevice, (ms, _, after) => { seen.push(ms); for (const f of heard) f(ms, after); });
  /** A frame: the page thinks for so long, then hands over so much work. */
  const frame = async (...parts: Array<[think: number, ms: number]>) => {
    clock.begin(false, true);
    for (const [think, ms] of parts) { now += think; device.queue.submit([{ ms }]); }
    clock.end();
    await Promise.resolve(); await Promise.resolve();
  };
  /**
   * The page hands over a frame in every one of the headset's, whether the card is done with the last or not, until it is half a second behind, as Chrome does.
   * `ms(t)`: for a picture as sharp as the eye. The sizes, each with when it began.
   */
  const play = async (ms: (t: number) => number, sec: number) => {
    const d = new Detail(() => {}), period = 1000 / 72, sizes: Array<[t: number, size: number]> = [];
    slow = true;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    heard.push((took, after) => { d.script = 5; d.card(took, after); });
    while (now < sec * 1000) {
      const from = now, size = d.told.scale;
      if (sizes.at(-1)?.[1] !== size) sizes.push([now, size]);
      clock.begin(false, d.eager || d.pressed);
      device.queue.submit([{ ms: ms(now) * size * size }]);
      clock.end();
      now = free - from > 500 ? free : from + period;
      for (const x of told.splice(0)) if (x.at <= now) x.ok(); else told.push(x);
      await Promise.resolve(); await Promise.resolve();
      d.frame(size, 1, period, now);
    }
    vi.restoreAllMocks();
    return sizes;
  };
  return { frame, seen, given, clock, device, play };
}

it('counts what the card works, and not how long it waits for the page', async () => {
  const { frame, seen } = card();
  for (let i = 0; i < 3; i++) await frame([8, 1], [6, 2], [2, 1.5]);
  expect(seen).toEqual([4.5]);
});

it('counts all of it when the card is what is slow', async () => {
  const { frame, seen } = card();
  for (let i = 0; i < 3; i++) await frame([1, 9], [1, 12]);
  expect(seen).toEqual([21]);
});

it('a frame in very many parts, a frame without any, and frames that are not measured', async () => {
  const { frame, seen, given, clock, device } = card();
  for (let i = 0; i < 3; i++) await frame(...Array.from({ length: 40 }, () => [0, 0.5] as [number, number]));
  expect(seen).toEqual([20]);
  for (let i = 0; i < 3; i++) await frame();
  expect(seen).toEqual([20]);
  given.length = 0;
  await frame([1, 1]);
  expect(given).toEqual([[{ ms: 1 }]]);
  clock.dispose();
  device.queue.submit([{ ms: 2 }]);
  expect(given.at(-1)).toEqual([{ ms: 2 }]);
});

it('a card that falls behind gets a smaller picture before frames are missing', async () => {
  const sizes = await card().play((t) => (t < 6000 ? 12.5 : 16.5), 12), [at, size] = sizes.find(([t]) => t > 6000)!;
  expect(at).toBeLessThan(7000);
  expect(size).toBeGreaterThan(0.8);
  expect(size).toBeLessThan(0.9);
});

it('a card that is done in time keeps the sharp picture', async () => {
  const sizes = await card().play(() => 13.2, 20);
  expect(Math.min(...sizes.map(([, size]) => size))).toBe(1);
});
