// Games where a hero walks and also flies: while he is in the air and goes where the page's camera looks, the right stick takes him up and down.
import type { Vec } from './controls';

const STEP = 200; // ms
const FAST = 3; // units a second: slower than that nobody flies
const STEEP = 0.14; // radians: a flight is told from a walk only while the page looks up or down
const ALIKE = 0.16; // radians between where it looks and where it goes
const AHEAD = 0.9; // cosine: how straight ahead it goes when nobody asks for it
const ENOUGH = 3; // steps

/** Goes where the page's camera looks, up and down as well: it flies. Goes on level, or stands: it does not. */
export class AloftWatch {
  aloft = false;
  private from: { pos: Vec; pitch: number; at: number } | null = null;
  private votes = 0;
  private stood = 0;

  /** He has just taken off, and may still hang in the air for a moment. */
  begin(): void { this.aloft = true; this.votes = 1; this.stood = -1.5; }
  forget(): void { this.aloft = false; this.from = null; this.votes = this.stood = 0; }

  /** `asks`: the player pushes a stick or a button that may move the hero. `hangs`: the page says that he is in the air. `yaw`: where the page's camera looks. Returns whether it has changed. */
  poll(asks: boolean, pos: Vec, pitch: number, now: number, hangs: boolean, yaw: number): boolean {
    const { from, aloft } = this;
    if (!from) { this.from = { pos, pitch, at: now }; return false; }
    const s = (now - from.at) / 1000;
    if (s * 1000 < STEP) return false;
    this.from = { pos, pitch, at: now };
    const [x, y, z] = [pos[0] - from.pos[0], pos[1] - from.pos[1], pos[2] - from.pos[2]], way = Math.hypot(x, y, z);
    if (s > 1 || way > 400 * s) { this.votes = 0; return false; } // a hitch, or the page has put it somewhere else
    if (way < FAST * s) {
      // It hangs in the air, or stands: the stick is free again after a while.
      this.votes = 0;
      if (aloft && !hangs && (this.stood += s) > 1.2) this.aloft = false;
      return aloft !== this.aloft;
    }
    this.stood = 0;
    const goes = Math.asin(y / way), looks = (pitch + from.pitch) / 2, turned = Math.abs(pitch - from.pitch) > 0.3;
    if (turned) return false; // a camera behind a hero swings as it turns
    if (Math.abs(looks) > STEEP && Math.abs(goes) > STEEP * 0.7 && Math.abs(goes - looks) < ALIKE) this.votes = Math.max(1, this.votes + 1);
    else if (Math.abs(looks) > STEEP && Math.abs(goes) < STEEP * 0.4) this.votes = Math.min(-1, this.votes - 1);
    // Nobody asks for it, and it goes on by itself, to where the camera looks. A camera behind a hero swings to the side as he is turned.
    else if (!asks && (-x * Math.sin(yaw) - z * Math.cos(yaw)) > Math.hypot(x, z) * AHEAD && Math.abs(goes - looks) < ALIKE) this.votes = Math.max(1, this.votes + 0.5);
    if (this.votes >= ENOUGH) this.aloft = true;
    if (this.votes <= -ENOUGH - 1) this.aloft = false;
    return aloft !== this.aloft;
  }
}

const POLE = 0.85; // how much of straight up or down it looks there
const HOP = 0.5; // radians between two frames: more is another view, not a flight
const PAST = 0.995; // the same, for being past it: whoever looks straight up with the mouse trembles there
const JOLT_MS = 400; // a camera that is upright again so soon was only shaken

/**
 * The page's camera has gone over the top of a loop: past straight up it hangs upside down. A cut to another view or a roll to the side is not
 * that, and neither is a jolt (a landing, a blow) that throws a camera which looks steeply up over the top for a frame or two.
 */
export class LoopWatch {
  private dir: Vec | null = null;
  private climbs = false;
  /** It has just gone over: when, and was that up or down. */
  private over: { at: number; up: boolean } | null = null;
  private last = 0;

