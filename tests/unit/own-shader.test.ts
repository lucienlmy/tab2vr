import * as THREE from 'three';
import { expect, it } from 'vitest';
import { ownShader } from '../../src/core/own-shader';

it('what a page has put into the pieces of three.js is not in the shader of our screens, and all they need still is', () => {
  const material = new THREE.MeshBasicMaterial(), { vertexShader, fragmentShader } = THREE.ShaderLib.basic, shader = { vertexShader, fragmentShader };
  ownShader(material);
  material.onBeforeCompile(shader as never, null as never);
  const left = (s: string) => [...s.matchAll(/#include <(\w+)>/g)].map((m) => m[1]!);
  const gone = [...left(vertexShader), ...left(fragmentShader)].filter((n) => ![...left(shader.vertexShader), ...left(shader.fragmentShader)].includes(n));
  expect(gone.sort()).toEqual(['dithering_fragment', 'dithering_pars_fragment', 'fog_fragment', 'fog_pars_fragment', 'fog_pars_vertex', 'fog_vertex', 'tonemapping_fragment']);
  expect(left(shader.fragmentShader)).toContain('map_fragment');
  expect(THREE.ShaderLib.basic.fragmentShader).toBe(fragmentShader);
});
