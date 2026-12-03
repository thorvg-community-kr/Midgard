// Words that float over the world (a merge's rank, what Odin gained): lettering alone, edged in dusk, never on a paper tag.
import { duskInk } from '../../../../packages/content/src/midgard-palette';
import { Align, Rect, rgba, type Color, type Context } from '../../../../packages/native-ui/src';

/** A palette tone as the interface's colour. */
export const inkOf = ([r, g, b]: readonly number[]): Color => rgba(r, g, b);
const edge = inkOf(duskInk);
export function floatingWords(c: Context, r: Rect, words: string, ink: Color, size: number, align: Align = Align.Center): void {
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, 1], [1, -1], [-1, -1]])
    c.text(new Rect(r.x + dx, r.y + dy, r.w, r.h), words, edge, size, true, align);
  c.text(r, words, ink, size, true, align);
}
