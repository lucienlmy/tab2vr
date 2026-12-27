import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Rig } from '../../src/core/rig';
import { WorldSize, type Sight } from '../../src/core/world-size';

type V3 = [number, number, number];
const FRAME = 14;

function world(over: Partial<Sight> = {}, z = false) {
  const scene = new Scene(), ground = new Mesh(new PlaneGeometry(1e5, 1e5), new MeshBasicMaterial());
  if (!z) ground.rotateX(-Math.PI / 2);
  scene.add(ground); scene.updateMatrixWorld(true);
  const size = new WorldSize(() => scene as never, Vector3 as never, () => 0);
  let now = 1000, x = 0;
  const sight: Sight = { now, plays: true, walker: true, still: false, pos: [0, 0, 0], down: z ? [0, 0, -1] : [0, -1, 0], near: 0.1, layers: 1, middle: null, far: 0, ...over };
  /** Goes for `ms` at `pace`, units a second, his eyes `high` above the ground. */
  const go = (high: number | ((t: number) => number), pace: number, ms = 4000, more: Partial<Sight> = {}): number => {
    Object.assign(sight, more);
    for (const start = now, end = now + ms; now < end;) {
      now += FRAME; x += pace * FRAME / 1000;
      const h = typeof high === 'number' ? high : high(now - start), pos: V3 = z ? [x, 0, h] : [x, h, 0];
      before?.(pos);
      size.poll({ ...sight, now, pos });
    }
    return size.meter;
  };
  let before: ((pos: V3) => void) | null = null;
  return { size, scene, go, each: (f: (pos: V3) => void) => { before = f; } };
}

