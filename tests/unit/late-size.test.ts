import { expect, test } from 'vitest';
import { LateSize } from '../../src/core/late-size';

function setup() {
  let now = 0;
  const seen: string[] = [], renderer = { setSize(w: number) { seen.push(`${w}`); renderer.setDrawingBufferSize(w); }, setDrawingBufferSize(_: number) {} };
  const late = new LateSize(renderer as never, () => now);
  const told = (answer?: number) => { late.begin(); late.tell(() => { if (answer) renderer.setSize(answer); }); };
  return { renderer, late, told, seen, pass: (ms: number) => { now += ms; } };
}

test('a page that answers at once is left alone, whatever it does later', () => {
  const { renderer, late, told } = setup();
  told(1000);
  renderer.setSize(500);
  expect([late.astray, late.waits]).toEqual([false, false]);
});

test('one that answers in a later frame, with the size of its window, is told again, and its next frame is waited for', () => {
  const { renderer, late, told, pass } = setup();
  told();
  expect([late.astray, late.waits], 'most never answer').toEqual([false, false]);
  renderer.setSize(500);
  expect(late.astray).toBe(true);
  told();
  expect([late.astray, late.waits]).toEqual([false, true]);
  late.tell(() => { renderer.setSize(1000); });
  expect([late.astray, late.waits]).toEqual([false, false]);
  pass(5000);
  renderer.setSize(500); // it saves some of its card's time
  expect(late.astray).toBe(true);
});

test('one that sets the size of its window in every frame is not told for ever', () => {
  const { renderer, late, told, pass } = setup();
  let times = 0;
  told();
  for (let i = 0; i < 50; i++) {
    pass(14);
    renderer.setSize(500);
    if (late.astray) { times++; told(); late.tell(() => { renderer.setSize(1000); }); }
  }
  expect(times).toBeLessThan(5);
  late.dispose();
  expect(renderer.setSize.name).toBe('setSize');
});
