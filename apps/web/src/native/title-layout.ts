// Where the title's few things stand: the wordmark and a short column of entries under it, with the best run as one
// small line. The user, 2026-12-01: "Simplify the title." On a wide screen the column stands over the open sea at the
// right of the still scene; upright, the wordmark stands high and the entries low, with the camp between them.
import { Rect } from '../../../../packages/native-ui/src/index';
import { touchTarget } from './mobile-layout';

export const titleLayoutRules = {
  /** An entry's height and the gap between entries, with a mouse and on touch. */
  entry: { mouse: 48, touch: 56, gap: 6 },
  /** The entries' lettering. */
  size: 22,
  /** The column's width at most. */
  column: 300,
  /** Where the column's axis stands on a wide screen, as a share of the width. */
  axis: 0.79,
};
export interface TitleLayout {
  mark: { center: number; top: number; width: number };
  entries: Rect[];
  best: Rect;
  /** Upright, a quiet plate under the entries, which stand low over the picture. */
  plate?: Rect;
}
/** The wordmark's height for its width (`title-wordmark.ts`). */
const markHeight = (width: number): number => (width * 1280) / 5600;
export function titleLayout(width: number, height: number, count: number, touch: boolean): TitleLayout {
  const { entry, column } = titleLayoutRules,
    h = touch ? Math.max(touchTarget, entry.touch) : entry.mouse,
    pitch = h + entry.gap,
    stack = count * pitch - entry.gap,
    low = height < 500 && width >= height,
    narrow = width < 680,
    colW = Math.min(column, low ? width * 0.4 : width - 48),
    bestH = 20;
  let axis: number, markW: number, markTop: number, first: number;
  if (low) {
    // A short screen held sideways: the wordmark high at the left, over the sky, and the entries at the right.
    axis = width * 0.74;
    markW = Math.min(420, width * 0.44);
    markTop = Math.max(12, height * 0.05);
    first = (height - stack - bestH - 8) / 2;
    const mark = { center: width * 0.28, top: markTop, width: markW };
    return finish(mark, axis, colW, first, h, pitch, count, bestH);
  }
  if (narrow) {
    axis = width / 2;
    markW = Math.min(520, width - 48);
    markTop = Math.max(20, height * 0.08);
    // The entries low on the screen, above the browser's own word about sound at its foot.
    first = height - 64 - bestH - stack;
    const laid = finish({ center: axis, top: markTop, width: markW }, axis, colW, first, h, pitch, count, bestH);
    return { ...laid, plate: new Rect(axis - colW / 2 - 12, first - 10, colW + 24, stack + bestH + 26) };
  } else {
    markW = Math.min(520, width * 0.34);
    axis = Math.min(width * titleLayoutRules.axis, width - Math.max(colW, markW) / 2 - 24);
    markTop = height * 0.2;
    first = markTop + markHeight(markW) + height * 0.08;
  }
  return finish({ center: axis, top: markTop, width: markW }, axis, colW, first, h, pitch, count, bestH);
}
function finish(mark: TitleLayout['mark'], axis: number, colW: number, first: number, h: number, pitch: number, count: number,
  bestH: number): TitleLayout {
  const x = axis - colW / 2,
    entries = Array.from({ length: count }, (_, i) => new Rect(x, first + i * pitch, colW, h)),
    last = first + (count - 1) * pitch + h,
    best = new Rect(x - 20, last + 6, colW + 40, bestH);
  return { mark, entries, best };
}
