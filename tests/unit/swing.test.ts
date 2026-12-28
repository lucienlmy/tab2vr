import { Matrix4, Quaternion, Vector3, Euler } from 'three';
import { expect, it } from 'vitest';
import { SwingWatch } from '../../src/core/swing';

type V = [number, number, number];
const FRAME = 14;
/** A camera behind something at `ship`, looking `pitch` up; `inside`: where that is in the camera's picture. */
const behind = (pitch: number, yaw = 0, ship: V = [0, 0, 0], inside: V = [0, -1.5, -8]) => {
  const q = new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, 'YXZ')), m = new Matrix4().makeRotationFromQuaternion(q);
  const pos = new Vector3(...ship).sub(new Vector3(...inside).applyQuaternion(q)), col = (i: number, s = 1) => new Vector3().setFromMatrixColumn(m, i).multiplyScalar(s).toArray() as V;
  return { pos: pos.toArray() as V, dir: col(2, -1), up: col(1) };
};
/** From one pitch to another in `n` frames. */
const swing = (w: SwingWatch, from: number, to: number, clock: { at: number }, place = (a: number, _i: number) => behind(a), n = 80) => {
  for (let i = 0; i <= n; i++) w.poll(place(from + ((to - from) * i) / n, i), (clock.at += FRAME), 1);
  return w.on;
};

it('a ship that stays in its place climbs: he looks up with the camera, also while it goes on straight, dives and turns', () => {
  const w = new SwingWatch(), t = { at: 0 };
  expect(swing(w, 0, 0.4, t)).toBe(false);
  expect(swing(w, 0.4, 1.4, t)).toBe(true);
  expect(swing(w, 1.4, 1.4, t, undefined, 600)).toBe(true);
  expect(swing(w, 1.4, -1.3, t)).toBe(true);
  expect(swing(w, -1.3, 0.2, t, (a, i) => behind(a, i * 0.03))).toBe(true);
});

it('the page shows something else for a while: level again; a zoom or a short cut is not that', () => {
  const w = new SwingWatch(), t = { at: 0 };
  swing(w, 0, 1.2, t);
  expect(swing(w, 1.2, 1.2, t, (a) => behind(a, 0, [0, 0, 0], [0, -2, -16]), 300)).toBe(true);
  expect(swing(w, 0, 0, t, () => behind(0, 0, [500, 0, 0]), 60)).toBe(true);
  expect(swing(w, 1.2, 1.2, t)).toBe(true);
  expect(swing(w, 0, 0, t, () => behind(0, 0, [500, 0, 0]), 200)).toBe(false);
});

it('looked down at from above, a head that turns, and what flies on through its world: not that', () => {
  const t = { at: 0 };
  expect(swing(new SwingWatch(), 0.3, -1.4, t)).toBe(false);
  expect(swing(new SwingWatch(), -1, 1.4, t, (a) => behind(a, 0, [0, 0, 0], [0, 0, -0.1]))).toBe(false);
  expect(swing(new SwingWatch(), 0, 1.4, t, (a, i) => behind(a, 0, [0, i * 0.4, -i * 0.4]))).toBe(false);
});

it('a plane that stalls stands still for a moment, and falls: not that', () => {
  const w = new SwingWatch(), t = { at: 0 };
  expect(swing(w, 0, 1.3, t, (a, i) => behind(a, 0, [0, 6 * Math.sin(i / 25), -6 * Math.cos(i / 25)]))).toBe(false);
});

it('a quick climb at 20 frames a second, with a camera that comes after the ship and settles for long', () => {
  const w = new SwingWatch();
  let pitch = 0, aim = 0, at = 0, when = 0;
  for (let i = 0; i < 100; i++) {
    aim = Math.min(1.4, aim + 0.05);
    pitch += (aim - pitch) * 0.25;
    // It lags behind: the ship slides down in its picture as long as it climbs.
    if (w.poll(behind(pitch, 0, [0, 0, 0], [0, -1.5 - (aim - pitch), -8]), (at += 50), 1)) when ||= at;
  }
  expect(w.on).toBe(true);
  expect(when).toBeLessThan(1800);
});

it('from a map down to the ship, which climbs already: the way there does not count, and what is left of the climb is enough', () => {
  const w = new SwingWatch();
  let pitch = -1.5, far = 40000, at = 0, when = 0;
  for (let i = 0; i < 120; i++) {
    pitch += (1.4 - pitch) * 0.09;
    far = Math.max(8, far * 0.7);
    if (w.poll(behind(pitch, 0, [0, 0, 0], [0, -far * 0.18, -far]), (at += 40), 1)) when ||= at;
  }
  expect(w.on).toBe(true);
  expect(when).toBeLessThan(2600);
});

it('the camera swings up behind a menu and rests there: the ship is known as soon as the menu is gone, and not lost behind the next one', () => {
  const w = new SwingWatch(), t = { at: 0 }, menu = (from: number, to: number, n: number) => { for (let i = 0; i <= n; i++) w.poll(behind(from + ((to - from) * i) / n), (t.at += FRAME), 1, true); return w.on; };
  expect(menu(0, 1.3, 60)).toBe(false);
  expect(menu(1.3, 1.41, 60), 'nothing changes behind a menu').toBe(false);
  expect(swing(w, 1.41, 1.41, t, undefined, 5)).toBe(true);
  for (let i = 0; i < 300; i++) w.poll(behind(-1, 2, [900, 0, 0]), (t.at += FRAME), 1, true);
  expect(w.on, 'the menu has its own picture').toBe(true);
  expect(swing(w, 1.41, 1.41, t, undefined, 5)).toBe(true);
});
