// Something has come over the page's game, or gone from it: a menu, most of the time. Reading all of the page tells for sure, and takes a second
// and more on a busy page, for it goes on in small pieces. What lies on top at a few points of the window can be asked at once.
import { PANEL_TAG } from './page-ui';

const POINTS = [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.7], [0.75, 0.7]] as const;
const MANY = 3; // of them: a message in a corner or a name that goes by is no menu

export class Covered {
  private before: Array<Element | null> | null = null;
  constructor(private readonly win: Pick<Window, 'innerWidth' | 'innerHeight' | 'document'>) {}

  /** Is something else on top than the last time? `awaited`: the player has just pressed something that a menu comes with, a small one will do. */
  changed(awaited: boolean): boolean {
    const { innerWidth: w, innerHeight: h, document } = this.win, { before } = this;
    const now = POINTS.map(([x, y], i) => {
      const el = document.elementFromPoint(x * w, y * h);
      return el?.localName === PANEL_TAG ? before?.[i] ?? null : el; // ours comes and goes with the mouse
    });
    const others = before ? now.filter((el, i) => el !== before[i]).length : 0;
    // Few of them have changed: they are kept as they were, or a menu that comes piece by piece would never be one.
    if (before && others && others < (awaited ? 1 : MANY)) return false;
    this.before = now;
    return others > 0;
  }

  reset(): void { this.before = null; }
}
