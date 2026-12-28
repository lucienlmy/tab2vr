// ?three=board: a puzzle. A board of 600 units stands before a camera that is lower and looks up at it. Its canvas is clear and fills a part of the
// window only; the page has a button beside the red corner of the board. &mark: and a cyan mark behind the canvas, left of the board, as high as the button. &floor: the board stands in a room, over a floor that goes on below the camera.
import * as THREE from 'three';

const params = new URLSearchParams(location.search), TOP = 68, HIGH = 594;
const table = document.body.appendChild(document.createElement('div'));
table.style.cssText = `position:absolute;left:0;top:${TOP}px;width:${innerWidth}px;height:${HIGH}px;background:linear-gradient(#246,#123)`;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(innerWidth, HIGH);
table.append(renderer.domElement);

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(20.82, innerWidth / HIGH, 10, 10000);
camera.position.set(-42, -639, 1491);
camera.lookAt(-42 + 0.03, -639 + 0.41, 1491 - 0.91);
camera.setViewOffset(innerWidth, HIGH, 0, 28.5, innerWidth, HIGH);
const block = (color: number, size: [number, number, number], at: [number, number, number]) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color }));
  m.position.set(...at);
  scene.add(m);
  return m;
};
block(0x208040, [600, 600, 20], [0, 0, -10]);
const red = block(0xff0000, [90, 90, 10], [-200, 200, 5]);
if (params.has('floor')) block(0x404040, [8000, 2, 8000], [0, -900, 0]);
camera.updateMatrixWorld(true);

/** Where on the page the camera shows a place of the board. */
const seen = (x: number, y: number) => { const p = new THREE.Vector3(x, y, 0).project(camera); return { x: ((p.x + 1) / 2) * innerWidth, y: TOP + ((1 - p.y) / 2) * HIGH }; };
const button = document.body.appendChild(document.createElement('button')), at = seen(200, 200);
button.textContent = '██████';
button.style.cssText = `position:absolute;left:${at.x - 40}px;top:${at.y - 20}px;width:80px;height:40px;padding:0;border:0;overflow:hidden;color:#f0f;background:#f0f`;

const mark = { x: 180, y: at.y };
if (params.has('mark')) table.style.background = `linear-gradient(#0ff, #0ff) ${mark.x - 40}px ${mark.y - TOP - 20}px / 80px 40px no-repeat, #123`;

const ray = new THREE.Raycaster(), hits: string[] = [];
renderer.domElement.addEventListener('pointermove', (e) => {
  ray.setFromCamera(new THREE.Vector2((e.offsetX / innerWidth) * 2 - 1, 1 - (e.offsetY / HIGH) * 2), camera);
  hits.push(ray.intersectObject(red).length ? 'red' : 'none');
});
const fixture = { frames: 0, camera, seen, hits, apart: (at.x - mark.x) / (at.x - seen(-200, 200).x) };
Object.assign(window, { __fixture: fixture });
(function loop() { requestAnimationFrame(loop); fixture.frames++; renderer.render(scene, camera); })();