  /** `roll`: 0 upright, ±π upside down. 'over' as soon as it is over the top, then 'loop' or 'jolt' once it is known which of them that was. */
  poll(dir: Vec, roll: number, now: number): 'over' | 'loop' | 'jolt' | null {
    const was = this.dir, upside = Math.abs(roll) > Math.PI / 2, { over } = this, away = now - this.last > JOLT_MS;
    this.dir = dir;
    this.last = now;
    if (over) {
      // Upright again on the other side, it has gone all the way round.
      const soon = now - over.at < JOLT_MS;
      if (upside && soon && !away) return null;
      this.over = null;
      this.climbs = !upside && Math.abs(dir[1]) > POLE;
      return away || (soon && dir[1] > 0 === over.up) ? 'jolt' : 'loop'; // nobody has looked for a while: it is not known
    }
    if (!was || was[0] * dir[0] + was[1] * dir[1] + was[2] * dir[2] < Math.cos(HOP)) { this.climbs = false; return null; }
    if (!upside) { this.climbs = Math.abs(dir[1]) > POLE; return null; }
    if (!this.climbs || Math.abs(dir[1]) > PAST) return null;
    this.climbs = false;
    this.over = { at: now, up: dir[1] > 0 };
    return 'over';
  }

  /** Is it still open whether that was a loop? */
  get open(): boolean { return !!this.over; }
}

const RISES = 0.55; // how much of straight up it looks: from about there a page has the ground out of its picture, and need not draw it
const ALONG = 0.95; // it goes where it looks
const RISE_MS = 1000;
const RISE = 3; // meters in that time: a camera that comes to rest behind a ship creeps on for seconds, a hair's breadth a second

/** The page's camera flies steeply up behind something, on and on. With a level horizon the player would lose that out of sight, and look down at a world that the page has stopped drawing. */
export class SteepRise {
  private was: Vec | null = null;
  private from: Vec | null = null;
  private last = 0;
  private ms = 0;

  /** True once it has gone up like that for a while. `meter`: how long that is in the page's world. */
  poll(pos: Vec, dir: Vec, now: number, meter = 1): boolean {
    const { was } = this, dt = Math.min(100, now - this.last);
    this.was = pos;
    this.last = now;
    if (!was) return false;
    const x = pos[0] - was[0], y = pos[1] - was[1], z = pos[2] - was[2], way = Math.hypot(x, y, z);
    if (!way && dir[1] > RISES) return false; // the page draws less often than the headset
    if (!this.ms) this.from = was;
    this.ms = dir[1] > RISES && x * dir[0] + y * dir[1] + z * dir[2] > way * ALONG ? this.ms + dt : 0;
    if (this.ms < RISE_MS) return false;
    this.ms = 0;
    const from = this.from!;
    return Math.hypot(pos[0] - from[0], pos[1] - from[1], pos[2] - from[2]) > RISE * meter;
  }
}

const TILT = 0.35; // radians: a view that is only shaken, or a car that leans, does not go so far
const LIFTS = 0.3; // of its way: so much it goes up without looking there. What flies goes where it looks
const QUICK = 2; // meters a second
const SURE_MS = 100;
const THROWN_MS = 1500; // it may go up first and turn over at the top

/** The page's camera is thrown up and rolls over on the way, like a car that falls into a world above the road. A plane that leans goes where it looks, and who falls down dead does not go up. */
export class ThrownOver {
  on = false;
  private was: { pos: Vec; roll: number; at: number } | null = null;
  private ms = 0;
  /** How long it has gone up like that, and when that was. */
  private up = { ms: 0, at: -Infinity };

