import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { apartBy, SeveralPlaces } from '../../src/core/several-places';

const at = (x: number, y: number, z: number, roll = 0) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(0, 0, roll)), new Vector3(1, 1, 1));
const close = (a: Matrix4, b: Matrix4) => a.elements.forEach((v, i) => { expect(v).toBeCloseTo(b.elements[i]!, 4); });
/** The road, and the world that hangs above it, both seen by a car that has got so far. */
const road = (z: number) => at(0, 4, -z), above = (z: number) => at(0, 56, -z, Math.PI);

it('the world drawn first is seen from where the camera will be in the other one, which the page says only later', () => {
  const p = new SeveralPlaces();
  expect(p.meet(above(0))).toBeNull(); // nothing is known yet
  expect(p.meet(road(0))).toBeNull();
  p.end();
  expect(p.on).toBe(true);
  for (let z = 1; z < 5; z++) {
    const first = p.meet(above(z))!;
    close(first.home, road(z));
    close(first.way.clone().multiply(first.home), above(z));
    expect(p.expects(road(z))).toBe(true);
    expect(p.meet(road(z))).toBeNull();
    p.end();
  }
});

it('the player lands in the world above: that is his own from the next frame on', () => {
  const p = new SeveralPlaces();
  for (let z = 0; z < 3; z++) { p.meet(above(z)); p.meet(road(z)); p.end(); }
  for (let z = 3; z < 6; z++) { p.meet(at(0, 200, -z, 0)); p.meet(at(0, 4, -z - 500)); p.end(); }
  expect(p.meet(at(0, 4, -506))).toBeNull();
});

it('a world where the camera never moves is not the one he is in, and neither is one that is only shown while the game stands still', () => {
  const p = new SeveralPlaces(), shown = at(0, 100, 0, 1);
  for (let z = 0; z < 3; z++) { p.meet(road(z)); p.meet(shown); p.end(); }
  expect(p.meet(road(3))).toBeNull();
  expect(p.meet(shown)).not.toBeNull();
  p.end();
  p.meet(road(3)); p.meet(shown); p.end();
  expect(p.meet(road(3))).toBeNull();
});

it('a page with one world is left alone, wherever it puts its camera', () => {
  const p = new SeveralPlaces();
  for (const m of [road(0), road(1), at(500, 0, 0, 2), road(2)]) { expect(p.meet(m)).toBeNull(); p.end(); }
  expect(p.on).toBe(false);
  expect(apartBy(road(0), road(1))).toBeLessThan(0.1);
  expect(apartBy(road(0), above(0))).toBeGreaterThan(1);
});
