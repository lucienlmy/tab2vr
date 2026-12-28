// Some games open another page for the race itself: "Quick Race" is a link. No headset session lives through that, and the browser wants
// a press from the player before it gives the next one. So the new page remembers that the player was in VR, and any press on it goes back in.
// The same for a player who asks for VR on a title or a form with a name, before there is a world: the press that starts the game opens it.
import { READY } from './start-advice';

const KEY = 'tab2vr.back';
const FRESH_MS = 60_000; // from one page to the next
const WAIT_MS = 180_000; // for the game to load, and for the press
const ASKED_MS = 600_000; // to type a name, choose, and load
const LOOK_MS = 100;
export const BACK = 'Another page of the game has opened: click anywhere to go back into VR';
export const ASKED = 'VR will open when the 3D world is there: start the game here as usual, then put on the headset';
export const ASKED_READY = 'The 3D world is there: click anywhere to open VR';

type Win = Window & typeof globalThis;

/** `at`: what the page before has left. Was that just now? */
export function justLeft(at: string | null, now: number): boolean {
  const ago = at ? now - Number(at) : NaN;
  return ago >= 0 && ago < FRESH_MS;
}

export class WayBack {
  private until = 0;
  private asked = false;
  private ownPress = -Infinity;
  /** `ready`: is there something to go into; `own`: the tag of our panel, its buttons do what they say. */
  constructor(private readonly win: Win, private readonly ready: () => boolean, private readonly enter: () => void, private readonly own: string) {
    const at = this.storage((s) => { const v = s.getItem(KEY); s.removeItem(KEY); return v; });
    if (!justLeft(at, Date.now())) return;
    this.wait(WAIT_MS);
  }

  private readonly press = (e: PointerEvent): void => {
    if (!this.waits) return this.stop();
    if (!e.isTrusted || e.button !== 0) return;
    const own = (e.target as Element | null)?.localName === this.own;
    if (own) this.ownPress = this.win.performance.now();
    if (!this.ready() || (own && this.asked)) return;
    this.stop();
    if (!own) this.enter();
  };

  private wait(ms: number): void {
    this.stop();
    this.until = this.win.performance.now() + ms;
    this.win.addEventListener('pointerdown', this.press, true);
  }

  private stop(): void { this.until = 0; this.asked = false; this.win.removeEventListener('pointerdown', this.press, true); }

  /** The player has asked for VR, and there is nothing to go into yet. */
  get asks(): boolean { return this.asked && this.waits; }

  ask(): void {
    this.wait(ASKED_MS);
    this.asked = true;
    this.ownPress = -Infinity;
    const until = this.until, look = () => {
      if (!this.asks || this.until !== until) return;
      // A world is often there only seconds after the press that starts the game, or after Enter in a form: that press still counts for the browser.
      if (this.ready() && this.win.navigator.userActivation?.isActive && this.win.performance.now() - this.ownPress > 6000) { this.stop(); this.enter(); } else this.win.setTimeout(look, LOOK_MS);
    };
    look();
  }

  forget(): void { this.stop(); }

  private get waits(): boolean { return this.win.performance.now() < this.until; }

  /** The page goes away. `inVr`: with the player in VR; or on the way back there, when one page only leads to the next. */
  leaves(inVr: boolean): void { if (inVr || this.waits) this.storage((s) => s.setItem(KEY, String(Date.now()))); }

  /** What the panel says instead of `usual`. */
  advice(usual: string): string { return this.asks ? (this.ready() ? ASKED_READY : ASKED) : usual === READY && this.waits ? BACK : usual; }

  /** Of this tab only. Some pages may not have one. */
  private storage<T>(use: (s: Storage) => T): T | null { try { return use(this.win.sessionStorage); } catch { return null; } }
}
