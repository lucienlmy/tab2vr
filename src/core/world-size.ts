// three.js counts in meters, and most pages do too. Some do not: a billiard table of 254 units is made in centimeters, a squirrel's eyes are a tenth of a
// unit above its branch. The player's own eyes are 6.5 cm apart in either: over that table they see the same picture, without any depth, and as a
// squirrel they stand so far apart that they can't look at the same leaf. So it has to be known how many units a meter is.
//
// Nothing in the numbers says so by itself, so there have to be good reasons, and without them a unit stays a meter:
// - somebody walks, his eyes stay so close above what he walks on as no man's would, and his camera is made to see things so near;
//   Before he walks it is a guess: his camera sees things nearer than any man's does, and that and his height say the same size;
// - the page looks at a thing that stays where it is, from so far away that both eyes see the same, and nobody walks, drives or flies there.
import { meets } from './from-above';
import type { Object3D, Vector3 } from './three';

type V3 = [number, number, number];

/** Meters: a man's eyes above the ground. */
const EYES = 1.6;
/** Units: eyes above this are those of somebody in a world of meters, who may crouch, ride or be a giant. How many units he may be too large is not
 * asked: eyes that are always 170 above the ground may as well be a pilot's over the sea. */
export const LOW = 0.25;
const REACH = 40; // units: what is further below is no ground of somebody who walks
/** Of the height of the eyes: a camera that comes so close to things is made for somebody that small. A man's would cut nothing off that near. */
const CLOSE = 0.25;
/** Of the height of the eyes, in a second: from a stroll to a small animal's run. What passes more quickly or more slowly is not the ground he walks on. */
const SLOW = 0.3, FAST = 40;
/** Units: whose camera sees things still nearer than this is a man no more, and need not walk first. A man's own hands and weapon are seen from here on. */
const FINE = 0.01;
/** Meters: nearer than that nobody looks at anything with both eyes, and a camera made for somebody small has its limit about there. */
const NEAREST = 0.15;
/** Meters: how high the eyes may be above the ground, by the size that this limit gives. He may sit, or stand on something. */
const SITS = 0.5, STANDS = 3;
const AGREE = 3; // looks in a row
/** ms from the first picture on: who has only just come sees no world change its size. */
const EARLY = 1500;
const EVERY = 200; // ms between two looks at the ground
const LOOKS = 8, ENOUGH = 6; // of the last looks so many find the ground right below: there is moss on it, and he runs along an edge
const USUAL = 10; // looks in a row at which the eyes are where they should be, and it is not asked again
const PATIENCE = 60000; // ms of play
/** Units: from there both eyes of a headset see the same, to less than one of its pixels. */
export const FLAT = 100;
const RESTS = 2500, AWAY = 0.5; // ms, and of the way to it
/** Of that way, and ms: whose camera has come so much nearer looks at one end of the table, along a cue; and while it is on its way there nobody knows what it looks at. */
const CLOSER = 0.8, LEFT = 1500;
/** Of that way: so close above what was a table from afar are the eyes of somebody who walks on it. */
const ON_IT = 0.02;
const GLIDE = 900; // ms
/** Of a frame at 72 pictures a second. */
const BUDGET = 0.5;
/** The same while it is looked for whether somebody that small stands there: hardly a page has such a camera, and who has it sees everything double until then. */
const HURRY = 2;
const TRIES = 3; // so many times, in a menu and in the game

export interface Sight {
  now: number;
  /** The game is on. */ plays: boolean;
  /** Somebody who sees with his own eyes, and has legs. */ walker: boolean;
  /** Nobody walks, drives or flies there, as far as is known. */ still: boolean;
  /** Where the page's camera is, in the page's world, and which way is down there. */ pos: V3;
  down: V3;
  /** The page's camera: what it hangs on, and what hangs on that, is the player himself. */ camera?: Object3D;
  near: number;
  layers: number;
  /** What the page looks at from above, and how far away that is. */ middle: V3 | null;
  far: number;
}

interface Look { at: number; pos: V3; high: number }

