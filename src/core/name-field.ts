/** A field that asks who is playing: by its own words, or by the few that stand beside it. */
const NAME = /\b(name|nick(name)?|callsign|username|player|pilot|handle)\b|(^|\s)(имя|ник|позывной)/i, OTHER = /mail|password|search|chat|message|code|room|server|find/i;
const BESIDE = 160; // letters: more is not a label of the field, but a whole menu

const parentOf = (el: Element): Element | null => el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null;

export function asksName(input: HTMLInputElement): boolean {
  if (input.type !== 'text' || input.readOnly) return false;
  const own = [input.name, input.id, input.placeholder, input.autocomplete, input.getAttribute('aria-label'), ...[...(input.labels ?? [])].map((l) => l.textContent)].join(' ').replace(/([a-z])([A-Z])|[_-]+/g, '$1 $2');
  if (OTHER.test(own)) return false;
  if (NAME.test(own)) return true;
  for (let e = parentOf(input), i = 0; e && i < 3; e = parentOf(e), i++) {
    const words = (e as HTMLElement).innerText?.trim() ?? '';
    if (words.length > BESIDE || OTHER.test(words)) return false;
    if (NAME.test(words)) return true;
  }
  return false;
}

const EMPTY = 'input:not([type]),input[type="text"]', SECRET = 'input[type="password"],input[type="email"]';
const JOIN = /^\W*(?:join|launch|go|let.?s go|ready|ride|drive|race|fly|fight|spawn|embark|connect|set off|поехали|в бой|вперёд)(?!\p{L})/iu;
const NEAR = 4; // boxes around a button that says nothing of a start: more is not its form any more
const isShown = (el: Element): boolean => { const r = el.getBoundingClientRect(); return r.width > 3 && r.height > 3 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
/** Is it the one button with words in the box: a window that asks for a name and has one way on, whatever the language. */
const isOnly = (button: Element, box: Element): boolean => /\p{L}{2}/u.test(button.textContent ?? '') && [...box.querySelectorAll('button,[role="button"],a[href]')].every((b) => b === button || !/\p{L}{2}/u.test(b.textContent ?? '') || !isShown(b));

/**
 * The empty field for a name that a press on `button` leaves behind: a game answers that with a word under the field, or with a button that
 * can't be pressed, and there is no keyboard in VR. `starts`: does the button say that the game begins? An account is the player's own thing.
 */
export function unnamed(button: Element, starts: boolean): HTMLInputElement | null {
  const form = (button as HTMLButtonElement).form ?? null, off = button.matches(':disabled'), sends = !!form && (button as HTMLButtonElement).type === 'submit';
  starts ||= JOIN.test(button.textContent ?? '');
  for (let e: Element | null = button, i = 0; e; e = parentOf(e), i++) {
    if (!starts && i > NEAR && !(form && form.contains(e))) return null;
    const fields = [...e.querySelectorAll<HTMLInputElement>(EMPTY)].filter((f) => asksName(f) && !f.disabled && isShown(f));
    if (!fields.length) continue;
    if (!starts && !off && !sends && !(i <= NEAR && isOnly(button, e))) return null;
    if ([...(fields[0]!.form ?? e).querySelectorAll(SECRET)].some(isShown)) return null;
    return fields.find((f) => !f.value.trim()) ?? null;
  }
  return null;
}
