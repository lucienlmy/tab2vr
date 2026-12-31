import { PerspectiveCamera } from 'three';
import { afterEach, expect, it } from 'vitest';
import { FlatAspect, pageAspect, realAspect } from '../../src/core/flat-aspect';

const made: FlatAspect[] = [];
const watch = (camera: PerspectiveCamera, eye = 0.93) => { const f = new FlatAspect(camera, { innerWidth: 1600, innerHeight: 900 }, () => eye); made.push(f); return f; };
afterEach(() => { for (const f of made.splice(0)) f.dispose(); });

it('says the shape of the window until the page draws, and that of the eye from then on', () => {
  const camera = new PerspectiveCamera(33, 1.8), flat = watch(camera);
  flat.whole(() => { camera.aspect = 0.93; camera.updateProjectionMatrix(); });
  expect(camera.aspect).toBe(1.8);
  expect(pageAspect(camera)).toBe(1.8);
  expect(realAspect(camera)).toBe(0.93);
  flat.drawing = true;
  expect(camera.aspect).toBe(0.93);
  expect(pageAspect(camera)).toBe(1.8);
});

it('knows the window again for a camera that was watched before, or was made with the shape of an eye', () => {
  const camera = new PerspectiveCamera(33, 1.8), first = watch(camera);
  first.whole(() => { camera.aspect = 0.93; });
  first.dispose();
  expect(camera.aspect).toBe(0.93);
  watch(camera);
  expect(camera.aspect).toBe(1.8);
  const late = new PerspectiveCamera(33, 0.93);
  watch(late);
  expect(late.aspect).toBeCloseTo(16 / 9);
});

it('leaves a shape alone that is neither, and takes a new window', () => {
  const camera = new PerspectiveCamera(33, 1.8), flat = watch(camera);
  camera.aspect = 2.4;
  expect(camera.aspect).toBe(2.4);
  flat.whole(() => { camera.aspect = 0.93; });
  expect(camera.aspect).toBe(2.4);
  flat.dispose();
  expect(Object.getOwnPropertyDescriptor(camera, 'aspect')).toEqual({ value: 0.93, configurable: true, enumerable: true, writable: true });
});
