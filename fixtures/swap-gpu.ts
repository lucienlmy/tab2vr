// A page whose title and game have a renderer and a canvas each, of different kinds: ?three=swap-gpu
//   ?title=gl | gpu | webgl   WebGPURenderer over WebGL 2 (default), over WebGPU, or the old WebGLRenderer
//   ?game=gpu | gl | webgl    the same for the game (default: gpu)
//   ?how=hidden               the title stays in the page, hidden, and is never closed (default)
//        closed               the page closes it and takes its canvas away
// The title is yellow, the game is red. The event fixture:play starts the game.
import * as THREE from 'three/webgpu';
import { WebGLRenderer } from 'three';

const params = new URLSearchParams(location.search);
const state = { frames: 0 };
Object.assign(window, { __fixture: state });

const make = (kind: string, color: number, x: number) => {
  const renderer = kind === 'webgl' ? new WebGLRenderer({ antialias: true }) : new THREE.WebGPURenderer({ antialias: true, forceWebGL: kind === 'gl' });
  renderer.setSize(innerWidth, innerHeight);
  renderer.domElement.style.cssText += '; position: fixed; inset: 0';
  document.body.append(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 500);
  camera.position.set(x, 1.6, 4);
  for (let i = -2; i <= 2; i++) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ color }));
    box.position.set(x + i, 1.6, 0);
    scene.add(box);
  }
  const ready = renderer instanceof THREE.WebGPURenderer ? renderer.init() : Promise.resolve();
  return { renderer, ready, draw: () => { renderer.render(scene, camera); } };
};

let now = make(params.get('title') ?? 'gl', 0xffff00, 0);
await now.ready;
addEventListener('fixture:play', () => {
  const old = now.renderer, next = make(params.get('game') ?? 'gpu', 0xff0000, 200);
  void next.ready.then(() => {
    now = next;
    if (params.get('how') === 'closed') { old.dispose(); old.domElement.remove(); } else old.domElement.style.display = 'none';
  });
}, { once: true });

const frame = () => {
  requestAnimationFrame(frame);
  state.frames++;
  now.draw();
};
requestAnimationFrame(frame);
