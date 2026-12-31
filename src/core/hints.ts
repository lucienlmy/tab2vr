// The page's hints name keys of the keyboard ("E", "[LMB]", "Shift to sprint"). In VR they name what the player holds.
// Only our copy of the page is changed, never the page itself.
import { DEFAULT_BUTTONS } from './input';
import { actOf, UNIT, type Act } from './key-words';
import type { Control } from './keys';
import type { Profile } from './profile';

/** A part of a text to show differently. */
export interface Edit { start: number; end: number; text: string }

interface Label { text: string; how?: 'hold' | 'press' }

const STICK = { up: ' ↑', down: ' ↓', left: ' ←', right: ' →' } as const;
/** Clockwise from the top, as the ring goes. */
const AROUND = '↑↗→↘↓↙←↖';
const XR_BUTTONS: Record<string, string> = {
  right0: 'right trigger', left0: 'left trigger', right1: 'right grip', left1: 'left grip', right3: 'right stick', left3: 'left stick',
  right4: 'A', right5: 'B', left4: 'X', left5: 'Y',
};
/** Names on the buttons of a gamepad → standard index. A, B, X and Y only where the page is played with one. */
const PAD: Record<string, number> = { lb: 4, rb: 5, lt: 6, rt: 7, l3: 10, r3: 11, a: 0, b: 1, x: 2, y: 3, select: 8, start: 9 };
const NAMES: Record<string, string> = {
  space: 'Space', spacebar: 'Space', shift: 'ShiftLeft', 'left shift': 'ShiftLeft', ctrl: 'ControlLeft', 'left ctrl': 'ControlLeft', control: 'ControlLeft',
  esc: 'Escape', escape: 'Escape', enter: 'Enter', return: 'Enter', tab: 'Tab', '↑': 'ArrowUp', '↓': 'ArrowDown', '←': 'ArrowLeft', '→': 'ArrowRight',
  lmb: 'Mouse0', click: 'Mouse0', 'left click': 'Mouse0', 'left mouse': 'Mouse0', 'left mouse button': 'Mouse0',
  rmb: 'Mouse2', 'right click': 'Mouse2', 'right mouse': 'Mouse2', 'right mouse button': 'Mouse2',
  wheel: 'Wheel', 'mouse wheel': 'Wheel', 'scroll wheel': 'Wheel',
};
/** The controllers of a headset have no D-pad: its four ways are on the ring. */
const CROSS = /^d ?pad ?(?:(↑|up)|(↓|down)|(←|left)|(→|right))$/;
const OPPOSITE = [['up', 'down'], ['left', 'right']] as const;

// In a sentence only what can't be a usual word there; letters must be capitals.
const WORDS = '[Ll]eft [Mm]ouse(?: [Bb]utton)?|[Rr]ight [Mm]ouse(?: [Bb]utton)?|[Ll]eft[ -][Cc]lick|[Rr]ight[ -][Cc]lick|(?:LEFT|RIGHT) CLICK|(?:[Mm]ouse|[Ss]croll) [Ww]heel|[Ll]eft (?:[Ss]hift|[Cc]trl)|' +
  '[Ss]pace(?:bar)?|SPACE|[Ss]hift|SHIFT|[Cc]trl|CTRL|[Ee]sc(?:ape)?|ESC|[Ee]nter|ENTER|[Tt]ab|TAB|[LR]MB|[Cc]lick|CLICK|[Ww]heel|[Mm]ouse|MOUSE|[Aa]rrow keys|ARROW(?:S| KEYS)(?= TO )|[LR][BT]';
