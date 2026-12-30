// How long the reading of the page may hold it up at a time. A busy page serves a timer only once in a frame: a piece of 1 ms each
// makes a second and more out of 40 ms of work. During play that does no harm, and every ms more would cost frames; only where frames take long
// anyway a piece takes its small part of them, or numbers and names would be seconds behind. But when the player has just
// pressed something in a menu, or the page has let go of the mouse, he waits for our screen: then a piece grows with the time that we have waited for it.

const PIECE = 1, LONGEST = 5; // ms
const SHARE = 0.2; // of the time: what we take as well when all timers come at once
const SLOW = 0.05; // of the time: during play below 50 frames a second, and also more than 5 ms for the first reading
const RUSH = 1000, RUSHED = 16, RUSHED_SHARE = 0.5, RUSHED_LONGEST = 60; // ms: a menu has come over the game. A few frames of a game that stands still are nothing to a second without it
const HURRY = 2500; // ms: a menu fades out, and is read twice after that

export class ReadingPace {
  private until = -Infinity;
  private left = 0;
  private rushed = -Infinity;
  private pressed = -Infinity;

  /** The page is about to look different, and the player waits for it. */
  hurry(now: number): void { this.until = now + HURRY; this.pressed = now; }

  /** Something has come over the game, and there is nothing of it on our screen yet. */
  rush(now: number): void { this.rushed = now + RUSH; this.until = now + HURRY; }
  /** It is on our screen now. */
  calm(): void { this.rushed = -Infinity; }
  hurried(now: number): boolean { return now < this.until; }
  /** When the player has last pressed something that a menu comes with, null: too long ago. What comes over the game by itself is no such thing. */
  asked(now: number): number | null { return now < this.pressed + HURRY ? this.pressed : null; }

  /** ms for the piece that begins now. `first`: there is nothing on our screen yet, and on a very slow page it stayed so for a minute. */
  piece(now: number, first = false): number {
    if (now < this.rushed) return Math.min(RUSHED_LONGEST, Math.max(RUSHED, (now - this.left) * RUSHED_SHARE));
    const waited = now - this.left;
    if (!first && now >= this.until) return Math.min(LONGEST, Math.max(PIECE, waited * SLOW));
    return Math.min(first ? Math.max(LONGEST, waited * SLOW) : LONGEST, Math.max(PIECE, waited * SHARE));
  }

  /** A piece has ended, or a reading begins. */
  ends(now: number): void { this.left = now; }

  reset(): void { this.until = this.rushed = this.pressed = -Infinity; }
}
