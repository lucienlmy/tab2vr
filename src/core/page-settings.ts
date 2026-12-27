// First values for the page's own settings, for pages whose usual ones are made for a flat screen (motion blur, blurred corners).
// They are written where the page keeps them, before it starts (or with its own first ones: `pageFirst`), and only until the player chooses something there.
import type { Log } from './log';

export type PageSetting = {
  /** The page's localStorage key. Its value is JSON. */
  key: string;
  /** Only for a graphics card whose name matches: a fast one can draw more. A regular expression. */
  card?: string;
  /** Values that mean "nothing chosen yet". A saved setting that differs is left alone; of an object inside, only what is named here counts. */
  when: Record<string, unknown>;
  set: Record<string, unknown>;
  /** The page picks the rest itself on its first run (the picture for this graphics card), and only while nothing is saved:
   *  then nothing is written before it, and `set` joins what it saves first. A record with `set` alone is ours, not the page's: it goes. */
  pageFirst?: boolean;
} | {
  /** The page's localStorage key. Its value is a plain text. */
  key: string;
  card?: string;
  /** Texts that mean "nothing chosen yet", besides no text at all. */
  when: string[];
  set: string;
};

/** Is all of `wanted` in `value`, also inside its objects? */
function has(value: unknown, wanted: unknown): boolean {
  if (!wanted || typeof wanted !== 'object') return value === wanted;
  return !!value && typeof value === 'object' && Object.entries(wanted).every(([k, v]) => has((value as Record<string, unknown>)[k], v));
}

/** Is `saved` what an older version has written before the page, and nothing else: no key of the page or the player, no other value? */
const isOnly = (saved: object, set: object): boolean => !Array.isArray(saved) && Object.keys(saved).length === Object.keys(set).length && has(saved, set);

type Storing = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** What of the page's window is needed to see its first save. */
export type SavingPage = { JSON: Pick<JSON, 'stringify'>; Storage: { prototype: Storing } };

/** Waits for the page to save `key` for the first time and adds `set` to it: to the text, and to the page's own object that the
 *  text was made of, so that it holds from then on and not only after the page is opened again. */
function joinFirstSave(page: SavingPage, storage: Storing, key: string, when: object, set: object, log: Log): void {
  const json = page.JSON, proto = page.Storage.prototype, { stringify } = json, { setItem } = proto;
  let last: { from: object; text: string } | null = null, waits = true;
  const watched = function (this: unknown, ...args: Parameters<typeof stringify>): string {
    const text = stringify.apply(json, args), from: unknown = args[0];
    if (waits && has(from, when)) last = { from: from as object, text };
    return text;
  } as typeof stringify;
  const saves = function (this: Storing, k: string, value: string): void {
    if (waits && this === storage && String(k) === key) {
      waits = false;
      // Whoever has wrapped them since keeps ours inside: it only passes on from here.
      if (json.stringify === watched) json.stringify = stringify;
      if (proto.setItem === saves) proto.setItem = setItem;
      try {
        const saved: unknown = JSON.parse(value);
        if (has(saved, when)) {
          if (last?.text === value && !Object.isFrozen(last.from)) Object.assign(last.from, set);
          value = stringify.call(json, { ...(saved as object), ...set });
          log.info('page settings for VR, with the first ones of the page: ' + key);
        }
      } catch (e) { log.error('page settings', e); }
      last = null;
    }
    setItem.call(this, k, value);
  };
  json.stringify = watched;
  proto.setItem = saves;
}

/** `card`: the name of the graphics card, asked for only when a setting depends on it. */
export function applyPageSettings(storage: Storing, settings: readonly PageSetting[], log: Log, card: () => string = () => '', page?: SavingPage): void {
  let name: string | undefined;
  for (const setting of settings) {
    const { key } = setting;
    try {
      if (setting.card && !new RegExp(setting.card, 'i').test(name ??= card())) continue;
      if (typeof setting.set === 'string') {
        const { when, set } = setting as Extract<PageSetting, { set: string }>, own = storage.getItem(key);
        if (own !== null && !when.includes(own)) continue;
        storage.setItem(key, set);
        log.info('page settings for VR: ' + key);
        continue;
      }
      const { when, set, pageFirst } = setting as Exclude<PageSetting, { set: string }>;
      let saved = JSON.parse(storage.getItem(key) ?? 'null') as Record<string, unknown> | null;
      if (saved && pageFirst && page && isOnly(saved, set)) {
        storage.removeItem(key);
        saved = null;
        log.info('page settings for VR: only ours were saved, the page has its first run: ' + key);
      }
      if (saved && !has(saved, when)) continue;
      if (!saved && pageFirst && page) { joinFirstSave(page, storage, key, when, set, log); continue; }
      storage.setItem(key, JSON.stringify({ ...saved, ...set }));
      log.info('page settings for VR: ' + key);
    } catch (e) { log.error('page settings', e); }
  }
}