const KEY = `(?:${WORDS}|[WASD]{4}|[A-Z] ?/ ?[A-Z]|[A-Z]{1,2})(?![\\w'’])`;
const STICK_KEYS = /\[[A-Z]\](?:\s?\[[A-Z]\]){1,3}/g; // [W][A][S][D]
const BRACKETS = /\[\s*([^[\]]{1,18}?)\s*\]/g;
const VERB = new RegExp(`\\b(press|hold|tap|hit|mash|release|pressing|holding|releasing)( down)?( the)? (${KEY})( key| button)?`, 'gi');
/** "E to use", "Q or right click to zoom", "Shift — boost": at the start of a phrase, with a purpose after it. */
const NEXT = '(?:\\s*/\\s*|\\s+(?:or|and)\\s+(?:the\\s+)?)';
const PHRASE = new RegExp(`(^\\s*|[,;.·•|(/]\\s*|:\\s+|\\b(?:or|and)\\s+(?:the\\s+)?)(${KEY})(?=(?:${NEXT}${KEY})*(?:\\s+(?:to|for|TO|FOR)\\s|\\s*[—–]\\s))`, 'g');
/** "W · Accelerate": a sign with a key and what it does. */
const SIGN = new RegExp(`(^\\s*|[,;•|·]\\s*)(${KEY}|[↑↓])(?=\\s*[·•|]\\s*\\p{L})`, 'gu');
const CALLED_OUT = /^\s*[A-Z][A-Z ]* (?:TO|FOR) [A-Z][A-Z !]*$/;
/** Nothing else is called that. */
const SURE = /^(?:[lr]mb|(?:left|right)[ -]click|(?:left )?shift|(?:left )?ctrl|esc)$/i;
const OR_ARROW = /^\s*(?:or|\/)\s*[↑↓]/i;
const DEED = /^\s*(?:(?:or|\/)\s*[↑↓]\s*)?(?:(?:(?:,|and|then|—)\s*(?:and\s+|then\s+)*(?:release|let go)(?: it)?\s+)?(?:to|for)\s|[·•|:—–\]](?!\s*(?:and|or|to|for)\s)|\]\s*(?:to|for)\s)\s*(\p{L}[^·•|,;:.!—–]*)/iu;
const JOINED = /^\s*(?:or|and|\/)\s*(?:the\s+)?$/;

export class Hints {
  private readonly controls = new Map<string, Control>();
  private readonly keyboard: boolean;

  constructor(private readonly page: Pick<Profile, 'keys' | 'buttons' | 'mouse' | 'sameKeys' | 'keyCaps'> & { /** a gamepad's button → what presses it */ padNames?: Record<string, string>; /** the button of the gamepad that the page has for the same thing as this key */ padFor?: (code: string) => number | null; /** the button of the gamepad that does this, where the page is played with one */ padDoes?: (act: Act) => number | undefined; /** the right stick is a drag of the picture */ drags?: boolean; /** the keys on the ring, in its order: it changes as he plays */ ring?: () => readonly (string | undefined)[] } = {}) {
    // A key may have several controls: the plainest one is named.
    const rank = (c: string) => (c.endsWith('-hold') ? 2 : c.endsWith('-tap') ? 1 : 0);
    const map = Object.entries(page.keys ?? {}).sort(([a], [b]) => rank(a) - rank(b)) as Array<[Control, string]>;
    for (const [control, codes] of map) for (const code of codes.split(/[ +]/)) {
      const name = code === 'Pause' ? 'Escape' : code.replace('Button', 'Mouse');
      if (!this.controls.has(name)) this.controls.set(name, control);
    }
    for (const [key, same] of Object.entries(page.sameKeys ?? {})) {
      const control = this.controls.get(same);
      if (control && !this.controls.has(key)) this.controls.set(key, control);
    }
    // A trigger that also clicks makes no keyboard of a gamepad.
    this.keyboard = map.some(([, codes]) => !page.padDoes || !codes.split(/[ +]/).every((c) => /^(?:Button|Wheel)/.test(c)));
  }

  /** Is this element one of the keys in the page's list of what they do? */
  lists(el: Element): boolean { return !!this.page.keyCaps && el.matches(this.page.keyCaps); }

  /** A text that is nothing but the name of a key, on a picture of one. Null: leave it.
   * Outside play the page gets no right button and no wheel of the mouse from the controllers: `mouse` is false then. */
  cap(text: string, mouse = true): string | null {
    const label = this.label(text, true);
    if (!mouse && /^(?:rmb|right.(?:click|mouse)|.*wheel$)/i.test(text.trim())) return null;
    if (!label) { // "E C  Kicks", "Y / 6  Ice / Fire"; "S E" are ways of a stick
      const two = /^\s*([B-CE-RT-VX-Z]) ?(?:\/ ?| )([B-CE-RT-VX-Z\d])\s*$/.exec(text)?.slice(1).map((k) => this.presses(k) ?? (/\d/.test(k) ? this.cap(k) : null));
      return two?.every(Boolean) ? two.join(' / ') : null;
    }
    return capital(spoken(label));
  }

