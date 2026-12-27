// We look at a picture while three.js is still at it: that is the last moment before the card forgets how far away everything is. What we tell the
// card then is nobody's business who writes down what three.js says, and afterwards the card is as it was.
export interface Aside { on: boolean }

const all = new WeakMap<object, Aside>();
/** Is somebody of ours talking to this card? */
export function asideOf(gl: object): Aside {
  let a = all.get(gl);
  if (!a) all.set(gl, a = { on: false });
  return a;
}

/** `what` leaves the card as it was. */
export function aside(gl: object, what: () => void): void {
  const a = asideOf(gl), was = a.on;
  a.on = true;
  try { what(); } finally { a.on = was; }
}
