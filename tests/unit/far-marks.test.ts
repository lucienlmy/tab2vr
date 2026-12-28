import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MarkPlaces, NONE, over, placeFar, placeName, undo, type Flat } from '../../src/core/far-marks';

const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000), lens = camera.projectionMatrix.elements;
camera.position.set(3, 5, -2);
camera.rotation.set(-0.3, 1.1, 0.2);
camera.updateMatrixWorld();
const window = { w: 1280, h: 720 }, sight = { world: camera.matrixWorld.elements, lens, own: lens };
const pxOf = (p: Vector3, s = window): Flat => { const v = p.clone().project(camera); return [1, 0, 0, 1, ((v.x + 1) / 2) * s.w, ((1 - v.y) / 2) * s.h]; };

describe('marks out in the world', () => {
  it('undoes and joins what moves a drawing', () => {
    const m: Flat = [2, 0.5, -0.5, 1.5, 30, -7];
    over(m, undo(m)).forEach((v, i) => expect(v).toBeCloseTo(NONE[i]!));
  });

  it('a mark stands before the very thing, as large as on the flat screen', () => {
    const thing = new Vector3(-4, 3.5, -5), at = pxOf(thing), far = -thing.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const m = new Matrix4().fromArray(placeFar(at, { x: -10, y: -10, w: 20, h: 20 }, window, sight, far));
    expect(new Vector3(0.5, 0.5, 0).applyMatrix4(m).distanceTo(thing)).toBeLessThan(1e-3);
    const [l, r] = [0, 1].map((x) => new Vector3(x, 0.5, 0).applyMatrix4(m).project(camera).x);
    expect(((r! - l!) / 2) * window.w).toBeCloseTo(20);
  });

  it('what the page has stretched over a screen covers that screen, also through the uneven lens of an eye', () => {
    const eye = new PerspectiveCamera(95, 0.93), e = eye.projectionMatrix.elements, at = (p: Vector3) => p.clone().applyMatrix4(camera.matrixWorldInverse).applyMatrix4(eye.projectionMatrix);
    [e[8], e[9]] = [-0.24, 0.1];
    const corners = [new Vector3(-0.5, 0.3, -4), new Vector3(0.7, -0.4, -4)].map((p) => p.applyMatrix4(camera.matrixWorld)), [a, b] = corners.map((p) => { const v = at(p); return [((v.x + 1) / 2) * 1280, ((1 - v.y) / 2) * 720] as const; });
    const box = { x: 0, y: 0, w: b![0] - a![0], h: b![1] - a![1] }, m = new Matrix4().fromArray(placeFar([1, 0, 0, 1, ...a!], box, window, { ...sight, lens: e }, 4, true));
    expect(new Vector3(0, 0, 0).applyMatrix4(m).distanceTo(corners[0]!)).toBeLessThan(1e-3);
    expect(new Vector3(1, 1, 0).applyMatrix4(m).distanceTo(corners[1]!)).toBeLessThan(1e-3);
  });

  it('through the wide lens of an eye it keeps the size that it has through the page\'s own', () => {
    const eye = new PerspectiveCamera(95, 0.93), wide = { ...sight, lens: eye.projectionMatrix.elements }, box = { x: -10, y: -10, w: 20, h: 20 };
    const size = (s: typeof sight, axis: 0 | 4) => { const m = placeFar([1, 0, 0, 1, 640, 360], box, window, s, 10); return Math.hypot(m[axis]!, m[axis + 1]!, m[axis + 2]!); };
    for (const axis of [0, 4] as const) expect(size(wide, axis)).toBeCloseTo(size(sight, axis));
  });

  it('a name stands upright and faces the player, on its thing and as large as before, also when the page looks down on it', () => {
    const above = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    above.position.set(0, 14, 10);
    above.rotation.set(-0.95, 0, 0);
    above.updateMatrixWorld();
    const p = above.projectionMatrix.elements, s = { world: above.matrixWorld.elements, lens: p, own: p }, thing = new Vector3(-6, 1.6, 0), v = thing.clone().project(above);
    const at: Flat = [1, 0, 0, 1, ((v.x + 1) / 2) * window.w, ((1 - v.y) / 2) * window.h], far = -thing.clone().applyMatrix4(above.matrixWorldInverse).z, box = { x: -30, y: -10, w: 60, h: 20 };
    const m = new Matrix4().fromArray(placeName(at, box, window, s, far, [0, 1, 0])), was = new Matrix4().fromArray(placeFar(at, box, window, s, far)), axis = (of: Matrix4, i: number) => new Vector3().setFromMatrixColumn(of, i);
    expect(new Vector3(0.5, 0.5, 0).applyMatrix4(m).distanceTo(thing)).toBeLessThan(1e-3);
    for (const i of [0, 1]) expect(axis(m, i).length()).toBeCloseTo(axis(was, i).length());
    expect(axis(m, 0).y, 'level').toBeCloseTo(0);
    expect(axis(m, 1).y, 'down').toBeLessThan(0);
    const to = above.position.clone().sub(thing).normalize();
    for (const i of [0, 1]) expect(axis(m, i).dot(to)).toBeCloseTo(0);
    expect(axis(m, 0).cross(axis(m, 1).negate()).dot(to), 'its front').toBeGreaterThan(0);
  });

  it('hears the camera of the game after that of the title', () => {
    const title = new PerspectiveCamera(50, 16 / 9), places = new MarkPlaces(), thing = new Vector3(-4, 3.5, -5);
    places.listenOn(title, title.position);
    thing.clone().project(title);
    places.listenOn(title, title.position);
    expect(places.last.length).toBe(1);
    places.listenOn(camera, camera.position); // the game has begun
    thing.clone().project(title);
    const { x, y, z } = thing.clone().project(camera);
    places.listenOn(camera, camera.position);
    expect(places.last).toEqual([[x, y, z]]);
    places.dispose();
  });

  it('tells by the page\'s own calculations how far a thing is, and which px the page goes by; a name is over its owner', () => {
    const thing = new Vector3(-4, 3.5, -5), far = -thing.clone().applyMatrix4(camera.matrixWorldInverse).z, eye = { w: 2150, h: 2304 };
    for (const size of [window, eye]) {
      const places = new MarkPlaces(), run = () => { const at = pxOf(thing, size); return places.poll([at, [1, 0, 0, 1, at[4], at[5] - 40], [1, 0, 0, 1, at[4] + 50, at[5]]], window, eye, lens, camera, camera.position); };
      for (let i = 0; i < 10; i++) run();
      const [at, name, other] = run();
      expect(places.ofEye).toBe(size === eye);
      expect(at).toBeCloseTo(far, 2);
      expect(name).toBeCloseTo(far, 2);
      expect(other).toBe(0);
      places.dispose();
    }
    expect(Object.prototype.hasOwnProperty.call(Vector3.prototype, 'project') && Vector3.prototype.project.name).toBe('project');
  });
});
