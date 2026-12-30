import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clipName, EyePasts, ViewThings, viewNames } from '../../src/core/view-things';

const SHADER = `attribute vec4 aAcross, aUp, aAlong; // its axes in the view, and its middle
uniform mat4 uProject; flat varying vec3 vMid;
void main() { vMid = vec3(aAcross.w, aUp.w, aAlong.w); gl_Position = uProject * vec4(vMid + aAcross.xyz * position.x + aUp.xyz * position.y + aAlong.xyz * position.z, 1.0); }`;

describe('things that a page has placed before the eye by itself', () => {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100), thing = new THREE.Matrix4().makeRotationY(0.7).setPosition(3, 0, -4);
  const made = (vertexShader = SHADER) => {
    const data = new THREE.InstancedInterleavedBuffer(new Float32Array(3 * 12), 12), geometry = new THREE.InstancedBufferGeometry();
    ['aAcross', 'aUp', 'aAlong'].forEach((n, i) => geometry.setAttribute(n, new THREE.InterleavedBufferAttribute(data, 4, i * 4)));
    geometry.instanceCount = 2;
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader, uniforms: { uProject: { value: camera.projectionMatrix } } })));
    const fill = () => { // as the page does it for its camera
      const e = camera.matrixWorld.clone().invert().multiply(thing).elements;
      for (let i = 0; i < 2; i++) for (let r = 0; r < 3; r++) data.array.set([e[r * 4]!, e[r * 4 + 1]!, e[r * 4 + 2]!, e[12 + r]!], i * 12 + r * 4);
    };
    return { data, scene, fill };
  };
  const stand = (x: number, turn = 0) => { camera.position.set(x, 1.6, 2); camera.rotation.y = turn; camera.updateMatrixWorld(); };

  it('the other eye has them where they are for it, and the page finds its numbers again', () => {
    const { data, scene, fill } = made();
    stand(0); fill();
    const first = [...data.array], views = ViewThings.in(scene as never, camera as never)!;
    stand(0.064, 0.1); fill();
    const wanted = [...data.array];
    data.array.set(first);
    const { version } = data;
    let seen: number[] = [];
    views.during(camera as never, () => { seen = [...data.array]; expect(data.version).toBeGreaterThan(version); });
    seen.forEach((n, i) => expect(n).toBeCloseTo(wanted[i]!, 4));
    expect([...data.array]).toEqual(first);
  });
  it('what goes through the camera in the shader, another lens, or numbers of another kind are left alone', () => {
    stand(0);
    const { scene, fill, data } = made();
    expect(ViewThings.in(scene as never, camera as never)).toBeNull(); // nothing in it yet
    fill();
    const other = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    expect(ViewThings.in(scene as never, other as never)).toBeNull();
    data.array[0] = 5;
    expect(ViewThings.in(scene as never, camera as never)).toBeNull();
    expect(viewNames(SHADER)).toEqual({ lens: 'uProject', rows: ['aAcross', 'aUp', 'aAlong'] });
    expect(viewNames(SHADER.replace('uProject *', 'uProject * viewMatrix *'))).toBeNull();
    expect(viewNames(SHADER.replace('uniform mat4 uProject;', 'uniform mat4 uProject; uniform mat4 uView;'))).toBeNull();
  });
});

const BOXES = `in vec3 position; in mat4 aClip; in vec4 aIn0, aIn1, aIn2; in vec4 aOld0, aOld1, aOld3; in float aKind; uniform vec2 uRound; uniform float uMarks;
flat out vec4 vIn0; void main() { vIn0 = aIn0; gl_Position = aKind > 1.5 ? vec4(2.0) : aClip * vec4(position * uRound.xyx, 1.0); }`;

describe('boxes round what moves by itself, on the screen now and a frame ago', () => {
  const eye = (x: number, turn: number, middle: number) => {
    const camera = new THREE.PerspectiveCamera(80, 1, 0.1, 500);
    camera.projectionMatrix.elements[8] = middle;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.position.set(x, 1.6, 2); camera.rotation.y = turn; camera.updateMatrixWorld();
    return camera;
  };
  const boxAt = (i: number, t: number) => new THREE.Matrix4().makeRotationY(0.4 * i + 0.1 * t).setPosition(i * 2 - 1 + 0.3 * t, 0.5, -4 - i).multiply(new THREE.Matrix4().makeScale(0.9, 0.7, 2.1));
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(41 * 4), 41), geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('aClip', new THREE.InterleavedBufferAttribute(data, 16, 0));
  ['aIn0', 'aIn1', 'aIn2', 'aOld0', 'aOld1', 'aOld3'].forEach((n, i) => geometry.setAttribute(n, new THREE.InterleavedBufferAttribute(data, 4, 16 + i * 4)));
  geometry.setAttribute('aKind', new THREE.InterleavedBufferAttribute(data, 1, 40));
  geometry.instanceCount = 3;
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader: BOXES })));
  const screen = (c: THREE.PerspectiveCamera) => c.projectionMatrix.clone().multiply(c.matrixWorldInverse);
  const fill = (now: THREE.PerspectiveCamera, was: THREE.PerspectiveCamera) => {
    for (let i = 0; i < 3; i++) {
      const at = i * 41, box = boxAt(i, 1), back = now.matrixWorldInverse.clone().multiply(box).invert().elements, then = screen(was).multiply(boxAt(i, 0)).elements;
      screen(now).multiply(box).toArray(data.array, at);
      [0, 1, 2].forEach((r) => { for (let k = 0; k < 4; k++) data.array[at + 16 + r * 4 + k] = back[k * 4 + r]!; });
      [0, 1, 3].forEach((r, n) => { for (let k = 0; k < 4; k++) data.array[at + 28 + n * 4 + k] = then[k * 4 + r]!; });
      data.array[at + 40] = i % 2;
    }
  };
  const see = (c: THREE.PerspectiveCamera) => ({ lens: c.projectionMatrix.clone(), world: c.matrixWorld.clone() }) as never;

  it('each eye gets its own, for now and for a frame ago', () => {
    const left = [eye(-0.03, 0, -0.24), eye(0, 0.05, -0.24)], right = [eye(0.034, 0, 0.24), eye(0.064, 0.05, 0.24)];
    fill(left[1]!, left[0]!);
    const first = [...data.array], pasts = new EyePasts();
    pasts.see(0, see(left[0]!)); pasts.see(1, see(right[0]!)); pasts.frame++;
    pasts.see(0, see(left[1]!)); pasts.see(1, see(right[1]!));
    const views = ViewThings.in(scene as never, left[1] as never, pasts.was(0))!;
    fill(right[1]!, right[0]!);
    const wanted = [...data.array];
    data.array.set(first);
    let seen: number[] = [];
    views.during(right[1] as never, () => { seen = [...data.array]; }, pasts.was(1));
    seen.forEach((n, i) => expect(n, `number ${i % 41} of ${Math.floor(i / 41)}`).toBeCloseTo(wanted[i]!, 3));
    expect([...data.array]).toEqual(first);
  });
  it('a matrix that is no box before this eye stays', () => {
    data.array.fill(0);
    expect(ViewThings.in(scene as never, eye(0, 0, 0) as never)).toBeNull();
    data.array.set(new THREE.Matrix4().makeTranslation(1, 2, 3).elements);
    expect(ViewThings.in(scene as never, eye(0, 0, 0) as never)).toBeNull();
    expect(clipName(BOXES)).toBe('aClip');
    expect(clipName(BOXES.replace('aClip *', 'projectionMatrix * aClip *'))).toBeNull();
  });
});
