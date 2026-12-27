// A page may pull its camera aside for a moment, and not what the mouse has aimed at: under a crowd of enemies the view goes down, and blows
// still go where the player had looked. Mixed with the mouse's own view, such a camera answers the mouse only in part, and whoever wants to
// bring it back to the hand turns the aim far past it. The kick of a gun is something else: there the mouse works in full, and has to pull back.
// The two are told apart by that alone: how far the camera goes for a move of the mouse. A page's own pull is smooth and the hand moves
// smoothly, too, so neither says much about it. What is sent to bring the camera back therefore goes with two frames of four only, and only
// what the camera does from frame to frame counts. While it is pulled, the mouse goes a hair to and fro: so its end shows also with a still hand.
// A camera that follows the mouse late answers a frame's move only in part, too, but does the rest in the next one: there nothing is told.
// One that does nothing at once and all of it a whole frame or two later is no such camera: the page only shows its view that much later. Then
// each move is held against what the camera does that many frames after it.
// A page that only turns less while the player takes aim does not move its camera by itself.
// Nor does one that has kept the mouse from the player for a blow of its own, and gives it back little by little: it turns less both ways, and
// just as much. It aims where its camera looks, however far that is from the hand, and is brought there at once.

const FELT = 0.0015; // radians: a smaller move says nothing about how much the camera turns for it
const ODD = 0.0035; // the camera is this far from where the mouse has sent it: something is going on
const PULLED = 0.015; // so far it has gone by itself, beside what it does for the mouse
const LOOKS = 14; // frames to judge by
const LEAST = 5; // to judge at all
const SURE = 2; // times the likely error
const WEAK = 0.65, FULL = 0.8;
const NONE = 0.3; // it hardly answers: no page takes aim that finely
const ALIKE = 0.15; // so near to each other are the two ways of a page that turns less
const REST = 0.05, SHARE = 0.3; // the camera does so much of a move, or of what it does at once, only in the frame after: it follows late
const GENTLY = 0.007; // radians a frame, until it is known what goes on: what turns out to be wrong has not gone far then
const FAST = 0.035; // the same once it is known that the mouse works, or nothing shows after so many frames:
const WAIT = 16;
const AGREED = 8; // frames in a row that say the mouse works in full: only then the aim is taken to be where the camera is
const CALM = 20; // frames without anything odd
const DOUBT = 60; // frames in which nothing shows that it is still pulled: a gun that kicks looks like that
const LONGEST = 6000; // ms by the page's own clock:
const STEP = 50; // it goes this much a frame at most, as pages do that would not jump after a slow one
const SWAY = 0.0017; // radians, to and fro: a tenth of a degree
const LATEST = 2, SHOWS = 0.15; // frames that a view may be behind; the camera does at least so much of a move in one of them
const AHEAD = 6, MOST = 12; // frames that say it is another one than was thought, and how many of them count
const SHORT = 8; // frames that show whether the view turns alike both ways
const FAR = 0.17, THERE = 0.05; // radians from the hand: only then the aim has to be brought back at once; and until it is so near
const HASTE = 0.45; // of the way in a frame, in two frames of four
const SOON = 0.3; // the same when nobody knows yet how late the camera follows
const LOUD = 0.006; // radians, to and fro, while the aim is nowhere near the hand: it has to show soon when the mouse works again
const TRAILS = 20, NEAR = 4; // frames that show a camera which follows late, and how many of its moves it is behind at most

export class PagePull {
  private last: number | null = null;
  /** where the mouse has turned the view, whatever the camera shows */
  private meant = 0;
  /** what was sent, and what the camera did, frame by frame, since something is going on */
  private seen: Array<[sent: number, by: number]> = [];
  /** the same, whatever goes on */
  private rows: Array<[sent: number, by: number]> = [];
  /** the other of the two ways that the view turns: a page that turns less does so both ways, one that pulls its camera down does not */
  other: PagePull | null = null;
  /** How far the camera turns for a move of one radian. Moves are in radians by the page's own measure already, so it is one until the page shows otherwise. */
  private usual = 1;
  private odd = false;
  /** The page has pulled its camera before: the next time it may look just where it is pulled to, and does not seem to move by itself. */
  private pulls = false;
  /** since something is going on: what was sent, and how far the camera went */
  private all = { sent: 0, by: 0 };
  private quiet = 0;
  private since = 0;
  private doubt = 0;
  /** how far the camera has gone lately from where the mouse has sent it */
  private slip = 0;
  private time = 0;
  private now = 0;
  private until = 0;
  private known = false;
  /** what the last frames said, one after the other: above zero that the mouse works in full, below that it does not */
  private twice = 0;
  private count = 0;
  private trails = 0;
  /** what was sent in the last frames, the newest first */
  private line: number[] = [];
  /** so many frames after a move the camera shows it */
  private late = 0;
  /** for each number of frames: how many have said lately that it is this one */
  private votes = [0, 0, 0];
  /** The page has its camera pulled aside now. */
  held = false;
  /** The aim is far from the hand, and it is known that it is where the camera looks. */
  free = false;
  /** That is known from a question alone, and not how late the camera follows. */
  private fresh = false;
  /** For so many frames the page has had its camera pulled aside the other way; more than `SHORT`: and this way it has answered since. */
  private heard = 0;
  /** how much of a move the view does just now, both ways */
  private part = 1;
  /** how far the hand was from the aim the last time */
  private away = 0;

