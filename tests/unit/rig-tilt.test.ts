import { Euler, PerspectiveCamera, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { Rig } from '../../src/core/rig';

const SETTINGS = { levelHorizon: true, up: 0, chase: false, chaseUp: 0, chaseBack: 0, forward: 0, drawDistance: 0 } as never;

it('tilts: up and down with the page\'s camera, never to a side, and not in one jump', () => {
  let now = 1000;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const cam = new PerspectiveCamera(), rig = new Rig(cam as never);
  cam.quaternion.setFromEuler(new Euler(1, 0.4, 0.6, 'YXZ')); cam.updateMatrixWorld(true);
  const look = () => { rig.follow(cam as never, SETTINGS); const e = rig.world.elements; return { up: Math.asin(-e[9]!), leans: e[1]! }; };
  expect(look().up).toBeCloseTo(0);
  rig.ship = 'tilts';
  let was = 0, most = 0;
  for (let i = 0; i < 130; i++) { now += 14; const { up, leans } = look(); most = Math.max(most, up - was); was = up; expect(leans).toBeCloseTo(0, 5); }
  expect(was).toBeCloseTo(1, 4);
  expect(most).toBeLessThan(0.03);
  const ahead = new Vector3().setFromMatrixColumn(rig.world, 2).negate();
  expect(ahead.angleTo(new Vector3(0, 0, -1).applyQuaternion(cam.quaternion))).toBeLessThan(1e-3);
  rig.ship = 'along';
  for (let i = 0; i < 130; i++) { now += 14; look(); }
  expect(new Vector3().setFromMatrixColumn(rig.world, 1).angleTo(new Vector3(0, 1, 0).applyQuaternion(cam.quaternion))).toBeLessThan(1e-3);
  clock.mockRestore();
});
