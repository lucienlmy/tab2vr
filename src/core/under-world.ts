// A page that shows its world on a flat canvas over its window has a sheet of its own colour under that canvas. In VR the world is not on the
// canvas but behind the whole page, and the sheet would hide it.
import type { Box, Rect } from './page-ui';

interface Content { boxes: Box[]; wide?: Box[] }

export class UnderWorld {
  /** The colours of the sheets that were under the world. */
  private seen = new Set<string | undefined>();

  /**
   * `shown`: the page shows its world on such a canvas now. The page is read over several frames: when it closes that canvas in the middle
   * of it, the sheet has been read and the canvas is gone. So a sheet that was under the world is left out until the page is without it.
   */
  without<T extends Content>(content: T, { width, height }: { width: number; height: number }, shown: boolean): T {
    if (!shown && !this.seen.size) return content;
    const covers = (b: Rect & { own?: boolean }) => !b.own && b.x <= 1 && b.y <= 1 && b.x + b.w >= width - 1 && b.y + b.h >= height - 1;
    const sheets = [...content.boxes, ...(content.wide ?? [])].filter((b) => covers(b) && (shown || this.seen.has(b.color)));
    this.seen = new Set(sheets.map((b) => b.color));
    if (!sheets.length) return content;
    const stays = (b: Box) => !sheets.includes(b);
    return { ...content, boxes: content.boxes.filter(stays), wide: content.wide?.filter(stays) };
  }
}
