import { Group, Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FollowedThings, type Place } from '../../src/core/followed-things';

const size = { w: 1280, h: 720 };

/** A page with names it moves by its own arithmetic, and the clock. */
class Name { isConnected = true; parentElement: object | null = null; style = { transform: '', left: '', top: '', marginLeft: '', marginTop: '' }; }
const page = (names: Name[]) => {
  const win = { now: 0, HTMLElement: Name, performance: { now: () => win.now }, document: { querySelectorAll: () => names.filter((n) => n.style.transform) }, DOMMatrixReadOnly: class { a = 1; b = 0; c = 0; d = 1; e: number; f: number; constructor(t: string) { [this.e, this.f] = /\((.+?)px,(.+?)px/.exec(t)!.slice(1).map(Number) as [number, number]; } } };
  return win;
};
const crowd = (scene: Scene) => { for (let i = 0; i < 400; i++) { const o = new Object3D(); o.position.set((i * 7.3) % 40 - 20, 0, -((i * 3.1) % 50) - 3); scene.add(o); } };

const play = (steps: number, over: number, put: (p: Vector3, i: number, camera: PerspectiveCamera) => Vector3 = (p) => p) => {
  const scene = new Scene(), chair = new Group(), camera = new PerspectiveCamera(60, 16 / 9, 0.1, 500), name = new Name(), names = [name], win = page(names), it = new FollowedThings(win as never);
  crowd(scene); scene.add(chair);
  let last: Place[] = [], far = 0;
  for (let i = 0; i < steps; i++) {
    chair.position.set(Math.sin(i / 6) * 6, 0, -12 + Math.cos(i / 5) * 4);
    camera.position.set(i * 0.05, 3, 4); camera.rotation.set(-0.15, Math.sin(i / 9) * 0.2, 0);
    scene.updateMatrixWorld(); camera.updateMatrixWorld();
    const top = put(chair.position.clone().add(new Vector3(0, over, 0)), i, camera), p = top.clone().project(camera);
    far = p.z;
    name.style.transform = `translate3d(${(((p.x + 1) / 2) * size.w).toFixed(1)}px,${(((1 - p.y) / 2) * size.h).toFixed(1)}px,0)`;
    win.now += 100;
    last = it.places(scene, camera, { world: camera.matrixWorld.elements, lens: camera.projectionMatrix.elements, own: camera.projectionMatrix.elements }, size);
  }
  const note = new Name(); // comes up among the names, beside its thing
  names.push(note);
  note.style.transform = 'translate3d(200.0px,150.0px,0)';
  win.now += 1000;
  const lens = camera.projectionMatrix.elements, next = it.places(scene, camera, { world: camera.matrixWorld.elements, lens, own: lens }, size);
  return { last, far, next };
};

describe('names whose places the page works out itself', () => {
  it('a name that stays over one and the same thing belongs to it, and is as far away', () => {
    for (const over of [0, 2.35]) {
      const { last, far } = play(60, over);
      expect(last.length).toBe(1);
      expect(last[0]![2]).toBeCloseTo(far, 3);
    }
  });

  it('what comes up among known names is out there at once, as far away as the nearest of them', () => {
    const { next, far } = play(60, 2.35);
    expect(next.length).toBe(2);
    expect(next[1]![0]).toBeCloseTo((200 / 1280) * 2 - 1);
    expect(next[1]![2]).toBeCloseTo(far, 3);
  });

  it('what moves over the screen by itself belongs to nothing', () => {
    expect(play(80, 2, (_, i, camera) => new Vector3(Math.sin(i / 7) * 0.6, Math.cos(i / 11) * 0.5, 0.9).unproject(camera)).last).toEqual([]);
  });

  it('what has hardly moved yet is not taken for one', () => {
    expect(play(3, 2).last).toEqual([]);
  });
});