  poll({ pos, dir, roll }: { pos: Vec; dir: Vec; roll: number }, now: number, meter = 1): void {
    const { was } = this, lean = Math.abs(roll);
    if (was && this.on) {
      if (now > was.at) { this.ms = lean < TILT ? this.ms + Math.min(50, now - was.at) : 0; this.was = { pos, roll, at: now }; }
      if (this.ms >= SURE_MS) { this.on = false; this.ms = 0; }
      return;
    }
    if (was && pos.every((n, i) => n === was.pos[i]) && now - was.at < SURE_MS) return; // the page draws less often than the headset
    this.was = { pos, roll, at: now };
    const dt = was ? now - was.at : 0;
    if (!was || dt <= 0 || dt > 2 * SURE_MS) { this.ms = this.up.ms = 0; return; }
    const [x, y, z] = [pos[0] - was.pos[0], pos[1] - was.pos[1], pos[2] - was.pos[2]], way = Math.hypot(x, y, z), ahead = x * dir[0] + y * dir[1] + z * dir[2];
    const goes = way > (QUICK * meter * dt) / 1000 && way < 0.4 * meter * dt && y - ahead * dir[1] > way * LIFTS;
    this.up.ms = goes ? this.up.ms + dt : 0;
    if (this.up.ms >= SURE_MS) this.up.at = now;
    this.ms = now - this.up.at < THROWN_MS && lean > TILT && lean > Math.abs(was.roll) && lean - Math.abs(was.roll) < 0.5 ? this.ms + dt : 0;
    if (this.ms >= SURE_MS) { this.on = true; this.ms = 0; }
  }

  forget(): void { this.on = false; this.was = null; this.ms = 0; this.up = { ms: 0, at: -Infinity }; }
}

const LEANS = 0.83; // cosine: from here its up is far from the up of the world
const BIT_MS = 150, PAUSE_MS = 1500;
const TURNS = 0.002; // radians in a bit: less is no turn
const SLIDES = 0.1; // of its way: so little it goes along the axis that it turns about
const AHEAD_THERE = 0.6; // cosine: it sees what flies there from above and behind
const NOSE = 0.8; // of the turn: the nose goes down, and hardly to a side
const MIDDLE = 0.1; // of the way to the middle: so little that moves
const BITS = 4;
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const less = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/**
 * The page's camera goes round a small planet: ahead, with its nose always turning down, round one point below it that stays. Up is another way
 * everywhere there, and with a level horizon the player would look past the planet into the sky.
 */
export class GlobeWatch {
  private was: { pos: Vec; dir: Vec; up: Vec; at: number } | null = null;
  private middle: Vec | null = null;
  private bits = 0;

  /** True once it has gone round like that for a while, where up is far from the up of the world. */
  poll(pos: Vec, dir: Vec, up: Vec, now: number): boolean {
    const { was } = this;
    if (was && now - was.at < BIT_MS) return false;
    const way = was ? less(pos, was.pos) : null, long = way ? Math.hypot(...way) : 0;
    if (was && !long && now - was.at < PAUSE_MS) return false; // the page draws less often than the headset, or stands
    this.was = { pos, dir, up, at: now };
    const middle = was && way && now - was.at < PAUSE_MS ? this.middleOf(was, way, long, pos, dir, up) : null, first = this.middle;
    if (!middle) { this.middle = null; this.bits = 0; return false; }
    if (!first || Math.hypot(...less(middle, first)) > MIDDLE * Math.hypot(...less(pos, middle))) { this.middle = middle; this.bits = 1; return false; }
    this.bits++;
    return this.bits >= BITS && up[1] < LEANS;
  }