  /** It has just been seen that the page follows the mouse: its camera is where it aims, however far the hand has gone from there meanwhile. */
  trust(): void { this.free = this.fresh = true; this.away = Infinity; }

  /** The hand was away, or the player took aim. How much the camera turns usually is as it was. */
  reset(): void { this.free = this.fresh = false; this.away = 0; this.last = null; this.rows = []; this.line = []; this.calm(); }

  /** Once a frame. `view`: where the page's camera looks; `sent`: how far the mouse was to turn it since the last time. Returns where the page aims. */
  poll(view: number, sent: number, now: number): number {
    this.line = [sent, ...this.line.slice(0, LATEST + LOOKS)];
    const aim = this.told(view, this.line[this.late] ?? 0, now);
    return this.held ? aim + this.usual * this.line.slice(0, this.late).reduce((a, x) => a + x, 0) : aim; // with what is sent already, and not yet to be seen
  }

  private told(view: number, sent: number, now: number): number {
    const by = view - (this.last ?? view), first = this.last === null;
    this.last = view;
    this.time += Math.min(STEP, now - this.now);
    this.now = now;
    this.count++;
    if (first) return this.meant = view;
    const due = this.usual * sent;
    this.meant += due;
    this.seen = [...this.seen.slice(1 - LOOKS), [sent, by]];
    this.rows = [...this.rows.slice(1 - LOOKS), [sent, by]];
    if (this.isLater()) return this.held ? this.meant : this.meant = view;
    if (this.trails >= TRAILS) return this.meant = view;
    if (this.free || this.held || this.other?.held || Math.abs(this.away) > FAR) {
      const alike = this.bothWays();
      if (this.free ? alike === false || Math.abs(this.away) < THERE : alike) {
        this.free = !this.free;
        this.fresh = false;
        this.calm();
      }
      if (this.free) return this.meant = view;
    }
    this.slip = this.slip * 0.8 + by - due;
    const strange = Math.abs(this.slip) >= ODD;
    if (!this.odd) {
      if (!strange) return this.meant = view;
      this.odd = true;
      this.all = { sent: 0, by: 0 };
      this.known = false;
      this.since = 0;
      this.twice = 0;
      this.seen = this.seen.slice(-3);
    }
    this.quiet = strange ? 0 : this.quiet + 1;
    this.since++;
    this.all.sent += sent;
    this.all.by += by;
    const { much, rest, off } = this.answer(), slow = Math.max(REST, SHARE * much), prompt = rest + off < slow, says = much - off > this.usual * (this.held ? WEAK : FULL) ? 1 : prompt && much + off < this.usual * WEAK ? -1 : 0;
    this.twice = says && (says * this.twice > 0 ? this.twice + says : says);
    const weak = this.twice <= -2, full = this.twice >= 2;
    if (!this.held) this.trails = Math.max(0, this.trails + (rest - off > slow && Math.abs(view - this.meant) < NEAR * Math.max(...this.seen.map(([x]) => Math.abs(x))) ? 3 : rest - off > slow ? 1 : prompt ? -3 : 0));
    if (this.trails >= TRAILS) { this.calm(); return this.meant = view; }
    if (this.held) {
      if (this.time >= this.until && off < much && much > this.usual * NONE) this.usual = much; // no pull lasts that long: it turns less from now on
      else if (!full && (this.doubt = says < 0 ? 0 : this.doubt + 1) < DOUBT) return this.meant;
      else if (full) this.pulls = true;
      this.calm();
    } else if (weak && (Math.abs(this.all.by - much * this.all.sent) > PULLED || much < this.usual * NONE || this.pulls || !this.alike(much))) {
      this.held = true;
      this.doubt = 0;
      this.until = this.time + LONGEST;
      return this.meant;
    } else if (weak && this.seen.length === LOOKS) { // it turns less, that is all
      this.usual = much;
      this.calm();
    } else if (full) { // the mouse works: wherever the camera is, the aim is there
      if (much - off > this.usual / WEAK) this.usual = Math.min(1, much);
      this.known = true;
      if (this.twice >= AGREED) { this.meant = view; this.all = { sent: 0, by: 0 }; }
      if (this.quiet > CALM) this.calm();
    }
    // Not decided yet. Nothing has come of it if the camera is where it was sent.
    else if (Math.abs(view - this.meant) < ODD / 2) this.calm();
    return view;
  }

