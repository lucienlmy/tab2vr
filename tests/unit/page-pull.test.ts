import { describe, expect, it } from 'vitest';
import { MouseAim } from '../../src/core/mouse-look';

const DEG = Math.PI / 180;
/** A game: `camera` makes the camera's pitch of the one that the mouse has turned; a blow goes where the mouse has turned it. */
function play({ hz = 72, seconds = 6, gain = () => 1, kick = () => 0, camera = (look: number) => look, sway = 0, late = 0, pitch0 = -2 * DEG, still = false, away = false }: {
  hz?: number; seconds?: number; gain?: (t: number) => number; kick?: (t: number, dt: number) => number; camera?: (look: number, t: number) => number; sway?: number; late?: number; pitch0?: number; still?: boolean; away?: boolean;
}) {
  let look = 0, yaw = 0, now = 0, t = 0, waits = 0;
  const aim = new MouseAim({ turn: 0.002 }, (x, y) => { yaw -= x * 0.002 * gain(t); waits -= y * 0.002 * gain(t); });
  const off: Array<{ t: number; look: number; view: number }> = [];
  for (let i = 0; i < hz * seconds; i++) {
    t = i / hz; now += 1000 / hz;
    const hand = pitch0 + (t < 2 ? (still ? 0 : 12 * DEG * Math.sin(t * 6)) : still && t < 3 ? 0 : sway * Math.sin((t - 2) * 5)); // the first two seconds: looking around
    aim.poll({ yaw, pitch: camera(look, t) }, away && t > 2.7 && t < 3 ? null : { yaw: 0.2 * Math.sin(t * 2), pitch: hand }, { x: 0, y: 0 }, true, now, 0);
    const go = late ? waits * (1 - Math.exp(-1 / hz / late)) : waits;
    waits -= go;
    look += go + kick(t, 1 / hz);
    if (t > 2.2) off.push({ t, look: (look - hand) / DEG, view: (camera(look, t) - hand) / DEG });
  }
  const worst = (from: number, to: number, what: 'look' | 'view') => Math.max(...off.filter((o) => o.t >= from && o.t < to).map((o) => Math.abs(o[what])));
  return { worst };
}
/** A crowd from the third to the fifth second: the camera is mixed with one that looks 13.6 degrees down. */
const crowd = (most: number) => (look: number, t: number) => {
  const w = most * (t < 3 ? 0 : t < 5 ? 1 - Math.exp(-(t - 3) * 14) : Math.exp(-(t - 5) * 14));
  return look + (-0.237 - look) * w;
};

