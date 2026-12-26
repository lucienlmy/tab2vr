import { expect, test } from 'vitest';
import { file, SizeReads } from '../../src/core/size-reads';

test('the file of a call', () => {
  expect(file('at fit (https://a.b/c.js:1:5273899)')).toBe('https://a.b/c.js');
  expect(file('at https://a.b/c.js:1:52')).toBe('https://a.b/c.js');
  expect(file('at new Promise (<anonymous>)')).toBe('');
});

function setup(answers = true) {
  const win = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 2 } as unknown as Window, reads = new SizeReads(win, [], () => [2688, 2880]);
  const world = { w: 0, h: 0, shape: 0 }, words = new Set<number>();
  function fit() {
    if (!answers) return;
    Object.assign(world, { w: win.innerWidth * win.devicePixelRatio, h: win.innerHeight * win.devicePixelRatio });
    world.shape = win.innerWidth / win.innerHeight;
  }
  function put() { words.add(win.innerWidth / 2); }
  function frame() { words.clear(); put(); fit(); reads.frame(Math.abs(world.w / world.h / (2688 / 2880) - 1) < 0.02); }
  return { win, reads, world, words, frame };
}

test('who sizes the picture is found and sees the eye, the rest of the page its window, and afterwards all do', () => {
  const { reads, world, words, frame, win } = setup();
  for (let i = 0; i < 12 && reads.found === null; i++) frame();
  expect(reads.found).toBe(true);
  for (let i = 0; i < 3; i++) frame();
  expect(world).toEqual({ w: 2688, h: 2880, shape: 2688 / 2880 });
  expect([...words]).toEqual([640]);
  reads.dispose();
  frame();
  expect(world).toEqual({ w: 2560, h: 1440, shape: 1280 / 720 });
  expect(Object.getOwnPropertyDescriptor(win, 'innerWidth')).toMatchObject({ value: 1280, writable: true });
});

test('nobody is told anything any more when none of them has been right', () => {
  const { reads, words, frame, win } = setup(false);
  for (let i = 0; i < 12; i++) frame();
  expect(reads.found).toBe(false);
  expect([...words]).toEqual([640]);
  expect(Object.getOwnPropertyDescriptor(win, 'innerWidth')!.get).toBeUndefined();
});
