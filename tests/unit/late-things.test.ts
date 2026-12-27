import { expect, it } from 'vitest';
import { LateThings } from '../../src/core/late-things';

type Drawn = { object: object; pipeline: object };
const material = () => { const gone: Array<() => void> = []; return { addEventListener: (_: string, f: () => void) => { gone.push(f); }, dispose: () => gone.forEach((f) => f()) }; };
/** three.js: a pipeline for each material. `asks`: it looks whether the pipeline is there before it draws (the older ones do not). */
const page = (asks = true) => {
  let t = 0, ours = true, frame = 0;
  const how: string[] = [], seen: object[] = [], ready: Array<() => void> = [], built = new WeakSet<object>(), pipelines = new Map<object, object>();
  const backend = {
    createRenderPipeline(d: Drawn, promises: Array<Promise<unknown>> | null = null) {
      how.push(promises ? 'aside' : 'at once');
      if (promises) promises.push(new Promise<void>((ok) => ready.push(() => { built.add(d.pipeline); ok(); }))); else built.add(d.pipeline);
    },
    draw(d: Drawn) { if (!built.has(d.pipeline)) throw new Error('no pipeline'); seen.push([...pipelines].find(([, p]) => p === d.pipeline)![0]); },
  };
  const renderer = { renderObject(object: object, _s: unknown, _c: unknown, _g: unknown, m: object, _group: unknown) {
    let pipeline = pipelines.get(m);
    if (!pipeline) { pipelines.set(m, pipeline = {}); backend.createRenderPipeline({ object, pipeline }); }
    if (!asks || built.has(pipeline)) backend.draw({ object, pipeline });
  } };
  const { createRenderPipeline, draw } = backend, { renderObject } = renderer, late = new LateThings(backend as never, renderer as never, () => ours, () => t, () => frame);
  const show = (object: object, m: object, group: object | null = null, frames = 1) => { frame += frames; seen.length = 0; renderer.renderObject(object, null, null, null, m, group); return seen.slice(); };
  const done = async () => { ready.splice(0).forEach((f) => f()); await new Promise((r) => setTimeout(r)); };
  return { late, how, show, done, at: (ms: number) => { t = ms; }, out: () => { ours = false; },
    untouched: () => backend.createRenderPipeline === createRenderPipeline && backend.draw === draw && renderer.renderObject === renderObject };
};

for (const asks of [true, false]) it(`a thing that gets another material is drawn with the one it had until the new one is ready${asks ? '' : ' (older three.js)'}`, async () => {
  const p = page(asks), moss = {}, far = material(), near = material();
  expect(p.show(moss, far)).toEqual([far]);
  expect(p.show(moss, near)).toEqual([far]);
  expect(p.show(moss, near)).toEqual([far]);
  expect(p.how).toEqual(['at once', 'aside']);
  p.at(200); await p.done();
  expect(p.show(moss, near)).toEqual([near]);
  expect(p.late.told).toEqual({ late: 1, longest: 200, before: 2 });
});

it('a new thing is there at once, also with the shader another one waits for', () => {
  const p = page(), moss = {}, far = material(), near = material();
  p.show(moss, far);
  expect(p.show(moss, near)).toEqual([far]);
  expect(p.show({}, near)).toEqual([near]);
  expect(p.show(moss, near)).toEqual([near]);
  expect(p.how).toEqual(['at once', 'aside', 'at once']);
});

it('a material the page has thrown away is not drawn again', () => {
  const p = page(), moss = {}, far = material(), near = material();
  p.show(moss, far); far.dispose();
  expect(p.show(moss, near)).toEqual([near]);
  expect(p.how).toEqual(['at once', 'at once']);
});

it('a thing with several materials, and what is not for the headset, are left to three.js', () => {
  const p = page(), house = {}, wall = material(), roof = material(), moss = {};
  p.show(house, wall, {});
  expect(p.show(house, roof, {})).toEqual([roof]);
  p.show(moss, wall); p.out();
  expect(p.show(moss, material())).toHaveLength(1);
  expect(p.how).toEqual(['at once', 'at once', 'at once']);
});

it('the steps of the picture share one sheet, and never stand in for each other', () => {
  const p = page(), sheet = { isQuadMesh: true }, across = material(), down = material();
  expect(p.show(sheet, across)).toEqual([across]);
  expect(p.show(sheet, down)).toEqual([down]);
  expect(p.how).toEqual(['at once', 'at once']);
});

it('nor do they when the page has its own sheet: what gets two materials in one frame never waits', () => {
  const p = page(), sheet = {}, across = material(), down = material(), glow = material();
  p.show(sheet, across);
  expect(p.show(sheet, down, null, 0)).toEqual([down]);
  expect(p.show(sheet, glow)).toEqual([glow]);
  expect(p.how).toEqual(['at once', 'at once', 'at once']);
});

it('a thing that comes back into the picture as another one is not shown as the old one', () => {
  const p = page(), enemy = {}, green = material(), red = material(), hit = material();
  p.show(enemy, green);
  expect(p.show(enemy, red, null, 30)).toEqual([red]);
  expect(p.show(enemy, hit, null, 2)).toEqual([red]);
  expect(p.how).toEqual(['at once', 'at once', 'aside']);
});

it('a thing in a recording gets its new material at once: the recording is made only once', () => {
  const p = page(), stone = { parent: { parent: { isBundleGroup: true } } }, dry = material(), wet = material();
  p.show(stone, dry);
  expect(p.show(stone, wet)).toEqual([wet]);
  expect(p.how).toEqual(['at once', 'at once']);
});

it('gives three.js its own back, with every shader there', () => {
  const p = page(false), moss = {}, far = material(), near = material();
  p.show(moss, far); p.show(moss, near);
  p.late.dispose();
  expect(p.untouched()).toBe(true);
  expect(p.show(moss, near)).toEqual([near]);
});
