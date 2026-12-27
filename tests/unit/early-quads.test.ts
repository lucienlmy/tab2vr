import { expect, it } from 'vitest';
import { EarlyQuads } from '../../src/core/early-quads';

it('what is drawn from the world before the pipeline waits for it, with all that follows; a step drawn twice in one picture does not', () => {
  let target: unknown = null;
  const r = { domElement: { width: 1280, height: 720 }, toneMapping: 4, autoClear: true, getRenderTarget: () => target, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, setRenderTarget: (t: unknown) => { target = t; }, getSize: () => null, getDrawingBufferSize: () => null, getPixelRatio: () => 1 };
  const early = new EarlyQuads(r as never), done: string[] = [];
  const quad = (name: string) => ({ name, material: {} }) as never, [shade, soft, other] = [quad('shade'), quad('soft'), quad('other')];
  const step = (q: never, world = false) => early.beside(q, q, () => { if (world) early.world(); done.push((q as { name: string }).name + (target === q ? ' in its own' : '')); });
  step(other); step(shade, true);
  expect(done.splice(0), 'nobody knows yet').toEqual(['other', 'shade']);
  step(other); step(shade, true); step(soft);
  expect(done.splice(0)).toEqual(['other']);
  const all = early.take();
  for (const eye of [0, 1]) { target = eye; for (const e of all) early.draw(e); expect(target).toBe(eye); }
  expect(done.splice(0)).toEqual(['shade in its own', 'soft in its own', 'shade in its own', 'soft in its own']);
  step(shade, true); step(soft); step(soft);
  expect(done.splice(0), 'in the order of the page').toEqual(['shade in its own', 'soft in its own', 'soft']);
  step(shade, true);
  expect(done, 'from then on as the page does it').toEqual(['shade']);
});
