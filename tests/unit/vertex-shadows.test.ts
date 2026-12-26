import { expect, test } from 'vitest';
import { keepVertexShadows, plainShadowReads } from '../../src/core/vertex-shadows';

test('a shadow map is read without naming its first level', () => {
  const head = 'uniform sampler2DShadow shade,last;uniform sampler2D map;\n';
  expect(plainShadowReads(`${head}float a=textureLod(shade,s,0.);`)).toBe(`${head}float a=texture(shade,s);`);
  expect(plainShadowReads(`${head}v+=textureLod( last , q+vec3(r*vec2(1./384.,1.)*sqrt((float(i)+.5)*.125),0.), 0.0 );`)).toBe(`${head}v+=texture( last , q+vec3(r*vec2(1./384.,1.)*sqrt((float(i)+.5)*.125),0.));`);
  expect(plainShadowReads(`${head}textureLod(shade,vec3(textureLod(last,p,0.)),0.)`)).toBe(`${head}texture(shade,vec3(texture(last,p)))`);
  const f = 'float at(sampler2DShadow s,vec3 p){return textureLod(s,p,0.);}';
  expect(plainShadowReads(f)).toBe('float at(sampler2DShadow s,vec3 p){return texture(s,p);}');
});

test('everything else stays as the page has written it', () => {
  for (const s of ['uniform sampler2D map;vec4 a=textureLod(map,uv,0.);', 'uniform sampler2DShadow shade;uniform sampler2D map;vec4 a=textureLod(map,uv,0.);float b=textureLod(shade,p,2.)+textureLod(shade,p,level);', 'uniform sampler2DShadow shade;float a=texture(shade,p);', 'uniform sampler2DShadow shade;float a=textureLod(shade,p'])
    expect(plainShadowReads(s)).toBe(s);
});

test('the graphics card is not asked about a shader that needs no change', () => {
  let asked = 0;
  const gl = { texStorage2D() {}, SHADER_TYPE: 1, VERTEX_SHADER: 2, getShaderParameter: () => { asked++; return 2; }, shaderSource() {} } as unknown as WebGL2RenderingContext;
  keepVertexShadows(gl);
  gl.shaderSource({} as never, 'uniform sampler2DShadow s;uniform sampler2D map;float a=texture(s,p);vec4 b=textureLod(map,uv,0.);');
  expect(asked).toBe(0);
  gl.shaderSource({} as never, 'uniform sampler2DShadow s;float a=textureLod(s,p,0.);');
  expect(asked).toBe(1);
});

test('only vertex shaders are changed', () => {
  const given: string[] = [], gl = { texStorage2D() {}, SHADER_TYPE: 1, VERTEX_SHADER: 2, getShaderParameter: (shader: { type: number }) => shader.type, shaderSource: (_: unknown, text: string) => { given.push(text); } } as unknown as WebGL2RenderingContext;
  keepVertexShadows(gl);
  keepVertexShadows(gl);
  const source = 'uniform sampler2DShadow s;float a=textureLod(s,p,0.);';
  gl.shaderSource({ type: 2 } as never, source);
  gl.shaderSource({ type: 3 } as never, source);
  expect(given).toEqual(['uniform sampler2DShadow s;float a=texture(s,p);', source]);
});

test('what a shader is gets noted when it is made: the graphics process is not asked, as its answer waits for everything drawn so far', () => {
  const given: string[] = [];
  let asked = 0;
  const gl = {
    texStorage2D() {}, SHADER_TYPE: 1, VERTEX_SHADER: 2, createShader: (type: number) => ({ type }),
    getShaderParameter: (shader: { type: number }) => { asked++; return shader.type; }, shaderSource: (_: unknown, text: string) => { given.push(text); },
  } as unknown as WebGL2RenderingContext;
  keepVertexShadows(gl);
  const source = 'uniform sampler2DShadow s;float a=textureLod(s,p,0.);';
  gl.shaderSource(gl.createShader(2)!, source);
  gl.shaderSource(gl.createShader(3)!, source);
  expect(given).toEqual(['uniform sampler2DShadow s;float a=texture(s,p);', source]);
  expect(asked).toBe(0);
});
