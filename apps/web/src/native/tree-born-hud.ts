// What a tree-born game always shows: Odin's level, and how many tree children there are of the room they have.
import { Align, Rect, board, type Color } from '../../../../packages/native-ui/src';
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
import { lastArc } from './odin-arc';

/** "14 / 20": the tree children and the room for them. */
export const sproutTally = (town: Town): string => `${sproutCount(town)} / ${sproutRoom(town)}`;
/** How many follow Odin and how many work, for a tooltip or the village window. */
export function sproutDutyLines(town: Town): string[] {
  const { follow, work } = sproutsByDuty(town);
  return follow + work ? [`${follow} follow · ${work} work`] : [];
}
const chipCell = (touch: boolean): number => (touch ? 66 : 84);
/**
 * Where the chip stands: in Odin's arc (`odin-arc.ts`), as it stood last drawn (the user, 2026-11-29: "Odin's stats
 * panel at the top left should also come up in the interface at the right."). Null where there is none.
 */
export function treeBornChipBounds(app: Pick<GameHudApp, 'town'>): Rect | null {
  if (!odinOf(app.town) || app.town.isTitleAutoplay()) return null;
  return lastArc(app)?.chip ?? null;
}
/** The chip's first cell: "Odin" over his level, the level larger and gilt by `pop` (0 to 1) as it ticks up. */
export function odinLevelPair(app: Pick<GameHudApp, 'context' | 'theme' | 'touchMode'>, chip: Rect, level: number, pop = 0, ink?: Color): void {
  const c = app.context,
    t = app.theme,
    size = chip.h,
    cell = chipCell(app.touchMode),
    text = 13 + Math.round(5 * pop);
  c.text(new Rect(chip.x + 2, chip.y + (size - 30) / 2, cell, 12), 'Odin', t.muted, 9, false, Align.Center);
  c.text(new Rect(chip.x + 2, chip.y + (size - 30) / 2 + 12 - (text - 13) / 2, cell, 18 + text - 13), `Level ${level}`, ink ?? t.text, text, true, Align.Center);
}
/** The chip's first cell alone, for the moment of a level gained, drawn over the dimmed world. */
export function odinLevelCell(app: GameHudApp, level: number, pop: number): Rect | null {
  const r = treeBornChipBounds(app);
  if (!r) return null;
  const cell = new Rect(r.x, r.y, chipCell(app.touchMode) + 4, r.h);
  board(app.context, cell);
  odinLevelPair(app, r, level, pop, pop > 0 ? app.theme.accent : undefined);
  return cell;
}
/** In Odin's arc: two small cells on one board, drawn into `r`. */
export function treeBornChip(app: GameCommandApp, r: Rect): void {
  const town = app.town,
    odin = odinOf(town);
  if (!odin) return;
  const c = app.context,
    t = app.theme,
    size = r.h,
    cell = chipCell(app.touchMode),
    full = sproutCount(town) >= sproutRoom(town),
    level = chipLevel(app, odin.level),
    state = c.control('tree-born-chip', r, undefined, true, false);
  board(c, r);
  odinLevelPair(app, r, level);
  c.line(r.x + cell + 4, r.y + 8, r.x + cell + 4, r.y + size - 8, t.border);
  // Under the count: how many follow him and how many work.
  const duty = sproutsByDuty(town);
  c.text(new Rect(r.x + cell + 6, r.y + 1, cell, 11), 'Tree children', t.muted, 9, false, Align.Center);
  c.text(new Rect(r.x + cell + 6, r.y + 10, cell, 15), sproutTally(town), full ? t.danger : t.text, 12, true, Align.Center);
  c.text(new Rect(r.x + cell + 6, r.y + size - 12, cell, 10), `${duty.follow} follow · ${duty.work} work`, t.muted, 8, false, Align.Center);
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
