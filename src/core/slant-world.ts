// Pages that show their world at a slant with a camera without perspective, as many games about building, farming and puzzles do. The world itself has
// depth like any other, only that camera has no place to stand in: everything in its picture is equally near. So the player gets one that has. It looks
// the same way at the same middle, from as far as makes what lies there just as large in the picture. The page goes on with its own camera: outside VR
// nothing changes, and what it looks up under the mouse is still what is seen there.
import type { OrthographicCamera, PerspectiveCamera, Scene } from 'three';
import { baseCtor, type WebGLRenderer } from './three';

type Numbers = { elements: ArrayLike<number> };
/** In units of the page. `middle`: what is in the middle of the picture; `away`: how far from it the player's camera is. */
export interface Stand { middle: [number, number, number]; away: number; width: number; height: number }

const HALF = Math.tan((25 * Math.PI) / 180); // of the lens: about as much as a window on the PC is of what somebody sees
/** The sine of how steeply it looks down. Gauges, menus and games on a plane look straight ahead, a map straight down. */
const LEAST = 0.15, MOST = 0.985;
const GUESS = 2; // heights of the picture: a camera that looks down at no ground

/** Null: this camera shows no world at a slant, or not one for a picture of this `shape`, as a lamp's view of its shadows. */
export function standOf(camera: { matrixWorld: Numbers; projectionMatrix: Numbers }, shape: number): Stand | null {
  const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, down = e[9]!;
  if (p[15] !== 1 || !(down > LEAST && down < MOST) || e[5]! <= 0) return null;
  const width = 2 / p[0]!, height = 2 / p[5]!;
  if (!(width > 0 && height > 0) || Math.abs(width / height / shape - 1) > 0.02) return null;
  const x = (-p[12]! * width) / 2, y = (-p[13]! * height) / 2;
  const from = [0, 1, 2].map((k) => e[12 + k]! + e[k]! * x + e[4 + k]! * y), ground = from[1]! / down;
  const far = ground > 0 && ground < (1 - p[14]!) / -p[10]! ? ground : height * GUESS;
  return { middle: [0, 1, 2].map((k) => from[k]! - e[8 + k]! * far) as [number, number, number], away: height / 2 / HALF, width, height };
}

export class SlantWorlds {
  private readonly made = new WeakMap<OrthographicCamera, PerspectiveCamera>();
  private readonly ours = new WeakSet<object>();
  private Camera: (new () => PerspectiveCamera) | null | undefined;
  constructor(private readonly renderer: WebGLRenderer) {}

  /** Is it one of these cameras? */
  has(camera: object | null): boolean { return !!camera && this.ours.has(camera); }

  /** The player's camera for this view of the world, where it is now. */
  of(scene: Scene, camera: OrthographicCamera, shape: number): PerspectiveCamera | null {
    if (!scene?.isScene || !camera?.isOrthographicCamera || scene.children.length <= 2) return null;
    if (!camera.parent && camera.matrixWorldAutoUpdate !== false) camera.updateMatrixWorld();
    const stand = standOf(camera, shape);
    if (!stand) return null;
    let own = this.made.get(camera);
    if (!own) {
      const C = this.Camera ??= this.find(camera);
      if (!C) return null;
      own = new C();
      this.made.set(camera, own);
      this.ours.add(own);
    }
    const { middle, away, width, height } = stand, e = camera.matrixWorld.elements;
    camera.matrixWorld.decompose(own.position, own.quaternion, own.scale);
    own.scale.set(1, 1, 1);
    own.position.set(middle[0] + e[8]! * away, middle[1] + e[9]! * away, middle[2] + e[10]! * away);
    own.layers.mask = camera.layers.mask;
    const lens = [(Math.atan(HALF) * 360) / Math.PI, width / height, away * 0.01, away + Math.max(camera.far, away * 4)] as const;
    if (own.fov !== lens[0] || own.aspect !== lens[1] || own.near !== lens[2] || own.far !== lens[3]) {
      [own.fov, own.aspect, own.near, own.far] = lens;
      own.updateProjectionMatrix();
    }
    own.updateMatrixWorld();
    return own;
  }

  /** A page like this may have no such camera, but three.js itself has: those of its headset. */
  private find(camera: OrthographicCamera): (new () => PerspectiveCamera) | null {
    try {
      const { xr } = this.renderer, eyes = (xr.getCamera as (c?: unknown) => object).call(xr, camera);
      const C = baseCtor(eyes, 4) as (new () => PerspectiveCamera) | null; // ArrayCamera → PerspectiveCamera → Camera → Object3D → EventDispatcher
      return C && new C().isPerspectiveCamera ? C : null;
    } catch { return null; }
  }
}