  /** What presses the key of this name, a letter as well. Null: it is no key, or nothing does. */
  presses(text: string): string | null {
    const name = text.trim().toLowerCase(), code = NAMES[name] ?? (/^[a-z]$/.test(name) ? 'Key' + name.toUpperCase() : null);
    return code && !code.startsWith('Mouse') && (this.controls.has(code) || this.onRing(code)) ? this.cap(text) : null;
  }

  /** Keys side by side that are one stick together. */
  stick(letters: string[]): string | null {
    const codes = letters.map((l) => (/^[A-Z]$/i.test(l) ? 'Key' + l.toUpperCase() : /^[←↑→↓]$/.test(l) ? NAMES[l]! : '')), stick = codes.every(Boolean) ? this.stickOf(codes) : null;
    return stick && capital(stick);
  }

  /** Keys named inside a text. */
  edits(text: string): Edit[] {
    const found: Array<Edit & { alone: string }> = [];
    const add = (start: number, end: number, label: Label | null, verb = '') => {
      if (!label || found.some((e) => start < e.end && end > e.start)) return;
      const how = label.how === 'hold' ? 'hold ' : label.how === 'press' ? 'press ' : verb && verb + ' ';
      const s = how + label.text;
      found.push({ start, end, text: /^\s*$/.test(text.slice(0, start)) || (verb && isCapital(text[start]!)) ? capital(s) : s, alone: label.text });
    };
    for (const m of text.matchAll(STICK_KEYS)) {
      const stick = this.stick(m[0].match(/[A-Z]/g)!);
      if (stick) found.push({ start: m.index, end: m.index + m[0].length, text: `[${stick}]`, alone: stick });
    }
    for (const m of text.matchAll(BRACKETS)) {
      if (found.some((e) => m.index >= e.start && m.index < e.end)) continue;
      const does = this.byDeed(m[1]!, text.slice(m.index + m[0].length - 1)), label = does ?? (/^\d$/.test(m[1]!) ? null : this.label(m[1]!, true));
      if (label) found.push({ start: m.index, end: m.index + m[0].length, text: `[${does ? capital(spoken(does)) : this.cap(m[1]!)}]`, alone: label.text });
    }
    for (const m of text.matchAll(VERB)) {
      const [all, verb, down = '', , key] = m;
      if (/^(?:[a-z]{1,2}|[a-z] ?\/.*|[wasd]{4}|wheel|mouse)$/.test(key!)) continue; // "press on": VERB ignores the case
      const end = m.index + all.length, does = this.byDeed(key!, text.slice(end)), same = does ? OR_ARROW.exec(text.slice(end))?.[0].length ?? 0 : 0;
      add(m.index, end + same, does ?? this.label(key!, true), verb!.toLowerCase() + down);
    }
    for (const m of text.matchAll(PHRASE)) {
      const key = m[2]!, start = m.index + m[1]!.replace(/the\s+$/, '').length;
      const rest = text.slice(m.index + m[0].length), does = this.byDeed(key, rest);
      if (!does && /^[WASD]$/.test(key) && !(/[·•|]/.test(m[1]!) && /^\s+to\s+\p{Ll}{3}/u.test(rest))) continue; // "A to B", but "release · S to crouch"
      if (/^arrow(?:s| keys)$/i.test(key)) { // the same as the letters named before them
        const last = found.find((e) => e.end <= start && JOINED.test(text.slice(e.end, start)));
        const stick = !last && /^ARROW/.test(key) && (this.stickOf(['ArrowLeft', 'ArrowRight']) ?? this.stickOf(['KeyA', 'KeyD']));
        if (last) last.end = m.index + m[0].length;
        else if (stick) add(start, m.index + m[0].length, { text: stick });
        continue;
      }
      add(start, m.index + m[0].length, does ?? this.label(key, /^\s*[—–]/.test(rest)));
    }
    for (const m of text.matchAll(SIGN)) {
      const key = m[2]!, end = m.index + m[0].length, act = deedIn(text.slice(end), key);
      if (!act ? !SURE.test(key) : (/^[WASD]$/.test(key) && !PEDAL.test(act))) continue; // "S · Open world"
      const n = found.length;
      add(m.index + m[1]!.length, end, this.byDeed(key, text.slice(end)) ?? this.label(key, true));
      if (found.length > n) found[n]!.text = capital(found[n]!.text);
    }
    found.sort((a, b) => a.start - b.start);
    // "Q or right click" may be the same trigger twice.
    for (let i = found.length - 1; i > 0; i--) {
      const [a, b] = [found[i - 1]!, found[i]!];
      if (a.alone === b.alone && JOINED.test(text.slice(a.end, b.start))) { a.end = b.end; found.splice(i, 1); }
    }
    const loud = CALLED_OUT.test(text); // "SPACE TO BOOST"
    return found.map(({ start, end, text: t }) => ({ start, end, text: loud ? t.toUpperCase() : t }));
  }

