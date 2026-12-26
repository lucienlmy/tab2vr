import { alphaOf, PANEL_TAG } from './page-ui';

// "Click anywhere to start", "Press SPACE to begin": many pages begin with such words and no button at all.
const VERB = 'start|play|begin|continue|resume|proceed|enter|ride|race|drive|fly|launch';
// "To start", "to start the game" and no more: "to start the engine", "to play music", "to enter the car" are said in the middle of a game.
const TO = `to\\s(?:${VERB})(?: (?:the |your |a |new )*(?:game|run|race|ride|match|mission|journey|adventure|experience|world|playing|exploring|driving|flying))?(?=[ \\t]*(?:$|[\\n.,!…·•|–—:;()\\[\\]▶►]|\\s+or\\s))`;
const CLICK = new RegExp(`(?:click|tap)(?:\\s+(?:anywhere|here|(?:on )?the screen|(?:the |your )?mouse|once))?,?\\s+${TO}`, 'i');
const KEY = new RegExp(`(?:press|hit|push|tap)(?: the)?\\W{1,3}(space ?bar|space|enter|return)(?![a-z])(?:\\W{1,3}(?:key|bar))?[^.!?\\n]{0,20}?\\W{1,3}${TO}`, 'i');
const ANY = new RegExp(`(?:press|hit|push|tap) (?:any|a) (?:key|button)(?:(?:,? or [^.!?\\n]{1,24}?)?,?\\s+${TO}|(?=[ \\t]*(?:$|[\\n.!…])))`, 'i');
const RU = { click: /(?:клик\p{L}*|нажмите|нажми|коснитесь)[^.!?\n]{0,30}?,?\s(?:чтобы|для) (?:нача|старт|игр|продолж)/iu, space: /(?:нажмите|нажми)\W{1,3}(?:клавишу\W{1,3})?пробел[^.!?\n]{0,5}(?:чтобы|для) (?:нача|старт|игр|продолж)/iu, any: /(?:нажмите|нажми) (?:на )?любую (?:клавишу|кнопку)/iu };
const FIRST = /click|tap|press|hit|push|клик|нажми|косни/i;
const LONG = 400; // characters: more is no line on a start screen

export interface StartAsk { click: boolean; key: 'Space' | 'Enter' | null }

/** What the page asks for before it begins, or null. Lines are kept apart: what comes after "to start" matters. */
export function startAsk(text: string): StartAsk | null {
  const t = text.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n'), key = KEY.exec(t)?.[1]?.toLowerCase();
  const code = key ? (key.startsWith('space') ? 'Space' : 'Enter') : RU.space.test(t) ? 'Space' : ANY.test(t) || RU.any.test(t) ? 'Enter' : null;
  const click = CLICK.test(t) || (!RU.space.test(t) && !RU.any.test(t) && RU.click.test(t));
  return click || code ? { click, key: code } : null;
}

/** Does it stand on a sheet that keeps the mouse from the game? Such a page is no HUD, and has no edges for hints. */
function onSheet(win: Window & typeof globalThis, el: Element): boolean {
  const { document: doc, innerWidth: width, innerHeight: height } = win;
  for (const over of doc.elementsFromPoint(width / 2, height / 2)) {
    if (over.localName === PANEL_TAG) continue;
    if (over.localName === 'canvas' || over === doc.body || over === doc.documentElement) return false;
    const r = over.getBoundingClientRect(), { backgroundColor, backgroundImage } = win.getComputedStyle(over);
    if (over.contains(el) && r.width >= width * 0.9 && r.height >= height * 0.9 && (alphaOf(backgroundColor) > 0.2 || backgroundImage !== 'none')) return !over.querySelector('canvas');
  }
  return false;
}

/** The element that asks, where the player sees it: over the game not at the edges, where a game keeps its hints. */
export function findStartAsk(win: Window & typeof globalThis): { el: HTMLElement; ask: StartAsk } | null {
  const { document: doc, innerWidth: width, innerHeight: height } = win;
  if (!doc.body) return null;
  const nodes = doc.createTreeWalker(doc.body, 4 /* text */);
  while (nodes.nextNode()) {
    if (!FIRST.test((nodes.currentNode as Text).data)) continue;
    // "Press <kbd>SPACE</kbd> to start": the line is in what holds the pieces.
    let el = nodes.currentNode.parentElement;
    if (!el || /^(?:script|style|noscript|template)$/.test(el.localName) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    for (let i = 0; el && el !== doc.body && i < 3; i++, el = el.parentElement) {
      const text = (el as HTMLElement).innerText ?? '';
      if (text.length > LONG) break;
      const ask = startAsk(text);
      if (!ask) continue;
      const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      const inside = x > 0 && x < width && y > 0 && y < height, middle = x > width * 0.25 && x < width * 0.75 && y > height * 0.15 && y < height * 0.95;
      if (r.width && (middle || (inside && onSheet(win, el)))) return { el: el as HTMLElement, ask };
      break;
    }
  }
  return null;
}

/** It goes away already: the page has heard, and only takes its time. Words that blink do so for ever. */
export function isLeaving(el: Element): boolean {
  return el.ownerDocument.getAnimations().some((a) => {
    const { target } = (a.effect ?? {}) as KeyframeEffect;
    return a.playState === 'running' && !!target?.contains(el) && a.effect!.getTiming().iterations !== Infinity;
  });
}
