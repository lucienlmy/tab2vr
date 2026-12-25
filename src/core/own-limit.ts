// A page that lets a sixtieth of a second go by before it draws again shows 60 pictures a second on a usual screen, and only 36 on a headset with 72:
// one frame comes too early, the next one is drawn. Such a page gets its frames as from a screen with 60: it draws in each of them,
// and its clock goes no faster. What is left to the time of the headset's frame, the world is moved on (`even-steps`, `skipped-frame`).

/** A little longer than a sixtieth of a second, or rounding would leave a frame too early again. */
export const STEP = 1000 / 60 + 0.02;
const LOOK = 90; // headset frames that are looked at
const SETTLE = 60; // and that a page gets to find its new pace: some measure the screen first
const FEWEST = 0.25; // a page that draws fewer of its frames than that has a reason of its own: a menu, a still picture
const MOST = 0.75; // one that draws more of them already comes to 60
const GAIN = 1.25; // so many times more pictures than before, or it is left as it was
const SHORT = 15.5; // ms: a headset with frames longer than that shows no more than 60 itself
const TRIES = 2;

export class OwnLimit {
  private state: 'watching' | 'settling' | 'trying' | 'on' = 'watching';
  private frames = 0;
  private drew = 0;
  private asked = 0;
  private began = NaN;
  private rate = 0; // pictures in a second, before
  private tries = 0;
  private due = NaN;
  private last = NaN;

  /** `onChange`: the page gets frames of its own from now on, or those of the headset again. */
  constructor(private readonly onChange: (own: boolean, before: number, after: number) => void = () => { /* nobody asks */ }) {}

  /** The page gets frames as from a screen with 60. */
  get active(): boolean { return this.state !== 'watching'; }

  /** The time that the page is told in the headset's frame at `time`. Null: it gets none in this one. */
  next(time: number): number | null {
    if (!this.active) return time;
    // After a halt it goes on from now: the page is not to make up for it.
    if (!(time - this.due < STEP) || time - this.last > 100) this.due = time;
    this.last = time;
    if (time < this.due) return null;
    const told = this.due;
    this.due += STEP;
    return told;
  }

  /** After the headset's frame at `time`: was the page `asked` for one, and did it draw its world? */
  done(time: number, asked: boolean, drew: boolean): void {
    if (this.tries >= TRIES && !this.active) return;
    if (!(time - this.began < 10_000)) this.again(time);
    this.frames++;
    if (asked) this.asked++;
    if (drew) this.drew++;
    if (this.state === 'settling') { if (this.frames >= SETTLE) { this.state = 'trying'; this.again(time); } return; }
    if (this.frames < LOOK) return;
    const { frames, drew: pictures, asked: runs } = this, gone = time - this.began, rate = (pictures * 1000) / gone;
    this.again(time);
    if (this.state === 'watching') {
      const part = pictures / frames;
      if (runs < frames * 0.95 || gone / frames > SHORT || part < FEWEST || part > MOST) return;
      this.rate = rate;
      this.state = 'settling';
      this.due = NaN;
    } else if (this.state === 'trying') {
      if (rate >= this.rate * GAIN) { this.state = 'on'; this.onChange(true, this.rate, rate); }
      // A page in a menu, or on its way there, says nothing about its limit.
      else { this.state = 'watching'; if (rate > 0) this.tries++; }
    } else if (gone / frames > SHORT * 1.3) { this.state = 'watching'; this.onChange(false, this.rate, rate); }
  }

  private again(time: number): void { this.frames = this.drew = this.asked = 0; this.began = time; }
}