  /** The point that it has gone round since then, or null. */
  private middleOf(was: { dir: Vec; up: Vec }, way: Vec, long: number, pos: Vec, dir: Vec, up: Vec): Vec | null {
    const right = cross(dir, up), before = cross(was.dir, was.up);
    // How the three sides of the camera have turned: the sum of was × is, twice the sine of the angle long.
    const [a, b, c] = [cross(was.dir, dir), cross(was.up, up), cross(before, right)];
    const w: Vec = [(a[0] + b[0] + c[0]) / 2, (a[1] + b[1] + c[1]) / 2, (a[2] + b[2] + c[2]) / 2], sine = Math.hypot(...w);
    if (sine < TURNS || dot(way, dir) < long * AHEAD_THERE || Math.abs(dot(way, w)) > SLIDES * long * sine || -dot(w, right) < NOSE * sine) return null;
    const far = 1 / (2 * Math.tan(Math.asin(Math.min(1, sine)) / 2) * sine), to = cross(w, way);
    const middle: Vec = [pos[0] - way[0] / 2 + to[0] * far, pos[1] - way[1] / 2 + to[1] * far, pos[2] - way[2] / 2 + to[2] * far], down = less(pos, middle);
    return dot(down, up) > Math.hypot(...down) / 2 ? middle : null;
  }
}

const TOP = 1.05; // radians: as steep as the stick makes it
const SWING = 3.2; // radians a second
const DEAD = 0.2;

/** Up on the stick is up, however the hand is held; let go, and the page looks again where the hand points. */
export class Climb {
  private at: number | null = null;
  private time = 0;
  get on(): boolean { return this.at !== null; }
  /** `up`: the stick, -1..1. `pitch`: of the hand. Returns the pitch to look at. */
  poll(up: number, pitch: number, now: number): number {
    const dt = Math.min(0.05, (now - this.time) / 1000), push = Math.max(0, Math.abs(up) - DEAD) / (1 - DEAD);
    this.time = now;
    if (!push && this.at === null) return pitch;
    const to = push ? pitch + (Math.sign(up) * TOP - pitch) * push : pitch, from = this.at ?? pitch;
    this.at = from + Math.max(-SWING * dt, Math.min(SWING * dt, to - from));
    if (!push && Math.abs(this.at - pitch) < 0.02) { this.at = null; return pitch; }
    return this.at;
  }
}

/** A key, or the number of a button of the page's gamepad. */
export type Press = string | number;
export interface AirKeys {
  /** what the page calls "Fly" now */
  fly: Press | null;
  /** what was "Fly" before, or is said to be */
  known?: Press | null;
  jump: Press | null;
  /** the page says that he is in the air: a jump would be "Drop" now */
  hangs: boolean;
}
const UP = 0.6, BACK = 0.35;
const LEAVES = 350, HOLDS = 1400, WAITS = 3500, TAPS = 160; // ms: until his feet are off the ground; the longest jump; for the page to offer a flight; one press

/** Most pages want a jump and then another key in the air. Here it is one push of the right stick: up. */
export class TakeOff {
  private step: { at: number; jump: Press | null; fly: Press | null } | null = null;
  private armed = true;
  /** What the page sees pressed for it now. */
  readonly pressed = new Set<Press>();

  stop(): void { this.step = null; this.pressed.clear(); }

  /** `stick`: up is 1. True: he has taken off. */
  poll(stick: number, aloft: boolean, keys: AirKeys, now: number): boolean {
    if (Math.abs(stick) < BACK) this.armed = true;
    if (!this.step && this.armed && Math.abs(stick) > UP) {
      this.armed = false;
      const air = aloft || keys.hangs;
      // In the air it is only for a hero who hangs there: who flies already goes up and down by himself.
      if (air ? keys.fly !== null : stick > 0 && keys.jump !== null) this.step = { at: now, jump: air ? null : keys.jump, fly: air ? keys.fly : null };
    }
    const { step } = this;
    if (!step) return false;
    const ms = now - step.at;
    if (step.fly === null) {
      const fly = keys.fly ?? keys.known ?? null;
      if (ms > LEAVES && fly !== null) { step.fly = fly; step.at = now; }
      else if (ms > HOLDS && ms <= WAITS) step.jump = null;
      else if (ms > WAITS) { this.stop(); return false; }
    } else if (ms > TAPS) { this.stop(); return true; }
    this.pressed.clear();
    for (const k of [step.jump, step.fly]) if (k !== null) this.pressed.add(k);
    return false;
  }
}