describe('PagePull', () => {
  it('a camera that a page pulls aside does not take the aim off the hand', () => {
    for (const hz of [72, 36]) for (const most of [0.48, 0.78]) for (const sway of [0, 4 * DEG]) {
      const g = play({ hz, camera: crowd(most), sway }), what = `${hz} fps, ${most}, sway ${sway}`;
      expect(g.worst(3.8, 5, 'look'), what).toBeLessThan(1);
      expect(g.worst(3, 6, 'look'), what).toBeLessThan(hz > 60 ? 7 : 9);
      expect(g.worst(5.6, 6, 'look'), what).toBeLessThan(0.5);
    }
  });
  it('it is noticed also after the hand has first moved while the page was pulling', () => {
    const w = (t: number) => (t < 0.7 ? 0.62 : t > 3 && t < 5 ? 0.62 * (1 - Math.exp(-(t - 3) * 14)) : 0);
    expect(play({ camera: (look, t) => look + (-0.237 - look) * w(t) }).worst(3.8, 5, 'look')).toBeLessThan(1);
  });
  it('the first pull is noticed also when the hand was still until then, or was away', () => {
    for (const away of [false, true]) {
      const g = play({ still: !away, away, camera: crowd(0.78), sway: 2 * DEG });
      expect(g.worst(3.8, 5, 'look'), `away ${away}`).toBeLessThan(1);
    }
  });
  it('at a few frames a second, where the page itself goes slower, a long pull is still not made up for', () => {
    const w = (t: number) => (t < 3 ? 0 : t < 14 ? 0.78 * (1 - Math.exp(-(t - 3) * 5)) : 0.78 * Math.exp(-(t - 14) * 5));
    expect(play({ hz: 8, seconds: 16, sway: 1 * DEG, camera: (look, t) => look + (-0.237 - look) * w(t) }).worst(7, 14, 'look')).toBeLessThan(2);
  });
  it('nor when the hand moves far and fast meanwhile, or the page hardly lets the mouse turn its camera at all', () => {
    for (const hz of [72, 45]) for (const most of [0.82, 1]) for (const [sway, rate, middle] of [[14, 2.9, -5], [14, 2.9, -30], [8, 6, 20]] as const) {
      let look = 0, now = 0, t = 0, w = 0, worst = 0;
      const aim = new MouseAim({ turn: 0.002 }, (_, y) => { look -= y * 0.002; });
      while (t < 16) {
        t += 1 / hz; now += 1000 / hz;
        const pulled = (t > 3 && t < 7) || (t > 10 && t < 14);
        w += ((pulled ? most : 0) - w) * (1 - Math.exp(-14 / hz));
        const hand = (middle + sway * Math.sin(t * rate)) * DEG;
        aim.poll({ yaw: 0, pitch: look + (-0.237 - look) * w }, { yaw: 0, pitch: hand }, { x: 0, y: 0 }, true, now, 0);
        if ((t > 3.9 && t < 7) || (t > 10.9 && t < 14) || (t > 7.6 && t < 10) || t > 14.6) worst = Math.max(worst, Math.abs(look - hand) / DEG);
      }
      expect(worst, `${hz} fps, ${most}, ${sway} degrees about ${middle}`).toBeLessThan(2);
    }
  });
  it('nor when the hand happens to be where the page pulls its camera to: that looks like a page that turns less, but then it would do so both ways', () => {
    for (const [phase, start] of [[2, 9.31], [3.2, 3]] as const) for (const shake of [0, 0.006]) {
      let look = 0, yaw = 0, now = 0, t = 0, w = 0, worst = 0, seed = 7, shaken = 0;
      const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const aim = new MouseAim({ turn: 0.002 }, (x, y) => { yaw -= x * 0.002; look -= y * 0.002; });
      while (t < start + 4) {
        t += 1 / 72; now += 1000 / 72;
        if (t > start) w += (1 - w) * (1 - Math.exp(-14 / 72));
        shaken = t > start && t % 0.4 < 1 / 72 ? shake : shaken * Math.exp(-11 / 72); // a blow taken: the page's camera trembles
        const mouse = look + shaken * (2 * chance() - 1), hand = (-5 + 14 * Math.sin(t * 2.9 + phase)) * DEG;
        aim.poll({ yaw, pitch: mouse + (-0.237 - mouse) * 0.78 * w }, { yaw: 12 * DEG * Math.sin(t * 2.1 + phase), pitch: hand }, { x: 0, y: 0 }, true, now, 0);
        if (t > start + 0.9) worst = Math.max(worst, Math.abs(look - hand) / DEG);
      }
      expect(worst, `${phase}, ${start}, ${shake}`).toBeLessThan(2);
    }
  });
  it('nor when the page shows its view a whole frame or two later', () => {
    for (const late of [1, 2]) for (const phase of [0, 1, 2, 3]) {
      let look = 0, yaw = 0, now = 0, t = 0, w = 0, worst = 0;
      const views: Array<{ yaw: number; pitch: number }> = [];
      const aim = new MouseAim({ turn: 0.002 }, (x, y) => { yaw -= x * 0.002; look -= y * 0.002; });
      while (t < 24) {
        t += 1 / 72; now += 1000 / 72;
        const pulled = (t > 9 && t < 13) || (t > 19 && t < 23);
        w += ((pulled ? 0.78 : 0) - w) * (1 - Math.exp(-14 / 72));
        views.push({ yaw, pitch: look + (-0.237 - look) * w });
        const hand = (-5 + 14 * Math.sin(t * 2.9 + phase)) * DEG;
        aim.poll(views[Math.max(0, views.length - 1 - late)]!, { yaw: 12 * DEG * Math.sin(t * 2.1 + phase), pitch: hand }, { x: 0, y: 0 }, true, now, 0);
        if ((t > 9.9 && t < 13) || (t > 19.9 && t < 23)) worst = Math.max(worst, Math.abs(look - hand) / DEG);
      }
      expect(worst, `${late} frames, ${phase}`).toBeLessThan(3);
    }
  });
  it('a page that takes no notice of the mouse for a while has the hand again soon after, wherever that has gone', () => {
    // A blow in slow motion: the camera flies by itself, and the player looks where they looked before.
    let look = 0, now = 0;
    const aim = new MouseAim({ turn: 0.002 }, (_, y) => { if (!(t > 3 && t < 5)) look -= y * 0.002; });
    const off: number[] = [];
    let t = 0;
    for (; t < 8; t += 1 / 72) {
      now += 1000 / 72;
      const flown = t > 3 && t < 5 ? 0.3 * Math.sin((t - 3) * Math.PI / 2) : 0, hand = t < 4 ? 0.2 * Math.sin(t * 3) : -0.8;
      aim.poll({ yaw: 0, pitch: look + flown }, { yaw: 0, pitch: hand }, { x: 0, y: 0 }, true, now, 0);
      if (t > 6) off.push(Math.abs(look - hand) / DEG);
    }
    expect(Math.max(...off)).toBeLessThan(0.5);
  });
  it('a page that has kept the mouse for a blow of its own, and gives it back little by little, has the hand again at once', () => {
    // A wrestle: the camera stands still, the hand goes elsewhere, and afterwards the mouse turns the view by less than half at first.
    for (const seconds of [0.5, 1, 5]) for (const still of [true, false]) for (const to of [15, 60, -120]) for (const start of [3, 3.01, 3.03, 3.04]) {
      let yaw = 0, look = 0, now = 0, t = 0, back = -1;
      const end = start + seconds, aim = new MouseAim({ turn: 0.002 }, (x, y) => {
        const gain = t < start ? 1 : t < end ? 0 : 1 - 0.62 * Math.exp(end - t);
        yaw -= x * 0.002 * gain; look -= y * 0.002 * gain;
      });
      for (; t < end + 3 && back < 0; t += 1 / 72) {
        now += 1000 / 72;
        const sway = still ? 0 : 8 * DEG * Math.sin(t * 5), hand = { yaw: (t > start + seconds / 3 ? to * DEG : 0) + sway, pitch: sway };
        aim.poll({ yaw, pitch: look }, hand, { x: 0, y: 0 }, true, now, 0);
        if (t > end && Math.hypot(yaw - hand.yaw, look - hand.pitch) < 4 * DEG) back = t - end;
      }
      expect(back, `${seconds} s, still ${still}, ${to} degrees, from ${start}`).toBeGreaterThanOrEqual(0);
      expect(back, `${seconds} s, still ${still}, ${to} degrees, from ${start}`).toBeLessThan(0.4);
    }
  });
  it('the kick of a gun is pulled back to the hand as before', () => {
    for (const late of [0, 0.04]) for (const spring of [false, true]) {
      // ten shots a second, a degree each, in three frames; with `spring` the page brings half of it back
      const kick = (t: number, dt: number) => (t < 3 || t > 5 ? 0 : t * 10 % 1 < 0.42 ? DEG * dt / 0.042 : spring ? -0.5 * DEG * dt / 0.058 : 0);
      expect(play({ kick, late, sway: 3 * DEG }).worst(3, 6, 'view'), `late ${late}, spring ${spring}`).toBeLessThan(late ? 3.5 : 2);
    }
  });
  it('a page that turns less while the player takes aim still ends up at the hand, also with kicks', () => {
    const gain = (t: number) => (t > 3 && t < 5 ? 0.4 : 1);
    expect(play({ gain }).worst(3, 6, 'view')).toBeLessThan(0.5);
    expect(play({ gain, sway: 5 * DEG, kick: (t, dt) => (t > 3.6 && t < 5 && t * 6 % 1 < 0.25 ? DEG * dt / 0.042 : 0) }).worst(3.5, 6, 'view')).toBeLessThan(5);
  });
  it('a view that a page has turned for good is brought back to the hand', () => {
    const g = play({ kick: (t, dt) => (t >= 3 && t < 3.3 ? 20 * DEG * dt / 0.3 : 0) });
    expect(g.worst(4, 6, 'view')).toBeLessThan(0.5);
    // One heavy kick, and the page leaves the view there.
    for (const long of [0.05, 0.15]) expect(play({ kick: (t, dt) => (t >= 3 && t < 3 + long ? 4 * DEG * dt / long : 0) }).worst(3.9, 6, 'view'), `${long} s`).toBeLessThan(0.5);
  });
});
