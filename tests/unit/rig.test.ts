import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { Rig } from '../../src/core/rig';

const SETTINGS = { levelHorizon: true, up: 0, chase: false, chaseUp: 0, chaseBack: 0, forward: 0, drawDistance: 0 };

it('goes back to where the page drew its world last, until the player looks for a new place', () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100), rig = new Rig(camera as never);
  const at = (x: number) => { camera.position.x = x; rig.follow(camera as never, SETTINGS as never); return rig.world.elements[12]; };
  expect(rig.stay()).toBe(false);
  expect(at(1)).toBe(1);
  rig.keep();
  expect(at(2)).toBe(2);
  expect(rig.stay()).toBe(true);
  expect(rig.world.elements[12]).toBe(1);
  rig.recenter();
  expect(rig.stay()).toBe(false);
});

it('just past the top of a loop the front is where it was, and does not turn round', () => {
  const cam = new PerspectiveCamera(), rig = new Rig(cam as never), ahead = () => { const e = rig.world.elements; return [-e[8]!, -e[10]!] as const; };
  for (let a = 1.2; a < Math.PI / 2 + 0.18; a += 0.02) {
    cam.rotation.set(a, 0, 0); cam.updateMatrixWorld(true);
    rig.follow(cam as never, SETTINGS as never);
    expect(ahead()[1], `at ${a}`).toBeCloseTo(-1, 3);
  }
});

it('through the very top of a loop the front stays, also a little to one side of it', () => {
  for (const bank of [0, 0.001, 0.02, 0.05, 0.15]) {
    const cam = new PerspectiveCamera(), rig = new Rig(cam as never), front = new Vector3(), was = new Vector3();
    let most = 0;
    const steps = [...Array.from({ length: 46 }, (_, i) => 1.2 + i * 0.01), Math.PI / 2 - 1e-5, Math.PI / 2, Math.PI / 2 + 1e-5].sort((a, b) => a - b);
    steps.forEach((a, i) => {
      cam.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), bank).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), a)); cam.updateMatrixWorld(true);
      rig.follow(cam as never, SETTINGS as never);
      front.setFromMatrixColumn(rig.world, 2);
      if (i) most = Math.max(most, front.angleTo(was));
      was.copy(front);
    });
    expect(most * 180 / Math.PI, `degrees in a frame, ${bank} to the side`).toBeLessThan(6);
  }
});

it('when the horizon begins to go along in a loop, the view turns over smoothly and then is that of the page', () => {
  const now = vi.spyOn(performance, 'now');
  try {
    const cam = new PerspectiveCamera(), rig = new Rig(cam as never), front = new Vector3(), up = new Vector3(), was = [new Vector3(), new Vector3()] as const;
    const turn = 1.2, step = 1 / 72; // radians and seconds
    let most = 0, a = 1.2, level = true;
    for (let k = 0; k < 260; k++, a += turn * step) {
      now.mockReturnValue(k * step * 1000 + (k > 60 ? 700 : 0)); // on the way over the game stands still for 0.7 s
      if (a > Math.PI / 2 + 0.2) level = false;
      cam.rotation.set(a, 0, 0); cam.updateMatrixWorld(true);
      rig.follow(cam as never, { ...SETTINGS, levelHorizon: level } as never);
      front.setFromMatrixColumn(rig.world, 2); up.setFromMatrixColumn(rig.world, 1);
      if (k) most = Math.max(most, front.angleTo(was[0]), up.angleTo(was[1]));
      was[0].copy(front); was[1].copy(up);
    }
    expect(most * 180 / Math.PI, 'degrees in a frame').toBeLessThan(10);
    expect(level).toBe(false);
    expect(front.angleTo(new Vector3().setFromMatrixColumn(cam.matrixWorld, 2)), 'as the page has it').toBeLessThan(1e-3);
  } finally { now.mockRestore(); }
});

it('a page camera that looks nowhere leaves the player looking ahead, and the game that follows is seen', () => {
  const cam = new PerspectiveCamera(), rig = new Rig(cam as never), follow = () => { rig.follow(cam as never, SETTINGS as never); return rig.world.elements; };
  cam.position.set(1, 2, 3);
  cam.rotation.set(NaN, 0, NaN);
  expect(follow().every(Number.isFinite)).toBe(true);
  expect(follow()[12]).toBe(1);
  rig.eye.matrix.copy(rig.world); // three.js puts the headset's pose here, worked out from where the rig stands
  rig.recenter();
  cam.rotation.set(0, 1, 0);
  expect(follow().every(Number.isFinite)).toBe(true);
});

it('who looks along with the page\'s camera is not turned to its menu as well', () => {
  const cam = new PerspectiveCamera(), rig = new Rig(cam as never), front = () => { rig.follow(cam as never, SETTINGS as never); return new Vector3().setFromMatrixColumn(rig.world, 2); };
  cam.rotation.set(0.4, 0, 0); cam.updateMatrixWorld(true);
  rig.aside = 0.3;
  expect(front().x).toBeCloseTo(Math.sin(0.3), 3);
  rig.below = () => ({ by: [0, 0, 0], share: 1, near: 1 });
  expect(front().angleTo(new Vector3().setFromMatrixColumn(cam.matrixWorld, 2))).toBeCloseTo(0, 3);
});
