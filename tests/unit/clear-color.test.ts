import { expect, it } from 'vitest';
import { ClearColor } from '../../src/core/clear-color';

/** Like the browser's: `clearColor` is the prototype's, a context that comes back clears with nothing. */
class Card {
  readonly COLOR_CLEAR_VALUE = 0x0c22;
  readonly canvas = new EventTarget();
  asked = 0;
  lost = false;
  private color = [0, 0, 0, 0];
  clearColor(...color: number[]) { if (!this.lost) this.color = color; }
  getParameter() { this.asked++; return this.lost ? null : new Float32Array(this.color); }
  lose() { this.lost = true; this.canvas.dispatchEvent(new Event('webglcontextlost')); }
  back() { this.lost = false; this.color = [0, 0, 0, 0]; this.canvas.dispatchEvent(new Event('webglcontextrestored')); }
}
const heard = (card: Card) => new ClearColor(card as unknown as WebGL2RenderingContext);

it('a color that the page has named before is asked for once', () => {
  const card = new Card();
  card.clearColor(0.25, 0.5, 0.75, 1);
  const c = heard(card);
  for (let i = 0; i < 5; i++) expect(c.now()).toEqual([0.25, 0.5, 0.75, 1]);
  expect(card.asked).toBe(1);
});

it('what is named later is heard, past three.js too, and the card is not asked', () => {
  const card = new Card(), c = heard(card);
  card.clearColor(1, 0, 0, 1);
  expect(c.now()).toEqual([1, 0, 0, 1]);
  card.clearColor(0, 0.5, 0, 0);
  expect(c.now()).toEqual([0, 0.5, 0, 0]);
  expect(card.asked).toBe(0);
});

it('a context that was lost and came back: neither the color from before nor one named in between counts', () => {
  const card = new Card(), c = heard(card);
  card.clearColor(1, 0, 0, 1);
  card.lose();
  card.clearColor(0, 1, 0, 1); // does nothing
  card.back();
  expect(c.now()).toEqual([0, 0, 0, 0]);
});

it('three.js names its color as the context comes back, before we are told', () => {
  const card = new Card();
  card.canvas.addEventListener('webglcontextrestored', () => { card.clearColor(0, 0, 1, 1); }, true);
  const c = heard(card);
  card.clearColor(1, 0, 0, 1);
  card.lose();
  card.back();
  expect(c.now()).toEqual([0, 0, 1, 1]);
});

it('a lost context says nothing, and that is not remembered', () => {
  const card = new Card(), c = heard(card);
  card.lose();
  expect(c.now()).toBeNull();
  card.back();
  card.clearColor(0, 0, 1, 1);
  expect(c.now()).toEqual([0, 0, 1, 1]);
});

it('each context has its own color, also when another one is told through the function of the first', () => {
  const one = new Card(), other = new Card(), a = heard(one);
  one.clearColor(1, 0, 0, 1);
  other.clearColor(0, 1, 0, 1);
  expect(heard(other).now()).toEqual([0, 1, 0, 1]);
  one.clearColor.call(other, 0, 0, 1, 1);
  expect(a.now()).toEqual([1, 0, 0, 1]);
});

it('the context gets its own function back, and nothing old is believed afterwards', () => {
  const card = new Card(), c = heard(card);
  card.clearColor(1, 0, 0, 1);
  c.dispose();
  expect(Object.hasOwn(card, 'clearColor')).toBe(false);
  card.clearColor(0, 1, 0, 1);
  expect(c.now()).toEqual([0, 1, 0, 1]);
});
