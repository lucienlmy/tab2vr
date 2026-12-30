import type { Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { LaidHuds } from '../../src/core/laid-hud';
import { noteCanvas } from '../../src/core/page-canvases';

let alpha = (_i: number): number => 0, looks = 0;
class Canvas {
  width = 640; height = 360; isConnected = false;
  getContext() { return { clearRect() {}, drawImage() { looks++; }, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? alpha((i - 3) / 4) : 0)) }) }; }
}
class Texture { isTexture = true; version = 5; magFilter = 1003; needsUpdate = false; constructor(public image: unknown) {} }
const told = { w: 1920, h: 1080 }, corner = (i: number) => (i < 30 ? 255 : 0), everywhere = () => 255;

function step({ canvas = {}, texture = {}, noted = true, picture = true, look = corner }: { canvas?: object; texture?: object; noted?: boolean; picture?: boolean; look?: (i: number) => number } = {}) {
  alpha = look;
  let now = 0;
  const win = { HTMLCanvasElement: Canvas, performance: { now: () => now }, document: { createElement: () => new Canvas() } } as unknown as Window & typeof globalThis;
  const c = Object.assign(new Canvas(), canvas), hud = Object.assign(new Texture(c), texture);
  if (noted) noteCanvas(c as unknown as HTMLCanvasElement, '2d', {});
  const uniforms: Record<string, { value: unknown }> = { over: { value: hud }, gain: { value: 1 } };
  if (picture) uniforms['map'] = { value: Object.assign(new Texture({ width: 960 }), { isRenderTargetTexture: true }) };
  const scene = { children: [{ visible: true, material: { uniforms } }] } as unknown as Object3D, laid = new LaidHuds(win);
  return { find: () => laid.in(scene, told, 4 / 3), uniforms, hud, c, later: (ms: number) => { now += ms; } };
}

describe('a HUD that the last step of a page lays over its picture', () => {
  it('is found, and that step is drawn without it', () => {
    const { find, uniforms, hud, c } = step(), found = find()!;
    expect(found).toMatchObject({ canvas: c, version: 5, hard: true, kept: false });
    expect(step({ canvas: { width: 640, height: 480 } }).find()).toMatchObject({ kept: true });
    let during: unknown;
    found.without(() => { during = uniforms['over']!.value; });
    expect(during).toBeInstanceOf(Texture);
    expect(during).not.toBe(hud);
    expect((during as Texture).image).toMatchObject({ width: 1, height: 1 });
    expect(uniforms['over']!.value).toBe(hud);
    expect(() => found.without(() => { throw new Error('page'); })).toThrow('page');
    expect(uniforms['over']!.value).toBe(hud);
  });
  it('is nothing else: scratches, a grain, a small map, a canvas in the page, one of WebGL, a step without a picture', () => {
    expect(step({ texture: { version: 1 } }).find()).toBeNull();
    expect(step({ look: everywhere }).find()).toBeNull();
    expect(step({ canvas: { width: 256, height: 256 } }).find()).toBeNull();
    expect(step({ canvas: { isConnected: true } }).find()).toBeNull();
    expect(step({ noted: false }).find()).toBeNull();
    expect(step({ picture: false }).find()).toBeNull();
  });
  it('is found once something is on it, stays one while a menu covers everything, and is not looked at in every frame', () => {
    const { find, hud, later } = step({ look: () => 0 });
    // An empty one is no HUD yet, or it may be: what matters is that it is known soon after something is there.
    find();
    alpha = corner;
    hud.version++;
    later(600);
    expect(find()).not.toBeNull();
    alpha = everywhere;
    hud.version++;
    later(600);
    const before = looks;
    for (let i = 0; i < 9; i++) expect(find()).not.toBeNull();
    expect(looks).toBe(before);
  });
});