  /** `sure`: it is a key for certain. A letter that no control presses then must not pass for a button of the controller. */
  private label(text: string, sure: boolean): Label | null {
    const name = text.trim().toLowerCase().replace(/[-\s]+/g, ' ');
    if (sure && this.page.drags && /^(?:(?:left )?(?:click|mouse) ?(?:\+|&|and)? ?)?drag$/.test(name)) return { text: 'right stick' };
    if (name === 'mouse') return this.page.mouse ? { text: this.page.mouse.look ? 'right stick' : 'right controller' } : null;
    const cross = CROSS.exec(name)?.slice(1).findIndex(Boolean);
    if (cross !== undefined) return this.onRing('Pad' + (12 + cross));
    const letters = name.replace(/[ /]/g, '');
    if (/^[a-z]{2,4}$/.test(letters) && !(name in NAMES)) {
      const stick = this.stickOf([...letters].map((c) => 'Key' + c.toUpperCase()));
      if (stick) return { text: stick };
    }
    const code = NAMES[name] ?? (/^[a-z]$/.test(name) ? 'Key' + name.toUpperCase() : /^\d$/.test(name) ? 'Digit' + name : null);
    const control = code && this.controls.get(code);
    if (control) return nameOf(control);
    const ringed = code && this.onRing(code);
    if (ringed) return ringed;
    const twin = code && this.page.padFor?.(code.replace('Mouse', 'Button'));
    if (typeof twin === 'number') { const label = this.onRing('Pad' + twin) ?? this.padButton(twin); if (label) return label; }
    if (this.keyboard && /^[a-z]$/.test(name)) return sure && /^[abxy]$/.test(name) ? { text: name.toUpperCase() + ' key' } : null;
    return this.padButton(name);
  }

  /** The right stick is pressed, tilted to where the key is on the ring, and let go. */
  private onRing(code: string): Label | null {
    const ring = this.page.ring?.() ?? [], at = ring.indexOf(code), n = ring.length;
    if (at < 0) return null;
    const way = Math.round((at / n) * 8) % 8;
    return { text: 'right stick' + (Math.round((way / 8) * n) % n === at ? ' ' + AROUND[way] : ''), how: 'press' };
  }

  /** A page played with a gamepad may still name the key: nothing presses that one, but a button of the gamepad does the same. */
  private byDeed(key: string, after: string): Label | null {
    const name = key.trim().toLowerCase().replace(/[-\s]+/g, ' '), code = NAMES[name] ?? (/^[a-z]$/.test(name) ? 'Key' + name.toUpperCase() : null);
    if (!this.page.padDoes || !code || this.controls.has(code)) return null;
    const act = deedIn(after, key), index = act && !(/^[wasd]$/.test(name) && !PEDAL.test(act)) ? this.page.padDoes(act) : undefined;
    return index === undefined ? null : this.padButton(index);
  }

  private padButton(name: string | number): Label | null {
    const index = typeof name === 'number' ? name : PAD[name];
    if (index === undefined) return null;
    const other = this.page.padNames?.[index];
    if (other) return { text: other };
    const from = { ...DEFAULT_BUTTONS, ...this.page.buttons }[index];
    const text = from && XR_BUTTONS[from[0] + from[1]];
    return text ? { text, ...(from[1] === 3 && { how: 'press' as const }) } : null;
  }

