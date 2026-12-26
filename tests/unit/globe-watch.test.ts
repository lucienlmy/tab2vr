import { expect, it } from 'vitest';
import { GlobeWatch } from '../../src/core/aloft';

type V = [number, number, number];
const turn = ([x, y, z]: V, a: number): V => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
const TILT = -0.55;

/** Seconds until it tells, or null. `at`: the pose of the camera at a time in seconds. */
const tells = (at: (s: number) => { pos: V; dir: V; up: V }, { seconds = 4, rate = 72 } = {}): number | null => {
  const w = new GlobeWatch();
  for (let i = 0; i <= seconds * 72; i++) {
    const { pos, dir, up } = at(Math.floor((i * rate) / 72) / rate);
    if (w.poll(pos, dir, up, (i * 1000) / 72)) return i / 72;
  }
  return null;
};
/** Round a planet of 6 units, from `from` radians past its top, seen from behind and above. */
const planet = (from: number, speed = 0.06) => (s: number) => {
  const a = -(from + s * speed), dir = turn([0, 0, -1], TILT + a), up = turn([0, 1, 0], TILT + a);
  return { pos: turn([0, 6, 2], a), dir, up };
};

it('round a small planet, down its side, the horizon goes along at once', () => {
  expect(tells(planet(0.4))).toBeLessThan(1);
  expect(tells(planet(1.5))).toBeLessThan(1);
});
it('also up its other side, and where the page draws seldom', () => {
  expect(tells(planet(-2.5))).toBeLessThan(1);
  expect(tells(planet(0.4), { rate: 10 })).toBeLessThan(1.2);
});
it('also straight along its side, where the camera lies on its side', () => {
  const lies = ({ pos, dir, up }: { pos: V; dir: V; up: V }) => { const r = ([x, y, z]: V): V => [y, -x, z]; return { pos: r(pos), dir: r(dir), up: r(up) }; };
  expect(tells((s) => lies(planet(0)(s)))).toBeLessThan(1);
});
it('not on top of the planet, where up is still up', () => expect(tells(planet(-0.3), { seconds: 2 })).toBeNull());
it('not for a dive, a fall, a turn or a camera that comes down to its place', () => {
  const dive = turn([0, 0, -1], -1), up = turn([0, 1, 0], -1);
  expect(tells((s) => ({ pos: dive.map((v) => v * 30 * s) as V, dir: dive, up }))).toBeNull();
  expect(tells((s) => ({ pos: [0, -30 * s, 0], dir: dive, up }))).toBeNull();
  const about = ([x, y, z]: V, a: number): V => [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)];
  expect(tells((s) => ({ pos: about([20, 9, 0], s), dir: about(dive, s), up: about(up, s) }))).toBeNull();
  const comes = (s: number) => { const pos: V = [0, 20 - 4 * s, 20 - 4.5 * s], a = Math.atan2(-pos[1], pos[2]); return { pos, dir: turn([0, 0, -1], a), up: turn([0, 1, 0], a) }; };
  expect(tells(comes)).toBeNull();
});
it('not for who looks down over a planet and stands', () => expect(tells(() => planet(1)(0))).toBeNull());
