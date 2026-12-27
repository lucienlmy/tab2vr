// The colour behind the world and the colour of its fog go past the shaders' own step to the colours of a screen, so three.js brings them there itself.
// Up to r163 it does so only when it draws to the page: in the headset's buffer, which holds colours of a screen as well, both came out darker.
import type { Color, WebGLRenderer, WebGLRenderTarget } from 'three';

const SRGB_ENCODING = 3001;
type Read = (this: Color, target: unknown, space?: string) => unknown;

/** For the time in VR. A page that keeps its colours as they are written, and later versions of three.js, are not changed by it. */
export function colorsPastShaders(renderer: WebGLRenderer): () => void {
  let proto: { getRGB?: Read } = {}; // of the colours of the page's three.js
  renderer.getClearColor?.({ copy: (color: Color) => { proto = Object.getPrototypeOf(color) as typeof proto; } } as never);
  const own = proto.getRGB;
  if (!own) return () => {};
  const read: Read = function (target, space) {
    if (space === 'srgb-linear') {
      const to = renderer.getRenderTarget() as (WebGLRenderTarget & { isXRRenderTarget?: boolean }) | null;
      if (to?.isXRRenderTarget) space = spaceOf(to.texture) || space; // the same that the shaders go by
    }
    return own.call(this, target, space);
  };
  proto.getRGB = read;
  return () => { if (proto.getRGB === read) proto.getRGB = own; };
}

function spaceOf(texture: object): string {
  const { colorSpace, encoding } = texture as { colorSpace?: string; encoding?: number }; // the second before r152
  return colorSpace ?? (encoding === SRGB_ENCODING ? 'srgb' : '');
}
