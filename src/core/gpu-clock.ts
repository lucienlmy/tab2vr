// How long the graphics card works on a frame of a WebGPU page: the time between two passes without any work, one before and one after everything that
// is handed to the card at once. A page hands it over in several parts, and between them the card stands and waits for the page: a frame measured from its
// beginning to its end seems to keep the card busy all the time where only the page is slow, and then the picture got smaller, which made nothing faster.
// three.js asks for a device that can tell the time whenever the card has a clock. Without one there is just no number.
const EVERY = 8, OFTEN = 3; // frames: a sample now and then is enough
const PARTS = 32; // of a frame: what comes after them counts as one with the last

type Fn = (...a: unknown[]) => unknown;
interface Raw { submit: Fn; encoder: Fn; pass: Fn; end: Fn; finish: Fn }
const raws = new WeakMap<object, Raw>(); // by the window's class of queues
const clocks = new WeakMap<GPUQueue, GpuClock>();

/** Before the page runs, and before anything else of ours stands between it and the card: here comes by what the card really gets. */
export function watchSubmits(win: Window & typeof globalThis): void {
  const { GPUQueue: Q, GPUDevice: D, GPUCommandEncoder: E, GPUComputePassEncoder: P } = win;
  if (!Q || !D || !E || !P || raws.has(Q)) return;
  const of = (proto: object, name: string): Fn => (proto as Record<string, Fn>)[name]!;
  const submit = of(Q.prototype, 'submit');
  raws.set(Q, { submit, encoder: of(D.prototype, 'createCommandEncoder'), pass: of(E.prototype, 'beginComputePass'), end: of(P.prototype, 'end'), finish: of(E.prototype, 'finish') });
  Object.defineProperty(Q.prototype, 'submit', { configurable: true, enumerable: true, writable: true, value: function (this: GPUQueue, ...a: unknown[]) {
    const clock = clocks.get(this);
    return submit.apply(this, clock ? [clock.around(a[0] as Iterable<GPUCommandBuffer>), ...a.slice(1)] : a);
  } });
}

export class GpuClock {
  private readonly raw: Raw | null = null;
  private readonly times: GPUQuerySet | null = null;
  private readonly found: GPUBuffer | null = null;
  private readonly read: GPUBuffer | null = null;
  private frame = 0;
  private parts = 0;
  /** on: a frame is being measured, waiting: the card has not told yet */
  private state: 'idle' | 'on' | 'waiting' | 'over' = 'idle';
  private menu = false;
  private asked = 0;

  /** `note`: gets the ms of a frame, whether it showed a menu, and how many ms after the start of that frame the card was done with it: where it can't keep up, frames wait in line, and that is seen here first. */
  constructor(win: Window & typeof globalThis, private readonly device: GPUDevice, private readonly note: (ms: number, menu: boolean, after: number) => void) {
    const raw = win.GPUQueue && raws.get(win.GPUQueue);
    if (!raw || !device.features?.has('timestamp-query')) return;
    this.raw = raw;
    this.times = device.createQuerySet({ type: 'timestamp', count: PARTS * 2 });
    this.found = device.createBuffer({ size: PARTS * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.read = device.createBuffer({ size: PARTS * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    clocks.set(device.queue, this);
  }

  /** `eager`: somebody is waiting for the number. */
  begin(menu: boolean, eager = false): void {
    if (!this.times || this.state !== 'idle' || ++this.frame % (eager ? OFTEN : EVERY)) return;
    this.menu = menu;
    this.asked = performance.now();
    this.parts = 0;
    this.state = 'on';
  }

  /** What the card gets at once, and the two looks at its clock around it. */
  around(buffers: Iterable<GPUCommandBuffer>): Iterable<GPUCommandBuffer> {
    if (this.state !== 'on') return buffers;
    const list = [...buffers];
    if (!list.length) return list;
    if (this.parts === PARTS) return [...list, this.look(PARTS * 2 - 1)];
    const at = this.parts++ * 2;
    return [this.look(at), ...list, this.look(at + 1)];
  }

  end(): void {
    const { raw, times, found, read, parts, device } = this;
    if (this.state !== 'on' || !raw || !times || !found || !read) return;
    if (!parts) { this.state = 'idle'; return; }
    this.state = 'waiting';
    const encoder = raw.encoder.call(device) as GPUCommandEncoder;
    encoder.resolveQuerySet(times, 0, parts * 2, found, 0);
    encoder.copyBufferToBuffer(found, 0, read, 0, parts * 16);
    raw.submit.call(device.queue, [raw.finish.call(encoder)]);
    read.mapAsync(GPUMapMode.READ).then(() => {
      const after = performance.now() - this.asked;
      if (this.state === 'over') return;
      const at = new BigUint64Array(read.getMappedRange());
      let ms = 0, right = true;
      for (let i = 0; i < parts * 2; i += 2) { const one = Number(at[i + 1]! - at[i]!) / 1e6; ms += one; if (one < 0) right = false; }
      read.unmap();
      this.state = 'idle';
      if (right && ms > 0 && ms < 1000) this.note(ms, this.menu, after); // the card may have changed its pace meanwhile, and then the number means nothing
    }, () => { if (this.state === 'waiting') this.state = 'over'; }); // the device is lost
  }

  private look(i: number): GPUCommandBuffer {
    const raw = this.raw!, encoder = raw.encoder.call(this.device), at = i % 2 ? { endOfPassWriteIndex: i } : { beginningOfPassWriteIndex: i };
    raw.end.call(raw.pass.call(encoder, { timestampWrites: { querySet: this.times!, ...at } }));
    return raw.finish.call(encoder) as GPUCommandBuffer;
  }

  dispose(): void {
    this.state = 'over';
    if (clocks.get(this.device.queue) === this) clocks.delete(this.device.queue);
    this.times?.destroy();
    this.found?.destroy();
    this.read?.destroy();
  }
}
