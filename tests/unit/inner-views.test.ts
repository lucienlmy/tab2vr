import { Matrix4, PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import { InnerViews, seesAsMuch } from '../../src/core/inner-views';

const stand = (c: PerspectiveCamera, m: Matrix4) => { c.matrixAutoUpdate = false; c.matrix.copy(m); c.matrixWorld.copy(m); c.matrixWorldInverse.copy(m).invert(); return c; };
const at = (k: number) => new Matrix4().makeRotationY(k * 0.1).setPosition(k * 0.2, 1.6, -k);

it('a camera that goes along with the player has the same way from him all the time; one that shows a screen on a wall has not', () => {
  const inner = new InnerViews(), outer = new PerspectiveCamera(60, 1.5), far = new PerspectiveCamera(60, 1.5), wall = new PerspectiveCamera(60, 1.5);
  const toCity = new Matrix4().makeRotationY(1).setPosition(300, 40, -200), eye = new Matrix4().makeTranslation(-0.03, 0, 0);
  stand(wall, new Matrix4().makeTranslation(4, 3, 2));
  const ways = [0, 0, 1, 2, 3].map((k) => { stand(outer, at(k)); stand(far, toCity.clone().multiply(at(k))); return [inner.way(far, outer, null), inner.way(wall, outer, null)] as const; });
  expect(ways.map(([a]) => !!a), 'known once the player has moved twice').toEqual([false, false, false, true, true]);
  expect(ways.map(([, b]) => b)).toEqual([null, null, null, null, null]);
  const seen = ways.at(-1)![0]!.clone().multiply(at(3).multiply(eye)), real = toCity.clone().multiply(at(3)).multiply(eye);
  seen.elements.forEach((n, i) => { expect(n).toBeCloseTo(real.elements[i]!, 6); });
});

it('the page may have made it of its own camera and not of the eye', () => {
  const inner = new InnerViews(), outer = new PerspectiveCamera(60, 1.5), far = new PerspectiveCamera(60, 1.5), toCity = new Matrix4().makeTranslation(300, 40, -200);
  const turned = (k: number) => at(k).multiply(new Matrix4().makeRotationX(k * 0.07).setPosition(-0.03, 0, 0)); // the head turns as well
  const ways = [0, 1, 2, 3].map((k) => { stand(outer, turned(k)); stand(far, toCity.clone().multiply(at(k))); return inner.way(far, outer, at(k).elements); });
  expect(ways.map((w) => !!w)).toEqual([false, false, true, true]);
  ways[3]!.elements.forEach((n, i) => { expect(n).toBeCloseTo(toCity.elements[i]!, 6); });
});

it('only a camera that sees as much as the player\'s is one for what lies behind the world', () => {
  const outer = new PerspectiveCamera(60, 1.5, 0.1, 100);
  expect(seesAsMuch(new PerspectiveCamera(60, 1.5, 6, 4e4), outer)).toBe(true);
  expect(seesAsMuch(new PerspectiveCamera(90, 1, 6, 4e4), outer)).toBe(false);
  expect(seesAsMuch(outer, outer)).toBe(false);
});
