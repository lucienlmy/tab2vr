import { describe, expect, it } from 'vitest';
import { READY } from '../../src/core/start-advice';
import { BACK, justLeft, WayBack } from '../../src/core/way-back';

const page = (left: string | null) => {
  const kept = new Map<string, string>(left ? [['tab2vr.back', left]] : []), heard: Array<(e: object) => void> = [], keys: Array<(e: object) => void> = [], clock = { now: 0 };
  const later: Array<() => void> = [], doc = { activeElement: null as object | null, fields: [] as object[] };
  const win = {
    sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) },
    performance: { now: () => clock.now }, addEventListener: (k: string, f: (e: object) => void) => (k === 'keydown' ? keys : heard).push(f),
    removeEventListener: (k: string, f: (e: object) => void) => { const all = k === 'keydown' ? keys : heard, at = all.indexOf(f); if (at >= 0) all.splice(at, 1); },
    setTimeout: (f: () => void) => later.push(f), navigator: { userActivation: { isActive: true } },
    document: { get activeElement() { return doc.activeElement; }, querySelectorAll: () => doc.fields },
  };
  const state = { ready: true, entered: 0 };
  const back = new WayBack(win as never, () => state.ready, () => { state.entered++; }, 'our-panel');
  return { back, kept, state, clock, heard, doc, may: true,
    press: (o: { target?: object; isTrusted?: boolean; button?: number } = {}) => { const target = o.target ?? { localName: 'canvas' }; for (const f of [...heard]) f({ isTrusted: true, button: 0, target, composedPath: () => [target], ...o }); },
    key: (key: string, target: object = { localName: 'body' }) => { for (const f of [...keys]) f({ isTrusted: true, key, target, composedPath: () => [target] }); },
    look: (ms = 100) => { clock.now += ms; for (const f of later.splice(0)) f(); } };
};

describe('the way back into VR', () => {
  it('knows a page that was left just now', () => {
    expect([justLeft('1000', 5000), justLeft('1000', 90_000), justLeft('9000', 5000), justLeft(null, 5), justLeft('x', 5)]).toEqual([true, false, false, false, false]);
  });
  it('is one press on the next page, once', () => {
    const p = page(String(Date.now()));
    expect([p.back.advice(READY), p.back.advice('No 3D scene'), p.kept.size]).toEqual([BACK, 'No 3D scene', 0]);
    p.press(); p.press();
    expect([p.state.entered, p.back.advice(READY), p.heard.length]).toEqual([1, READY, 0]);
  });
  it('waits for the game, and for a press of the player', () => {
    const p = page(String(Date.now()));
    p.state.ready = false; p.press();
    p.state.ready = true; p.press({ isTrusted: false }); p.press({ button: 2 });
    expect(p.state.entered).toBe(0);
    p.press();
    expect(p.state.entered).toBe(1);
  });
  it('leaves our own buttons alone, and does not wait forever', () => {
    const p = page(String(Date.now()));
    p.press({ target: { localName: 'our-panel' } }); p.press();
    expect(p.state.entered).toBe(0);
    const q = page(String(Date.now()));
    q.clock.now = 200_000; q.press();
    expect([q.state.entered, q.back.advice(READY)]).toEqual([0, READY]);
  });
  it('is there again after VR had to close, with the reason for it, for one press', () => {
    const p = page(null);
    p.back.again('because');
    expect([p.back.advice(READY), p.back.asks]).toEqual(['because', false]);
    p.press(); p.press();
    expect([p.state.entered, p.back.advice(READY)]).toEqual([1, READY]);
    p.back.again('because'); p.clock.now += 200_000; p.press();
    expect([p.state.entered, p.back.advice(READY)]).toEqual([1, READY]);
  });
  it('is only for a player who was in VR', () => {
    const p = page(null);
    p.press();
    expect([p.state.entered, p.heard.length]).toEqual([0, 0]);
    p.back.leaves(false);
    expect(p.kept.size).toBe(0);
    p.back.leaves(true);
    expect(p.kept.size).toBe(1);
  });
  it('lives through a page that only leads to the next one, and ends with the press', () => {
    const p = page(String(Date.now()));
    p.back.leaves(false);
    expect(p.kept.size).toBe(1);
    const q = page(String(Date.now()));
    q.press(); q.back.leaves(false);
    expect(q.kept.size).toBe(0);
  });
});

describe('VR asked for before there is a world', () => {
  const name = { localName: 'input', type: 'text' }, play = { localName: 'button' };
  const asked = (fields: object[] = [name]) => { const p = page(null); p.state.ready = false; p.doc.fields = fields; p.back.ask(() => p.may); p.look(); return p; };
  it('does not open in the middle of a name when the world is there behind the form', () => {
    const p = asked();
    p.press({ target: name }); p.doc.activeElement = name; p.key('D', name);
    p.state.ready = true;
    p.look(); p.key('e', name); p.look(); p.press({ target: name }); p.look();
    expect([p.state.entered, p.back.asks]).toEqual([0, true]);
    p.press({ target: play });
    expect([p.state.entered, p.back.asks]).toEqual([1, false]);
  });
  it('opens with Enter after the name, once the form has let go of it', () => {
    const p = asked();
    p.doc.activeElement = name; p.state.ready = true;
    p.key('D', name); p.key('Enter', name); p.look();
    expect(p.state.entered, 'the form is still there').toBe(0);
    p.doc.activeElement = null; p.look();
    expect(p.state.entered).toBe(1);
  });
  it('does not take the last letter of a name for the start of the game', () => {
    const p = asked();
    p.doc.activeElement = name; p.key('n', name);
    p.doc.activeElement = null; p.state.ready = true; p.look();
    expect(p.state.entered).toBe(0);
    p.key(' '); p.look();
    expect(p.state.entered).toBe(1);
  });
  it('opens by itself on a page that only loads, not over a form nobody has touched', () => {
    const only = asked([]), form = asked();
    for (const p of [only, form]) { p.state.ready = true; p.look(); }
    expect([only.state.entered, form.state.entered]).toEqual([1, 0]);
  });
  it('is given up when nothing can come any more, not for a moment of doubt', () => {
    const p = asked();
    p.may = false; p.look(1000); p.may = true; p.look(2500); p.may = false; p.look(1000);
    expect(p.back.asks).toBe(true);
    p.look(3000);
    expect([p.back.asks, p.heard.length]).toEqual([false, 0]);
  });
});
