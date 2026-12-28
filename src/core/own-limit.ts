// A page that lets a sixtieth of a second go by before it draws again shows 60 pictures a second on a usual screen, and only 36 on a headset with 72:
// one frame comes too early, the next one is drawn. Such a page gets its frames as from a screen with 60: it draws in each of them,
// and its clock goes no faster. So does one that does come to 60, but moves its world in short steps of its own (120 in a second): as many of them as fit
// between two of its pictures, one, two, three or four on a headset with 72, and the same two each time on a screen with 60. What is left to the time of the headset's frame, the world is moved on (`even-steps`, `skipped-frame`).
// More pictures during the try prove nothing yet: a race that draws 30 a second until the start and all frames from then on has no limit.
// So the page gets the headset's frames once more, and only one that falls back with them has a limit. The same when it draws many more later on.

import { jerks } from './even-steps';
import { stepOf } from './skipped-frame';

/** A little longer than a sixtieth of a second, or rounding would leave a frame too early again. */
export const STEP = 1000 / 60 + 0.02;
const LOOK = 90; // headset frames that are looked at
const SETTLE = 60; // and that a page gets to find its new pace: some measure the screen first
const FEWEST = 0.25; // a page that draws fewer of its frames than that has a reason of its own: a menu, a still picture
const MOST = 0.75; // one that draws more of them already comes to 60
const GAIN = 1.25; // so many times more pictures than before, or it is left as it was
const UNEVEN = 0.25; // part of its pictures at which its speed changes at once: they jerk
const EVEN = 0.4; // with frames of its own no more than this part of the jerks is left, or it is left as it was
const SHORT = 15.5; // ms: a headset with frames longer than that shows no more than 60 itself
const TRIES = 2;
const STEP_TRIES = 6; // the same for one that jerks: a flight that has just begun halts now and then, and a halt spoils the try
const REST = 10_000; // ms from such a try to the next one

export class OwnLimit {
  private state: 'watching' | 'settling' | 'trying' | 'leaving' | 'proving' | 'on' = 'watching';
  private frames = 0;
  private drew = 0;
  private asked = 0;
  private began = NaN;
  private rate = 0; // pictures in a second, before
  private better = 0; // and in the try
  private told = false; // what `onChange` was told last
  private tries = 0;
  private stepTries = 0;
  private rested = 0; // from when on it may be tried again
  private due = NaN;
  private last = NaN;
  private jerky = 0; // before
  private drawnAt: number[] = []; // when the page drew, ms
  private far: number[] = []; // and how far its camera got since the picture before
  private place: Float64Array | null = null;

  /** `onChange`: the page gets frames of its own from now on, or those of the headset again. */
  constructor(private readonly onChange: (own: boolean, before: number, after: number) => void = () => { /* nobody asks */ }) {}

  /** The page gets frames as from a screen with 60. */
  get active(): boolean { return this.state === 'settling' || this.state === 'trying' || this.state === 'on'; }

  /** The page goes on with another renderer: what was counted before, with the pause in between, says nothing about its new pace. */
  forget(): void {
    this.tell(false, 0);
    this.state = 'watching';
    this.tries = this.stepTries = this.rested = 0;
    this.due = this.last = NaN;
    this.again(NaN);
  }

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

  /** After the headset's frame at `time`: was the page `asked` for one, and did it draw its world? `at`: where it has its camera, if that is known. */
  done(time: number, asked: boolean, drew: boolean, at?: ArrayLike<number>): void {
    if (this.tries >= TRIES && this.stepTries >= STEP_TRIES && this.state === 'watching') return;
    if (!(time - this.began < 10_000)) this.again(time);
    this.frames++;
    if (asked) this.asked++;
    if (drew) this.drew++;
    if (drew && at && this.state !== 'on') this.goes(time, at);
    if (this.state === 'settling' || this.state === 'leaving') { if (this.frames >= SETTLE) { this.state = this.state === 'settling' ? 'trying' : 'proving'; this.again(time); } return; }
    if (this.frames < LOOK) return;
    const { frames, drew: pictures, asked: runs } = this, gone = time - this.began, rate = (pictures * 1000) / gone, uneven = this.uneven, moved = this.far.some((f) => f > 0);
    this.again(time);
    if (this.state === 'watching') {
      const part = pictures / frames;
      if (runs < frames * 0.95 || gone / frames > SHORT || part < FEWEST) return;
      const steps = this.stepTries < STEP_TRIES && time >= this.rested && part < 1 && rate > 50 && rate < 62 && uneven > UNEVEN;
      if (!steps && (part > MOST || this.tries >= TRIES)) return;
      this.rate = rate;
      this.jerky = steps ? uneven : 0;
      this.state = 'settling';
      this.due = NaN;
    } else if (this.state === 'trying') {
      if (rate >= this.rate * GAIN || (this.jerky && rate > this.rate * 0.95 && moved && uneven < this.jerky * EVEN)) { this.state = 'leaving'; this.better = rate; }
      // One that stands still for a moment does not tell yet whether it goes evenly.
      else if (this.jerky && !moved && rate > this.rate * 0.95) return;
      // A page in a menu, or on its way there, says nothing about its limit.
      else {
        this.state = 'watching';
        if (this.jerky) { this.stepTries++; this.rested = time + REST; } else if (rate > 0) this.tries++;
      }
    } else if (this.state === 'proving') {
      // In a menu it tells nothing: the next look does.
      if (pictures / frames < FEWEST) return;
      if (this.jerky ? pictures < frames && rate < 62 : pictures / frames <= MOST) { this.state = 'on'; this.due = NaN; this.tell(true, this.better); }
      else { this.state = 'watching'; this.tell(false, rate); if (this.jerky) { this.stepTries++; this.rested = time + REST; } else this.tries++; }
    } else if (gone / frames > SHORT * 1.3) { this.state = 'watching'; this.tell(false, rate); }
    else if (rate >= this.better * GAIN) { this.state = 'leaving'; this.better = rate; }
  }

  private tell(own: boolean, after: number): void { if (own !== this.told) { this.told = own; this.onChange(own, this.rate, after); } }

  private again(time: number): void { this.frames = this.drew = this.asked = 0; this.began = time; this.drawnAt = []; this.far = []; this.place = null; }

  private goes(time: number, at: ArrayLike<number>): void {
    if (this.place) this.far.push(stepOf(at, this.place));
    this.drawnAt.push(time);
    this.place = Float64Array.from(at);
  }

  /** Part of the page's pictures at which its speed changes at once. With frames of its own each of them is as long as the others. */
  private get uneven(): number {
    return jerks(this.far, this.far.map((_, i) => (this.active ? STEP : this.drawnAt[i + 1]! - this.drawnAt[i]!)));
  }
}
