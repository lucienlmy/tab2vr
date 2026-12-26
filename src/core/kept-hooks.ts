/**
 * Puts methods of ours over those of the page's object, for as long as the object lives.
 * A page may put its own method over a method of the class for a while, and then only delete it, to have that of the class again
 * (as one does that lists what it draws, to compile it). Ours would be gone with it: so it lies between the object and its class.
 */
export function keepOver<T extends object>(object: T, methods: Partial<T>): void {
  let layer: object | null = null;
  for (const name of Object.keys(methods) as Array<keyof T & string>) {
    if (Object.hasOwn(object, name)) { object[name] = methods[name]!; continue; } // the constructor's own: whoever deletes it has none
    layer ??= Object.create(Object.getPrototypeOf(object) as object) as object;
    Object.defineProperty(layer, name, { value: methods[name], writable: true, configurable: true, enumerable: false });
  }
  if (layer) Object.setPrototypeOf(object, layer);
}
