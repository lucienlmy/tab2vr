import { expect, it } from 'vitest';
import { Covered } from '../../src/core/covered';

function page(): { on: string[]; covered: Covered } {
  const on = Array(5).fill('canvas') as string[], els = new Map<string, Element>();
  const el = (name: string) => els.get(name) ?? els.set(name, { localName: name } as Element).get(name)!;
  let i = 0;
  const document = { elementFromPoint: () => el(on[i++ % 5]!) };
  return { on, covered: new Covered({ innerWidth: 100, innerHeight: 100, document } as never) };
}

it('a menu over the game is noticed once when it comes and once when it goes', () => {
  const { on, covered } = page();
  expect(covered.changed(false)).toBe(false);
  on.fill('menu');
  expect(covered.changed(false)).toBe(true);
  expect(covered.changed(false)).toBe(false);
  on.fill('canvas');
  expect(covered.changed(false)).toBe(true);
});

it('a small thing over the game counts only if the player waits for a menu, and our own never', () => {
  const { on, covered } = page();
  covered.changed(false);
  on[0] = 'card';
  expect(covered.changed(false)).toBe(false);
  expect(covered.changed(true)).toBe(true);
  on.fill('tab2vr-panel');
  expect(covered.changed(true)).toBe(false);
});
