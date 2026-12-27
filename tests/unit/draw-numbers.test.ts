import { expect, it } from 'vitest';
import { BoxGeometry, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, ShaderMaterial, WebGLRenderTarget } from 'three';
import type { WebGLRenderer } from 'three';
import { LastPicture } from '../../src/core/last-picture';

it('how far each thing has moved is the same for both eyes, also when the page has written down by then where it is now', () => {
  let target: unknown = null;
  const seen: unknown[] = [], speed = new ShaderMaterial({ uniforms: { was: { value: new Matrix4() }, bones: { value: new Float32Array(2) }, view: { value: new Matrix4() } } }), u = speed.uniforms, view = new Matrix4();
  const renderer = {
    clear() {}, getRenderTarget: () => target, setRenderTarget(t: unknown) { target = t; }, getClearAlpha: () => 1, getClearColor() {}, setClearColor() {}, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    clippingPlanes: [], localClippingEnabled: false,
    render(s: Scene, c: PerspectiveCamera) { // as three.js does it
      for (const o of s.children as Mesh[]) {
        const m = (s.overrideMaterial ?? o.material) as ShaderMaterial;
        o.onBeforeRender(renderer, s, c, o.geometry, m, null as never);
        (m as unknown as { onBeforeRender(...a: unknown[]): void }).onBeforeRender(renderer, s, c, o.geometry, o, null);
        if (m === speed) seen.push([o.name, u['was']!.value.elements[12], u['bones']!.value[0], u['view']!.value.elements[12], speed.uniformsNeedUpdate]);
      }
    },
  } as unknown as WebGLRenderer;
  const camera = new PerspectiveCamera(), scene = new Scene(), last = new LastPicture(renderer as never, camera, () => false), to = new WebGLRenderTarget(8, 8);
  last.live = () => null;
  last.made = (v) => (v === view ? (eye) => new Matrix4().makeTranslation(10 + eye, 0, 0) : null);
  const people = ['one', 'two'].map((name, k) => {
    const o = new Mesh(new BoxGeometry(), new MeshBasicMaterial()), was = { mat: new Matrix4(), bones: new Float32Array(2) };
    o.name = name;
    o.onBeforeRender = (_r, _s, _c, _g, m) => { if ((m as unknown) === speed) { u['was']!.value = was.mat; u['bones']!.value = was.bones; u['view']!.value = view; speed.uniformsNeedUpdate = true; } };
    scene.add(o);
    return { was, step: k + 1 };
  });
  scene.add(Object.assign(new Mesh(new BoxGeometry(), new MeshBasicMaterial()), { name: 'wall' }));
  for (let frame = 0; frame < 2; frame++) {
    seen.length = 0;
    last.begin(frame, true);
    target = to;
    scene.overrideMaterial = speed;
    last.note([scene, camera] as never, false);
    last.first(() => { renderer.render(scene, camera); });
    scene.overrideMaterial = null;
    for (const { was, step } of people) { was.mat.makeTranslation(step * (frame + 1), 0, 0); was.bones[0] = step * (frame + 1) * 5; }
    last.end(true);
  }
  const page = seen.splice(0), hook = Object.hasOwn(speed, 'onBeforeRender'), values = Object.values(u).map(({ value }) => value);
  last.play((_, draw) => { draw(); }, 1, true);
  expect(page.slice(0, 2)).toEqual([['one', 1, 5, 0, true], ['two', 2, 10, 0, true]]);
  expect(seen.slice(0, 2)).toEqual([['one', 1, 5, 11, true], ['two', 2, 10, 11, true]]);
  expect(Object.hasOwn(speed, 'onBeforeRender')).toBe(hook);
  expect(Object.values(u).map(({ value }) => value)).toEqual(values);
});
