// What a tree-born game always shows: Odin's level, and how many tree children there are of the room they have.
import { Align, Rect, meter } from '../../../../packages/native-ui/src';
import { hudGlyph } from './hud-glyphs';
import { manaMost, odinMana } from '../../../../packages/engine/src/odin-mana';
import { chipLevel } from './odin-perk-hud';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import {
  sproutPlaces,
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
export const sproutTally = (town: Town): string => `${sproutPlaces(town)} / ${sproutRoom(town)}`;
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
/** Where the level stands on Odin's card `r` (`stats` of the menu's layout): large with a mouse, small on touch. */
function levelRect(app: Pick<GameHudApp, 'touchMode'>, r: Rect): Rect {
  return app.touchMode ? new Rect(r.x, r.y + 1, r.w, 14) : new Rect(r.x, r.y + 13, r.w, 22);
}
const levelSize = (app: Pick<GameHudApp, 'touchMode'>): number => (app.touchMode ? 11 : 18);
/**
 * The card's level, larger and gilt by `pop` (0 to 1) as it ticks up. With a mouse "Lv" small in the muted ink and the
 * number large beside it; on touch "Lv 7" small.
 */
function levelLine(app: Pick<GameHudApp, 'context' | 'theme' | 'touchMode'>, r: Rect, level: number, pop = 0): void {
  const c = app.context,
    t = app.theme,
    base = levelSize(app),
    size = base + Math.round(5 * pop),
    at = levelRect(app, r),
    ink = pop > 0 ? t.accent : t.text;
  if (app.touchMode) {
    c.text(new Rect(at.x, at.y - (size - base), at.w + 60, at.h + (size - base)), `Lv ${level}`, ink, size, true, Align.Start);
    return;
  }
  const lv = Math.ceil(c.textWidth('Lv', 11, true)) + 3;
  c.text(new Rect(at.x, at.y + 4, lv, at.h - 4), 'Lv', t.muted, 11, true, Align.Start);
  c.text(new Rect(at.x + lv, at.y - (size - base), at.w, at.h + (size - base)), String(level), ink, size, true, Align.Start);
}
/** The level alone, for the moment of a level gained, drawn over the dimmed world where the card's level stands. */
export function odinLevelCell(app: GameHudApp, level: number, pop: number): Rect | null {
  const r = treeBornChipBounds(app);
  if (!r) return null;
  // The card's own face under it, so the level that ticks up is never read over the one it was.
  const at = levelRect(app, r);
  app.context.rect(new Rect(at.x - 2, at.y - 1, Math.round(app.touchMode ? at.w + 4 : at.w * 0.55), at.h + 2), { ...app.theme.surface, a: 255 });
  levelLine(app, r, level, pop);
  return at;
}
/** How far Odin has come toward his next level, 0 to 1. */
function toNextLevel(town: Town): number {
  const odin = odinOf(town);
  if (!odin) return 0;
  const need = odin.experienceToNextLevel();
  return need > 0 ? Math.max(0, Math.min(1, odin.experience / need)) : 1;
}
/**
 * Odin's card on his menu (`odin-drawer.ts`), drawn into `r` inside its trim: with a mouse his name small, his level
 * large and the tree children against their room beside it, a house before them, and a gilt bar of the experience to
 * his next level along its foot; on touch the level over the room and the bar, small. Who follows and who works stays
 * in its tooltip (the user, 2026-11-30: "Take out '1 follows, 6 work'").
 */
export function treeBornChip(app: GameCommandApp, r: Rect): void {
  const town = app.town,
    odin = odinOf(town);
  if (!odin) return;
  const c = app.context,
    t = app.theme,
    full = sproutPlaces(town) >= sproutRoom(town),
    roomInk = full ? t.danger : t.text,
    state = c.control('tree-born-chip', r, undefined, true, false),
    level = chipLevel(app, odin.level),
    share = toNextLevel(town);
  if (app.touchMode) {
    levelLine(app, r, level);
    c.text(new Rect(r.x, r.y + 15, r.w, 13), `${sproutPlaces(town)}/${sproutRoom(town)}`, full ? t.danger : t.muted, 10, true, Align.Start);
    meter(c, new Rect(r.x, r.y + r.h - 5, r.w, 4), share, t.accent);
  } else {
    c.text(new Rect(r.x, r.y, r.w, 13), 'Odin', t.muted, 11, true, Align.Start);
    levelLine(app, r, level);
    const tally = sproutTally(town),
      w = Math.ceil(c.textWidth(tally, 12, true)),
      line = new Rect(r.x + r.w - w, r.y + 16, w, 16);
    hudGlyph(c, 'housing', line.x - 9, line.y + 8, full ? t.danger : t.muted, 0.5);
    c.text(line, tally, roomInk, 12, true, Align.End);
    meter(c, new Rect(r.x, r.y + r.h - 7, r.w, 6), share, t.accent);
  }
  if (!app.touchMode)
    tooltip(c, 'tree-born-chip', state.hovered, [
      `Odin is level ${odin.level}`,
      'The gold bar fills toward his next level.',
      `Mana ${odinMana(town)} / ${manaMost(town)}`,
      sproutsPerTree(town) > 1 ? `A tree gives ${sproutsPerTree(town)} tree children.` : 'A tree gives one tree child.',
      `Tree children ${sproutTally(town)}`,
      ...sproutDutyLines(town),
      full ? 'No room: build homes' : 'Homes give room.',
    ]);
}
