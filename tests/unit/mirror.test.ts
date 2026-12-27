import { Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Plane, PlaneGeometry, Quaternion, Scene, ShaderMaterial, Vector3, Vector4, type Texture, WebGLRenderTarget } from 'three';
import { describe, expect, it } from 'vitest';
import { LastPicture } from '../../src/core/last-picture';
import { evenLens } from '../../src/core/eye-frames';
import { isMirrored, Mirrors } from '../../src/core/mirror';

const WATER = -8.2;
/** A player's eye with an uneven lens, looking down, to the side, and with the head a little on one side. */
function eye(x: number, y = 1.7, pitch = -0.2, roll = 0.1, middle = -0.2): PerspectiveCamera {
  const c = new PerspectiveCamera(90, 1, 0.1, 500), turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll));
  c.position.set(4 + x, y, 9 - x);
  c.quaternion.copy(turn);
  c.updateMatrixWorld();
  c.projectionMatrix.elements[8] = middle;
  c.projectionMatrix.elements[9] = 0.1;
  c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  return c;
}

/** As a page puts its camera under the water, upside down. */
function below(c: PerspectiveCamera, player: PerspectiveCamera): void {
  const v = player.getWorldDirection(new Vector3());
  c.position.copy(player.position);
  c.position.y = 2 * WATER - player.position.y;
  v.y *= -1;
  c.up.set(0, 1, 0).applyQuaternion(player.quaternion);
  c.up.y *= -1;
  c.lookAt(v.add(c.position));
  c.updateMatrixWorld();
  c.projectionMatrix.copy(player.projectionMatrix);
  c.projectionMatrixInverse.copy(player.projectionMatrixInverse);
}