  /** All directions of one stick, or two opposite ones. */
  private stickOf(codes: string[]): string | null {
    const ways = new Set<string>();
    let hand = '';
    for (const code of codes) {
      const m = /^(left|right)-stick-(up|down|left|right)$/.exec(this.controls.get(code) ?? '');
      if (!m || (hand && hand !== m[1])) return null;
      hand = m[1]!;
      ways.add(m[2]!);
    }
    return ways.size === codes.length && (ways.size === 4 || (ways.size === 2 && OPPOSITE.some((p) => p.every((w) => ways.has(w))))) ? hand + ' stick' : null;
  }
}

function nameOf(control: Control): Label {
  const [, base, hold] = /^(.+?)(?:-tap|(-hold))?$/.exec(control)!;
  const m = /^(left|right)-stick-(up|down|left|right|press)$/.exec(base!);
  const text = m ? `${m[1]} stick${m[2] === 'press' ? '' : STICK[m[2] as keyof typeof STICK]}` : base!.length === 1 ? base!.toUpperCase() : base!.replace('-', ' ');
  return hold ? { text, how: 'hold' } : m?.[2] === 'press' ? { text, how: 'press' } : { text };
}

/** The name of a key, and never a grade or a number. */
const SURELY = /^(?:space(?:bar)?|shift|ctrl|esc(?:ape)?|tab|w ?a ?s ?d|[lr]mb)$/i;
const PEDAL = /^(?:gas|brake|faster|slower)$/;
// "W · Forward", also in the language that the page has chosen by the browser.
const ONWARD = /^(?:forwards?|ahead|вперёд|вперед|vorwärts|avan[cçz]\p{L}*|acc?[eé]l[eé]r\p{L}*|beschleunig\p{L}*|前[进進])(?!\p{L})/iu;
const BACKWARD = /^(?:back(?:wards?)?|reverse|назад|задний ход|rückwärts|recul\p{L}*|retroced\p{L}*|marcha atrás|倒车|后退|後退|バック)(?!\p{L})/iu;
/** What the words after a key say that it does, if they are known. */
function deedIn(after: string, key: string): Act | null {
  const does = DEED.exec(after)?.[1] ?? '', act = actOf(does);
  if (/^[w↑]$/i.test(key.trim()) && ONWARD.test(does)) return 'gas';
  if (/^[s↓]$/i.test(key.trim()) && BACKWARD.test(does)) return 'brake';
  return /^(?:other|none|move)$/.test(act) ? null : act;
}
/** For a place too narrow for the whole name: "press right stick ↙" → "stick ↙", as only the right one has a ring; "left trigger" → "L trigger". */
export const brief = (name: string): string => name.replace(/^press right (stick [↖↗↘↙↑↓←→])$/i, '$1').replace(/(?<!\p{L})(l)eft (?=stick|trigger|grip)|(?<!\p{L})(r)ight (?=stick|trigger|grip)/giu, (_, l?: string, r?: string) => (l ?? r)!.toUpperCase() + ' ');
const spoken = (l: Label) => (l.how ? l.how + ' ' : '') + l.text;
const isCapital = (c: string) => c !== c.toLowerCase();
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Does the page show a key with this element? 'maybe': only a bold letter in front of what it does. `caught`: the page has the mouse. */
export function keyCapOf(el: Element, caught = false): 'yes' | 'maybe' | 'no' {
  if (!caught && el.closest('button,a,[role="button"]')) return 'no'; // the ray presses these, but there is none while the page has the mouse
  if (el.localName === 'kbd' || /(?:^|[-_\s])(?:key|kbd|keycap)(?:$|[-_\s])/i.test(el.getAttribute('class') ?? '')) return 'yes';
  const does = el.closest('[aria-keyshortcuts]')?.getAttribute('aria-keyshortcuts')?.toLowerCase().split(/\s+/); // a page says itself which keys do what the button does
  if (does?.includes((el.textContent ?? '').trim().toLowerCase())) return 'yes';
  if (!/^(?:b|strong|dt)$/.test(el.localName) || !/^\s*[a-z]/i.test(textAfter(el)) || UNIT.test(textAfter(el))) return 'no';
  // "<b>W</b> pump · <b>space</b> crouch": where the others are keys, so is a single letter.
  return [...el.parentElement?.children ?? []].some((o) => o !== el && o.localName === el.localName && SURELY.test((o.textContent ?? '').trim())) || inKeyList(el) ? 'yes' : 'maybe';
}

