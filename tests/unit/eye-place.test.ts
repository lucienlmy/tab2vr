import { expect, it } from 'vitest';
import type { WebGLRenderer, WebGLRenderTarget } from 'three';
import { keepPlaces } from '../../src/core/eye-place';

it('a picture that is made in the middle of an eye does not move the rest of that eye', () => {
  const screen = {} as WebGLRenderTarget, map = {} as WebGLRenderTarget;
  let target: WebGLRenderTarget | null = screen, view = [0, 0, 200, 100];
  const viewport = ({ x, y, z, w }: { x: number; y: number; z: number; w: number }) => { view = [x, y, z, w]; };
  const setRenderTarget = (t: WebGLRenderTarget | null) => { target = t; view = t === screen ? [0, 0, 200, 100] : [0, 0, 16, 16]; };
  const r = { state: { viewport }, getContext: () => ({ VIEWPORT: 1, getParameter: () => view }), getRenderTarget: () => target, setRenderTarget } as unknown as WebGLRenderer;
  const seen: number[][] = [];
  keepPlaces(r, screen, () => {
    for (const x of [0, 100]) {
      viewport({ x, y: 0, z: 100, w: 100 });
      r.setRenderTarget(map); r.setRenderTarget(null); r.setRenderTarget(screen);
      seen.push(view);
      r.setRenderTarget(screen); // nothing has been drawn elsewhere: it is meant
      seen.push(view);
    }
  });
  expect(seen).toEqual([[0, 0, 100, 100], [0, 0, 200, 100], [100, 0, 100, 100], [0, 0, 200, 100]]);
  expect(r.setRenderTarget).toBe(setRenderTarget);
});
