// Some games open another page for the race itself: "Quick Race" is a link. No headset session lives through that, and the browser wants
// a press from the player before it gives the next one. So the new page remembers that the player was in VR, and any press on it goes back in.
// The same for a player who asks for VR on a title or a form with a name, before there is a world: the press that starts the game opens it.
import { READY } from './start-advice';

const KEY = 'tab2vr.back';
const FRESH_MS = 60_000; // from one page to the next
const WAIT_MS = 180_000; // for the game to load, and for the press
const ASKED_MS = 600_000; // to type a name, choose, and load
const LOOK_MS = 100;
const NEVER_MS = 3000; // a page may look hopeless for a moment while it loads
export const BACK = 'Another page of the game has opened: click anywhere to go back into VR';
export const OTHER_KIND = 'The game has started, and draws in another way than its title, so VR had to close: click anywhere to open VR again';
export const ASKED = 'VR will open when the 3D world is there: start the game here as usual, then put on the headset';
export const ASKED_READY = 'The 3D world is there: click anywhere to open VR';

type Win = Window & typeof globalThis;

/** `at`: what the page before has left. Was that just now? */
export function justLeft(at: string | null, now: number): boolean {
  const ago = at ? now - Number(at) : NaN;
  return ago >= 0 && ago < FRESH_MS;
}

/** Something to write in, such as a name. */
export function isText(at: EventTarget | null | undefined): boolean {
  const e = at as HTMLInputElement | null | undefined;
  if (e?.localName === 'input') return !/^(button|submit|reset|image|checkbox|radio|range|color|file|hidden)$/.test(e.type);
  return e?.localName === 'textarea' || !!e?.isContentEditable;
}
/** A game may leave the field where it was, and only make it invisible. */
const isSeen = (e: Element): boolean => e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true;

export class WayBack {
  private until = 0;
  private asked = false;
  private starts = false;
  private why = BACK;
  /** `ready`: is there something to go into; `own`: the tag of our panel, its buttons do what they say. */
  constructor(private readonly win: Win, private readonly ready: () => boolean, private readonly enter: () => void, private readonly own: string) {
    const at = this.storage((s) => { const v = s.getItem(KEY); s.removeItem(KEY); return v; });
    if (!justLeft(at, Date.now())) return;
    this.wait(WAIT_MS);
  }

  private readonly press = (e: PointerEvent): void => {
    if (!this.waits) return this.stop();
    if (!e.isTrusted || e.button !== 0) return;
    const own = (e.target as Element | null)?.localName === this.own, name = isText(e.composedPath()[0]);
    if (!own) this.starts = !name;
    if (!this.ready() || name || (own && this.asked)) return;
    this.stop();
    if (!own) this.enter();
  };

  /** Letters of a name are presses for the browser, too: they start nothing, Enter after them does. */
  private readonly key = (e: KeyboardEvent): void => {
    if (!e.isTrusted || e.isComposing || /^(Tab|Shift|Control|Alt|Meta|Escape)$/.test(e.key) || (e.target as Element | null)?.localName === this.own) return;
    this.starts = e.key === 'Enter' || !isText(e.composedPath()[0]);
  };

  private wait(ms: number): void {
    this.stop();
    this.until = this.win.performance.now() + ms;
    this.win.addEventListener('pointerdown', this.press, true);
  }

  /** VR had to close, the next press opens it again. `why`: for the panel. */
  again(why: string): void { this.wait(WAIT_MS); this.why = why; }

  private stop(): void {
    this.until = 0;
    this.why = BACK;
    this.asked = false;
    this.win.removeEventListener('pointerdown', this.press, true);
    this.win.removeEventListener('keydown', this.key, true);
  }

  /** The player has asked for VR, and there is nothing to go into yet. */
  get asks(): boolean { return this.asked && this.waits; }

  /** `may`: can there still be something to go into? */
  ask(may: () => boolean): void {
    this.wait(ASKED_MS);
    this.asked = true;
    this.win.addEventListener('keydown', this.key, true);
    // The press on Enter VR itself is enough for a page that only loads, not for one that waits for a name.
    this.starts = ![...this.win.document.querySelectorAll('input,textarea')].some((e) => isText(e) && isSeen(e));
    let hoped = this.win.performance.now();
    const until = this.until, look = () => {
      if (!this.asks || this.until !== until) return;
      const ready = this.ready(), now = this.win.performance.now();
      if (ready || may()) hoped = now; else if (now - hoped > NEVER_MS) return this.stop();
      // A world is often there only seconds after the press that starts the game, or after Enter in a form: that press still counts for the browser.
      if (ready && this.starts && this.win.navigator.userActivation?.isActive && !this.writes) { this.stop(); this.enter(); } else this.win.setTimeout(look, LOOK_MS);
    };
    look();
  }

  /** The player is in the middle of a name: a world may be there behind the form already. */
  private get writes(): boolean {
    let e = this.win.document.activeElement;
    while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
    return isText(e) && isSeen(e as Element);
  }

  forget(): void { this.stop(); }

  private get waits(): boolean { return this.win.performance.now() < this.until; }

  /** The page goes away. `inVr`: with the player in VR; or on the way back there, when one page only leads to the next. */
  leaves(inVr: boolean): void { if (inVr || this.waits) this.storage((s) => s.setItem(KEY, String(Date.now()))); }

  /** What the panel says instead of `usual`. */
  advice(usual: string): string { return this.asks ? (this.ready() ? ASKED_READY : ASKED) : usual === READY && this.waits ? this.why : usual; }

  /** Of this tab only. Some pages may not have one. */
  private storage<T>(use: (s: Storage) => T): T | null { try { return use(this.win.sessionStorage); } catch { return null; } }
}