/** three.js's Reflector: nothing from under the water is in its picture. */
function cut(c: PerspectiveCamera): void {
  const plane = new Plane().setFromNormalAndCoplanarPoint(new Vector3(0, 1, 0), new Vector3(0, WATER, 0)).applyMatrix4(c.matrixWorldInverse), p = c.projectionMatrix, e = p.elements;
  const clip = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  const q = new Vector4((Math.sign(clip.x) + e[8]!) / e[0]!, (Math.sign(clip.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!);
  clip.multiplyScalar(2 / clip.dot(q));
  [e[2], e[6], e[10], e[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
}

const same = (a: Matrix4, b: Matrix4, why?: string) => a.elements.forEach((v, i) => expect(v, `${why ?? ''} ${i}`).toBeCloseTo(b.elements[i]!, 5));

describe('a mirror on the ground for the other eye', () => {
  for (const [name, clips] of [['plain', false], ['cut off at the water', true]] as const) it(`its camera stands where the page would put it: ${name}`, () => {
    const c = new PerspectiveCamera(), [left, right] = [eye(0), eye(0.05, 1.69, -0.2, 0.1, 0.2)], should = new PerspectiveCamera();
    below(c, left); if (clips) cut(c);
    below(should, right); if (clips) cut(should);
    const before = [c.matrixWorld.clone(), c.projectionMatrix.clone()] as const;
    let ran = 0;
    new Mirrors().of(c, left)!.during(right, () => {
      ran++;
      same(c.matrixWorld, should.matrixWorld, 'place');
      same(c.projectionMatrix, should.projectionMatrix, 'lens');
      same(c.matrixWorldInverse, should.matrixWorld.clone().invert());
      c.updateMatrixWorld(); // three.js does that before it draws
      same(c.matrixWorld, should.matrixWorld, 'still there');
    });
    expect(ran).toBe(1);
    same(c.matrixWorld, before[0], 'the page has its own back');
    same(c.projectionMatrix, before[1]);
    expect([c.matrixAutoUpdate, c.matrixWorldAutoUpdate]).toEqual([true, true]);
  });

  for (const [name, system, reversed] of [['WebGPU', 2001, false], ['a reversed depth buffer', 2001, true]] as const) it(`cut off at the water, with the depth of ${name}`, () => {
    const c = new PerspectiveCamera(), should = new PerspectiveCamera(), [left, right] = [eye(0), eye(0.05, 1.69, -0.2, 0.1, 0.2)], [n, f] = [0.1, 500];
    for (const [by, player] of [[c, left], [should, right]] as const) {
      const p = player.projectionMatrix.elements;
      [p[10], p[14]] = reversed ? [n / (f - n), (f * n) / (f - n)] : [-f / (f - n), (-f * n) / (f - n)];
      below(by, player);
      Object.assign(by, { coordinateSystem: system, _reversedDepth: reversed });
      const plane = new Plane().setFromNormalAndCoplanarPoint(new Vector3(0, 1, 0), new Vector3(0, WATER, 0)).applyMatrix4(by.matrixWorldInverse), e = by.projectionMatrix.elements;
      const clip = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      clip.multiplyScalar(1 / clip.dot(new Vector4((Math.sign(clip.x) + e[8]!) / e[0]!, (Math.sign(clip.y) + e[9]!) / e[5]!, -1, ((reversed ? 0 : 1) + e[10]!) / e[14]!)));
      [e[2], e[6], e[10], e[14]] = reversed ? [-clip.x, -clip.y, -1 - clip.z, -clip.w] : [clip.x, clip.y, clip.z, clip.w];
    }
    new Mirrors().of(c, left)!.during(right, () => { same(c.projectionMatrix, should.projectionMatrix, 'lens'); });
  });

  for (const clips of [false, true]) it(`with the even lens that holds both sides, the other eye gets its own even one${clips ? ', cut off at the water' : ''}`, () => {
    const c = new PerspectiveCamera(), [left, right] = [eye(0), eye(0.05, 1.69, -0.2, 0.1, 0.25)], should = new PerspectiveCamera();
    for (const [by, player] of [[c, left], [should, right]] as const) { below(by, player); evenLens(by.projectionMatrix, player.projectionMatrix); if (clips) cut(by); }
    new Mirrors().of(c, left)!.during(right, () => { same(c.matrixWorld, should.matrixWorld, 'place'); same(c.projectionMatrix, should.projectionMatrix, 'lens'); });
  });

  it('a mirrored picture of the player is told from a camera beside him', () => {
    const player = eye(0), c = new PerspectiveCamera();
    below(c, player);
    expect(isMirrored(player.matrixWorld, null, c.matrixWorld)).toBe(true);
    expect(isMirrored(player.matrixWorld, null, eye(1).matrixWorld)).toBe(false);
  });

  it('a page that takes the look of the eye, but the place of its own camera, gets it from the eye', () => {
    const middle = eye(0.03, 1.5), c = new PerspectiveCamera(), asked = eye(0), own = new Matrix4().copy(middle.matrixWorld);
    asked.position.copy(middle.position);
    asked.updateMatrixWorld();
    below(c, asked);
    const mirror = new Mirrors().of(c, eye(0), own)!;
    for (const [player, first] of [[eye(0), true], [eye(0.06, 1.71, -0.2, 0.1, 0.2), false]] as const) {
      const should = new PerspectiveCamera();
      below(should, player);
      mirror.during(player, () => same(c.matrixWorld, should.matrixWorld, 'place'), first);
    }
  });

  it('also while he looks straight ahead, and no map and no camera beside him is one', () => {
    const player = eye(0, 1.7, 0, 0), c = new PerspectiveCamera();
    below(c, player);
    expect(new Mirrors().of(c, player)).not.toBeNull();
    const lower = eye(0, -3, 0, 0), map = new PerspectiveCamera(), portal = eye(30, 1.7);
    map.position.set(4, 80, 9); map.lookAt(4, 0, 9); map.updateMatrixWorld();
    for (const [name, other] of Object.entries({ lower, map, portal })) expect(new Mirrors().of(other, player), name).toBeNull();
  });

  /** Some frames of a page with a river. What the river shows while each eye sees it. */
  function river(uniforms: (a: { shown: Texture; mirror: Matrix4 }) => Record<string, { value: unknown }>, every = 1, ofThree = false) {
    let target: unknown = null;
    const player = eye(0), c = new PerspectiveCamera(), picture = new WebGLRenderTarget(64, 64), mirror = new Matrix4(), under = { value: 0 };
    const its = uniforms({ shown: picture.texture, mirror }), water = new Mesh(new PlaneGeometry(), ofThree ? Object.assign(new MeshStandardMaterial(), { onBeforeCompile() {} }) : new ShaderMaterial({ uniforms: its })), stone = new Mesh(new PlaneGeometry(), new ShaderMaterial({ uniforms: { under } })), world = new Scene().add(water, stone);
    const drawn: Array<{ to: unknown; place: Matrix4; under: unknown }> = [], seen: Array<{ shown: unknown; mirror: Matrix4 | undefined }> = [], u = ofThree ? its : (water.material as ShaderMaterial).uniforms;
    const renderer = {
      properties: { get: (o: unknown) => (ofThree && o === water.material ? { uniforms: its } : {}) },
      clear() {}, getRenderTarget: () => target, setRenderTarget(t: unknown) { target = t; }, getClearAlpha: () => 1, getClearColor() {}, setClearColor() {}, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
      render(_: unknown, by: PerspectiveCamera) { if (by === c) drawn.push({ to: target, place: by.matrixWorld.clone(), under: under.value }); else seen.push({ shown: u.shown!.value, mirror: (u.mirror?.value as Matrix4 | undefined)?.clone() }); },
    };
    const last = new LastPicture(renderer as never, player, () => false), draw = (by: PerspectiveCamera, follows: boolean) => { last.note([world, by] as never, follows); renderer.render(world, by); };
    const [left, right] = [player.clone(), eye(0.05, 1.7, -0.2, 0.1, 0.2)], to = (e: PerspectiveCamera) => { player.position.copy(e.position); player.quaternion.copy(e.quaternion); player.projectionMatrix.copy(e.projectionMatrix); player.projectionMatrixInverse.copy(e.projectionMatrixInverse); player.updateMatrixWorld(); };
    for (let frame = 0; frame < 4; frame++) {
      drawn.length = seen.length = 0;
      to(left);
      last.begin(frame, true);
      if (frame % every === 0) {
        below(c, player);
        mirror.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
        target = picture; water.visible = false; under.value = 1;
        draw(c, false);
        water.visible = true; under.value = 0;
      }
      target = null;
      draw(player, false);
      last.end(true);
      to(right);
      last.play((_, d) => d(), 1, true);
    }
    const should = new PerspectiveCamera();
    below(should, right);
    return { drawn, seen, picture, should, mirror, under, u, last };
  }

  it('the river shows the other eye its own picture, and finds each point of it there', () => {
    const { drawn, seen, picture, should, mirror, under, u } = river(({ shown, mirror }) => ({ shown: { value: shown }, mirror: { value: mirror } }));
    expect(drawn.length).toBe(2);
    expect(drawn[0]!.to).toBe(picture);
    expect(drawn[1]!.to, 'a buffer of its own').not.toBe(picture);
    expect(drawn.map((d) => d.under), 'the world knows that it is for the reflection').toEqual([1, 1]);
    same(drawn[1]!.place, should.matrixWorld);
    expect(seen[0]!.shown).toBe(picture.texture);
    expect(seen[1]!.shown).toBe((drawn[1]!.to as WebGLRenderTarget).texture);
    same(seen[1]!.mirror!, should.projectionMatrix.clone().multiply(should.matrixWorldInverse));
    expect([u.shown!.value, u.mirror!.value, under.value], 'the page has its own back').toEqual([picture.texture, mirror, 0]);
  });
  it('a floor of three.js with numbers that the page has put into its shader: each point is found there too', () => {
    const { drawn, seen, should } = river(({ shown, mirror }) => ({ shown: { value: shown }, mirror: { value: mirror } }), 1, true);
    expect(seen[1]!.shown).toBe((drawn[1]!.to as WebGLRenderTarget).texture);
    same(seen[1]!.mirror!, should.projectionMatrix.clone().multiply(should.matrixWorldInverse));
  });
  it('one whose numbers there nobody understands stays as it is', () => {
    const { drawn, seen, picture } = river(({ shown }) => ({ shown: { value: shown }, odd: { value: new Matrix4().makeRotationX(1) } }), 1, true);
    expect(drawn.length).toBe(1);
    expect(seen[1]!.shown).toBe(picture.texture);
  });
  it('a page that draws it every other frame: the other eye keeps what it had', () => {
    const { drawn, seen, picture } = river(({ shown, mirror }) => ({ shown: { value: shown }, mirror: { value: mirror } }), 2);
    expect(drawn.length, 'nothing new in this frame').toBe(0);
    expect(seen[1]!.shown).not.toBe(picture.texture);
    expect(seen[1]!.mirror!.equals(seen[0]!.mirror!)).toBe(false);
  });
  it('a river whose numbers nobody understands stays as it is, and costs nothing', () => {
    const { drawn, seen, picture } = river(({ shown }) => ({ shown: { value: shown }, odd: { value: new Matrix4().makeRotationX(1) } }));
    expect(drawn.length).toBe(1);
    expect(seen[1]!.shown).toBe(picture.texture);
  });
});
