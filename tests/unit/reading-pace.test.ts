import { expect, test } from 'vitest';
import { ReadingPace } from '../../src/core/reading-pace';
import { MenuPresses } from '../../src/core/input';

/** Timers come once in a frame of `frame` ms: how long do `work` ms take? */
function reading(work: number, frame: number, hurry: boolean): number {
  const pace = new ReadingPace();
  let now = 1000, done = 0;
  if (hurry) pace.hurry(now);
  pace.ends(now);
  for (;;) { now += frame; const ms = pace.piece(now); done += ms; now += ms; if (done >= work) return now - 1000; pace.ends(now); }
}

test('during play a piece is short, and takes a small part of the time where frames take long', () => {
  const pace = new ReadingPace();
  pace.ends(0);
  expect(pace.piece(5)).toBe(1);
  expect(pace.piece(14), 'at 72 frames a second').toBe(1);
  expect(pace.piece(50)).toBe(2.5);
  expect(pace.piece(500)).toBe(5);
  expect(reading(50, 100, false)).toBeLessThan(1200);
});

test('after a press the page is read much sooner on a busy page', () => {
  expect(reading(40, 25, false)).toBeGreaterThan(700);
  expect(reading(40, 25, true)).toBeLessThan(260);
});

test('a hurry never takes more than 5 ms at a time, nothing more where timers come at once, and is over by itself', () => {
  const pace = new ReadingPace();
  pace.hurry(0);
  pace.ends(0);
  expect(pace.piece(4)).toBe(1);
  expect(pace.piece(2000)).toBe(5);
  pace.ends(2590);
  expect(pace.piece(2600)).toBe(1);
});

test('only Y may open a menu, any button may close one, and each press counts once', () => {
  const pads = (left: number[], right: number[]) => Object.fromEntries(Object.entries({ left, right }).map(([h, on]) => [h, { buttons: [0, 1, 2, 3, 4, 5].map((i) => ({ pressed: on.includes(i) })) }])) as never;
  const presses = new MenuPresses();
  expect(presses.poll(pads([], [0]), false)).toBe(false);
  expect(presses.poll(pads([5], [0]), false)).toBe(true);
  expect(presses.poll(pads([5], [0]), false)).toBe(false);
  expect(presses.poll(pads([], []), true)).toBe(false);
  expect(presses.poll(pads([], [4]), true)).toBe(true);
  expect(presses.poll(pads([], [4]), true)).toBe(false);
});

test('with nothing on our screen yet the first reading is short even at a frame a second', () => {
  const frames = (first: boolean): number => {
    const pace = new ReadingPace();
    let now = 0, done = 0, n = 0;
    pace.ends(now);
    while (done < 60) { now += 1000; const ms = pace.piece(now, first); done += ms; now += ms; pace.ends(now); n++; }
    return n;
  };
  expect(frames(false)).toBe(12);
  expect(frames(true)).toBe(2);
  const pace = new ReadingPace();
  pace.ends(0);
  expect(pace.piece(14, true), 'at 72 frames a second it is no more than after a press').toBeLessThan(3);
  expect(pace.piece(50, true)).toBe(5);
});

test('what has come over the game is read in a few frames, and then the pieces are as small as before', () => {
  const pace = new ReadingPace();
  let now = 0, done = 0, frames = 0;
  pace.rush(now);
  pace.ends(now);
  while (done < 90) { now += 28; const ms = pace.piece(now); done += ms; now += ms; frames++; pace.ends(now); }
  expect(frames).toBeLessThan(7);
  pace.calm();
  expect(pace.piece(now + 28)).toBeLessThanOrEqual(6);
  pace.ends(now + 4986);
  expect(pace.piece(now + 5000)).toBe(1);
});

test('what comes over the game by itself is not taken for something the player has pressed', () => {
  const pace = new ReadingPace();
  pace.rush(0);
  expect(pace.hurried(100)).toBe(true);
  expect(pace.asked(100)).toBe(null);
  pace.hurry(200);
  expect(pace.asked(300)).toBe(200);
  expect(pace.asked(5000)).toBe(null);
});
