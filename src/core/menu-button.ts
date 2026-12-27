// Some pages know no key for their menu: there is a small button at the edge of the window, and nothing else. In the headset it is far
// from the eyes and small, so Y presses it: once Escape was sent and nothing came of it, and from then on right away.
import { isOwn } from './page-pointer';
import type { Shown } from './pause';

const PAUSE = /^\s*(?:(?:open|show|toggle)\s+)?(?:the\s+)?(?:game\s+)?(?:pause|пауза)(?:\s+(?:the\s+)?(?:game|menu))?\s*$/iu;
const MENU = /^\s*(?:(?:open|show|toggle)\s+)?(?:the\s+)?(?:game\s+)?(?:menu|settings|options|меню|настройки|menü|einstellungen|paramètres|menú|ajustes|opciones)(?:\s+menu)?\s*$/iu;
const SIGN = /^\s*[☰≡⚙⏸]\uFE0F?\s*$/u;
const WAIT = 900; // ms: our own look at the page's menus comes a few times a second
const LOOKS = 2;
const FEW = 2; // texts
const STEP = 1e-4;
const STILL = 700; // ms without a move of the camera before Y: it stood still already

type Win = Window & typeof globalThis;

/** What a button is called: what is read out for it, or what is written on it. */
const nameOf = (b: Element): string => b.getAttribute('aria-label') || b.textContent?.trim() || b.getAttribute('title') || '';
/** What a button for the pause says once it has paused. */
const GOES_ON = /^\s*(?:(?:play|resume|continue|unpause|go on|продолжить|играть|пуск)(?!\p{L})|[▶⏵⏯])/iu;
/** 2: a pause, 1: a menu, 0: something else. "Main menu" and "Quit" leave the game: not those. */
export const rank = (name: string): number => (PAUSE.test(name) || /^\s*⏸/u.test(name) && SIGN.test(name) ? 2 : MENU.test(name) || SIGN.test(name) ? 1 : 0);

const usable = (win: Win, el: Element): boolean => {
  const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  if (!el.isConnected || r.width < 4 || r.height < 4 || x < 0 || y < 0 || x > win.innerWidth || y > win.innerHeight || el.matches(':disabled')) return false;
  const top = win.document.elementsFromPoint(x, y).find((e) => !isOwn(e));
  return !!top && el.contains(top) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
};

/** The page's own button for its menu, if a mouse could press it now. */
export function findMenuButton(win: Win): HTMLElement | null {
  const all = [...win.document.querySelectorAll<HTMLElement>('button,[role="button"]')].map((b) => ({ b, n: isOwn(b) ? 0 : rank(nameOf(b)) }));
  return all.filter(({ n }) => n > 0).sort((a, b) => b.n - a.n).find(({ b }) => usable(win, b))?.b ?? null;
}

const faded = (win: Win, el: HTMLElement): boolean => {
  const { x, y, width: w, height: h } = el.getBoundingClientRect();
  return el.isConnected && w >= 4 && h >= 4 && x + w / 2 > 0 && y + h / 2 > 0 && x + w / 2 < win.innerWidth && y + h / 2 < win.innerHeight && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
};
/** A button for the pause that is there but not shown: many a strip of buttons fades away while the mouse rests, and in the headset it always does. */
const findFaded = (win: Win): HTMLElement | null =>
  [...win.document.querySelectorAll<HTMLElement>('button,[role="button"]')].find((b) => !isOwn(b) && rank(nameOf(b)) === 2 && faded(win, b)) ?? null;

