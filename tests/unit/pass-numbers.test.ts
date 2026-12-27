import { describe, expect, it } from 'vitest';
import { Color, Matrix4, Texture, Vector2 } from 'three';
import { PassNumbers, type Given } from '../../src/core/pass-numbers';

describe('what the page gives its world between two draws of one frame', () => {
  const setup = (ours: (v: unknown) => boolean = () => false) => {
    const world = {}, near = new Texture(), far = new Texture();
    const u = { size: { value: new Vector2(800, 600) }, wet: { value: 1 }, behind: { value: near as Texture | null }, still: { value: 5 }, eye: { value: new Matrix4() }, tint: { value: new Color(1, 1, 1) } };
    const passes = new PassNumbers(ours), all = Object.values(u) as Array<{ value: unknown }>;
    const name = (g: Given): string => Object.entries(u).find(([, o]) => o === g.uniform)![0];
    const draw = (): Given[] => { const given: Given[] = []; passes.note(world, given, () => all); return given; };
    const told = (g: Given[]) => Object.fromEntries(g.map((o) => [name(o), o.value instanceof Vector2 ? o.value.toArray() : o.value]));
    return { u, near, far, passes, draw, told };
  };

  it('each draw has its own, from the first frame on in which they differ', () => {
    const { u, near, far, passes, draw, told } = setup();
    for (let frame = 0; frame < 130; frame++) { // longer than it takes until it is looked for new things
      passes.begin();
      u.size.value.set(300, 200); u.wet.value = 0; u.behind.value = null;
      const first = draw();
      u.size.value.set(800, 600); u.wet.value = 1; u.behind.value = far;
      const second = draw();
      u.behind.value = near;
      passes.end();
      expect(told(first)).toEqual({ size: [300, 200], wet: 0, behind: null });
      expect(told(second)).toEqual({ size: [800, 600], wet: 1, behind: far });
    }
  });
  it('with the object of the page itself, for what a thing writes into it just before it is drawn', () => {
    const { u, passes, draw } = setup();
    for (let frame = 0; frame < 2; frame++) {
      passes.begin();
      u.size.value.set(300, 200); u.wet.value = 0;
      const first = draw();
      u.size.value.set(800, 600); u.wet.value = 1;
      const second = draw();
      passes.end();
      const given = [...first, ...second];
      expect(given.map((g) => g.own)).toEqual([u.size.value, undefined, u.size.value, undefined]);
      expect(given[0]!.own).toBe(u.size.value);
      expect(given[0]!.value).not.toBe(u.size.value);
    }
  });
  it('nothing is noted while nothing changes between the draws, also if it does from frame to frame', () => {
    const { u, passes, draw } = setup();
    for (let frame = 0; frame < 5; frame++) {
      passes.begin();
      u.wet.value = frame; u.size.value.set(frame, 1);
      expect([draw(), draw()]).toEqual([[], []]);
      passes.end();
    }
  });
  it('what is left behind after the last draw counts too', () => {
    const { u, passes, draw, told } = setup();
    passes.begin();
    const only = draw();
    u.wet.value = 0.25;
    passes.end();
    expect(told(only)).toEqual({ wet: 1 });
  });
  it('matrices and what is about the camera stay out of it: each eye has its own', () => {
    const { u, passes, draw } = setup((v) => v === u.size.value);
    passes.begin();
    const first = draw();
    u.size.value.set(1, 1); u.eye.value.makeRotationX(1);
    const second = draw();
    passes.end();
    expect([first, second]).toEqual([[], []]);
  });
});
