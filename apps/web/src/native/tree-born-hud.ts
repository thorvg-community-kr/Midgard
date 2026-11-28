// What a tree-born game always shows: Odin's level, and how many tree children there are of the room they have.
import { Align, Rect, board } from '../../../../packages/native-ui/src';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import {
  sproutCount,
  sproutRoom,
  sproutsByDuty,
  sproutsPerTree,
  treeBornGame,
} from '../../../../packages/engine/src/sprouts';
import type { Town } from '../../../../packages/engine/src/town';
import { tooltip } from './game-combat-hud';
import type { GameHudApp } from './game-hud-contract';
import { topBarGap, topBarInset, topBarSize, touchHudTop } from './mobile-layout';

/** "14 / 20": the tree children and the room for them. */
export const sproutTally = (town: Town): string => `${sproutCount(town)} / ${sproutRoom(town)}`;
/** How many follow Odin and how many work, for a tooltip or the village window. */
export function sproutDutyLines(town: Town): string[] {
  const { follow, work } = sproutsByDuty(town);
  return follow + work ? [`${follow} follow · ${work} work`] : [];
}
const chipCell = (touch: boolean): number => (touch ? 66 : 84);
/**
 * Where the chip stands: beside the Log button; on touch, where the clock fills the top row, across from the
 * quests under Settings. Null where there is none.
 */
export function treeBornChipBounds(app: Pick<GameHudApp, 'town' | 'touchMode' | 'timeExpanded'>, width: number): Rect | null {
  const town = app.town;
  if (!odinOf(town) || !treeBornGame(town) || town.isTitleAutoplay()) return null;
  const size = topBarSize(app.touchMode),
    w = chipCell(app.touchMode) * 2 + 8;
  return app.touchMode
    ? new Rect(width - topBarInset - w, touchHudTop(width, app.timeExpanded), w, size)
    : new Rect(topBarInset + size + topBarGap, topBarInset, w, size);
}
/** Beside the Log button: two small cells on one board. Nothing in a game with residents. */
export function treeBornChip(app: GameHudApp): void {
  const town = app.town,
    odin = odinOf(town),
    r = treeBornChipBounds(app, app.viewWidth);
  // On touch the open quest list takes the width: the chip waits until it is folded again.
  if (!odin || !r || (app.touchMode && app.mobileQuestsExpanded)) return;
  const c = app.context,
    t = app.theme,
    size = topBarSize(app.touchMode),
    cell = chipCell(app.touchMode),
    full = sproutCount(town) >= sproutRoom(town),
    state = c.control('tree-born-chip', r, undefined, true, false);
  board(c, r);
  const pair = (x: number, caption: string, value: string, danger = false) => {
    c.text(new Rect(x, r.y + (size - 30) / 2, cell, 12), caption, t.muted, 9, false, Align.Center);
    c.text(new Rect(x, r.y + (size - 30) / 2 + 12, cell, 18), value, danger ? t.danger : t.text, 13, true, Align.Center);
  };
  pair(r.x + 2, 'Odin', `Level ${odin.level}`);
  c.line(r.x + cell + 4, r.y + 8, r.x + cell + 4, r.y + size - 8, t.border);
  // Under the count: how many follow him and how many work.
  const duty = sproutsByDuty(town);
  c.text(new Rect(r.x + cell + 6, r.y + 1, cell, 11), 'Tree children', t.muted, 9, false, Align.Center);
  c.text(new Rect(r.x + cell + 6, r.y + 10, cell, 15), sproutTally(town), full ? t.danger : t.text, 12, true, Align.Center);
  c.text(new Rect(r.x + cell + 6, r.y + size - 12, cell, 10), `${duty.follow} follow · ${duty.work} work`, t.muted, 8, false, Align.Center);
  if (!app.touchMode)
    tooltip(c, 'tree-born-chip', state.hovered, [
      `Odin is level ${odin.level}`,
      sproutsPerTree(odin.level) > 1 ? `A tree gives ${sproutsPerTree(odin.level)} tree children.` : 'A tree gives one tree child.',
      `Tree children ${sproutTally(town)}`,
      ...sproutDutyLines(town),
      full ? 'No room: build homes' : 'Homes and purified places give room.',
    ]);
}
