import { describe, expect, it } from 'vitest';
import type { Matrix4, Object3D } from 'three';
import { aboutAhead, aboutGlass, aboutMiddle, aheadOf, isOnGlass, MIDDLE, ownCorners, watchMiddles } from '../../src/core/eye-middle';

const step = (body: string, more = '') => `uniform sampler2D map; varying vec2 vUv;\n${more}\nvoid main() { ${body} }`;
const declared = (s: string) => s.replace('varying vec2 vUv;', `varying vec2 vUv; uniform highp vec2 ${MIDDLE};`);

describe('steps that count from the middle of the picture', () => {
  it('dark corners are about where the eye looks, the picture stays where it is', () => {
    const s = step('vec4 c = texture2D(map, vUv); vec2 r = vUv - 0.5; gl_FragColor = c * (1.0 - dot(r, r));');
    expect(aboutMiddle(s)).toBe(declared(s).replace('vUv - 0.5', `vUv-${MIDDLE} - 0.5`));
    const t = step('vec2 uv = ( vUv - vec2( 0.5 ) ) * vec2( offset ); gl_FragColor = texture2D( map, vUv ) * dot( uv, uv );');
    expect(aboutMiddle(t)).toContain(`vUv-${MIDDLE} - vec2( 0.5 )`);
    const d = step('gl_FragColor = texture2D(map, vUv) * smoothstep(0.8, 0.2, distance(vUv, vec2(0.5)));');
    expect(aboutMiddle(d)).toContain(`distance(vUv-${MIDDLE}, vec2(0.5))`);
    const o = step('gl_FragColor = texture2D(map, vUv) * (1. - abs2(.5 - vUv.x));');
    expect(aboutMiddle(o)).toContain(`.5 +${MIDDLE}.x- vUv.x`);
  });
  it('a page whose first place is there only for some of its pictures still has the middle declared', () => {
    const s = aboutMiddle('#define A 1\n#ifdef USE_MAP\nvarying vec2 vMapUv;\n#endif\n' + step('vec2 r = vUv - 0.5; gl_FragColor = texture2D(map, vUv) * (1.0 - dot(r, r));'));
    expect(s).toContain(`#endif\n uniform highp vec2 ${MIDDLE};uniform sampler2D map;`);
    expect(s).toContain(`vUv-${MIDDLE} - 0.5`);
  });
  it('which way a pixel looks, in a function of its own', () => {
    const s = step('vec2 uv = vUv; vec3 d = normalize(ray(uv)); gl_FragColor = texture2D(map, uv) + pow(max(0., dot(d, sun)), 60.);', 'vec3 ray(vec2 p) { return vec3((p*2.-1.)*size, -1.); }');
    expect(aboutMiddle(s)).toContain(`(p*2.-2.0*${MIDDLE}-1.)*size`);
  });
  it('a function that is also asked about other places stays', () => {
    const s = step('gl_FragColor = texture2D(map, vUv) + ray(vUv) + ray(vUv * 3.);', 'float ray(vec2 p) { return length(p - .5); }');
    expect(aboutMiddle(s)).toBe(s);
  });
  it('what becomes a place in the picture again stays, and so does what goes through a matrix or looks for the edges', () => {
    for (const s of [
      step('vec2 r = vUv - .5; r *= 1.02; vec2 q = r + .5; gl_FragColor = texture2D(map, vUv) + texture2D(map, q);'),
      step('gl_FragColor = texture2D(map, (vUv - .5) * zoom + .5) + texture2D(map, vUv);'),
      step('vec4 p = back * vec4(vUv * 2. - 1., 0., 1.); gl_FragColor = texture2D(map, vUv) * p.x;'),
      step('vec2 n = vUv * 2.0 - 1.0; vec4 p = back * vec4(n, 0., 1.); gl_FragColor = texture2D(map, vUv) * p.x;'),
      step('vec2 e = abs(vUv - .5); gl_FragColor = texture2D(map, vUv) * step(max(e.x, e.y), .5);'),
      step('vec3 p = vec3((vUv * 2. - 1.) * size, -1.); vec2 q = p.xy / size * .5 + .5; gl_FragColor = texture2D(map, vUv) + texture2D(map, q);'),
    ]) expect(aboutMiddle(s)).toBe(s);
  });
  it('a visor that hardly bends the picture: it and the frost on it are about where the eye looks, the picture is read where it is', () => {
    const more = 'uniform sampler2D frost;', lens = (bend: string, glass = 'texture2D(frost, vUv * 3.).r') => step(`vec2 st = vUv - .5; float rr = dot(st, st); vec2 at = ${bend}; vec2 q = vUv * 2.; float f = ${glass} + texture2D(frost, q).g; gl_FragColor = texture2D(map, at) * (1. - rr * .7) + f;`, more);
    const s = lens('.5 + st * (.984 + .04 * rr)'), out = aboutMiddle(s);
    expect(out).toContain(`vec2 st = (vUv-${MIDDLE}) - .5;`);
    expect(out).toContain(`vec2 at = (.5+${MIDDLE}) + st * (.984 + .04 * rr);`);
    expect(out).toContain(`vec2 q = (vUv-${MIDDLE}) * 2.; float f = texture2D(frost, (vUv-${MIDDLE}) * 3.).r`);
    expect(aboutMiddle(lens('st * (1.01 - dot(st, st) * .05) + vec2(.5)'))).toContain(`st * (1.01 - dot(st, st) * .05) + (vec2(.5)+${MIDDLE});`);
    expect(out.replaceAll(`(vUv-${MIDDLE})`, 'vUv').replace(`(.5+${MIDDLE})`, '.5').replace(` uniform highp vec2 ${MIDDLE};`, '')).toBe(s);
    for (const other of [
      lens('.5 + st * (.8 + .4 * rr)'), // a strong one is measured, see `lens-check`
      lens('.5 + st * (.984 + .04 * rr)', 'texture2D(map, vUv).r'), // the picture is read at both places
      lens('.5 + st * (.984 + .04 * rr)', '(back * vec4(vUv, 0., 1.)).x'),
      lens('.5 + st * (.984 + .04 * rr)').replace('void main', 'float edge() { return vUv.x; }\nvoid main'),
    ]) expect(aboutMiddle(other)).toBe(other);
  });
  it('functions that three.js adds and nothing calls do not count, those that are called do', () => {
    const more = 'vec3 ray(vec2 p) { return vec3((p*2.-1.)*size, -1.); }\nvec3 packNormalToRGB( const in vec3 normal ) {\n\treturn normalize( normal ) * 0.5 + 0.5;\n}';
    expect(aboutMiddle(step('gl_FragColor = texture2D(map, vUv) + dot(ray(vUv), sun);', more))).toContain(`(p*2.-2.0*${MIDDLE}-1.)*size`);
    const s = step('gl_FragColor = texture2D(map, vUv) + texture2D(map, packNormalToRGB(ray(vUv)).xy);', more);
    expect(aboutMiddle(s)).toBe(s);
  });
  it('a step on a smaller picture works its place out of the pixel, and asks about neighbours', () => {
    const more = `uniform vec2 texel;
      vec3 ray(vec2 uv) { return vec3((uv*2.-1.)*size, -1.); }
      vec3 at(vec2 uv) { return ray(uv) * texture2D(map, uv).x; }
      vec3 slope(vec2 uv, vec3 p) { return at(uv + vec2(texel.x, 0.)) - p; }`;
    const s = `uniform sampler2D map;\n${more}\nvoid main() { vec2 uv = (floor(gl_FragCoord.xy)*2.+.5)*texel; gl_FragColor = vec4(slope(uv, at(uv)), 1.); }`;
    expect(aboutMiddle(s)).toBe(s.replace('texel;', `texel; uniform highp vec2 ${MIDDLE};`).replace('uv*2.', `uv*2.-2.0*${MIDDLE}`));
    for (const other of ['gl_FragCoord.xy / 256.', 'gl_FragCoord.xy * texel * zoom + move']) {
      const t = s.replace('(floor(gl_FragCoord.xy)*2.+.5)*texel', other);
      expect(aboutMiddle(t)).toBe(t);
    }
    const centred = s.replace('at(uv + vec2(texel.x, 0.))', 'at(uv - .5)');
    expect(aboutMiddle(centred)).toBe(centred);
  });
  it('shaders without a place of the picture, and numbers that only look like the middle', () => {
    for (const s of ['void main() { gl_FragColor = vec4(1.); }', step('vec3 n = texture2D(map, vUv).xyz * 2. - 1.; gl_FragColor = vec4(n, 1.);'), step('gl_FragColor = texture2D(map, vUv) * (3. / vUv.x - .5);'), step('// vUv - .5\n gl_FragColor = texture2D(map, vUv);')]) expect(aboutMiddle(s)).toBe(s);
  });
  it('a helmet: directions out of the reach of the lens count from the middle, and places in the picture made of them again are where they were', () => {
    const s = step('vec2 uv = vUv, q = (uv * 2. - 1.) * uTan; vec2 at = q / uTan * .5 + .5; float r = length(uv - .5); gl_FragColor = texture2D(map, uv) * r + texture2D(map, at) * step(q.y, .2);', 'uniform vec2 uOut, uTan;'), t = aboutMiddle(s);
    expect(t).toContain(`(uv * 2.-2.0*${MIDDLE} - 1.) * uTan`);
    expect(t).toContain(`q / uTan * .5 + .5+${MIDDLE};`);
    expect(t).toContain(`length(uv-${MIDDLE} - .5)`);
    const other = s.replace('/ uTan', '/ uOut'); // by another number: nobody knows what it is
    expect(aboutMiddle(other)).toBe(other);
  });
  it('shadows in corners: directions out of the whole reach of the lens, and places made of them again, are all about the middle or none of them is (RUPTURE)', () => {
    const more = 'uniform vec2 span, px;', near = (back: string) => step(`vec3 p = vec3((vUv-.5)*span, -1.) * texture2D(map, vUv).x, aim = p + turn(vUv); vec2 uv = ${back}; vec2 cell = (floor(uv/px)+.5)*px;
      vec3 d = vec3((cell-.5)*span, -1.) * texture2D(map, uv).x - p; gl_FragColor = vec4(d, 1.);`, more);
    for (const [back, put] of [['.5-aim.xy/(aim.z*span)', `.5+${MIDDLE}-aim.xy/(aim.z*span)`], ['aim.xy / -aim.z / span + 0.5', `aim.xy / -aim.z / span + 0.5+${MIDDLE}`], ['vec2(.5)-aim.xy/(span*aim.z)', `vec2(.5)+${MIDDLE}-aim.xy/(span*aim.z)`]]) {
      expect(aboutMiddle(near(back!))).toBe(near(put!).replace('vUv-.5', `vUv-${MIDDLE}-.5`).replace('cell-.5', `cell-${MIDDLE}-.5`).replace(/(varying vec2 vUv;)/, `$1 uniform highp vec2 ${MIDDLE};`));
    }
    const other = near('.5-aim.xy/(aim.z*zoom*span)'); // it goes back in a way that is not known: better all as on a flat screen than half of it
    expect(aboutMiddle(other)).toBe(other);
    const corners = step('gl_FragColor = texture2D(map, vUv) * length((vUv-.5)*span);', more); // never a place again
    expect(aboutMiddle(corners)).toContain(`(vUv-${MIDDLE}-.5)*span`);
  });
  it('directions out of the lens itself, with how far its middle lies aside, are right already (Ruhrside)', () => {
    const shade = (of: string): string => `varying vec2 vUv; uniform sampler2D depths; uniform mat4 inverse; uniform mat4 lens;
vec3 at(float d, vec2 uv) { vec2 p = uv * 2.0 - 1.0; mat4 Q = inverse; float w = 1.0 / (Q[2][3] * d + Q[3][3]); return vec3(${of}, Q[3][2]) * w; }
void main() { vec3 me = at(texture2D(depths, vUv).x, vUv); gl_FragColor = vec4(me, 1.0); }`;
    for (const own of ['Q[0][0] * p.x + Q[3][0], Q[1][1] * p.y + Q[3][1]', 'vec2(Q[0].x, Q[1].y) * p + Q[3].xy']) expect(aboutMiddle(shade(own))).toBe(shade(own));
    expect(aboutMiddle(shade('Q[0][0] * p.x, Q[1][1] * p.y'))).toContain(MIDDLE); // only its reach
    // The way the camera looks to its right is no lens.
    expect(aboutMiddle(shade('vec3(lens[0][0], lens[1][0], lens[2][0]) * p.x + p.y, 0.0'))).toContain(MIDDLE);
    // Dark corners in the same picture, with nothing made of directions.
    expect(aboutMiddle(step('vec2 r = vUv - 0.5; gl_FragColor = texture2D(map, vUv) * (1.0 - dot(r, r)) * (lens[0][0] + lens[2][0]);'))).toContain(MIDDLE);
  });

  it('the slit of that helmet is a thing of its own, with its corners given as directions', () => {
    const s = '#define A 1\nuniform vec2 uTan;\nvoid main() { vec2 p = position.xy + turn; gl_Position = vec4(p / uTan, -1., 1.); }';
    expect(aboutAhead(s)).toBe(`#define A 1\n uniform highp vec2 ${MIDDLE};uniform vec2 uTan;\nvoid main() { vec2 p = position.xy + turn; gl_Position = vec4(p / uTan + 2.0*${MIDDLE}, -1., 1.); }`);
    for (const as of ['uniform float uTan;', 'varying vec2 uTan;']) { const t = s.replace('uniform vec2 uTan;', as); expect(aboutAhead(t)).toBe(t); }
    const world = 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
    expect(aboutAhead(world)).toBe(world);
  });
  it('that slit is moved in a picture of any size, a step over the whole picture only in one as large as the page has it', () => {
    const told: number[][] = [], own = (..._: unknown[]): void => {}, gl = { texStorage2D: own, shaderSource: own, attachShader: own, useProgram: own, getUniformLocation: () => 1, uniform2f: (_: unknown, x: number, y: number) => told.push([x, y]) };
    watchMiddles(gl as unknown as RenderingContext);
    const made = (source: string): object => { const shader = {}, program = {}; gl.shaderSource(shader, source); gl.attachShader(program, shader); return program; };
    const slit = made('uniform vec2 uTan;\nvoid main() { vec2 p = position.xy; gl_Position = vec4(p / uTan, -1., 1.); }');
    const lens = { elements: [0.5, 0, 0, 0, 0, 0.8, 0, 0, 0.25, -0.2] } as unknown as Matrix4;
    const scene = (x: number): Object3D => ({ traverseVisible: (f: (o: unknown) => void) => f({ material: { uniforms: { uTan: { value: { isVector2: true, x, y: 1.25 } } } } }) }) as unknown as Object3D;
    const drawn = (width: number, height: number, x = 2): number[] | undefined => {
      told.length = 0;
      aheadOf(gl, lens, [1000, 1100], { scene: scene(x), camera: { isPerspectiveCamera: true } as never, target: { width, height } as never, toScreen: false }, () => gl.useProgram(slit));
      return told[0];
    };
    expect(drawn(1000, 1100)).toEqual([-0.125, 0.1]);
    expect(drawn(1280, 720)).toEqual([-0.125, 0.1]);
    expect(drawn(1280, 720, 3)).toBeUndefined(); // the reach of another lens
  });

  it('a step whose shader makes its corners out of their number, whatever the shape says', () => {
    const scene = (vertexShader: string, count = 3, more: object = {}) => ({ traverseVisible: (f: (o: unknown) => void) => { f({}); f({ isMesh: true, geometry: { drawRange: { count: Infinity }, attributes: { position: { count } } }, material: { isShaderMaterial: true, vertexShader }, ...more }); } }) as never;
    const whole = 'out vec2 vAt; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vAt = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }';
    expect(ownCorners(scene(whole))).toBe(true);
    expect(ownCorners(scene(whole, 300))).toBe(false); // a cloud of them
    expect(ownCorners(scene(`uniform vec2 at; ${whole}`))).toBe(false); // it may stand anywhere
    expect(ownCorners(scene('void main() { gl_Position = vec4(position, 1.); }'))).toBe(false);
    expect(ownCorners(scene(whole, 3, { isMesh: false }))).toBe(false);
  });

  it('a step that is drawn with the camera of the world counts from there too if its shader leaves that camera alone', () => {
    const told: number[][] = [], own = (..._: unknown[]): void => {}, gl = { texStorage2D: own, shaderSource: own, attachShader: own, useProgram: own, getUniformLocation: () => 1, uniform2f: (_: unknown, x: number, y: number) => told.push([x, y]) };
    watchMiddles(gl as unknown as RenderingContext);
    const shader = {}, program = {};
    gl.shaderSource(shader, step('vec2 r = vUv - 0.5; gl_FragColor = texture2D(map, vUv) * (1.0 - dot(r, r));'));
    gl.attachShader(program, shader);
    const lens = { elements: [0.5, 0, 0, 0, 0, 0.8, 0, 0, 0.25, -0.2] } as unknown as Matrix4;
    const drawn = (vertexShader: string, isShaderMaterial = true): number[] | undefined => {
      told.length = 0;
      const scene = { traverseVisible: (f: (o: unknown) => void) => f({ isMesh: true, geometry: { drawRange: { count: Infinity }, attributes: {} }, material: { isShaderMaterial, vertexShader } }) } as unknown as Object3D;
      aheadOf(gl, lens, [1000, 1100], { scene, camera: { isPerspectiveCamera: true } as never, target: null, toScreen: true }, () => gl.useProgram(program));
      return told[0];
    };
    expect(drawn('void main() { gl_Position = vec4(position, 1.); }')).toEqual([-0.125, 0.1]);
    expect(drawn('void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }')).toBeUndefined();
    expect(drawn('', false)).toBeUndefined();
  });

  describe('drops on the glass', () => {
    const drops = 'attribute vec4 aAt; uniform float wide; varying vec2 vP; void main() { vP = position.xy; vec2 p = position.xy * aAt.z + aAt.xy; gl_Position = vec4(p.x / wide, p.y, 0., 1.); }';
    it('stand where the eye looks', () => {
      expect(aboutGlass(drops)).toBe(` uniform highp vec2 ${MIDDLE};${drops.replace('gl_Position = vec4(p.x / wide, p.y, 0., 1.);', `{ gl_Position = vec4(p.x / wide, p.y, 0., 1.); gl_Position.xy += 2.0*${MIDDLE}*gl_Position.w; }`)}`);
      // three.js puts the matrices of the camera before every shader, used or not
      expect(aboutGlass(`uniform mat4 projectionMatrix;\nattribute vec3 position;\n${drops}`)).toContain(MIDDLE);
    });
    it('what a camera, or a place from the page, has a say in stays', () => {
      for (const s of [
        'attribute vec4 aAt; void main() { gl_Position = projectionMatrix * vec4(position + aAt.xyz, 1.); }',
        'attribute vec4 aAt; void main() { vec4 p = projectionMatrix * viewMatrix * vec4(aAt.xyz, 1.); gl_Position = vec4(p.xy / p.w + position.xy, 0., 1.); }',
        'attribute vec4 aAt; uniform vec2 sun; void main() { gl_Position = vec4(sun * aAt.w + position.xy, 0., 1.); }',
        'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
      ]) expect(aboutGlass(s)).toBe(s);
    });
    it('only in a buffer of their own, and never a sheet over the whole picture', () => {
      const told: number[][] = [], own = (..._: unknown[]): void => {}, gl = { texStorage2D: own, shaderSource: own, attachShader: own, useProgram: own, getUniformLocation: () => 1, uniform2f: (_: unknown, x: number, y: number) => told.push([x, y]) };
      watchMiddles(gl as unknown as RenderingContext);
      const shader = {}, program = {}, call = gl as unknown as { shaderSource(a: object, b: string): void; attachShader(a: object, b: object): void; useProgram(a: object): void };
      call.shaderSource(shader, drops);
      call.attachShader(program, shader);
      const lens = { elements: [0.5, 0, 0, 0, 0, 0.8, 0, 0, 0.25, -0.2] } as unknown as Matrix4;
      const scene = (isInstancedBufferGeometry = true) => ({ traverseVisible: (f: (o: unknown) => void) => { f({}); f({ isMesh: true, geometry: { isInstancedBufferGeometry, drawRange: { count: Infinity }, attributes: {} }, material: { isShaderMaterial: true, vertexShader: drops } }); } }) as unknown as Object3D;
      const drawn = (depthBuffer: boolean, of = scene()): number[] | undefined => {
        told.length = 0;
        aheadOf(gl, lens, [1000, 1100], { scene: of, camera: {} as never, target: { width: 500, height: 550, depthBuffer } as never, toScreen: false }, () => call.useProgram(program));
        return told[0];
      };
      expect(isOnGlass(scene())).toBe(true);
      expect(isOnGlass(scene(false))).toBe(false);
      expect(drawn(false)).toEqual([-0.125, 0.1]);
      expect(drawn(true)).toBeUndefined();
    });
  });
});
