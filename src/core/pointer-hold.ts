// An element of the page may hold the pointer while a button is down (setPointerCapture): a slider or a row of cards then hears of moves
// outside it, and many ask hasPointerCapture() before they follow. The browser holds only a real mouse and says no to ours, so ours is held
// here, from the press to the release and no longer.
type Win = Window & typeof globalThis;
const ID = 1;

export class PointerHold {
  private by: Element | null = null;
  private told: Element | null = null;
  /** What held it right after the press: the click goes there, too, as in a browser. */
  private early: Element | null = null;
  private restore: (() => void) | null = null;
  private constructor(private readonly win: Win) {}

  private static readonly all = new WeakMap<Window, PointerHold>();
  /** There is one mouse in a window, whoever moves it. */
  static of(win: Win): PointerHold {
    let hold = this.all.get(win);
    if (!hold) this.all.set(win, hold = new PointerHold(win));
    return hold;
  }

  /** Sends an event of the pointer and the one of the mouse that goes with it. */
  send(el: Element, pointer: PointerEvent, mouse?: MouseEvent): void {
    const { type } = pointer, down = type === 'pointerdown', up = type === 'pointerup' || type === 'pointercancel';
    if (down) this.start();
    this.tell();
    const to = this.target(el);
    to.dispatchEvent(pointer);
    if (down) this.early = this.by;
    if (mouse) to.dispatchEvent(mouse);
    if (up) this.stop();
  }

  /** Where the click after a press on `el` goes. */
  clicked(el: Element): Element {
    const { early } = this;
    this.early = null;
    return early?.isConnected && early.contains(el) ? early : el;
  }

  private target(el: Element): Element {
    if (this.by && !this.by.isConnected) this.by = null;
    return this.by ?? el;
  }

  /** The page hears of a change before the next event, not while it asks for it. */
  private tell(): void {
    const { by, told } = this;
    if (by === told) return;
    this.told = by;
    const say = (el: Element, type: string) => el.dispatchEvent(new this.win.PointerEvent(type, { bubbles: true, composed: true, view: this.win, pointerId: ID, pointerType: 'mouse', isPrimary: true }));
    if (told) say(told.isConnected ? told : this.win.document.documentElement, 'lostpointercapture');
    if (by) say(by, 'gotpointercapture');
  }

  private start(): void {
    if (this.restore) return;
    const { win } = this, self = this, proto = win.Element.prototype;
    const { setPointerCapture: set, releasePointerCapture: release, hasPointerCapture: has } = proto;
    const ours = {
      setPointerCapture(this: Element, id: number) { if (id !== ID) set.call(this, id); else if (this.isConnected) self.by = this; else set.call(this, id); },
      releasePointerCapture(this: Element, id: number) { if (id !== ID) release.call(this, id); else if (self.by === this) self.by = null; },
      hasPointerCapture(this: Element, id: number) { return id === ID ? self.by === this : has.call(this, id); },
    };
    Object.assign(proto, ours);
    // The real mouse is back before ours was let go.
    const real = (e: Event) => { if (e.isTrusted) this.stop(); };
    win.addEventListener('pointerdown', real, true);
    this.restore = () => {
      win.removeEventListener('pointerdown', real, true);
      const back = { setPointerCapture: set, releasePointerCapture: release, hasPointerCapture: has } as const;
      for (const k of Object.keys(back) as (keyof typeof back)[]) if (proto[k] === ours[k]) (proto as unknown as Record<string, unknown>)[k] = back[k];
    };
  }

  private stop(): void {
    this.by = null;
    this.tell();
    this.restore?.();
    this.restore = null;
  }
}