const apart = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export class WorldSize {
  /** Units in a meter, as far as is known. */
  goal = 1;
  /** On its way there: the world does not jump. */
  meter = 1;
  /** The page shows a thing on a table. */
  table = false;
  why = '';
  private map = false;
  /** Since when it looks at something else, ms. */
  private leaves = -1;
  private from = 1;
  private since = 0;
  private job: Generator<void, V3 | null> | null = null;
  private start: { at: number; pos: V3 } | null = null;
  private ground: Object3D | null = null;
  private looks: Look[] = [];
  private usual = 0;
  /** Something was right below the eyes. */
  private low = false;
  /** How high the eyes are of somebody small. */
  private small = 0;
  private over = false;
  /** He has not walked yet. */
  private guess = false;
  /** Units: how near the camera of somebody small sees things. */
  private cut = 0;
  private agree = 0;
  private tries = 0;
  private was = false;
  /** Who was here before is known again by his camera: he may hang on a trunk now, with nothing to stand on. */
  private known: { near: number; goal: number; small: number; guess: boolean } | null = null;
  /** What is below somebody as small as his camera says, and how far. */
  private floor: { object: Object3D; high: number } | null = null;
  private first = -1;
  private last = 0;
  private played = 0;
  private asked = -Infinity;
  private rests: { at: V3; far: number; since: number } | null = null;
  /** What goes along with the player is not the ground. */
  private readonly along = new WeakSet<Object3D>();
  private stood: { object: Object3D; at: V3; pos: V3 } | null = null;

  constructor(private readonly scene: () => Object3D | null, private readonly V: new (x: number, y: number, z: number) => Vector3, private readonly clock: () => number = () => performance.now()) {}

  /** The next time in VR, in the same world: it has its size from the first picture on. What the player did meanwhile is seen as if he had done it now. */
  again(): this {
    this.from = this.meter = this.goal;
    this.first = -1; this.leaves = -1; this.agree = 0; this.tries = 0;
    this.job = null; this.floor = null; this.stood = null; this.looks = [];
    return this;
  }

  poll(s: Sight): number {
    const took = Math.min(100, s.now - this.last);
    this.last = s.now;
    if (this.first < 0) this.first = s.now;
    if (s.plays !== this.was) { this.was = s.plays; this.tries = 0; }
    // Before the game is on, too: many a page shows its menu over the place where he is going to stand.
    if (s.walker && (s.plays || s.near < FINE)) this.walks(s, took); else { this.job = null; this.looks = []; this.agree = 0; }
    if (s.plays) this.stays(s); else { this.looks = []; this.rests = null; }
    const k = Math.min(1, (s.now - this.since) / GLIDE), e = k * k * (3 - 2 * k);
    return (this.meter = k < 1 ? this.from * (this.goal / this.from) ** e : this.goal);
  }

  private set(goal: number, why: string, now: number, at = false): void {
    this.from = at ? goal : this.meter; this.goal = goal; this.since = now; this.why = why;
  }

  /** Is it a table? One that is left for good is none: that was a map. */
  private stays({ now, still, pos, down, middle, far }: Sight): void {
    if (this.table) {
      const { rests } = this;
      const high = rests ? pos.reduce((sum, n, i) => sum + (rests.at[i]! - n) * down[i]!, 0) : 0;
      const walks = !!rests && high > 0 && high < ON_IT * rests.far, gone = !!middle && !!rests && apart(middle, rests.at) > AWAY * rests.far && apart(pos, rests.at) >= CLOSER * rests.far;
      if (!walks && !gone) this.leaves = -1;
      else if (this.leaves < 0) this.leaves = now;
      if (!still || (this.leaves >= 0 && now - this.leaves >= LEFT)) { this.table = false; this.map = true; this.rests = null; this.set(1, 'the page goes about in its world after all', now); }
      return;
    }
    if (this.map || this.goal !== 1 || !still || !middle || far < FLAT) { this.rests = null; return; }
    if (!this.rests || apart(middle, this.rests.at) > 0.01 * far) { this.rests = { at: middle, far, since: now }; return; }
    if (now - this.rests.since < RESTS) return;
    this.table = true; this.leaves = -1;
    // Whoever made it counted in centimeters or in millimeters: that leaves it a few meters away.
    this.set(10 ** Math.floor(Math.log10(far)), `what the page looks at is ${far.toFixed(0)} away and stays there`, now);
  }

  private walks(s: Sight, took: number): void {
    if (this.goal < 1) {
      if (s.near > this.small * CLOSE) { // the game has another hero
        this.known = { near: this.cut, goal: this.goal, small: this.small, guess: this.guess };
        this.looks = []; this.guess = false; this.agree = 0;
        this.set(1, 'who walks there now is not that small', s.now);
        return;
      }
      this.cut = s.near;
      if (!this.guess) return;
    }
    if (this.table) return;
    const { known } = this;
    if (this.goal === 1 && known?.near === s.near) {
      this.small = known.small; this.guess = known.guess; this.looks = []; this.usual = 0; this.agree = 0; this.over = false; this.job = null; this.known = null;
      this.set(known.goal, 'who was there before is back', s.now);
      return;
    }
    if (this.over) return;
    if (s.plays) this.played += took;
    if (s.near > LOW * CLOSE) return; // a man's: nothing to look for, unless the game changes its hero
    if (this.played > PATIENCE && !this.low) { this.over = true; this.job = null; return; }
    if (!this.job) {
      if (s.now - this.asked < EVERY) return;
      const scene = this.scene();
      if (!scene) return;
      this.asked = s.now;
      this.start = { at: s.now, pos: s.pos };
      this.ground = null;
      this.job = this.below(scene, s);
    }
    const budget = this.goal === 1 && s.near < FINE && this.tries < TRIES ? HURRY : BUDGET;
    for (const t = this.clock(); ;) {
      const step = this.job.next();
      if (step.done) { this.job = null; this.look(step.value, s); return; }
      if (this.clock() - t >= budget) return;
    }
  }

  private *below(scene: Object3D, { pos, down, layers, near, camera, plays }: Sight): Generator<void, V3 | null> {
    if (this.goal === 1) {
      const known = this.agree ? this.floor?.object : null, meter = near / NEAREST;
      this.floor = null;
      if (near < FINE) {
        let body: Object3D | null = camera ?? null;
        while (body?.parent && body.parent !== scene && body.parent.parent) body = body.parent;
        const inside = (o: Object3D | null): boolean => { for (; o; o = o.parent) if (o === body) return true; return false; };
        // Who sleeps in a nest has leaves right under his chin: only what is as far below as a floor would be is looked for.
        const from = Math.max(meter * SITS, near / CLOSE), top = pos.map((n, i) => n + down[i]! * from) as V3;
        let object: Object3D | null = null;
        const at = yield* meets(scene, top, down, meter * STANDS - from, true, layers, this.V, true, (o) => { object = o; }, (o) => (known ? o !== known : this.along.has(o) || inside(o)));
        if (at && object) this.floor = { object, high: apart(at, pos) };
        else this.tries++;
        if (this.floor || !plays) return null;
      }
    }
    return yield* meets(scene, pos, down, REACH, true, layers, this.V, false, (o) => { this.ground = o; }, (o) => this.along.has(o));
  }

  private look(ground: V3 | null, { near, plays, now }: Sight): void {
    if (this.goal === 1 && near < FINE) this.stands(near, now);
    if (!plays || this.agree || (this.guess && !this.ground)) return;
    const { at, pos } = this.start!, object = this.ground;
    if (!ground || !object) { this.usual = 0; return this.count({ at, pos, high: Infinity }, near); }
    const e = object.matrixWorld.elements, place: V3 = [e[12]!, e[13]!, e[14]!], { stood } = this;
    const high = apart(ground, pos);
    if (stood?.object === object) {
      const way = apart(pos, stood.pos);
      if (way > high * 0.05 && Math.abs(apart(place, stood.at) - way) < way * 0.5) {
        this.along.add(object); this.stood = null; this.looks = []; this.usual = 0; this.agree = 0;
        if (this.guess && this.floor?.object === object) { this.guess = false; this.set(1, 'that was his own body', now); }
        return;
      }
    }
    this.stood = { object, at: place, pos };
    if (this.guess && high >= LOW && high < STANDS && ++this.usual >= USUAL) { this.guess = false; this.low = false; this.looks = []; this.set(1, 'who stands there is not that small', now); return; }
    if (high < LOW) { this.low = true; this.usual = 0; }
    else if (!this.guess && ++this.usual >= USUAL && !this.low) this.over = true; // who has been low before may be up a tree now
    this.count({ at, pos, high }, near);
  }

  /** Nobody has to walk for that: how near his camera sees things, and how high it is, say the same. */
  private stands(near: number, now: number): void {
    if (!this.floor) { this.agree = 0; return; }
    if (++this.agree < AGREE) return;
    const { high } = this.floor;
    this.guess = true; this.small = high; this.agree = 0;
    this.set(near / NEAREST, `the page's camera sees things from ${near} on, and is ${high.toPrecision(2)} above the ground`, now, now - this.first < EARLY);
  }

  private count(look: Look, near: number): void {
    const { looks } = this, last = looks.at(-1);
    if (last && apart(look.pos, last.pos) < (SLOW * Math.min(last.high, LOW) * (look.at - last.at)) / 1000) { // he stands
      if (look.high < LOW) looks[looks.length - 1] = look;
      return;
    }
    looks.push(look);
    if (looks.length > LOOKS) looks.shift();
    const low = looks.filter((l) => l.high < LOW).map((l) => l.high).sort((a, b) => a - b);
    if (low.length < ENOUGH) return;
    const high = low[low.length >> 1]!, way = looks.reduce((sum, l, i) => sum + (i ? apart(l.pos, looks[i - 1]!.pos) : 0), 0), pace = way / high / ((look.at - looks[0]!.at) / 1000);
    if (near > high * CLOSE || pace > FAST) return;
    const known = this.guess;
    this.small = high; this.guess = false;
    // He is that small, then. The size stays as it was found: the world would change it before his eyes, and moss and leaves tell his height by halves only.
    if (!known) this.set(high / EYES, `the eyes of who walks there are ${high.toPrecision(2)} above the ground`, look.at);
  }
}
