import { describe, expect, it } from 'vitest';
import { isOnlyLens, readCamera } from '../../src/core/gpu-camera';
import { WithoutGpu } from '../../src/core/without-gpu';

const store = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
const tab = () => {
  const localStorage = store(), sessionStorage = store();
  let loads = 0;
  return {
    get loads() { return loads; },
    open() {
      const GPU = { prototype: { requestAdapter: async (): Promise<object | null> => ({}) } };
      const win = { localStorage, sessionStorage, GPU, location: { pathname: '/play/', reload: () => { loads++; } } };
      return { page: new WithoutGpu(win as never, { info() {} } as never), adapter: () => GPU.prototype.requestAdapter() };
    },
  };
};

describe('a page that is opened again without WebGPU', () => {
  it('is left alone until it is known to draw with a renderer of its own', async () => {
    const { page, adapter } = tab().open();
    expect([page.on, page.helps(true), await adapter()]).toEqual([false, false, {}]);
    page.seen();
    expect([page.helps(true), page.helps(false)]).toEqual([true, false]);
  });
  it('stays without it in this tab once it draws with WebGL, and says so to the next one', async () => {
    const t = tab(), first = t.open();
    first.page.seen(); first.page.openAgain();
    expect(t.loads).toBe(1);
    const second = t.open();
    expect([second.page.on, second.page.asked, second.page.helps(true), await second.adapter()]).toEqual([true, true, false, null]);
    second.page.drawsWithGl();
    const third = t.open();
    expect([third.page.on, third.page.asked]).toEqual([true, false]);
  });
  it('gets it back when it draws nothing without it, for good', async () => {
    const t = tab(), first = t.open();
    first.page.seen(); first.page.openAgain(); t.open();
    const third = t.open();
    expect([third.page.on, await third.adapter()]).toEqual([false, {}]);
    third.page.seen();
    expect(third.page.helps(true)).toBe(false);
  });
});

it('a lens alone is no camera to go into VR with', () => {
  const lens = [1.2, 0, 0, 0, 0, 2.1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0], away = [...lens];
  away.splice(12, 4, -2.4, 0, 0.1, 0);
  expect([isOnlyLens(readCamera(lens)!), isOnlyLens(readCamera(away)!)]).toEqual([true, false]);
});