/** The mouse stirs where that button is, as a player moves it to have the strip back. */
const stir = (win: Win, el: HTMLElement): void => {
  const r = el.getBoundingClientRect(), clientX = r.x + r.width / 2, clientY = r.y + r.height / 2;
  const over = win.document.elementsFromPoint(clientX, clientY).find((e) => !isOwn(e)) ?? win.document.body;
  const at = { bubbles: true, cancelable: true, composed: true, view: win, clientX, clientY, movementX: 1, movementY: 0 };
  over.dispatchEvent(new win.PointerEvent('pointermove', { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  over.dispatchEvent(new win.MouseEvent('mousemove', at));
};

const press = (win: Win, el: HTMLElement): void => {
  const r = el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, view: win, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
  const pointer = { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  el.dispatchEvent(new win.PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
  el.dispatchEvent(new win.MouseEvent('mousedown', { ...at, buttons: 1 }));
  el.dispatchEvent(new win.PointerEvent('pointerup', pointer));
  el.dispatchEvent(new win.MouseEvent('mouseup', at));
  el.dispatchEvent(new win.MouseEvent('click', { ...at, detail: 1 }));
};

export class MenuButton {
  /** It has brought a menu: Y presses it from now on. */
  known: HTMLElement | null = null;
  private asked: { at: number; shown: Shown; stood: boolean; el: HTMLElement | null; /** it was called a pause as it was pressed */ pause?: boolean; /** the button for the pause was faded away as Y was pressed */ faded?: boolean; /** it has faded away again while we waited, and was called back then */ back?: number } | null = null;
  /** Y was pressed while the button was faded away: it is pressed as soon as it is back. */
  private due: number | null = null;
  private readonly vain = new WeakSet<HTMLElement>();
  private place: readonly number[] = [];
  private movedAt = -Infinity;

  constructor(private readonly win: Win, private readonly find: () => HTMLElement | null = () => findMenuButton(win), private readonly can: (el: HTMLElement) => boolean = (el) => usable(win, el), private readonly hid: () => HTMLElement | null = () => findFaded(win), private readonly wake: (el: HTMLElement) => void = (el) => stir(win, el), private readonly gone: (el: HTMLElement) => boolean = (el) => faded(win, el)) {}

  /** There is one, whether Y has pressed it yet or not. */
  get there(): boolean { return !!this.known || !!this.find(); }

  /** Y. True: the button is pressed, and no key is needed. */
  press(): boolean {
    if (!this.known) return false; // the key is on its way, and what comes of it is still to be seen
    if (!this.known.isConnected) this.known = this.find();
    if (!this.known) return false;
    if (!this.can(this.known)) {
      if (!this.gone(this.known)) return false;
      this.due = this.win.performance.now();
      this.wake(this.known);
      return true;
    }
    press(this.win, this.known);
    return true;
  }

  /** Y was pressed and has sent a key. */
  sent(now: number, shown: Shown): void {
    this.asked = null;
    if (shown.menu || this.known) return;
    const el = this.find() ? null : this.hid();
    this.asked = { at: now, shown, stood: now - this.movedAt > STILL, el: null, faded: !!el };
    if (el) this.wake(el);
  }

  /** `pos`: where the game has its camera. 'pressed': nothing came of the key, and the button is pressed. 'known': that has brought a menu. */
  poll(now: number, shown: Shown, pos: readonly number[]): 'pressed' | 'known' | null {
    if (this.place.length !== pos.length || pos.some((v, i) => Math.abs(v - this.place[i]!) > STEP)) this.movedAt = now;
    this.place = [...pos];
    if (this.due !== null) {
      if (this.known && this.can(this.known)) { this.due = null; press(this.win, this.known); } else if (now - this.due > WAIT) this.due = null;
    }
    const { asked } = this;
    if (!asked) return null;
    // A strip that comes back with its button is more to read, and no answer to Y.
    const came = shown.menu || (!asked.faded && Math.abs(shown.texts - asked.shown.texts) > FEW) || !!asked.shown.caught && !shown.caught;
    if (asked.el) {
      if (came || asked.el.getAttribute('aria-expanded') === 'true' || (asked.pause && GOES_ON.test(nameOf(asked.el)))) { this.known = asked.el; this.asked = null; return 'known'; }
      if (now - asked.at > 2 * WAIT && (shown.looks ?? LOOKS) - (asked.shown.looks ?? 0) >= LOOKS) { this.vain.add(asked.el); this.asked = null; }
      return null;
    }
    if (came) { this.asked = null; return null; }
    if (asked.back === undefined) {
      if (now - asked.at < WAIT || (shown.looks ?? LOOKS) - (asked.shown.looks ?? 0) < LOOKS) return null;
      this.asked = null;
      if (!asked.stood && now - this.movedAt > STILL) return null; // it has stopped without a word: that was the pause
    }
    const el = this.find();
    if (!el && asked.faded) { // where our looks are slow the strip is gone again by now
      const away = asked.back === undefined ? this.hid() : null;
      if (away && !this.vain.has(away)) { this.wake(away); this.asked = { ...asked, back: now }; } else if (asked.back !== undefined && now - asked.back > WAIT) this.asked = null;
      return null;
    }
    this.asked = null;
    if (!el || this.vain.has(el)) return null;
    this.asked = { ...asked, at: now, shown, el, faded: false, pause: rank(nameOf(el)) === 2 };
    press(this.win, el);
    return 'pressed';
  }
}

const KEY_HINT = String.raw`[[(]?(?:esc(?:ape)?|p|space|enter|start)?[\])]?`;
/** What goes on with the game that a menu has stopped. "Play" and "Start" may begin a new one: not those. */
const RESUMES = new RegExp(String.raw`^\s*(?:[▶⏵⏯]\uFE0F?\s*)?(?:resume\s+(?:the\s+|your\s+)?(?!music|sound|audio|video|(?:up|down)load)\p{L}+|(?:resume|continue|carry\s+on|unpause|keep)(?:\s+(?:the\s+|your\s+)?(?:game|play|playing|race|match|mission|run|battle|fight))?|(?:back|return)\s+to\s+(?:the\s+)?(?:game|race|match|battle|fight)|продолжить(?:\s+игру)?|вернуться\s+(?:в\s+игру|к\s+игре)|(?:spiel\s+)?fortsetzen|weiterspielen|reprendre|reanudar|continuar|继续(?:游戏)?|再開)\s*${KEY_HINT}\s*$`, 'iu');
export const resumes = (name: string): boolean => RESUMES.test(name) && !/^\s*keep\s*$/iu.test(name);
const SHORT = 40; // letters

/** The button of the page's menu that goes on with the game, if a mouse could press it now. */
export function findResume(win: Win): HTMLElement | null {
  const { document: doc } = win, fits = (e: Element) => !isOwn(e) && (e.textContent?.length ?? 0) < SHORT && resumes(nameOf(e)) && usable(win, e);
  return [...doc.querySelectorAll<HTMLElement>('button,[role="button"],a')].find(fits) ?? [...doc.querySelectorAll<HTMLElement>('div,span,li,p')].find(fits) ?? null;
}

const COMES = 4000; // ms: a menu that is there so soon after Y has come by it

/** Many a page opens its menu when it loses the mouse or hears Escape, and closes it only by a button there. Y presses that one: once its key was sent and
 * the menu stays, and from then on right away. Only in a menu that Y has brought: in the one before the game, "Continue" is something else. */
export class ResumeButton {
  /** It has closed the menu: Y needs no key for that. */
  known = false;
  private opened = -Infinity;
  private ours = false;
  private pressedAt: number | null = null;
  private asked: { at: number; shown: Shown } | null = null;

  constructor(private readonly win: Win, private readonly find: () => HTMLElement | null = () => findResume(win)) {}

  /** Y was pressed, or has sent another key. Called before the page hears of it: `shown` is from our last look, and on a slow page the menu may have
   * closed since. Without its button there now, this Y opens it anew, and what it opens must not be closed for the player. */
  sent(now: number, shown: Shown): void {
    if (!shown.menu || (this.ours && !this.find())) { this.opened = now; this.ours = false; }
    this.asked = shown.menu && this.ours ? { at: now, shown } : null;
  }

  /** Y. True: the button is pressed, and no key is needed. */
  press(): boolean { return this.known && this.ours && this.click(); }

  /** True once: the key has left the menu as it was, and the button is pressed. */
  poll(now: number, shown: Shown): boolean {
    if (!shown.menu) { if (this.pressedAt !== null) this.known = now - this.pressedAt < COMES; this.ours = false; this.pressedAt = this.asked = null; return false; }
    if (now - this.opened < COMES) this.ours = true;
    const { asked } = this;
    if (!asked) return false;
    if (Math.abs(shown.texts - asked.shown.texts) > FEW || (shown.caught && !asked.shown.caught)) { this.asked = null; return false; } // a page of the menu has closed, or the game goes on
    if (now - asked.at < WAIT || (shown.looks ?? LOOKS) - (asked.shown.looks ?? 0) < LOOKS) return false;
    if (!this.click()) return false;
    this.pressedAt = now;
    return true;
  }

  private click(): boolean {
    this.asked = null;
    const el = this.find();
    if (!el) return false;
    press(this.win, el);
    return true;
  }
}
