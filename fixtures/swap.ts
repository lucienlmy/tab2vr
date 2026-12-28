// A page whose title and game are different worlds: ?three=swap
//   ?title=plain | steps   how the title is drawn: straight to the screen, or in steps that finish the picture (default)
//   ?game=plain | steps    … and the game
//   ?how=scene             the game brings its own scene and camera (default)
//       camera             its own camera in the same scene
//       pass               the same steps as before are told another scene and camera
//       under              the title goes on being drawn, into a buffer that nothing shows
//       canvas             the game has a renderer and a canvas of its own
//       hidden             like canvas, but the title fades out for half a second first, stays in the page, hidden, and is never closed;
//                          the event fixture:title goes back to it
//       still              the game stops drawing, its canvas stays in the window, and another renderer draws a second world on a canvas over half of it
//       filled             the scene and the camera are there at once, what is in the world comes 1.5 s later
//   ?gap=3000              ms without a picture in between
// The title is yellow, the game is red. The event fixture:play starts the game.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const params = new URLSearchParams(location.search), how = params.get('how') ?? 'scene', gap = Number(params.get('gap') ?? 0);
const state = { frames: 0 };
Object.assign(window, { __fixture: state });

const makeRenderer = () => {
  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setSize(innerWidth, innerHeight);
  document.body.append(r.domElement);
  return r;
};
let renderer = makeRenderer();

/** A wall of the world's colour behind some boxes, all around `x`: a camera that stands elsewhere sees nothing. */
const fill = (scene: THREE.Scene, color: number, x: number) => {
  for (let i = -2; i <= 2; i++) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ color }));
    box.position.set(x + i, 1.6, 0);
    scene.add(box);
  }
};
const cameraAt = (x: number) => {
  const c = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 500);
  c.position.set(x, 1.6, 4);
  return c;
};
const steps = (r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => {
  const composer = new EffectComposer(r), world = new RenderPass(scene, camera);
  composer.addPass(world);
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 st; void main() { st = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 st; void main() { gl_FragColor = texture2D(tDiffuse, st); }',
  }));
  return { composer, world };
};

const title = { scene: new THREE.Scene(), camera: cameraAt(0) };
fill(title.scene, 0xffff00, 0);
const first = params.get('title') === 'plain' ? null : steps(renderer, title.scene, title.camera);
let draw = () => { if (first) first.composer.render(); else renderer.render(title.scene, title.camera); };

let from = 0;
addEventListener('fixture:play', () => {
  const scene = how === 'camera' ? title.scene : new THREE.Scene(), camera = cameraAt(200);
  from = performance.now() + gap;
  if (how === 'filled') setTimeout(() => { fill(scene, 0xff0000, 200); }, 1500); else fill(scene, 0xff0000, 200);
  if (how === 'still' || how === 'hidden') {
    const old = renderer, oldDraw = draw, c = old.domElement, since = performance.now();
    renderer = makeRenderer();
    const { domElement: own } = renderer;
    c.style.cssText += '; position: fixed; inset: 0'; own.style.cssText += '; position: fixed; inset: 0';
    if (how === 'still') renderer.setSize(innerWidth * 0.8, innerHeight * 0.8);
    else {
      const fade = () => { if (performance.now() - since < 560) { c.style.opacity = String(1 - (performance.now() - since) / 560); oldDraw(); requestAnimationFrame(fade); } else c.style.display = 'none'; };
      fade();
      addEventListener('fixture:title', () => { own.style.display = 'none'; c.style.display = 'block'; c.style.opacity = '1'; renderer = old; draw = oldDraw; }, { once: true });
    }
  }
  if (how === 'canvas') { renderer.domElement.remove(); renderer = makeRenderer(); }
  const buffer = how === 'under' ? new THREE.WebGLRenderTarget(innerWidth, innerHeight) : null;
  let game: ReturnType<typeof steps> | null = null;
  if (params.get('game') !== 'plain') {
    if (how === 'pass' && first) { game = first; first.world.scene = scene; first.world.camera = camera; } else game = steps(renderer, scene, camera);
  }
  draw = () => {
    if (buffer) { renderer.setRenderTarget(buffer); renderer.render(title.scene, title.camera); renderer.setRenderTarget(null); }
    if (game) game.composer.render(); else renderer.render(scene, camera);
  };
}, { once: true });

const frame = () => {
  requestAnimationFrame(frame);
  if (performance.now() < from) return;
  state.frames++;
  draw();
};
requestAnimationFrame(frame);
