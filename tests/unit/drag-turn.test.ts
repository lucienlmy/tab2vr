import { describe, expect, it } from 'vitest';
import { DragTurn, type DragMove } from '../../src/core/drag-turn';

const HZ = 72, SPEED = 2.6;
/** A page whose view goes `rate` radians for a pixel while `button` is held, and follows as slowly as `lag` says (ms). */
function page(rate: number, button = 0, lag = 0) {
  const d = new DragTurn(), done: DragMove[] = [];
  let now = 0, to = 0, yaw = 0, down = -1, walk = 0;
  const run = (ms: number, stick: number, { may = true, alone = true } = {}) => {
    for (const end = now + ms; now < end;) {
      now += 1000 / HZ;
      const m = d.poll(stick, yaw, may, alone, SPEED, now);
      if (m) { done.push(m); if (m.do === 'down') down = m.button; if (m.do === 'up') down = -1; if (m.do === 'move' && down === button) to += m.dx * rate; }
      yaw += (to - yaw) * (lag ? 1 - Math.exp(-1000 / HZ / lag) : 1) + walk / HZ;
    }
  };
  return { d, run, done, yaw: () => yaw, turn: (v: number) => { walk = v; }, count: (what: string) => done.filter((m) => m.do === what).length };
}

describe('the right stick as a drag of the picture', () => {
  for (const [name, rate, button, lag] of [['the view goes with the mouse', -0.005, 0, 0], ['the picture is pulled along', 0.0087, 0, 0], ['the right button, few pixels', -0.02, 2, 0], ['a slow camera', -0.005, 0, 400], ['many pixels', 0.0015, 0, 0]] as const) {
    it(`to the right is to the right, and as fast as on other pages: ${name}`, () => {
      const p = page(rate, button, lag);
      for (let i = 0; i < 3; i++) { p.run(1500, 1); p.run(300, 0); }
      expect(p.d.works).toBe(true);
      const from = p.yaw();
      p.run(1000, 1); p.run(1500, 0);
      expect(p.yaw() - from).toBeLessThan(-SPEED * 0.75);
      expect(p.yaw() - from).toBeGreaterThan(-SPEED * 1.35);
      const back = p.yaw();
      p.run(500, -1); p.run(1500, 0);
      expect(p.yaw()).toBeGreaterThan(back + 0.5);
    });
  }

  it('a page that holds its view still at first is tried again once its camera is elsewhere, and not for ever (Istanbul Ferry Captain)', () => {
    const d = new DragTurn(), downs: number[] = [];
    let now = 0, yaw = 0;
    const run = (ms: number, x: number, stick = 1) => {
      for (const end = now + ms; now < end;) {
        now += 1000 / HZ;
        const m = d.poll(stick, yaw, true, true, SPEED, now, [x, 0, 0]);
        if (m?.do === 'down') downs.push(m.button);
      }
    };
    run(5000, 0); run(5000, 3);
    expect([d.deaf, downs]).toEqual([true, [0, 2]]);
    run(5000, 40); run(5000, 80); run(5000, 120); run(5000, 160);
    expect([d.deaf, downs]).toEqual([true, [0, 2, 0, 2, 0, 2]]);
    const late = new DragTurn(); // the same, but at the second place it turns
    const poll = (ms: number, x: number, rate: number) => { for (const end = now + ms; now < end;) { now += 1000 / HZ; const m = late.poll(1, yaw, true, true, SPEED, now, [x, 0, 0]); if (m?.do === 'move') yaw -= m.dx * rate; } };
    poll(5000, 0, 0);
    expect(late.works).toBe(false);
    poll(2000, 40, 0.0035);
    expect(late.works).toBe(true);
  });

  it('takes hold again when the next scene of the page listens for a press of its own (Arrakeen), and not for ever where the view is at its end', () => {
    const d = new DragTurn(), downs: number[] = [];
    let now = 0, yaw = 0, scene = 0, heard = -1;
    const run = (ms: number, stick = 1, end = false) => {
      for (const until = now + ms; now < until;) {
        now += 1000 / HZ;
        const m = d.poll(stick, yaw, true, true, SPEED, now);
        if (m?.do === 'down') { heard = scene; downs.push(now); }
        if (m?.do === 'up') heard = -1;
        if (m?.do === 'move' && heard === scene && !end) yaw -= m.dx * 0.0018;
      }
    };
    run(1800);
    expect([d.works, downs.length]).toEqual([true, 1]);
    scene = 1;
    run(700);
    expect(downs.length).toBe(2);
    const from = yaw;
    run(1000);
    expect(yaw - from).toBeLessThan(-SPEED * 0.6);
    const before = downs.length;
    run(20000, 1, true);
    const late = downs.slice(before).slice(4); // only the mouse that is lifted after a long way
    for (let i = 1; i < late.length; i++) expect(late[i]! - late[i - 1]!).toBeGreaterThan(1000);
    run(200, 0);
    const again = yaw;
    run(500);
    expect(yaw).toBeLessThan(again - 0.5);
  });

  it('tries each button once on a page that does not turn, lets go of it, and never presses again', () => {
    const p = page(0);
    p.run(5000, 1);
    expect(p.d.deaf).toBe(true);
    expect(p.done.filter((m) => m.do === 'down').map((m) => m.button)).toEqual([0, 2]);
    expect(p.count('up')).toBe(2);
    expect(p.done.filter((m) => m.do === 'up').map((m) => m.button), 'the button that was pressed is the one that goes up').toEqual([0, 2]);
    for (const b of [0, 2]) expect(p.done.filter((m) => m.do === 'move' && m.button === b).reduce((x, m) => x + m.dx, 0), 'a gun that the try has swung is back where it was').toBeCloseTo(0);
    p.run(100, 0); p.run(3000, -1);
    expect(p.count('down')).toBe(2);
  });

  it('a push too short to tell anything leaves nothing moved either', () => {
    const p = page(0);
    p.run(150, 1); p.run(100, 0);
    expect([p.d.holds, p.count('down'), p.count('up')]).toEqual([false, 1, 1]);
    expect(p.done.reduce((x, m) => x + m.dx, 0)).toBeCloseTo(0);
  });

  it('does nothing while the stick rests, belongs to something else, or the player walks and nothing is known yet', () => {
    const p = page(-0.005);
    p.run(500, 0.1); p.run(500, 1, { may: false }); p.run(500, 1, { alone: false });
    expect(p.done).toEqual([]);
  });

  it('turns on while the player walks once it is known, and lets go when the menu opens', () => {
    const p = page(-0.005);
    p.run(1000, 1);
    p.run(500, 1, { alone: false });
    expect(p.d.holds).toBe(true);
    p.run(20, 1, { may: false });
    expect([p.d.holds, p.done.at(-1)!.do]).toEqual([false, 'up']);
  });
});
