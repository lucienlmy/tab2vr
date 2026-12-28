// When the head's place can be trusted to say what is straight ahead. A session starts hidden, and a big world may take seconds
// for its first frame: until the headset really shows the page, its poses may be old or made up. Such a pose is told by what comes
// next: the head is suddenly elsewhere, faster than anybody turns. Whoever only looks around while the world loads keeps his front.
const STEADY = 8; // good frames in a row
const AGAIN = 3; // of them after a leap: then the new place counts
const GAP = 0.25; // s between frames: the page has held up the headset, this pose may be old
const PATIENCE = 180; // frames: some headsets never know their position for sure

interface Pose {
  readonly emulatedPosition: boolean;
  readonly transform: { readonly position: { x: number; y: number; z: number }; readonly orientation: { x: number; y: number; z: number; w: number } };
}
interface Place { at: readonly [number, number, number]; to: readonly [number, number, number, number]; time: number; sure: boolean; late: boolean }

export class FirstPose {
  /** Nothing more will come: the headset can be trusted. */
  settled = false;
  private good = 0;
  private seen = 0;
  private last = -Infinity;
  private before: Place | null = null;
  private speed = 0; // degrees in a second
  private leaps = false;
  private leapt = false;

  /** Call once a frame, `now` in ms. True when what was straight ahead was a wrong place of the head, and it has to be asked again. */
  step(now: number, visibility: string, pose: Pose | null | undefined): boolean {
    const late = now - this.last > GAP * 1000;
    this.last = now;
    this.leaps = false;
    if (visibility !== 'visible' || !pose) {
      this.good = 0;
      if (pose) this.before = placed(pose, now, false, late); else if (this.before) this.before.sure = false;
      return false;
    }
    this.seen++;
    const place = placed(pose, now, !pose.emulatedPosition, late);
    if (this.before && this.far(this.before, place)) { this.leaps = this.leapt = true; this.good = 0; }
    this.before = place;
    this.good = place.sure ? this.good + 1 : 0;
    if (late && !this.leapt) this.good = 0;
    this.settled = this.good >= STEADY || this.seen >= PATIENCE;
    return this.leapt && (this.good >= AGAIN || this.settled);
  }

  /** The front has been set, by the pose of this frame or by the one before it. */
  asked(byThisFrame: boolean): void { this.leapt = !byThisFrame && this.leaps; }

  /** Whether no head gets from one to the other in that time. Where the first is in doubt, less is enough: a guess, by the headset's own word, only has to go on the way the head was turning. */
  private far(a: Place, b: Place): boolean {
    const time = (b.time - a.time) / 1000, short = Math.min(time, GAP), { speed } = this, guess = !a.sure && b.sure;
    const angle = (2 * Math.acos(Math.min(1, Math.abs(a.to.reduce((sum, v, i) => sum + v * b.to[i]!, 0)))) * 180) / Math.PI;
    const way = Math.hypot(...a.at.map((v, i) => v - b.at[i]!));
    this.speed = time > 0 ? angle / time : 0;
    if (guess) return angle > 5 + 60 * short + 2 * speed * time || way > 0.05 + short;
    if (a.late && !b.late) return angle > 5 + 300 * short || way > 0.05 + short;
    return angle > 20 + 700 * time || way > 0.2 + 3 * short;
  }
}

function placed({ transform: { position: p, orientation: q } }: Pose, time: number, sure: boolean, late: boolean): Place {
  return { at: [p.x, p.y, p.z], to: [q.x, q.y, q.z, q.w], time, sure, late };
}
