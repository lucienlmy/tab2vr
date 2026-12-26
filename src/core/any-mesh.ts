// Our screen, the ray and the cards are meshes of the page's own three.js, whose classes are taken from any mesh in its world. While a title is
// open there may be none, only stars that are points: the menu was not in VR then, and the game could not be started. But three.js itself makes
// a mesh for a background that is a picture, whatever is in the scene.
import type { Mesh, Texture } from 'three';
import { plainTexture } from './old-three';
import { baseCtor, cloneCamera, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer, type WebGLRenderTarget } from './three';
import { asGpu, withOnePicture } from './webgpu';

/** null: it didn't work, and a draw that breaks off is not tried again. */
const own = new WeakMap<WebGLRenderer, Mesh | null>();

/** The meshes of the page's world, or the one of three.js itself. `target`: the headset's buffer. Empty: there is none to be had yet. */
export function meshesOf(renderer: WebGLRenderer, render: WebGLRenderer['render'], pageScene: Scene, target: WebGLRenderTarget | null): Mesh[] {
  const meshes: Mesh[] = [];
  pageScene.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
  if (meshes.length) return meshes;
  if (!own.has(renderer)) {
    own.set(renderer, null);
    own.set(renderer, backgroundOf(renderer, render, pageScene, target));
  }
  const known = own.get(renderer);
  return known ? [known] : [];
}

/** Draws an empty scene with such a background, of which nothing gets into the picture. */
function backgroundOf(renderer: WebGLRenderer, render: WebGLRenderer['render'], like: Scene, target: WebGLRenderTarget | null): Mesh | null {
  const gpu = asGpu(renderer), SceneC = baseCtor(like, 3) as (new () => Scene) | null, thing = baseCtor(like, 2)?.prototype as Object3D | undefined;
  const TextureC = (target ? baseCtor(target.texture, 2) : gpu ? null : plainTexture(like as unknown as Mesh)) as (new () => Texture) | null;
  const TargetC = gpu && target ? (baseCtor(target, 2) as (new (w: number, h: number) => WebGLRenderTarget) | null) : null;
  if (!SceneC || !thing || !TextureC || (gpu && !TargetC)) return null;
  const scene = new SceneC(), camera = cloneCamera(renderer.xr.getCamera() as PerspectiveCamera), small = TargetC && new TargetC(1, 1);
  scene.background = Object.assign(new TextureC(), { colorSpace: '' }); // our plain one has none, and later versions look it up
  let found: Mesh | null = null;
  const { autoClear, clippingPlanes, xr } = renderer, { enabled } = xr, before = renderer.getRenderTarget(), had = Object.getOwnPropertyDescriptor(thing, 'onBeforeRender')!;
  thing.onBeforeRender = function (this: Object3D) {
    if (!(this as Mesh).isMesh) return;
    found = this as Mesh;
    found.geometry.setDrawRange(0, 0);
  };
  Object.assign(renderer, { autoClear: false, clippingPlanes: [] });
  xr.enabled = false; // or it moves the eyes to our camera
  try {
    if (small) renderer.setRenderTarget(small);
    const draw = () => { render.call(renderer, scene, camera); };
    if (gpu) withOnePicture(gpu, draw); else draw();
  } finally {
    Object.defineProperty(thing, 'onBeforeRender', had);
    (found as Mesh | null)?.geometry.setDrawRange(0, Infinity); // the page may get a background like that itself
    xr.enabled = enabled;
    Object.assign(renderer, { autoClear, clippingPlanes });
    if (small) { renderer.setRenderTarget(before); small.dispose(); }
  }
  return found;
}
