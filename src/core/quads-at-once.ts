// WebGPU pages that have their shaders built aside, and leave out what waits for its own, so that a new thing in the world stops nothing.
// In VR the steps that put the picture together need new ones: they draw into the headset's buffer. Built aside, those stand behind whatever
// else the page has asked for, a minute at worst, and without the last step all is black. There are only a few: they are built at once.
interface Drawn { object?: { isQuadMesh?: boolean } | null }
export interface Builder { createRenderPipeline?(drawn: Drawn, promises?: unknown[] | null): unknown }

/** `ours`: is this drawn for the headset? Until the returned function is called. */
export function quadsAtOnce(backend: Builder, ours: () => boolean): () => void {
  const own = Object.getOwnPropertyDescriptor(backend, 'createRenderPipeline'), { createRenderPipeline: build } = backend;
  if (!build) return () => {};
  // A page may have put its own in place of three.js's, which waits whatever it is told.
  const three = (Object.getPrototypeOf(backend) as Builder | null)?.createRenderPipeline ?? build;
  let over = false;
  const mine: Builder['createRenderPipeline'] = function (this: Builder, drawn, promises) {
    return !over && drawn.object?.isQuadMesh && ours() ? three.call(this, drawn, null) : build.call(this, drawn, promises);
  };
  backend.createRenderPipeline = mine;
  return () => {
    over = true;
    if (backend.createRenderPipeline !== mine) return;
    if (own) Object.defineProperty(backend, 'createRenderPipeline', own); else delete backend.createRenderPipeline;
  };
}