describe('how many units a meter is', () => {
  it('stays one where the eyes are as high as a man\'s, a child\'s or a giant\'s', () => {
    for (const high of [0.3, 0.9, 1.7, 3, 6, 12, 60, 170, 1700]) expect(world().go(high, high * 2), String(high)).toBe(1);
  });

  it('is found by the eyes of a squirrel, also where z is up', () => {
    for (const z of [false, true]) expect(world({ near: 0.01 }, z).go(0.1, 0.8)).toBeCloseTo(0.1 / 1.6, 4);
  });

  it('is found on moss, and along an edge', () => {
    const w = world({ near: 0.006 }), ground = w.scene.children[0]!;
    let n = 0;
    w.each(() => { const t = n++ * FRAME; ground.position.y = Math.floor(t / 200) % 5 === 3 ? -6.6 : 0.06 * Math.abs(Math.sin(t / 130)); ground.updateMatrixWorld(true); });
    const m = w.go(0.11, 0.8, 6000);
    expect(m).toBeGreaterThan(0.03);
    expect(m).toBeLessThan(0.07);
  });

  it('is not asked of eyes that are very high: that may be a pilot over the sea', () => {
    expect(world({ near: 5 }).go(170, 300)).toBe(1);
  });

  it('is found when the squirrel has been up a tree at first', () => {
    const w = world({ near: 0.01 });
    w.go(0.1, 0, 500); w.go(6, 0.8, 5000);
    expect(w.go(0.1, 0.8)).toBeCloseTo(0.1 / 1.6, 4);
  });

  it('is not asked of somebody who stands, flies past, falls or drives', () => {
    expect(world({ near: 0.01 }).go(0.1, 0), 'stands').toBe(1);
    expect(world({ near: 0.01 }).go(0.2, 0.02), 'the ground is not what he walks on').toBe(1);
    expect(world({ near: 0.01 }).go(0.1, 9), 'too quick').toBe(1);
    expect(world({ near: 0.01 }).go((t) => 4 - t / 1000, 0.5), 'falls').toBe(1);
    expect(world({ near: 0.01, walker: false }).go(0.1, 0.8), 'drives').toBe(1);
    expect(world({ near: 0.01, plays: false }).go(0.1, 0.8), 'a menu').toBe(1);
  });

  it('is found before the squirrel walks, in the menu, too, and does not change much when it does', () => {
    for (const plays of [true, false]) {
      const w = world({ near: 0.006, plays }), m = w.go(0.07, 0, 1000);
      expect(m).toBeCloseTo(0.04, 4);
      expect(w.go(0.07, 0.4, 4000, { plays: true })).toBe(m);
    }
  });

  it('does not change when he walks where the ground seems further below', () => {
    const w = world({ near: 0.006 });
    expect(w.go(0.11, 0, 1000)).toBeCloseTo(0.04, 4);
    expect(w.go(0.16, 0.8, 5000)).toBeCloseTo(0.04, 4);
  });

  it('is there at once for who has only just come, and glides later', () => {
    const steps = (w: ReturnType<typeof world>): number => { let most = 1, last = w.size.meter; for (let i = 0; i < 200; i++) { const m = w.go(0.07, 0, FRAME); most = Math.max(most, last / m); last = m; } expect(last).toBeCloseTo(0.04, 4); return most; };
    expect(steps(world({ near: 0.006 }))).toBeCloseTo(25, 1);
    const late = world({ near: 0.1 });
    late.go(0.07, 0, 3000, { near: 0.1 }); late.go(0.07, 0, FRAME, { near: 0.006 });
    expect(steps(late)).toBeLessThan(1.2);
  });

  it('is found in a nest, with leaves right under the chin', () => {
    const w = world({ near: 0.006 }), leaf = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial());
    leaf.position.y = 0.055; w.scene.add(leaf); w.scene.updateMatrixWorld(true);
    expect(w.go(0.07, 0, 1000)).toBeCloseTo(0.04, 4);
  });

  it('is not guessed from the body of a man', () => {
    const w = world({ near: 0.006 }), man = new Group(), camera = new PerspectiveCamera(), chest = new Mesh(new BoxGeometry(0.4, 0.4, 0.4), new MeshBasicMaterial());
    chest.position.y = -0.28; man.add(camera, chest); w.scene.add(man);
    w.each((pos) => { man.position.set(...pos); man.updateMatrixWorld(true); });
    expect(w.go(1.7, 0, 3000, { camera })).toBe(1);
    // Its page moves it along by itself: that shows when he walks.
    const v = world({ near: 0.006 }), apart = chest.clone();
    v.scene.add(apart);
    v.each(([x, y, z]) => { apart.position.set(x, y - 0.28, z); apart.updateMatrixWorld(true); });
    v.go(1.7, 0, 1000);
    expect(v.go(1.7, 2, 4000)).toBe(1);
  });

  it('is not guessed where the camera and its height do not agree', () => {
    for (const [near, high] of [[0.001, 0.2], [0.006, 1.7], [0.009, 0.02], [0.01, 0.15]] as const) expect(world({ near }).go(high, 0), `${near} ${high}`).toBe(1);
  });

  it('that was guessed is let go when he gets up', () => {
    const w = world({ near: 0.008 });
    expect(w.go(0.1, 0, 1500)).toBeLessThan(0.1);
    expect(w.go(6, 0, 5000), 'on a thin branch').toBeLessThan(0.1);
    expect(w.go(1.7, 1, 5000)).toBe(1);
    expect(w.go(0.1, 0, 3000), 'and is not guessed again').toBe(1);
  });

  it('is not taken from a camera that would cut off what is near for somebody so small', () => {
    expect(world({ near: 0.1 }).go(0.1, 0.8)).toBe(1);
  });

  it('does not take what goes along with the player for the ground', () => {
    const w = world({ near: 0.01 }), body = new Mesh(new BoxGeometry(0.4, 0.4, 0.4), new MeshBasicMaterial());
    w.scene.add(body);
    w.each(([x, y, z]) => { body.position.set(x, y - 0.3, z); body.updateMatrixWorld(true); });
    expect(w.go(1.7, 3)).toBe(1);
  });

  it('lets a man who was seen standing crawl', () => {
    const w = world({ near: 0.01 });
    w.go(1.7, 3);
    expect(w.go(0.2, 0.5, 6000)).toBe(1);
  });

  it('is a meter again when the squirrel has become a man', () => {
    const w = world({ near: 0.01 });
    expect(w.go(0.1, 0.8)).toBeLessThan(0.1);
    expect(w.go(6, 0.8, 8000), 'on a thin branch, high above the ground').toBeLessThan(0.1);
    expect(w.go(1.7, 3, 8000, { near: 0.04 })).toBe(1);
    expect(w.go(0.1, 0.8, 5000, { near: 0.01 }), 'and back').toBeLessThan(0.1);
  });

  it('is known again when the squirrel is back, even up on a trunk', () => {
    const w = world({ near: 0.006 }), m = w.go(0.07, 0.4);
    expect(m).toBeCloseTo(0.04, 4);
    expect(w.go(1.7, 1.5, 70000, { near: 0.04 }), 'a man').toBe(1);
    expect(w.go(5.3, 0, 2000, { near: 0.006 }), 'on a trunk').toBe(m);
    expect(w.go(1.7, 1.5, 4000, { near: 0.04 }), 'a man again').toBe(1);
    expect(w.go(5.3, 0, 2000, { near: 0.006 })).toBe(m);
  });

  it('that turned out wrong does not come back', () => {
    const w = world({ near: 0.006 });
    w.go(0.07, 0, 1000);
    expect(w.go(1.7, 1.5, 6000), 'he gets up').toBe(1);
    w.go(1.7, 1.5, 2000, { near: 0.04 });
    expect(w.go(1.7, 1.5, 4000, { near: 0.006 })).toBe(1);
  });

  it('glides there', () => {
    const w = world({ near: 0.01 });
    let last = 1, most = 1;
    for (let i = 0; i < 400; i++) { const m = w.go(0.1, 0.8, FRAME); most = Math.max(most, last / m); last = m; }
    expect(last).toBeLessThan(0.07);
    expect(most).toBeLessThan(1.2);
  });
});

