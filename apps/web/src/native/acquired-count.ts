// The count that rises over the menu's Inventory button (the user, 2026-12-02: "not over Odin's head, over the
// Inventory button"), else over Odin while the menu is hidden, as resources come into the pool through him: "+1" with the resource's icon, and
// several of one kind that land together merged ("+3"). It shows as each flight lands (`resource-magnet.ts`); with
// reduced motion there is no flight and the count shows at once.
import { Align, Rect } from '../../../../packages/native-ui/src';
import { palette } from '../../../../packages/content/src/midgard-palette';
import { floatingWords, inkOf } from './floating-words';
import type { Product } from '../../../../packages/engine/src/building-catalog';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import type { Town } from '../../../../packages/engine/src/town';
import { magnetLands } from '../../../../packages/native-renderer/src/resource-magnet';
import { odinHeight } from '../../../../packages/native-renderer/src/odin-figure';
import { barRules, odinBar } from '../../../../packages/native-renderer/src/unit-bars';
import type { GameCommandApp } from './game-commands';
import { shownPosition } from './presented-motion';
import { drawResourceIcon } from './resource-icon-hud';

export const countRules = {
  /** Seconds a count stands, how far it rises meanwhile in pixels, and twice the last share it is gone for. */
  shows: 1.1,
  rise: 16,
  thins: 0.3,
  /** Moves of one kind landing within this many seconds of the first are one count. */
  merge: 0.35,
  /** Most counts standing at once. */
  most: 3,
};
interface Count {
  product: Product;
  count: number;
  lands: number;
}
/** The counts standing now, the newest first. */
export function acquiredCounts(town: Town, reduced: boolean): Count[] {
  const lands = reduced ? 0 : magnetLands(),
    counts: Count[] = [];
  for (const move of town.behaviour.poolMoves) {
    if (move.kind !== 'into') continue;
    const at = move.at + lands,
      same = counts.find((c) => c.product === move.product && at - c.lands <= countRules.merge && at >= c.lands);
    if (same) same.count += move.count;
    else counts.push({ product: move.product, count: move.count, lands: at });
  }
  return counts
    .filter((c) => town.time >= c.lands && town.time <= c.lands + countRules.shows)
    .sort((a, b) => b.lands - a.lands)
    .slice(0, countRules.most);
}
export function acquiredCount(app: GameCommandApp, town: Town, over: Rect | null = null): void {
  const odin = odinOf(town);
  if (!odin || !town.behaviour.poolMoves.length) return;
  const c = app.context,
    counts = acquiredCounts(town, app.renderer.reducedMotion);
  if (!counts.length) return;
  const odinAt = app.toScreen(shownPosition(town, odin)),
    // While he is hurt his health bar stands over his hat: the count rises from above it.
    bar = odin.health < 0.995 ? (odinBar.gap + odinBar.height + odinBar.edge) * Math.sqrt(barRules.at * app.camera.zoom) + 16 : 0,
    at = over ? { x: over.x + over.w / 2, y: over.y } : odinAt,
    head = over ? over.y - 28 : odinAt.y - odinHeight * app.camera.zoom - 10 - bar;
  counts.forEach((count, i) => {
    const age = (town.time - count.lands) / countRules.shows,
      text = `+${count.count}`,
      icon = 16,
      w = c.textWidth(text, 13, true) + icon + 18,
      r = new Rect(Math.round(at.x - w / 2), Math.round(head - (app.renderer.reducedMotion ? 0 : age * countRules.rise) - i * 24), w, 22);
    // It goes at once at the end: no fading glow.
    if (age > 1 - countRules.thins / 2 || c.overlapsControl(r)) return;
    drawResourceIcon(c, count.product, r.x + 6 + icon / 2, r.y + r.h / 2, icon);
    floatingWords(c, new Rect(r.x + icon + 9, r.y, r.w - icon - 12, r.h), text, inkOf(palette.limewash.lit), 13, Align.Start);
  });
}
