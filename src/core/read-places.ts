// A page may draw a small view of its own right over one of its HTML elements: the face of who is calling, in its frame. It asks where that is in its
// window, which stays the monitor's in VR, and counts from the lower edge of a window that may be the eye's by then. So the element says where it belongs.
import type { Four } from './inset';

const KEPT = 16; // the last ones: a page asks right before it draws
const NEAR = 1.5; // px: pages round

type Box = Pick<DOMRect, 'left' | 'width' | 'height' | 'bottom'>;

export class ReadPlaces {
  private readonly boxes: Box[] = [];
  private next = 0;
  private readonly undo: () => void;

  /** `listens`: it is the page that runs now. */
  constructor(private readonly win: Window, listens: () => boolean) {
    const proto = (win as unknown as { Element: { prototype: Element } }).Element.prototype, own = Object.getOwnPropertyDescriptor(proto, 'getBoundingClientRect');
    const { getBoundingClientRect } = proto, note = (box: Box) => { this.boxes[this.next] = box; this.next = (this.next + 1) % KEPT; };
    const mine = function (this: Element) {
      const box = getBoundingClientRect.call(this);
      if (listens()) note(box);
      return box;
    };
    proto.getBoundingClientRect = mine;
    this.undo = () => { if (own && proto.getBoundingClientRect === mine) Object.defineProperty(proto, 'getBoundingClientRect', own); };
  }

  /** The element that the page draws over with this view: where it is in the window, from the bottom left. */
  under([x, , w, h]: Four): Four | null {
    const box = this.boxes.find((b) => Math.abs(b.left - x) < NEAR && Math.abs(b.width - w) < NEAR && Math.abs(b.height - h) < NEAR);
    return box ? [box.left, this.win.innerHeight - box.bottom, box.width, box.height] : null;
  }

  dispose(): void { this.undo(); this.boxes.length = 0; }
}
