// A page may show its world beside its menu, not behind it: a garage with the car on the left and its numbers on the right. It does so with a
// canvas that is only a part of the window, or with a lens whose middle is not the middle of the picture. In the headset the world has no edge,
// and the camera would look at the middle of the menu: the car would stand under the buttons, and not where the page has left a place for it.
// So while a menu is shown, the player is turned so far that the page's camera looks at the place on the menu where it does on the flat screen.
type Box = Pick<DOMRect, 'left' | 'width' | 'height'>;

const LEAST = 0.03; // of the window: less is a scrollbar, or a picture shaken to smooth its edges
const SMALL = 100; // pixels: no picture of a world
const STEADY = 400; // ms: menus come and go, and the world must not jump along with each

/** How far to the left the player is to be turned, radians. `lens`: the page's projection matrix. `menu`: all of the window in the headset, meters. */
export function asideOf(box: Box, window: number, lens: ArrayLike<number>, menu: { width: number; distance: number }): number {
  if (box.width < SMALL || box.height < SMALL || !(window > 0)) return 0;
  const shift = lens[11] === -1 && Math.abs(lens[8]!) < 1 ? lens[8]! : 0;
  const at = (box.left + (box.width * (1 - shift)) / 2) / window - 0.5;
  if (!(Math.abs(at) > LEAST) || Math.abs(at) > 0.5) return 0;
  return Math.atan((at * menu.width) / menu.distance);
}

/** Takes a new turn only when it has been asked for long enough, but the first one at once. */
export class MenuAside {
  now = 0;
  private asked = 0;
  private since = 0;
  private first = true;

  /** True when the player has to be turned in another way than before. */
  poll(asked: number, now: number): boolean {
    if (Math.abs(asked - this.asked) > 0.005) { this.asked = asked; this.since = now; }
    if (this.asked === this.now || (!this.first && now - this.since < STEADY)) return false;
    this.first = false;
    this.now = this.asked;
    return true;
  }
}
