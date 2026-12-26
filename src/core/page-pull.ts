// A page may pull its camera aside for a moment, and not what the mouse has aimed at: under a crowd of enemies the view goes down, and blows
// still go where the player had looked. Mixed with the mouse's own view, such a camera answers the mouse only in part, and whoever wants to
// bring it back to the hand turns the aim far past it. The kick of a gun is something else: there the mouse works in full, and has to pull back.
// The two are told apart by that alone: the camera goes where the mouse did not send it, and from then on turns less for the same mouse.
// A page that only turns less while the player takes aim does not move its camera by itself.

const FELT = 0.0015; // radians: a smaller move says nothing about how much the camera turns for it
const ODD = 0.0035; // the camera is this far from where the mouse has sent it: something is going on
const PULLED = 0.015; // so far it has gone by itself, against the mouse or without it
const LOOKS = 10; // moves to judge by
const AGAIN = 5; // the same once it is held: taking back what was sent shows whether that was right
const EVEN = 0.15; // the usual answers differ by this share at most, or the page's camera is no measure
const ENOUGH = 40; // moves: no end of it, and no even answers
const WEAK = 0.75, FULL = 0.9;
const BACK = 0.01, RESTED = 5; // frames
const LONGEST = 6000; // ms by the page's own clock:
const STEP = 50; // it goes this much a frame at most, as pages do that would not jump after a slow one

export class PagePull {
  private last: number | null = null;
  /** where the mouse has turned the view, whatever the camera shows */
  private meant = 0;
  private answers: number[] = [];
  /**
   * How far the camera turns for a move of one radian, null: not known, or not the same each time. A move is in radians by the page's own
   * measure already, so one is taken for usual until the page shows otherwise: the first pull may come before the hand has moved much.
   */
  private usual: number | null = 1;
  private odd = false;
  private alone = 0;
  private near = 0;
  private moves = 0;
  private time = 0;
  private now = 0;
  private until = 0;
  /** It is certain that the camera answers the mouse only in part. */
  private certain = false;
  private still = 0;
  /** The page has its camera pulled aside now. */
  held = false;

  /** The hand was away, or the player took aim. How much the camera turns usually is as it was. */
  reset(): void { this.last = null; this.calm(); }

  /** Once a frame. `view`: where the page's camera looks; `sent`: how far the mouse was to turn it since the last time. Returns where the page aims. */
  poll(view: number, sent: number, now: number): number {
    const by = view - (this.last ?? view), first = this.last === null;
    this.last = view;
    this.time += Math.min(STEP, now - this.now);
    this.now = now;
    if (first) return this.meant = view;
    if (Math.abs(sent) >= FELT) { this.answers = [...this.answers.slice(1 - LOOKS), by / sent]; this.moves++; }
    const { usual } = this, full = this.answers.length === LOOKS;
    if (usual === null) {
      if (full) this.learn();
      return this.meant = view;
    }
    const due = usual * sent;
    this.meant += due;
    if (!this.odd) {
      if (Math.abs(by - due) < ODD) return this.meant = view;
      this.odd = true;
      this.alone = this.moves = 0;
      this.answers = this.answers.slice(-1);
      if (Math.abs(sent) < FELT) this.answers = [];
    }
    this.alone += by - Math.max(Math.min(0, due), Math.min(Math.max(0, due), by));
    if (this.held) {
      this.near = Math.abs(view - this.meant) < BACK ? this.near + 1 : 0;
      const told = this.answers.length >= AGAIN && this.even(usual), full = told && this.share(0.5) > usual * FULL;
      this.certain ||= told && this.weak(usual);
      this.still = Math.abs(sent) < FELT && Math.abs(by) < FELT ? this.still + 1 : 0;
      if (this.near >= RESTED || this.time >= this.until || full) this.calm();
      else if (this.certain || this.still < RESTED) return this.meant;
      else { this.held = false; this.answers = []; this.moves = 0; } // it stands there: bringing it back to the hand will tell
    } else if (this.answers.length === LOOKS && (this.even(usual) || this.weak(usual) || this.moves > ENOUGH)) {
      const weak = this.weak(usual);
      if (weak && Math.abs(this.alone) > PULLED) {
        this.held = true;
        this.near = this.still = 0;
        this.certain = false;
        this.answers = [];
        this.until = this.time + LONGEST;
        return this.meant;
      }
      // It turns less from now on, that is all; or more: what was taken for usual was learnt while the page pulled.
      if (weak || (this.even(usual) && this.share(0.5) * WEAK > usual)) this.usual = null;
      else if (this.even(usual)) this.usual = this.share(0.5);
      this.calm();
    }
    // Not decided yet. Nothing has come of it if the camera is where it was sent.
    else if (Math.abs(view - this.meant) < ODD / 2) this.calm();
    return view;
  }

  private calm(): void { this.odd = this.held = false; this.alone = this.near = 0; this.answers = []; }
  private share(part: number): number { return [...this.answers].sort((a, b) => a - b)[Math.floor(part * (this.answers.length - 1))]!; }
  private even(of: number): boolean { return this.share(0.8) - this.share(0.2) < of * EVEN; }
  private weak(usual: number): boolean { return this.share(0.5) < usual * WEAK && this.share(1) < usual * FULL; }
  private learn(): void {
    const middle = this.share(0.5);
    if (middle > 0.05 && this.even(middle)) this.usual = middle;
  }
}
