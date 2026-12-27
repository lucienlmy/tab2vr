import { ArrayCamera, PerspectiveCamera, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { modernXr } from '../../src/core/old-three';

/** As in three.js r153: `getCamera` is empty. */
function xrOf153() {
  const eyes = new ArrayCamera([new PerspectiveCamera(), new PerspectiveCamera()]), state = { session: false, user: null as PerspectiveCamera | null };
  const xr = {
    getCamera() {},
    setUserCamera(camera: PerspectiveCamera | null) { state.user = camera; },
    updateCameraXR(camera: PerspectiveCamera) {
      if (!state.session) return camera;
      eyes.matrixWorld.copy(eyes.matrix);
      if (camera.parent) eyes.matrixWorld.premultiply(camera.parent.matrixWorld);
      state.user?.position.setFromMatrixPosition(eyes.matrix);
      return eyes;
    },
  };
  return { xr: xr as unknown as Omit<typeof xr, 'getCamera'> & { getCamera(): ArrayCamera; updateCamera?(c: PerspectiveCamera): void }, eyes, state };
}

describe('three.js r153, which gives the eyes back in a way of its own', () => {
  const start = () => { const all = xrOf153(), own = { ...all.xr }; return { ...all, own, back: modernXr({ xr: all.xr } as unknown as WebGLRenderer, new PerspectiveCamera()) }; };
  it('has the eyes before the first picture, and none before VR', () => {
    const { xr, eyes, state } = start();
    expect(xr.getCamera().cameras).toEqual([]);
    state.session = true;
    expect(xr.getCamera()).toBe(eyes);
    expect(state.user).toBeNull();
  });
  it('moves the camera of the picture to the head, also when three.js itself draws, and whoever listens hears of it', () => {
    const { xr, eyes, state } = start(), camera = new PerspectiveCamera(), heard: PerspectiveCamera[] = [], ours = xr.updateCamera!;
    state.session = true;
    eyes.matrix.setPosition(0, 1.6, 0);
    xr.updateCamera = (c) => { heard.push(c); ours(c); };
    expect(xr.updateCameraXR(camera)).toBe(eyes);
    expect(heard).toEqual([camera]);
    expect(camera.position.y).toBeCloseTo(1.6);
  });
  it('is as it was after VR', () => {
    const { xr, own, back } = start();
    back();
    expect({ ...xr }).toEqual(own);
  });
});

describe('a headset that one cannot see through', () => {
  it('is no reason to clear the picture before each draw, as three.js r152 to r155 take it', () => {
    let mode = 'opaque';
    const own = () => mode, xr = { getCamera() {}, updateCamera() {}, getEnvironmentBlendMode: own as () => string | undefined }, back = modernXr({ xr } as unknown as WebGLRenderer, new PerspectiveCamera());
    expect(xr.getEnvironmentBlendMode()).toBeUndefined();
    mode = 'additive';
    expect(xr.getEnvironmentBlendMode()).toBe('additive');
    back();
    expect(xr.getEnvironmentBlendMode).toBe(own);
  });
});
