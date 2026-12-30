// A page that keeps its world in three.js and draws it with a WebGPU renderer of its own, behind the same functions. Its shaders get two matrices
// and no view-projection, so nobody finds its camera. Without WebGPU it draws with three.js. ?three=clothed
//   ?needs    without WebGPU it draws nothing
//   ?start    the world comes with a press on "Start"
import * as THREE from 'three';

const params = new URLSearchParams(location.search), state = { frames: 0 };
Object.assign(window, { __fixture: state });

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 100);
scene.background = new THREE.Color(0x204060);
for (let i = -2; i <= 2; i++) {
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
  box.position.set(i, 1.6, 0);
  scene.add(box);
}
camera.position.set(0, 1.6, 4);

const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
canvas.width = innerWidth; canvas.height = innerHeight;
document.body.append(canvas);
const device = await (await navigator.gpu?.requestAdapter().catch(() => null))?.requestDevice();

interface Draws { render(s: THREE.Scene, c: THREE.PerspectiveCamera): void }
/** What it has made of a scene, as three.js keeps it. */
const made = new WeakMap<THREE.Scene, object>();
class Own implements Draws {
  readonly domElement = canvas;
  readonly context = canvas.getContext('webgpu')!;
  readonly xr = { enabled: false, isPresenting: false };
  readonly info = { render: { frame: 0, calls: 0, triangles: 0 } };
  private readonly block = device!.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  constructor() { this.context.configure({ device: device!, format: navigator.gpu.getPreferredCanvasFormat() }); }
  /** It looks like a context, and is none. */
  getContext() { return { isContextLost: () => false, getParameter: () => 4, getExtension: () => null }; }
  getRenderTarget() { return null; }
  getSize(v: THREE.Vector2) { return v.copy(new THREE.Vector2(canvas.width, canvas.height)); }
  render(s: THREE.Scene, c: THREE.PerspectiveCamera) {
    c.updateMatrixWorld();
    if (!made.get(s)) made.set(s, {});
    s.onBeforeRender(this as never, s, c, null as never, null as never, null as never);
    device!.queue.writeBuffer(this.block, 0, new Float32Array([...c.projectionMatrix.elements, ...c.matrixWorldInverse.elements]));
    const encoder = device!.createCommandEncoder();
    encoder.beginRenderPass({ colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [1, 0, 0, 1] }] }).end();
    device!.queue.submit([encoder.finish()]);
  }
}

const start = () => {
  const renderer: Draws | null = device ? new Own() : params.has('needs') ? null : new THREE.WebGLRenderer({ canvas });
  const loop = () => { requestAnimationFrame(loop); renderer?.render(scene, camera); state.frames++; };
  loop();
};
if (params.has('start')) {
  const button = Object.assign(document.createElement('button'), { textContent: 'Start', style: 'position:fixed;left:40px;bottom:40px;z-index:10' });
  button.onclick = () => { button.remove(); start(); };
  document.body.append(button);
} else start();
