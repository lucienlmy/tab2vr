import { Vector2 } from 'three';
import { describe, expect, it } from 'vitest';
import { blurStep, BlurWidth, type Drawing, narrowSpots, spotsIn } from '../../src/core/blur-width';

const lens = (n: number) => ({ elements: [1, 0, 0, 0, 0, n] });

describe('blurStep', () => {
  it('is shorter where a point of the eye shows more of the world', () => {
    expect(blurStep({ height: 2208, lens: 0.9 }, { height: 1080, lens: 4.5 })).toBeCloseTo(0.409, 2);
    expect(blurStep({ height: 1325, lens: 0.9 }, { height: 1080, lens: 4.5 })).toBeCloseTo(0.245, 2);
  });
  it('is never longer than the page has it, and never nothing', () => {
    expect(blurStep({ height: 2208, lens: 0.9 }, { height: 720, lens: 1.4 })).toBe(1);
    expect(blurStep({ height: 100, lens: 0.9 }, { height: 2000, lens: 9 })).toBe(0.1);
    expect(blurStep({ height: 0, lens: 1 }, { height: 0, lens: 1 })).toBe(1);
  });
});

describe('BlurWidth', () => {
  const setup = (name: string) => {
    const point = new Vector2(1 / 480, 1 / 270), way = new Vector2(1, 0), material = { name };
    const drawn = { material, getBindings: () => [{ bindings: [{ uniforms: [{ nodeUniform: { node: { value: point } } }, { nodeUniform: { node: { value: way } } }] }] }] };
    const backend: Drawing = { draw: () => {} }, own = backend.draw, blurs = new BlurWidth(1080), stop = blurs.listen(backend);
    backend.draw(drawn, null);
    blurs.look(540, lens(1), 1);
    return { blurs, material, point, way, backend, own, stop };
  };
  it('shortens the steps of a blur while it is drawn, and only them', () => {
    const { blurs, material, point, way } = setup('Gaussian_blur_horizontal');
    blurs.during({ material }, () => { expect(point.x * 480).toBeCloseTo(0.5); expect(point.y * 270).toBeCloseTo(0.5); expect(way.x).toBe(1); });
    expect(point.toArray()).toEqual([1 / 480, 1 / 270]);
  });
  it('gives them back when the draw fails', () => {
    const { blurs, material, point } = setup('Gaussian_blur_vertical');
    expect(() => blurs.during({ material }, () => { throw new Error('x'); })).toThrow();
    expect(point.x).toBe(1 / 480);
  });
  it('leaves other steps of the picture alone: sharpening needs whole points', () => {
    const { blurs, material, point } = setup('RCAS');
    blurs.during({ material }, () => { expect(point.x).toBe(1 / 480); });
  });
  it('gives the backend back', () => {
    const { backend, own, stop } = setup('Gaussian_blur_vertical');
    stop();
    expect(backend.draw).toBe(own);
  });
});

describe('a page with WebGL that blurs what is out of focus', () => {
  const shader = `uniform sampler2D t,d; uniform vec2 px,vel; uniform float foc;
    void main() { for (int i = 0; i < 32; i++) { float a = float(i) * 2.39996, r = sqrt(float(i)); vec2 q = v + vec2(cos(a), sin(a)) * r * px + vel; s += texture2D(t, q).rgb; } }`;
  const setup = () => { const px = new Vector2(1 / 1280, 1 / 720), vel = new Vector2(0.01, 0); return { px, vel, step: { fragmentShader: shader, uniforms: { px: { value: px }, vel: { value: vel } } } }; };
  it('knows the size of a point by the round spot that is made with it', () => {
    expect(spotsIn(shader)).toEqual(['px']);
    expect(spotsIn('uniform vec2 px; void main() { vec3 n = texture2D(t, v + vec2(px.x, 0.0)).rgb; }')).toEqual([]);
    expect(spotsIn('uniform vec2 tf; void main() { vec2 o = vec2(cos(a), sin(a)) * rad / (z * tf); }')).toEqual([]); // shade in corners: as wide as things in the world already
  });
  it('makes the spot narrower for an eye that sees more than the page, and gives the point back', () => {
    const { px, vel, step } = setup(), back = narrowSpots([step], 0.25);
    expect(px.x * 1280).toBeCloseTo(0.25);
    expect(px.y * 720).toBeCloseTo(0.25);
    expect(vel.x).toBe(0.01);
    back();
    expect(px.toArray()).toEqual([1 / 1280, 1 / 720]);
  });
  it('changes a point only once that two steps share, and none for an eye that sees less', () => {
    const { px, step } = setup();
    narrowSpots([step, { ...step }], 0.5)();
    narrowSpots([step, { ...step }], 0.5);
    expect(px.x * 1280).toBeCloseTo(0.5);
    const other = setup();
    narrowSpots([other.step], 1.4);
    expect(other.px.x).toBe(1 / 1280);
  });
});