  /** What to send to bring the page's aim to the hand, `away` radians from it: `share` of that. */
  send(away: number, share: number): number {
    const now = this.count & 2, back = away * share;
    this.away = away;
    if (this.free) return now ? ((this.fresh ? SOON : HASTE) * away) / this.part : 0;
    const { other } = this, lost = other && (this.held ? other.held : Math.abs(away) < FAR && (Math.abs(other.away) > FAR || (other.held && this.heard <= SHORT)));
    if (!other?.held) this.heard = 0;
    else if (this.heard < SHORT) this.heard++;
    else if (this.heard === SHORT) { const { much, off } = this.answer(this.rows.slice(-SHORT)); if (much - off > this.usual * WEAK) this.heard++; }
    const sway = lost ? LOUD : this.held ? SWAY : 0, extra = now ? sway : -sway;
    if (this.held || !this.odd) return back + extra;
    const most = this.known || this.since > WAIT ? FAST : GENTLY;
    return (now ? Math.max(-most, Math.min(most, 2 * back)) : 0) + extra;
  }

  private calm(): void { this.odd = this.held = false; this.quiet = this.slip = 0; this.seen = []; }

  /** Whether the camera shows a move in another frame than was thought. What it did is then held against the right ones. */
  private isLater(): boolean {
    const { votes } = this;
    for (let late = 0; late <= LATEST; late++) {
      const { much, rest, off } = this.answer(this.shifted(late)), so = much - off > this.usual * SHOWS && Math.abs(rest) + off < much * SHARE;
      if (!so) continue;
      this.trails = Math.max(0, this.trails - 3);
      for (let i = 0; i <= LATEST; i++) votes[i] = Math.max(0, Math.min(MOST, votes[i]! + (i === late ? 1 : -1)));
    }
    const to = votes.indexOf(Math.max(...votes));
    if (votes[to]! < votes[this.late]! + AHEAD) return false;
    this.rows = this.shifted(to);
    this.late = to;
    this.trails = this.twice = 0;
    if (this.held) this.seen = this.rows; else this.calm();
    return true;
  }

  private shifted(late: number): Array<[sent: number, by: number]> {
    return this.rows.map(([, by], i) => [this.line[this.rows.length - 1 - i + late] ?? 0, by]);
  }

  /** Whether the view has answered the mouse lately, and as much one way as the other. Null: it does not show. */
  private bothWays(): boolean | null {
    const { other } = this;
    if (!other || other.late !== this.late) return null;
    const a = this.answer(this.rows.slice(-SHORT)), b = other.answer(other.rows.slice(-SHORT));
    if (!(a.off < ALIKE && b.off < ALIKE)) return null;
    if (Math.min(a.much, b.much) < NONE || Math.abs(a.much - b.much) > ALIKE) return false;
    this.part = Math.min(1, (a.much + b.much) / 2);
    return true;
  }

  /** The view turns that much less the other way, too. */
  private alike(much: number): boolean {
    const { other } = this;
    if (!other) return true;
    const its = other.answer(other.rows), share = much / this.usual;
    return Math.abs((its.off < ALIKE ? its.much : other.usual) - share) < ALIKE;
  }

  /** How far the camera goes for a move of one radian, at once and in the frame after it, and how wrong both may be. */
  private answer(seen = this.seen): { much: number; rest: number; off: number } {
    const bend = (i: number, k: 0 | 1) => seen[i]![k] - (seen[i - 1]![k] + seen[i + 1]![k]) / 2;
    let n = 0, aa = 0, ab = 0, bb = 0, ay = 0, by = 0, yy = 0;
    for (let i = 2; i < seen.length - 1; i++) {
      const a = bend(i, 0), b = bend(i - 1, 0), y = bend(i, 1);
      n++; aa += a * a; ab += a * b; bb += b * b; ay += a * y; by += b * y; yy += y * y;
    }
    const part = aa * bb - ab * ab, least = n * FELT * FELT;
    if (n < LEAST || part < least * Math.max(aa, bb)) return { much: this.usual, rest: 0, off: Infinity };
    const much = (ay * bb - by * ab) / part, rest = (by * aa - ay * ab) / part;
    const left = Math.max(0, yy - much * ay - rest * by) / (n - 2);
    return { much, rest, off: SURE * Math.sqrt((left * Math.max(aa, bb)) / part) };
  }
}
