import { expect, it } from 'vitest';
import { FlatScreen, UPLOADS, type Tile } from '../../src/core/flat-screen';
import { premultiply } from '../../src/core/gpu-screen';

class Screen extends FlatScreen {
  protected readonly pos = { x: 0, y: 0, z: 0 };
  constructor(n: number) { super(); for (let i = 0; i < n; i++) this.tiles.push({ ctx: { setTransform() {}, clearRect() {} } as never, part: { x: i, y: 0, w: 1, h: 1 }, key: null, waiting: false }); }
  protected resized(): void {}
  protected clear(t: Tile): void { t.waiting = true; }
  handOver(): number[] { return this.next().map((t) => t.part.x); }
}

it('parts that change all the time do not keep the others waiting', () => {
  const screen = new Screen(8), seen = new Set<number>();
  for (let i = 0; i < Math.ceil(8 / UPLOADS); i++) {
    screen.show(() => null, () => {});
    for (const n of screen.handOver()) seen.add(n);
  }
  expect(seen.size).toBe(8);
  while (screen.handOver().length);
  screen.show((p) => (p.x === 1 ? 'new' : 'same'), () => {});
  while (screen.handOver().length);
  screen.show((p) => (p.x === 1 ? 'newer' : 'same'), () => {});
  expect(screen.handOver()).toEqual([1]);
  expect(screen.handOver()).toEqual([]);
});

it('colors as the card blends them', () => {
  const data = new Uint8ClampedArray([200, 100, 50, 255, 200, 100, 50, 51, 9, 9, 9, 0]);
  premultiply(data);
  expect([...data]).toEqual([200, 100, 50, 255, 40, 20, 10, 51, 0, 0, 0, 0]);
});

it('a menu comes as a whole: nothing of it is handed over until all of it is drawn, and then in one frame', () => {
  const screen = new Screen(16), drawing = screen.showing((p) => (p.x === 3 ? '' : 'menu'), () => {}, undefined, true);
  const all = [...Array(16).keys()];
  for (let i = 0; i < 15; i++) { expect(drawing.next().done).toBe(false); expect(screen.handOver()).toEqual([]); }
  expect(drawing.next().done).toBe(true);
  expect(screen.handOver()).toEqual(all); // the empty part is cleared together with the others
  expect(screen.handOver()).toEqual([]);
});

it('what moves in a menu that is already there is handed over while the page is being read, too', () => {
  const screen = new Screen(16), late = new Set([...Array(16).keys()]);
  // A slow page: each part is drawn in a frame of its own, and the next reading begins right after this one.
  for (const _ of screen.showing(() => null, () => {})) for (const n of screen.handOver()) late.delete(n);
  for (const n of screen.handOver()) late.delete(n);
  expect(late.size).toBe(0);
});

it('a menu that was given up half drawn does not keep the next picture back', () => {
  const screen = new Screen(4);
  screen.showing(() => 'menu', () => {}, undefined, true).next();
  screen.show(() => 'game', () => {});
  expect(screen.handOver().length).toBe(UPLOADS);
});
