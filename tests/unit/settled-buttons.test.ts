import { describe, expect, it } from 'vitest';
import { ControlChoice, type InputFacts } from '../../src/core/controls';
import { KeyWords } from '../../src/core/key-words';

type Row = { keys: string; does: string };
const row = (all: string): Row[] => all.split(' · ').map((r) => { const [keys, does] = r.split(': '); return { keys: keys!, does: does! }; });

/** Somebody plays with the mouse caught, for so many seconds. */
function game(first: string, seconds: number) {
  const c = new ControlChoice(), f: InputFacts = { now: 0, locked: true, wanted: true, cares: true, padReads: 0, padSticks: false, menu: false, pos: [0, 1.6, 0], dir: [0, 0, -1], yaw: 0, walks: false, forward: false, side: 0, drives: false, fires: false, ahead: 0, roll: 0 };
  const run = (s: number, more: Partial<InputFacts> = {}) => { let changed = false; for (let i = 0; i < s * 72; i++) { f.now += 1000 / 72; changed = c.poll({ ...f, ...more }) || changed; } return changed; };
  const says = (all: string, menu: boolean) => c.hear(menu, () => c.words.readList(row(all)));
  if (first) says(first, false);
  run(seconds);
  return { c, run, says, menu: () => run(1, { locked: false, menu: true }) };
}
const at = (c: ControlChoice, code: string) => Object.entries(c.keys).find(([, k]) => k === code)?.[0];
const FIRST = 'C: Slow time · E: Grab · Q: Throw', ALL = 'WASD: Move · Space: Jump · G: Grab an ankle · T: Training ring · Z: Sneak';

describe('buttons that the player already knows', () => {
  it('stay what they are when a menu in the middle of a game tells of more keys, and what is new gets an empty one', () => {
    const { c, run, says, menu } = game(FIRST, 10), before = { ...c.keys };
    menu();
    expect(says(ALL, true)).toBe(true);
    run(1);
    const after = c.keys;
    expect(after).toMatchObject(before);
    const news = Object.entries(after).filter(([control]) => !(control in before));
    expect(news.length).toBeGreaterThan(0);
    expect(new Set(Object.values(after)).size).toBe(Object.values(after).length);
    // The same menu once more, and another with one more key.
    menu();
    says(ALL, true); says('V: Gravity', true);
    run(1);
    expect(c.keys).toMatchObject(after);
  });
  it('are laid out anew before the game, and by what the game itself shows', () => {
    const early = game(FIRST, 0);
    early.menu(); early.says(ALL, true); early.run(1);
    const shown = game(FIRST, 10);
    shown.says(ALL, false); shown.run(1);
    expect(early.c.keys).not.toEqual(game(FIRST, 10).c.keys);
    expect(shown.c.keys).toEqual(early.c.keys);
  });
  it('were only a guess as long as the page had said nothing', () => {
    const { c, run, says, menu } = game('', 10);
    menu(); says(FIRST + ' · ' + ALL, true); run(1);
    const early = game(FIRST + ' · ' + ALL, 10);
    expect(c.keys).toEqual(early.c.keys);
  });
  it('do not move back once the game shows a key that the menu had told of, but follow what it says for the first time', () => {
    const { c, run, says, menu } = game(FIRST, 10);
    menu(); says(ALL, true); run(1);
    const after = c.keys;
    says('G: Grab an ankle', false); run(1);
    expect(c.keys).toEqual(after);
    says('R: Reload', false); run(1);
    expect(Object.values(c.keys)).toContain('KeyR');
  });
  it('do the same with the key that the page names for it, where theirs was only a guess', () => {
    const { c, run, says, menu } = game('C: Slow time · Q: Throw · F: Draw staff', 10), before = { ...c.keys }, a = at(c, 'KeyE')!;
    menu(); says(ALL, true); run(1);
    expect(c.keys).toMatchObject({ ...before, [a]: 'KeyG' });
  });
  it('keep their names', () => {
    const { c, says, menu } = game(FIRST, 10), name = c.words.labelOf('KeyC');
    menu(); says('C: Crouch · ' + ALL, true);
    expect(c.words.labelOf('KeyC')).toBe(name);
  });
});

it('a copy of the words keeps that a drag looks around, and what is read later does not change it', () => {
  const words = new KeyWords();
  words.dragLooks = true;
  const before = words.copy();
  words.dragLooks = false;
  expect([before.dragLooks, words.dragLooks]).toEqual([true, false]);
});
