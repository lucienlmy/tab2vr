// The scene of webgpu.ts, smaller, on a three.js from before it could give a WebGPU picture to a headset.
//   ?mode=raf | pipeline   the world goes straight to the screen, or through a pipeline of the page
//   ?ceiling               the ceiling is a mirror: before the player's picture the page draws the world as seen from above it, as large
//   ?own                   two boxes with one shader have work of their own before they are drawn, and the floor is drawn between them
//   ?bulge=0.9             with pipeline: its last step bends the picture like the lens of a camera; `__fixture.bulge(n)` sets it otherwise
//   ?rebuilds              with pipeline: drawn by setAnimationLoop, `__fixture.rebuild(true)` stops it and leaves a half-built pipeline and world
//   ?ui=menu | hud         HTML interface over the canvas
// Red is straight ahead and near, yellow is behind the player, a green one throws a shadow on the floor.
// `__fixture.shadows`: how often the lamp has drawn its shadows.
import * as THREE from 'three/webgpu';
import { clamp, convertToTexture, length, pass, screenSize, screenUV, tan, uniform, vec2, vec4 } from 'three/tsl';
import { mountPage, readPad } from './page';

const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x4060a0);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 100);
camera.position.set(0, 1.6, 3);
const box = (color: number, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ color }));
  m.position.set(x, y, z);
  scene.add(m);
  return m;
};
const red = box(0xc00000, 0, 1.6, 1.8);
box(0xa0a000, 0, 1.6, 4.5);
const spinner = box(0x00c000, -1.5, 1.6, 0);
spinner.castShadow = true;
const lamp = new THREE.SpotLight(0xffffff, 60);
lamp.position.set(-1.5, 5, 0);
lamp.target = spinner;
lamp.castShadow = true;
scene.add(lamp);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshStandardMaterial({ color: 0x808080 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
if (params.has('own')) [red, floor, box(0x00a0a0, 1, 1.6, 0.8)].forEach((m, i) => { m.renderOrder = i + 1; if (m !== floor) m.onBeforeRender = () => { m.userData.drawn = true; }; });

const state = mountPage(params) as ReturnType<typeof mountPage> & { shadows: number };
state.shadows = 0;
spinner.onBeforeShadow = () => { state.shadows++; };

type Pipeline = { outputNode: unknown; needsUpdate: boolean; render(): void };
const { PostProcessing } = THREE as unknown as { PostProcessing: new (r: THREE.WebGPURenderer) => Pipeline };
let pipeline: Pipeline | null = null;
if (params.get('mode') === 'pipeline') {
  pipeline = new PostProcessing(renderer);
  const world = pass(scene, camera), strength = params.get('bulge');
  if (strength) {
    const by = uniform(Number(strength)), picture = convertToTexture(world), aspect = screenSize.x.div(screenSize.y);
    const at = vec2(screenUV.x.sub(0.5).mul(aspect), screenUV.y.sub(0.5)), far = length(at).max(1e-4).div(length(vec2(aspect.mul(0.5), 0.5)));
    const bent = at.mul(tan(far.mul(by)).div(tan(by)).div(far)), dark = clamp(length(at).mul(-0.5).add(1.2), 0, 1); // darker corners too
    pipeline.outputNode = vec4(picture.sample(vec2(bent.x.div(aspect), bent.y).add(0.5)).rgb.mul(dark), 1);
    Object.assign(state, { bulge: (n: number) => { by.value = n; } });
  } else pipeline.outputNode = world;
}
const above = params.has('ceiling') ? camera.clone() : null, mirrored = new THREE.RenderTarget(innerWidth, innerHeight);
if (above) camera.rotation.x = 0.05;
await renderer.init();
const rebuilds = params.has('rebuilds') && !!pipeline;
const loop = () => {
  if (!rebuilds) requestAnimationFrame(loop);
  readPad(state);
  spinner.rotation.y += 0.02;
  if (above) {
    above.position.set(camera.position.x, 6 - camera.position.y, camera.position.z);
    above.rotation.x = -camera.rotation.x;
    renderer.setRenderTarget(mirrored);
    renderer.render(scene, above);
    renderer.setRenderTarget(null);
  }
  if (pipeline) pipeline.render(); else renderer.render(scene, camera);
  state.frames++;
};
if (rebuilds) {
  const { outputNode } = pipeline!, half = new THREE.Mesh(new THREE.BoxGeometry(50, 50, 50), new THREE.MeshBasicMaterial({ color: 0xff00ff, side: THREE.BackSide }));
  Object.assign(state, { rebuild: (on: boolean) => {
    if (on) void renderer.setAnimationLoop(null);
    pipeline!.outputNode = on ? vec4(0.8, 0, 0.8, 1) : outputNode;
    pipeline!.needsUpdate = true;
    if (on) scene.add(half); else { scene.remove(half); void renderer.setAnimationLoop(loop); }
  } });
  void renderer.setAnimationLoop(loop);
} else loop();