describe('a table', () => {
  const rack: Partial<Sight> = { walker: true, still: true, middle: [0, 0, 0], far: 267, near: 1 };
  it('made in centimeters is as large as one', () => {
    const w = world(rack);
    expect(w.go(215, 0)).toBe(100);
    expect(w.size.table).toBe(true);
    expect(w.go(60, 0, 3000, { middle: null, far: 0 }), 'also seen from close by').toBe(100);
  });

  it('stays as large when the page looks along the cue, and from above again', () => {
    const w = world(rack);
    w.go(215, 0);
    w.each((pos) => { pos[0] = -110; pos[2] = 0; });
    // The look down along the cue: how far away the cloth was from the old place still counts at first.
    expect(w.go(40, 0, 6000, { middle: [150, -20, 0] }), 'along the cue').toBe(100);
    w.each((pos) => { pos[0] = 0; });
    expect(w.go(345, 0, 6000, { middle: [0, 0, 0], far: 345 }), 'from above').toBe(100);
    expect(w.go(330, 0, 700, { middle: [0, 0, 160], far: 345 }), 'on its way').toBe(100);
    expect(w.go(215, 0, 6000, { middle: [0, 0, 0], far: 267 }), 'as at first').toBe(100);
    expect(w.size.table).toBe(true);
  });

  it('is as large from the first picture of the next time in VR, also from close up', () => {
    const w = world(rack);
    w.go(215, 0);
    w.size.again();
    expect(w.go(17, 0, FRAME, { middle: null, far: 0 }), 'at once').toBe(100);
    expect(w.go(17, 0, 6000, { middle: null, far: 0 }), 'later').toBe(100);
    w.size.again();
    expect(w.go(1.7, 2, 3000, { middle: null, far: 0 }), 'who walks on it by now').toBe(1);
  });

  it('that both eyes see in depth stays as it is', () => {
    for (const far of [2, 17, 58, 99]) expect(world({ ...rack, far }).go(20, 0), String(far)).toBe(1);
  });

  it('is none where somebody goes about', () => {
    expect(world({ ...rack, still: false }).go(215, 0), 'walks, drives or flies').toBe(1);
    const w = world(rack);
    for (let i = 0; i < 300; i++) w.go(215, 0, FRAME, { middle: [i * 3, 0, 0] });
    expect(w.size.meter, 'a map').toBe(1);
    const late = world(rack);
    late.go(215, 0);
    expect(late.go(215, 0, 3000, { middle: [900, 0, 0] }), 'a map after all').toBe(1);
    const flown = world(rack);
    flown.go(215, 0);
    let x = 0;
    flown.each((pos) => { pos[0] = x += 3; });
    for (let i = 0; i < 300; i++) flown.go(215, 0, FRAME, { middle: [x, 0, 157] });
    expect(flown.size.meter, 'who flies over it').toBe(1);
    const landed = world(rack);
    landed.go(215, 0);
    expect(landed.go(1.7, 2, 3000, { middle: null, far: 0 }), 'who walks on it').toBe(1);
  });
});

describe('the rig in a world of another size', () => {
  const settings = { levelHorizon: true, up: 0, chase: false, chaseUp: 0, chaseBack: 0, forward: 0, drawDistance: 0 };
  const nearOf = (near: number, own: number, wish = 1) => { const cam = new PerspectiveCamera(70, 1, near, 1000), rig = new Rig(cam as never); rig.own = own; rig.meter = own / wish; rig.follow(cam as never, settings as never); return rig.eye.near; };
  it('cuts off nothing further than the page does, and what is right before the eyes is seen', () => {
    expect(nearOf(0.1, 1)).toBe(0.1);
    expect(nearOf(0.1, 1, 2)).toBeCloseTo(0.05);
    expect(nearOf(1, 100)).toBe(1);
    expect(nearOf(20, 100)).toBeCloseTo(10);
    expect(nearOf(0.01, 1 / 16)).toBeCloseTo(0.00625);
  });
});
