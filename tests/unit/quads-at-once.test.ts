import { expect, test } from 'vitest';
import { quadsAtOnce, type Builder } from '../../src/core/quads-at-once';

const quad = { object: { isQuadMesh: true } }, box = { object: {} };

class Three implements Builder {
  asked: Array<[object, unknown]> = [];
  createRenderPipeline(drawn: object, promises?: unknown[] | null): void { this.asked.push([drawn, promises]); }
}

test('a quad for the headset is built at once, the rest as the page asks', () => {
  const b = new Three(), list: unknown[] = [];
  let ours = true;
  const back = quadsAtOnce(b, () => ours);
  b.createRenderPipeline(quad, list);
  b.createRenderPipeline(box, list);
  ours = false;
  b.createRenderPipeline(quad, list);
  expect(b.asked).toEqual([[quad, null], [box, list], [quad, list]]);
  back();
  expect(Object.hasOwn(b, 'createRenderPipeline')).toBe(false);
});

test("a page's own builder that waits whatever it is told is passed by for those quads only, and is back afterwards", () => {
  const b = new Three(), build = b.createRenderPipeline.bind(b), waits: unknown[] = [];
  const page = (drawn: object): void => build(drawn, waits);
  b.createRenderPipeline = page;
  const back = quadsAtOnce(b, () => true);
  b.createRenderPipeline(quad, []);
  b.createRenderPipeline(box, []);
  expect(b.asked).toEqual([[quad, null], [box, waits]]);
  back();
  expect(b.createRenderPipeline).toBe(page);
});
