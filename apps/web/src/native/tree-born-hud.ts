// What a tree-born game always shows: Odin's level, and how many tree children there are of the room they have.
import { Align, Rect } from '../../../../packages/native-ui/src';
import { manaMost, odinMana } from '../../../../packages/engine/src/odin-mana';
import { chipLevel } from './odin-perk-hud';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import {
  sproutCount,
  sproutRoom,
  sproutsByDuty,
  sproutsPerTree,
} from '../../../../packages/engine/src/sprouts';
import type { Town } from '../../../../packages/engine/src/town';
import { tooltip } from './game-combat-hud';
import type { GameHudApp } from './game-hud-contract';
import type { GameCommandApp } from './game-commands';
import { edgedText, lastArc } from './odin-arc';

/** "14 / 20": the tree children and the room for them. */
export const sproutTally = (town: Town): string => `${sproutCount(town)} / ${sproutRoom(town)}`;
/** How many follow Odin and how many work, for a tooltip or the village window. */
export function sproutDutyLines(town: Town): string[] {
  const { follow, work } = sproutsByDuty(town);
  return follow + work ? [`${follow} follow · ${work} work`] : [];
}
/**
 * Where Odin's stats stand: plain text over the head of his arc (`odin-arc.ts`), as it stood last drawn (the user,
 * 2026-11-29: "Odin's stats panel at the top left should also come up in the interface at the right", then, 11-30:
 * "Odin's level stats just as text: text without a background"). Null where there is none.
 */
export function treeBornChipBounds(app: Pick<GameHudApp, 'town'>): Rect | null {
  if (!odinOf(app.town) || app.town.isTitleAutoplay()) return null;
  return lastArc(app)?.stats ?? null;
}
/** The stats' first line, "Odin · Level 3", the level larger and gilt by `pop` (0 to 1) as it ticks up. */
function levelLine(app: Pick<GameHudApp, 'context' | 'theme'>, r: Rect, level: number, pop = 0): void {
  const size = 13 + Math.round(5 * pop);
  edgedText(app.context, new Rect(r.x, r.y - (size - 13), r.w + 60, 16 + (size - 13)), `Odin · Level ${level}`, size, true, Align.Start, pop > 0 ? app.theme.accent : undefined);
}
/** The level alone, for the moment of a level gained, drawn over the dimmed world where the stats stand. */
export function odinLevelCell(app: GameHudApp, level: number, pop: number): Rect | null {
  const r = treeBornChipBounds(app);
  if (!r) return null;
  levelLine(app, r, level, pop);
  return new Rect(r.x, r.y, r.w, 16);
}
/** Odin's stats in his arc, drawn into `r`: his level, the tree children against their room, who follows and who works. */
export function treeBornChip(app: GameCommandApp, r: Rect, line: number): void {
  const town = app.town,
    odin = odinOf(town);
  if (!odin) return;
  const c = app.context,
    t = app.theme,
    full = sproutCount(town) >= sproutRoom(town),
    duty = sproutsByDuty(town),
    state = c.control('tree-born-chip', r, undefined, true, false);
  levelLine(app, new Rect(r.x, r.y, r.w, line), chipLevel(app, odin.level));
  edgedText(c, new Rect(r.x, r.y + line, r.w + 60, line), `Tree children ${sproutTally(town)}`, 13, true, Align.Start, full ? t.inkDanger : undefined);
  edgedText(c, new Rect(r.x, r.y + 2 * line, r.w + 60, line), `${duty.follow} follow · ${duty.work} work`, 13, true, Align.Start);
  if (!app.touchMode)
    tooltip(c, 'tree-born-chip', state.hovered, [
      `Odin is level ${odin.level}`,
      `Mana ${odinMana(town)} / ${manaMost(town)}`,
      sproutsPerTree(town) > 1 ? `A tree gives ${sproutsPerTree(town)} tree children.` : 'A tree gives one tree child.',
      `Tree children ${sproutTally(town)}`,
      ...sproutDutyLines(town),
      full ? 'No room: build homes' : 'Homes and purified places give room.',
    ]);
}
