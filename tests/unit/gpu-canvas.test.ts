import { expect, test } from 'vitest';
import { GpuCanvas, readsPixels } from '../../src/core/gpu-canvas';

test('a shader that reads pixels by their number', () => {
  const place = '@builtin( position ) fragCoord : vec4<f32>';
  expect(readsPixels(`fn main( ${place} ) { textureLoad( a, vec2i( fragCoord.xy ), 0 ); }`)).toBe(true);
  expect(readsPixels(`fn main( ${place} ) { textureSample( a, b, uv ); }`)).toBe(false);
  expect(readsPixels('fn main( @location( 0 ) uv : vec2<f32> ) { textureLoad( a, vec2i( uv ), 0 ); }')).toBe(false);
});

test('a shader that divides the number of a pixel by the size that the page keeps of its picture', () => {
  const main = (code: string): string => `fn main( @builtin( position ) fragCoord : vec4<f32> ) -> Out { ${code} }`;
  const finish = (code: string): string => `fn other ( a : f32 ) -> f32 { return a; }\nfn finish ( p: vec2f, res: vec2f, src: texture_2d<f32> ) -> vec4f { ${code} }\n`;
  const call = main('output.color = finish( fragCoord.xy, object.nodeUniform0, nodeUniform1 );'), uv = 'let raw = p / res; return textureSampleLevel( src, s, raw, 0.0 );';
  expect(readsPixels(finish(uv) + call)).toBe(true);
  expect(readsPixels(finish('let raw = (p + 0.5) / res;') + call)).toBe(true);
  expect(readsPixels(main('nodeVar0 = ( fragCoord.xy / object.nodeUniform3 );'))).toBe(true);
  // three.js's own size is that of what it draws into, and a grain is not about the size at all
  expect(readsPixels(main('nodeVar0 = ( fragCoord.xy / render.nodeUniform3 );'))).toBe(false);
  expect(readsPixels(finish(uv) + call.replace('object.nodeUniform0', 'render.nodeUniform0'))).toBe(false);
  expect(readsPixels(finish('return vec4f( fract( sin( dot( p, vec2f( 12.9, 78.2 ) ) ) * 43758.5 ) );') + call)).toBe(false);
  expect(readsPixels(finish(uv) + main('output.color = finish( nodeVarying0, object.nodeUniform0, nodeUniform1 );'))).toBe(false);
});

test("the canvas is of the headset's own format, also when that changes: three.js takes both for one kind of target", () => {
  class Dispatcher {}
  class Target extends Dispatcher {
    texture: object;
    constructor(public width: number, public height: number, { type, format }: { type?: number; format?: number }) { super(); this.texture = { type, format, internalFormat: null }; }
    setSize(): void {}
    dispose(): void { gone++; }
  }
  class XRTarget extends Target {}
  let format = 'bgra8unorm', gone = 0;
  const screen = new XRTarget(8, 8, { type: 1009, format: 1023 }), of = (t: object) => (t === screen.texture ? { texture: { format } } : {});
  const canvas = new GpuCanvas({ setRenderTarget() {} } as never, { backend: { get: of } } as never), seen: object[] = [];
  const draw = () => { canvas.draw(screen as never, 0, 4, 4, (t) => { seen.push(t); }); return (seen.at(-1) as Target).texture; };
  expect(draw()).toEqual({ type: 1009, format: 1023, internalFormat: 'bgra8unorm' });
  draw();
  expect(seen[1]).toBe(seen[0]);
  format = 'rgba8unorm';
  expect(draw()).toMatchObject({ internalFormat: 'rgba8unorm' });
  expect(gone).toBe(1);
});
