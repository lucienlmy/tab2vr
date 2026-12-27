import { expect, it, vi } from 'vitest';
import { profiles } from '../../profiles';
import type { Log } from '../../src/core/log';
import { applyPageSettings } from '../../src/core/page-settings';
import { findProfile } from '../../src/core/profile';

const setup = (saved?: string) => {
  const data = new Map(saved === undefined ? [] : [['k', saved]]);
  const log = { info: vi.fn(), error: vi.fn() };
  applyPageSettings({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: vi.fn() },
    [{ key: 'k', when: { preset: 'auto' }, set: { preset: 'custom', blur: 0 } }], log as unknown as Log);
  return { value: data.get('k'), log };
};

it("sets the page's settings until the player has chosen something", () => {
  expect(JSON.parse(setup().value!)).toEqual({ preset: 'custom', blur: 0 });
  expect(JSON.parse(setup('{"preset":"auto","sound":5}').value!)).toEqual({ preset: 'custom', blur: 0, sound: 5 });
  expect(setup('{"preset":"ultra","blur":1}').value).toBe('{"preset":"ultra","blur":1}');
});

it('leaves alone what it cannot read', () => {
  const { value, log } = setup('not json');
  expect(value).toBe('not json');
  expect(log.error).toHaveBeenCalled();
});

it('Voltane has a profile in the game, not on the pages around it', () => {
  expect(findProfile(profiles, 'https://playvoltane.com/play/?x=1')).toMatchObject({ id: 'voltane', eyePipeline: true, headCamera: true });
  expect(findProfile(profiles, 'https://playvoltane.com/garage')).toBeNull();
});

it('settings that are plain text', () => {
  const after = (saved: string | null) => {
    let value = saved;
    applyPageSettings({ getItem: () => value, setItem: (_, v) => { value = v; }, removeItem: vi.fn() }, [{ key: 'k', when: [''], set: '0' }], { info: vi.fn(), error: vi.fn() } as unknown as Log);
    return value;
  };
  expect([after(null), after(''), after('90')]).toEqual(['0', '0', '90']);
});

it('a fast graphics card gets the best picture of the page, also where the first values were saved before', () => {
  const card = 'RTX [45]0[89]0', picture = (level: string) => ({ preset: 'custom', custom: { level, motionBlur: 0 } });
  const settings = [
    { key: 'k', card, when: { preset: 'auto' }, set: picture('ultra') }, { key: 'k', card, when: picture('medium'), set: picture('ultra') },
    { key: 'k', when: { preset: 'auto' }, set: picture('medium') },
  ];
  const after = (saved: object | null, card: string) => {
    let value = saved && JSON.stringify(saved);
    const asked = vi.fn(() => card);
    applyPageSettings({ getItem: () => value, setItem: (_, v) => { value = v; }, removeItem: vi.fn() }, settings, { info: vi.fn(), error: vi.fn() } as unknown as Log, asked);
    expect(asked).toHaveBeenCalledTimes(1);
    return JSON.parse(value!) as { preset: string; custom?: { level: string; motionBlur: number; grass?: number } };
  };
  const fast = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 (0x00002684) Direct3D11 vs_5_0 ps_5_0, D3D11)', slow = 'ANGLE (Intel, Intel(R) UHD Graphics 770)';
  expect(after(null, fast).custom).toMatchObject({ level: 'ultra', motionBlur: 0 });
  const before = after({ preset: 'auto' }, slow);
  expect(before.custom!.level).toBe('medium');
  expect(after({ ...before, blurs: 2, custom: { ...before.custom, grass: 0.35 } }, fast).custom!.level, 'saved by an older version').toBe('ultra');
  expect(after(before, slow).custom!.level).toBe('medium');
  expect(after({ preset: 'high' }, fast), 'the choice of the player').toEqual({ preset: 'high' });
  expect(after({ ...before, custom: { ...before.custom, motionBlur: 1 } }, fast).custom!.level, 'changed by the player').toBe('medium');
});

it('our settings do not make a new player of Voltane look like an old one, who has to sign in', () => {
  const settings = findProfile(profiles, 'https://playvoltane.com/play/')!.pageSettings!;
  const after = (saved: Record<string, string>) => {
    const all = new Map(Object.entries(saved));
    applyPageSettings({ getItem: (k) => all.get(k) ?? null, setItem: (k, v) => { all.set(k, v); }, removeItem: vi.fn() }, settings, { info: vi.fn(), error: vi.fn() } as unknown as Log);
    return all.get('volt.first-launch');
  };
  expect([after({}), after({ 'volt.first-launch': 'done' }), after({ 'volt.first-launch': 'started' })]).toEqual(['new', 'done', 'started']);
});

