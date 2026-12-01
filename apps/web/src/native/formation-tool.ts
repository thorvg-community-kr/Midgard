// The formation tool (the user, 2026-12-01: "When making a formation: just while controlling Odin, right click →
// formation → pen drawing → choose the icon of each branch and draw → once drawn, the units are placed suitably (the
// current units automatically run and move into the formation), and this formation can be cleared and drawn again."):
// opened from Odin's buttons (Formation, F), it lays a bar at the foot of the screen with the fighting kinds' tiles,
// Clear, Merge and Done; a press dragged over the ground paints tiles for the chosen kind, like a road, and on release
// the kind's units are given their places (`formation-paint.ts`). It is open in the player's time only (the night and
// the placement, `preparing`): the battle closes it. Transient, never saved.
import { preparing } from '../../../../packages/engine/src/battle-state';
import { clearPaint, formationKinds, paintable, paintCells } from '../../../../packages/engine/src/formation-paint';
import { distance, unproject, type Point } from '../../../../packages/engine/src/geometry';
import { openTypes } from '../../../../packages/engine/src/odin-perks';
import { mergeAll } from '../../../../packages/engine/src/sprout-merge';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import type { Town } from '../../../../packages/engine/src/town';
import { unitType, unitTypeOf, type UnitType } from '../../../../packages/engine/src/unit-types';
import { experiment } from '../../../../packages/engine/src/experiments';
import { Align, Rect } from '../../../../packages/native-ui/src';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { tooltip } from './game-combat-hud';
import type { GameCommandApp } from './game-commands';
import { edgedText, pillTile, pillWord } from './odin-arc';
import { kindPicture } from './perk-picture';
import { drawerTop } from './odin-drawer';
import { keysShown, withKey } from './key-words';

interface Tool {
  kind: UnitType;
  /** The stroke being painted: its tiles, and the last world point it passed. */
  stroke: number[] | null;
  last: Point | null;
}
const tools = new WeakMap<Town, Tool>();
/** True while the formation tool is open. */
export const formationOpen = (town: Town): boolean => tools.has(town) && experiment('rounds') && preparing(town);
/** The stroke being painted, for the marks on the ground. */
export const paintingNow = (town: Town): { kind: UnitType; cells: readonly number[] } | null => {
  const tool = tools.get(town);
  return tool?.stroke ? { kind: tool.kind, cells: tool.stroke } : null;
};
/** The kinds a formation can be painted for now: those open, and any that stands. */
export function paintableKinds(town: Town): UnitType[] {
  const open = new Set<UnitType>(openTypes(town));
  for (const p of town.folk) if (isSprout(p) && p.health > 0) open.add(unitTypeOf(p));
  return formationKinds.filter((kind) => open.has(kind));
}
/** Opens or closes the tool; refused in the battle. */
export function toggleFormation(app: GameCommandApp): void {
  const town = app.town;
  if (tools.has(town)) {
    tools.delete(town);
    return;
  }
  if (!experiment('rounds') || !preparing(town)) return;
  const kinds = paintableKinds(town);
  tools.set(town, { kind: kinds[0] ?? 'warrior', stroke: null, last: null });
  app.cues.push(new Sound(Cue.Click, 0.7));
}
export const closeFormation = (town: Town): boolean => tools.delete(town);
/** The tiles a stroke passes from `a` to `b`, a quarter tile at a time. */
function tilesAlong(town: Town, a: Point, b: Point): number[] {
  const width = town.world.width(), n = Math.max(1, Math.ceil(distance(a, b) / 0.25)), cells: number[] = [];
  for (let i = 0; i <= n; ++i) {
    const x = Math.floor(a.x + ((b.x - a.x) * i) / n), y = Math.floor(a.y + ((b.y - a.y) * i) / n), cell = y * width + x;
    if (!cells.includes(cell)) cells.push(cell);
  }
  return cells;
}
function worldOf(app: GameCommandApp, screen: Point): Point {
  const pos = app.camera.toWorld(screen, app.viewWidth, app.viewHeight);
  return unproject(pos.x, pos.y);
}
/**
 * A press, a move or a release on the world while the tool is open: the press starts a stroke, moving paints, and the
 * release lays the kind's places. True when it was the tool's.
 */
