import { Matrix4, OrthographicCamera, PerspectiveCamera, Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { depthOf, laidOnPage, lensThrough, openingOf, openingOfPage, placeBefore, placeBeforeHung, spread } from '../../src/core/flat-world';

const pair = (x = 440, y = -490) => {
  const deep = new PerspectiveCamera((Math.atan(0.45) * 360) / Math.PI, 16 / 9, 50, 9000), flat = new OrthographicCamera(-800, 800, 450, -450, 1, 20000);
  deep.position.set(x, y, 1000);
  flat.position.set(x, y, 2000);
  for (const c of [deep, flat]) { c.updateMatrixWorld(); c.updateProjectionMatrix(); }
  return { deep, flat };
};

describe('a world drawn with a flat camera', () => {
  it('is known by a camera with perspective that stands in the same place', () => {
    const { deep, flat } = pair(), found = openingOf(flat, deep)!;
    expect(found.width).toBeCloseTo(1600);
    expect(found.height).toBeCloseTo(900);
    expect(found.distance).toBeCloseTo(1000);
    flat.position.x += 50;
    flat.updateMatrixWorld();
    expect(openingOf(flat, deep), 'another place').toBeNull();
    const start = pair(0, 0);
    expect(openingOf(start.flat, start.deep)?.distance, 'before the player has moved').toBeCloseTo(1000);
    const gauges = pair(0, 0);
    gauges.deep.position.z = 12;
    gauges.deep.updateMatrixWorld();
    expect(openingOf(gauges.flat, gauges.deep), 'gauges').toBeNull();
  });
  it('is seen by each eye through the same window', () => {
    const { deep, flat } = pair(), opening = openingOf(flat, deep)!, eye = deep.matrixWorld.clone();
    eye.elements[12] += 0.032;
    const place = placeBefore(eye, deep.matrixWorld, 1, opening);
    expect(place[0]).toBeCloseTo(12.8);
    const lens = lensThrough(new Matrix4(), place, opening);
    const see = (x: number, y: number, z: number, m = new Matrix4()) => { const p = new Vector4(x, y, z, 1).applyMatrix4(m); p.x -= place[0]; p.y -= place[1]; p.z -= place[2]; p.applyMatrix4(lens); return [p.x / p.w, p.y / p.w]; };
    expect(see(800, 450, 0)[0]).toBeCloseTo(1);
    expect(see(-800, -450, 0)[1]).toBeCloseTo(-1);
    const filled = see(800, 450, -10000, spread(new Matrix4(), place, 10000).multiply(new Matrix4().makeTranslation(0, 0, 0)));
    expect(filled[0], 'what fills the picture fills the window').toBeCloseTo(1);
    expect(filled[1]).toBeCloseTo(1);
  });
  it('has its depth from 0 to 1', () => {
    for (const reversed of [false, true]) {
      const [a, b] = depthOf(50, 20000, reversed), at = (z: number) => (a * -z + b) / z;
      expect(at(50)).toBeCloseTo(reversed ? 1 : 0);
      expect(at(20000)).toBeCloseTo(reversed ? 0 : 1);
    }
  });
});

describe('a world laid out by the px of its page', () => {
  const size = { width: 1280, height: 720 }, away = 360 / Math.tan((17 * Math.PI) / 180);
  const camera = (z: number) => { const c = new PerspectiveCamera(34, 16 / 9, 1, 60000); c.position.z = z; c.updateMatrixWorld(); return c; };
  it('is known by how far its camera is', () => {
    expect(laidOnPage(camera(away), size)).toBe(true);
    expect(laidOnPage(camera(5), size), 'a usual world').toBe(false);
    expect(laidOnPage(camera(away * 1.01), size)).toBe(false);
    const moved = camera(away), carries = camera(300), group = new PerspectiveCamera();
    moved.position.x = 50;
    moved.updateMatrixWorld();
    expect(laidOnPage(moved, size), 'it goes about').toBe(false);
    group.position.z = -away;
    carries.add(group);
    expect(laidOnPage(carries, size), 'the camera carries it').toBe(true);
    expect(laidOnPage(camera(away), { width: 1280, height: 1000 }), 'a picture of another shape').toBe(false);
  });
  it('is seen just as on the page from the middle, and from the side as things on the wall that its words hang on', () => {
    const opening = openingOfPage(camera(away), size)!, frame = new Matrix4().makeRotationY(1).setPosition(4, 5, 6), hung = { frame, width: 1.6, height: 0.9, distance: 2, down: 0.15 };
    const eye = (x: number, y: number, z: number) => ({ elements: new Matrix4().multiplyMatrices(frame, new Matrix4().makeTranslation(x, y, z)).elements });
    placeBeforeHung(eye(0, 0, 0), hung, opening).forEach((n, i) => { expect(n).toBeCloseTo([0, 0, away][i]!); });
    placeBeforeHung(eye(0.032, 0, -1), hung, opening).forEach((n, i) => { expect(n).toBeCloseTo([25.6, 0, away / 2][i]!); });
  });
});