/** A page that picks its picture for the graphics card, but only on its first run, as Survive The Night does. */
const firstRunPage = (saved: string | null, picks: string) => {
  const site = { ...findProfile(profiles, 'https://survivethenightgame.com/')!.pageSettings![0]! } as { key: string; when: Record<string, unknown> };
  const data = new Map(saved === null ? [] : [[site.key, saved]]);
  class Store { getItem(k: string) { return data.get(k) ?? null; } setItem(k: string, v: string) { data.set(k, v); } removeItem(k: string) { data.delete(k); } }
  const win = { JSON: { stringify: JSON.stringify }, Storage: Store }, storage = new Store(), { setItem } = Store.prototype, log = { info: vi.fn(), error: vi.fn() };
  applyPageSettings(storage, [site as never], log as unknown as Log, undefined, win);
  const found = JSON.parse(storage.getItem(site.key) ?? 'null') as object | null;
  let settings: Record<string, unknown> = { quality: 'medium', volume: 1, ...site.when, ...found };
  const save = (changes: object) => { settings = { ...settings, ...changes }; storage.setItem(site.key, win.JSON.stringify(settings)); };
  const start = () => { if (!found) save({ quality: picks }); };
  return { start, save, storage, win, log, now: () => settings, kept: () => JSON.parse(data.get(site.key) ?? 'null') as Record<string, unknown> | null, untouched: () => win.JSON.stringify === JSON.stringify && Store.prototype.setItem === setItem };
};
const still = { viewBob: false, cameraShake: 0, weaponSway: false, filmGrain: 0, fullscreen: false };

it('the page picks its own picture on its first run, and our settings join it at once', () => {
  for (const picks of ['high', 'medium', 'low']) {
    const page = firstRunPage(null, picks);
    expect(page.kept(), 'nothing is saved before the page').toBeNull();
    page.start();
    expect(page.now(), 'in this very run').toMatchObject({ ...still, quality: picks, volume: 1 });
    expect(page.kept()).toEqual(page.now());
    expect(page.untouched(), 'nothing stays on the page').toBe(true);
    page.save({ viewBob: true });
    expect(page.kept(), 'the player turned it on again').toMatchObject({ viewBob: true, cameraShake: 0, quality: picks });
  }
});

it('a page that has saved something before is not on its first run', () => {
  const own = JSON.stringify({ quality: 'ultra', viewBob: true, cameraShake: 0.5, weaponSway: true, filmGrain: 1, fullscreen: true });
  const chosen = firstRunPage(own, 'high');
  chosen.start();
  expect(JSON.stringify(chosen.kept())).toBe(own);
  expect(chosen.untouched()).toBe(true);
});

it('waiting for the first save of the page: what is not it passes through', () => {
  const page = firstRunPage(null, 'high');
  page.storage.setItem('other', page.win.JSON.stringify({ ...page.now() }));
  expect(JSON.parse(page.storage.getItem('other')!)).toMatchObject({ viewBob: true });
  page.save({ viewBob: false });
  expect(page.kept(), 'the player was faster and has chosen').toMatchObject({ viewBob: false, cameraShake: 1, filmGrain: 1 });
  expect(page.untouched()).toBe(true);
});

it('a record with nothing but our settings, saved by an older version, does not count: the page has its first run', () => {
  const page = firstRunPage(JSON.stringify(still), 'high');
  expect(page.kept()).toBeNull();
  page.start();
  expect(page.now()).toMatchObject({ ...still, quality: 'high' });
  expect(page.kept()).toEqual(page.now());
});

it('a record with anything from the page or the player stays as it is', () => {
  const { filmGrain: _, ...less } = still;
  for (const saved of [{ ...still, quality: 'medium' }, { ...still, volume: 0.3 }, { ...still, viewBob: true }, { ...still, cameraShake: 0.5 }, less, {}]) {
    const text = JSON.stringify(saved), page = firstRunPage(text, 'high');
    page.start();
    expect(JSON.stringify(page.kept())).toBe(text);
    expect(page.untouched()).toBe(true);
  }
});