export function formationPointer(app: GameCommandApp, type: 'down' | 'move' | 'up', screen: Point): boolean {
  const town = app.town, tool = tools.get(town);
  if (!tool || !preparing(town)) {
    if (tool) tools.delete(town);
    return false;
  }
  const at = worldOf(app, screen);
  if (type === 'down') {
    tool.stroke = [];
    tool.last = at;
  }
  if (!tool.stroke || !tool.last) return type !== 'up' ? false : true;
  for (const cell of tilesAlong(town, tool.last, at)) if (!tool.stroke.includes(cell) && paintable(town, cell)) tool.stroke.push(cell);
  tool.last = at;
  if (type === 'up') {
    if (tool.stroke.length && paintCells(town, tool.kind, tool.stroke)) app.cues.push(new Sound(Cue.Order, 0.6));
    tool.stroke = tool.last = null;
  }
  return true;
}
/** The bar at the foot of the screen: the kinds' tiles, Clear, Merge and Done, and a short line of what to do. */
export function formationBar(app: GameCommandApp): void {
  const town = app.town, tool = tools.get(town);
  if (!tool) return;
  if (!preparing(town)) {
    tools.delete(town);
    return;
  }
  const c = app.context, touch = app.touchMode, kinds = paintableKinds(town),
    tile = touch ? 48 : 44, pill = touch ? 76 : 80, high = touch ? 44 : 36, gap = touch ? 6 : 8,
    words = [
      ['formation/clear', 'Clear', () => clearPaint(town, tool.kind)],
      ...(experiment('merge') ? [['formation/merge', 'Merge', () => {
        if (mergeAll(town)) app.cues.push(new Sound(Cue.Growth, 0.7));
      }] as const] : []),
      ['formation/done', 'Done', () => tools.delete(town)],
    ] as const,
    kindsWide = kinds.length * (tile + gap) - gap,
    wordsWide = words.length * (pill + gap) - gap,
    // One row on a desk; on a phone, too narrow for both, the kinds stand over the words.
    rows = kindsWide + gap + wordsWide > app.viewWidth - 24 ? 2 : 1,
    // On touch above the drawer, which stands open in the player's time.
    bottom = (touch ? drawerTop(app as never) : app.viewHeight) - (touch ? 12 : 16),
    y = bottom - tile - (rows === 2 ? high + gap : 0),
    x0 = Math.round((app.viewWidth - (rows === 2 ? kindsWide : kindsWide + gap + wordsWide)) / 2);
  if (!kinds.length) tool.kind = 'warrior';
  else if (!kinds.includes(tool.kind)) tool.kind = kinds[0];
  edgedText(c, new Rect(0, y - 22, app.viewWidth, 18), `Paint the ground where your ${unitType(tool.kind).name.toLowerCase()}s stand`, 12, true, Align.Center);
  let x = x0;
  kinds.forEach((kind, i) => {
    const r = new Rect(x, y, tile, tile), id = 'formation/kind-' + kind,
      p = pillTile(c, id, r, () => (tool.kind = kind), { marked: tool.kind === kind });
    kindPicture(c, kind, new Rect(r.x + r.w * 0.1, r.y + r.h * 0.06 + p.lift, r.w * 0.8, r.h * 0.82));
    tooltip(c, id, p.hovered, [keysShown(app) ? withKey(app, unitType(kind).name, String(i + 1)) : unitType(kind).name]);
    x += tile + gap;
  });
  let wy = y + (tile - high) / 2;
  if (rows === 2) [x, wy] = [Math.round((app.viewWidth - wordsWide) / 2), y + tile + gap];
  for (const [id, word, run] of words) {
    const r = new Rect(x, wy, pill, high), p = pillTile(c, id, r, run);
    pillWord(c, r, word, touch ? 15 : 13, p.lift, 0, 1);
    x += pill + gap;
  }
}
/** The keys 1 to 4 choose the kind to paint while the tool is open. True when it took the key. */
export function formationKey(town: Town, slot: number): boolean {
  const tool = tools.get(town);
  if (!tool) return false;
  const kind = paintableKinds(town)[slot];
  if (kind) tool.kind = kind;
  return true;
}
