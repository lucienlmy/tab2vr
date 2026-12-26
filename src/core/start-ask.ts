// "Click anywhere to start", "Press SPACE to begin": many pages begin with such words and no button at all.
const VERB = 'start|play|begin|continue|resume|proceed|enter the game';
const CLICK = new RegExp(`(?:click|tap)(?: (?:anywhere|here|(?:on )?the screen|(?:the |your )?mouse|once))?,? to (?:${VERB}|ride|race|drive|fly|launch)(?![a-z])`, 'i');
const KEY = new RegExp(`(?:press|hit|push|tap)(?: the)?\\W{1,3}(space ?bar|space|enter|return)(?![a-z])(?:\\W{1,3}(?:key|bar))?(?:[^.!?]{0,20}?)\\W{1,3}to (?:${VERB})(?![a-z])`, 'i');
const ANY = /(?:press|hit|push|tap) (?:any|a) (?:key|button)(?![a-z])/i;
const RU = { click: /(?:клик\p{L}*|нажмите|нажми|коснитесь)[^.!?]{0,30}?,? (?:чтобы|для) (?:нача|старт|игр|продолж)/iu, space: /(?:нажмите|нажми)\W{1,3}(?:клавишу\W{1,3})?пробел/iu, any: /(?:нажмите|нажми) (?:на )?любую (?:клавишу|кнопку)/iu };

export interface StartAsk { click: boolean; key: 'Space' | 'Enter' | null }

/** What the page asks for before it begins, or null. */
export function startAsk(text: string): StartAsk | null {
  const t = text.replace(/\s+/g, ' '), key = KEY.exec(t)?.[1]?.toLowerCase();
  const code = key ? (key.startsWith('space') ? 'Space' : 'Enter') : RU.space.test(t) ? 'Space' : ANY.test(t) || RU.any.test(t) ? 'Enter' : null;
  const click = CLICK.test(t) || RU.click.test(t);
  return click || code ? { click, key: code } : null;
}
