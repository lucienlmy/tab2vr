import { expect, it } from 'vitest';
import { UiMirror } from '../../src/core/ui-mirror';

type Steps = Generator<boolean | void, string | null>;
interface Inside { began: number; late: { seen: number } | null; inTime(what: string, begin: () => Steps): Steps }

/** Our screen as far as it waits for the canvases, with a clock of its own. */
function waiting(): { ui: Inside; clock: { ms: number }; read(begin: () => Steps): string | null } {
  const clock = { ms: 0 }, ui = Object.assign(Object.create(UiMirror.prototype) as Inside, { began: 0, late: null, known: new Set(), now: () => clock.ms });
  return { ui, clock, read(begin) {
    ui.began = clock.ms += 200;
    const reading = ui.inTime('pieces', begin);
    for (;;) { const step = reading.next(); if (step.done) return step.value; clock.ms += 5; }
  } };
}

it('what the card hands over late is there one reading later, though there is much to do with it', () => {
  const { clock, read } = waiting(), ready = 900;
  let begun = 0;
  const begin = function* (): Steps { begun++; while (clock.ms < ready) yield true; for (let i = 0; i < 25; i++) yield true; return 'canvas'; };
  expect(read(begin)).toBeNull(); // the words are shown without it
  expect(clock.ms).toBeLessThan(700);
  expect(read(begin)).toBe('canvas');
  expect(begun).toBe(1);
});

it('no reading waits long for a card that never answers', () => {
  const { clock, read } = waiting();
  const never = function* (): Steps { for (;;) yield true; };
  for (let i = 0; i < 5; i++) { const from = clock.ms; expect(read(never)).toBeNull(); expect(clock.ms - from).toBeLessThan(700); }
});