/** "<span><b>S</b> Crouch</span><span><b>Space</b> Dash</span>": one of the page's keys with what they do in play, each in a box of its own. */
export function inKeyList(el: Element): boolean {
  const row = el.parentElement;
  if (!row || row.firstElementChild !== el || row.childElementCount > 1) return false;
  const others = [...row.parentElement?.children ?? []].filter((o) => o !== row && o.localName === row.localName && o.firstElementChild?.localName === el.localName);
  return others.length > 1 && others.some((o) => SURELY.test((o.firstElementChild!.textContent ?? '').trim()));
}

function textAfter(el: Element): string {
  // "<i><b>Q</b><b>E</b></i>Down / up": the text is beside the box with all of the keys.
  const box = el.parentElement, keys = box && box.childNodes.length < 6 && [...box.childNodes].every((n) => (n.nodeType === 1 ? (n as Element).localName === el.localName && (n.textContent ?? '').trim().length < 9 : !(n.textContent ?? '').trim()));
  return (keys ? box : el).nextSibling?.textContent ?? '';
}

/** A single letter in bold may as well be a grade, a digit the number of a slot. */
export function isLikelyKey(text: string, cap: 'yes' | 'maybe'): boolean { return !(cap === 'yes' ? /^\s*\d\s*$/ : /^\s*[\dWASD]\s*$/).test(text); }

interface Placed { x: number; y: number; w: number; h: number; own: boolean; /** how much wider than on the page */ grown?: number; /** part of a paragraph: how far to the right that goes */ edge?: number; /** grows to the left */ listed?: boolean }

/** What stands between two texts of a line, px of the page, and how far to the right it goes with them. */
export interface Aside { from: number; to: number; y: number; h: number; by: number }
type Cap = { x: number; y: number; w: number; h: number; own: boolean; kind: string; fade?: { layers: Array<{ w: number }> } };

/** The names of buttons are longer than those of keys: moves what stands to the right of them on the same line. `boxes`: the caps of the keys grow with them. */
export function makeRoom(items: Placed[], width: number, boxes: Cap[] = []): Aside[] {
  const done = new Set<Placed>(), aside: Aside[] = [];
  for (const grown of items) {
    if (!grown.grown || done.has(grown)) continue;
    const mid = grown.y + grown.h / 2;
    const row = items.filter((i) => i.own === grown.own && Math.abs(i.y + i.h / 2 - mid) < Math.min(i.h, grown.h) * 0.6).sort((a, b) => a.x - b.x);
    // What stands close together belongs together.
    const before = row.map((i) => ({ x: i.x, right: i.x + i.w - (i.grown ?? 0) }));
    const apart = grown.h * 2.5;
    let first = row.indexOf(grown), last = first;
    while (first > 0 && before[first]!.x - before[first - 1]!.right < apart) first--;
    while (last < row.length - 1 && before[last + 1]!.x - before[last]!.right < apart) last++;
    if (!grown.listed && grown.edge === undefined) { // an icon may stand between a key and what it does: whatever the name would reach goes along
      let more = row.slice(first, last + 1).reduce((sum, i) => sum + (i.grown ?? 0), 0);
      while (last < row.length - 1 && before[last + 1]!.x < before[last]!.right + more + grown.h * 0.3) more += row[++last]!.grown ?? 0;
    }
    const run = row.slice(first, last + 1), was = before.slice(first, last + 1);
    place(run, was, grown, width);
    for (const i of run) done.add(i);
    run.forEach((i, k) => {
      const next = was[k + 1], by = i.x + i.w - was[k]!.right;
      if (next && by && next.x > was[k]!.right) aside.push({ from: was[k]!.right, to: next.x, y: i.y, h: i.h, by });
      if (i.grown) widen(boxes, i, was[k]!, run, was);
    });
    hold(boxes, run, was, grown, width);
  }
  return aside;
}

