import { expect, test } from 'vitest';
import { keepOver } from '../../src/core/kept-hooks';

class Renderer {
  calls: string[] = [];
  own = (): void => { this.calls.push('own'); };
  render(): void { this.calls.push('class'); }
}

test("our method is there again when the page deletes its own, and can call the one of the class", () => {
  const r = new Renderer(), { render } = r;
  keepOver(r, { render(this: Renderer) { this.calls.push('ours'); render.call(this); } });
  r.render();
  r.render = () => { r.calls.push('page'); };
  r.render();
  delete (r as Partial<Renderer>).render;
  r.render();
  expect(r.calls).toEqual(['ours', 'class', 'page', 'ours', 'class']);
  expect(r).toBeInstanceOf(Renderer);
  expect(r.constructor).toBe(Renderer);
  expect(Object.keys(r)).not.toContain('render');
});

test("other objects of the class keep theirs, and what the constructor has made is replaced in place", () => {
  const r = new Renderer(), other = new Renderer(), before = Object.getPrototypeOf(r) as object;
  keepOver(r, { own: () => { r.calls.push('ours'); } });
  r.own(); other.own(); other.render();
  expect(r.calls).toEqual(['ours']);
  expect(other.calls).toEqual(['own', 'class']);
  expect(Object.getPrototypeOf(r)).toBe(before);
});
