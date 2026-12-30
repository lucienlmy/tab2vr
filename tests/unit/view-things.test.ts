import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ViewThings, viewNames } from '../../src/core/view-things';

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