/** The cap that is drawn around a key, or around it and its neighbours. */
function widen(boxes: Cap[], key: Placed, at: { x: number; right: number }, run: Placed[], was: Array<{ x: number; right: number }>): void {
  const air = key.h * 1.5, mid = key.y + key.h / 2;
  for (const b of boxes) {
    if (b.kind !== 'plate' || b.own !== key.own || b.h > key.h * 3 || Math.abs(b.y + b.h / 2 - mid) > key.h * 0.6 || b.x > at.x + 1 || b.x + b.w < at.right - 1) continue;
    const on = was.flatMap((w, k) => (w.x >= b.x - 1 && w.right <= b.x + b.w + 1 ? [k] : [])), l = on[0]!, r = on.at(-1)!;
    if (key !== run[on.find((k) => run[k]!.grown)!]) continue; // once for all that is in it
    const [left, right] = [was[l]!.x - b.x, b.x + b.w - was[r]!.right];
    if (left > air || right > air) continue; // a bar with a text in it
    const w = Math.round(run[r]!.x + run[r]!.w + right - run[l]!.x + left);
    for (const layer of b.fade?.layers ?? []) if (layer.w >= b.w - 2) layer.w += w - b.w;
    b.x = Math.round(run[l]!.x - left);
    b.w = w;
  }
}

/** The panel that a line stands in, with others above or below it: the line does not stick out of it. A panel as wide as half the page stays, so does the air that it had. */
function hold(boxes: Cap[], run: Placed[], was: Array<{ x: number; right: number }>, line: Placed, width: number): void {
  const left = was[0]!.x, right = was.at(-1)!.right, end = Math.min(width, Math.max(...run.map((i) => i.x + i.w)));
  for (const b of boxes) {
    if (b.kind !== 'plate' || b.own !== line.own || b.w > width / 2 || b.x > left || b.x + b.w < right || b.y > line.y || b.y + b.h < line.y + line.h) continue;
    if (b.x + b.w > end + 2) continue; // there is room, or it has grown with the key already
    const more = Math.round(end + Math.min(b.x + b.w - right, line.h) - b.x - b.w);
    if (more <= 0) continue;
    for (const layer of b.fade?.layers ?? []) if (layer.w >= b.w - 2) layer.w += more;
    b.w += more;
  }
}

/** The icons between the texts that have been moved. */
export function withAside<T extends { x: number; y: number; w: number; h: number }>(list: T[], aside: readonly Aside[], move: (one: T, by: number) => T): T[] {
  return list.map((d) => {
    const mid = d.y + d.h / 2, at = aside.find((a) => d.x >= a.from - 2 && d.x + d.w <= a.to + 2 && mid > a.y - a.h * 0.3 && mid < a.y + a.h * 1.3);
    return at ? move(d, at.by) : d;
  });
}

function place(run: Placed[], before: Array<{ x: number; right: number }>, grown: Placed, width: number): void {
  if (grown.listed) {
    const end = run.findLastIndex((i) => i.listed && i.grown);
    let back = run.reduce((sum, i) => sum + (i.listed ? i.grown ?? 0 : 0), 0);
    const lack = Math.max(0, back - run[0]!.x); // no room up to the edge: what they do gives way
    run.forEach((i, k) => { i.x += lack; if (k <= end) { i.x -= back; back -= i.grown ?? 0; } });
    return;
  }
  const left = before[0]!.x, right = before.at(-1)!.right;
  let shift = 0;
  for (const i of run) { i.x += shift; shift += i.grown ?? 0; }
  if (grown.edge !== undefined) { // a line of a paragraph is squeezed instead
    const k = Math.min(1, (Math.max(grown.edge, right) - left) / (right + shift - left));
    for (const i of run) { i.x = Math.round(left + (i.x - left) * k); if (k < 1) i.w = Math.max(1, Math.round((i.w * k - 4) / 1.08)); } // drawPageUi lets a text be that much wider
    return;
  }
  const centered = Math.abs((left + right) / 2 - width / 2) < width * 0.04;
  let back = centered ? shift / 2 : 0;
  back = Math.min(Math.max(back, right + shift - width), Math.max(0, left));
  for (const i of run) i.x = Math.round(i.x - back);
}
