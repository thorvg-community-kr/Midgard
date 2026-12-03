// The formation tool (the user, 2026-12-01: "When making a formation: just while controlling Odin, right click →
// formation → pen drawing → choose the icon of each branch and draw → once drawn, the units are placed suitably (the
// current units automatically run and move into the formation), and this formation can be cleared and drawn again."):
// opened from Odin's buttons (Formation, F), it lays a bar at the foot of the screen with the fighting kinds' tiles,
// Clear, Merge and Done; a press dragged over the ground paints tiles for the chosen kind, like a road, and on release
// the kind's units are given their places (`formation-paint.ts`). It is open in the player's time only (the night and
// the placement, `preparing`): the battle closes it. Transient, never saved.
import { preparing, roundsOn } from '../../../../packages/engine/src/battle-state';
import { addStroke, clearPaint, eraseStroke, formationKinds } from '../../../../packages/engine/src/formation-paint';
import { distance, unproject, type Point } from '../../../../packages/engine/src/geometry';
import { openTypes } from '../../../../packages/engine/src/odin-perks';
import { mergeAll } from '../../../../packages/engine/src/sprout-merge';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import type { Town } from '../../../../packages/engine/src/town';
import { unitType, unitTypeOf, type UnitType } from '../../../../packages/engine/src/unit-types';
import { experiment } from '../../../../packages/engine/src/experiments';
import { Align, Rect, board } from '../../../../packages/native-ui/src';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { tooltip } from './game-combat-hud';
import type { GameCommandApp } from './game-commands';
import { cornerKey, pillTile, pillWord } from './odin-arc';
import { kindPicture } from './perk-picture';
import { hudGlyph } from './hud-glyphs';
import { noteWindow } from './panel-places';
import { drawerTop } from './odin-drawer';
import { keysShown, withKey } from './key-words';
import { formationDrawn } from './first-hints';

/** What the tool draws with: a kind's pen, or the eraser that takes a whole stroke away. */
type Pen = UnitType | 'eraser';
interface Tool {
  kind: Pen;
  /** The drag being drawn, in world tiles. */
  stroke: Point[] | null;
}
const tools = new WeakMap<Town, Tool>();
/** True while the formation tool is open. */
export const formationOpen = (town: Town): boolean => tools.has(town) && roundsOn(town) && preparing(town);
/** The stroke being drawn, for the marks on the ground. */
export const paintingNow = (town: Town): { kind: UnitType; points: readonly Point[] } | null => {
  const tool = tools.get(town);
  return tool?.stroke && tool.kind !== 'eraser' ? { kind: tool.kind, points: tool.stroke } : null;
};
/** The kinds a formation can be drawn for now: those open, and any that stands. */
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
  if (!roundsOn(town) || !preparing(town)) return;
  const kinds = paintableKinds(town);
  tools.set(town, { kind: kinds[0] ?? 'warrior', stroke: null });
  app.cues.push(new Sound(Cue.Click, 0.7));
}
export const closeFormation = (town: Town): boolean => tools.delete(town);
function worldOf(app: GameCommandApp, screen: Point): Point {
  const pos = app.camera.toWorld(screen, app.viewWidth, app.viewHeight);
  return unproject(pos.x, pos.y);
}
/**
 * A press, a move or a release on the world while the tool is open. With a kind's pen the press starts a stroke, the
 * drag draws it like a road and the release lays the kind's places along it; with the eraser every stroke the press and
 * the drag pass over is taken away whole. True when it was the tool's.
 */
export function formationPointer(app: GameCommandApp, type: 'down' | 'move' | 'up', screen: Point): boolean {
  const town = app.town, tool = tools.get(town);
  if (!tool || !preparing(town)) {
    if (tool) tools.delete(town);
    return false;
  }
  const at = worldOf(app, screen);
  if (type === 'down') tool.stroke = [];
  if (!tool.stroke) return type === 'up';
  tool.stroke.push(at);
  if (tool.kind === 'eraser') {
    if (eraseStroke(town, at)) app.cues.push(new Sound(Cue.Click, 0.6));
  } else if (type === 'up' && addStroke(town, tool.kind, tool.stroke)) {
    app.cues.push(new Sound(Cue.Order, 0.6));
    formationDrawn(town);
  }
  if (type === 'up') tool.stroke = null;
  return true;
}
/**
 * The bar at the foot of the screen: the kinds' tiles and the eraser's, Clear, Merge and Done, and a short line of what
 * to do. It is one of the windows the notices stack above (`noteWindow`), so neither covers the other.
 */
export function formationBar(app: GameCommandApp): void {
  const town = app.town, tool = tools.get(town);
  if (!tool || !preparing(town)) {
    if (tool) tools.delete(town);
    noteWindow(app, 'formation', null);
    return;
  }
  const c = app.context, touch = app.touchMode, kinds = paintableKinds(town),
    tile = touch ? 48 : 44, pill = touch ? 76 : 80, high = touch ? 44 : 36, gap = touch ? 6 : 8,
    words = [
      ['formation/clear', 'Clear', () => (tool.kind === 'eraser' ? clearPaint(town) : clearPaint(town, tool.kind))],
      ...(experiment('merge') ? [['formation/merge', 'Merge', () => {
        // The fours are called and run together; the fold is heard when it comes (`sprout-sound.ts`).
        if (mergeAll(town)) app.cues.push(new Sound(Cue.RallyCall, 0.6));
      }] as const] : []),
      ['formation/done', 'Done', () => tools.delete(town)],
    ] as const,
    // Two cards, as Odin's menu is cut (`odin-drawer.ts`): the kinds and the eraser on one, the words on the other,
    // each a board `pad` round its tiles; the line that says what a drag does on a small card over them.
    pad = touch ? 4 : 7,
    split = 2 * pad + (touch ? 6 : 10),
    kindsWide = (kinds.length + 1) * (tile + gap) - gap,
    wordsWide = words.length * (pill + gap) - gap,
    // One row on a desk; on a phone, too narrow for both, the kinds stand over the words.
    rows = kindsWide + split + wordsWide > app.viewWidth - 24 - 2 * pad ? 2 : 1,
    // On touch above the drawer, which stands open in the player's time; with a mouse in the place of Odin's menu,
    // which gives way to it while the tool is open.
    bottom = (touch ? drawerTop(app as never) : app.viewHeight) - (touch ? 12 : 8) - pad,
    y = bottom - tile - (rows === 2 ? high + split : 0),
    x0 = Math.round((app.viewWidth - (rows === 2 ? kindsWide : kindsWide + split + wordsWide)) / 2),
    line = tool.kind === 'eraser' ? 'Draw over a line to erase it' : `Draw where your ${unitType(tool.kind).name.toLowerCase()}s stand`,
    lineW = Math.min(app.viewWidth - 16, Math.ceil(c.textWidth(line, 12, true)) + 28),
    label = new Rect(Math.round((app.viewWidth - lineW) / 2), y - pad - 34, lineW, 26);
  if (tool.kind !== 'eraser' && !kinds.includes(tool.kind)) tool.kind = kinds[0] ?? 'warrior';
  noteWindow(app, 'formation', new Rect(0, label.y - 6, app.viewWidth, app.viewHeight - (label.y - 6)));
  board(c, label, { cut: 4 });
  c.text(label, c.elideText(line, lineW - 16, 12, true), app.theme.text, 12, true, Align.Center);
  board(c, new Rect(x0 - pad, y - pad, kindsWide + 2 * pad, tile + 2 * pad));
  let x = x0;
  kinds.forEach((kind, i) => {
    const r = new Rect(x, y, tile, tile), id = 'formation/kind-' + kind,
      p = pillTile(c, id, r, () => (tool.kind = kind), { marked: tool.kind === kind, blue: true });
    kindPicture(c, kind, new Rect(r.x + r.w * 0.1, r.y + r.h * 0.06 + p.lift, r.w * 0.8, r.h * 0.82));
    if (keysShown(app)) cornerKey(c, r, String(i + 1), p.lift, -1);
    tooltip(c, id, p.hovered, [keysShown(app) ? withKey(app, unitType(kind).name, String(i + 1)) : unitType(kind).name]);
    x += tile + gap;
  });
  // The eraser: a whole stroke at a time, of any kind (the user: "add an eraser icon so it erases per stroke").
  {
    const r = new Rect(x, y, tile, tile), p = pillTile(c, 'formation/eraser', r, () => (tool.kind = 'eraser'), { marked: tool.kind === 'eraser', blue: true });
    hudGlyph(c, 'eraser', r.x + r.w / 2, r.y + r.h / 2 + p.lift - 1, app.theme.text, tile / 30);
    tooltip(c, 'formation/eraser', p.hovered, ['Eraser']);
    x += tile + split;
  }
  let wy = y + (tile - high) / 2;
  if (rows === 2) [x, wy] = [Math.round((app.viewWidth - wordsWide) / 2), y + tile + split];
  board(c, rows === 2 ? new Rect(x - pad, wy - pad, wordsWide + 2 * pad, high + 2 * pad) : new Rect(x - pad, y - pad, wordsWide + 2 * pad, tile + 2 * pad));
  for (const [id, word, run] of words) {
    const r = new Rect(x, wy, pill, high), p = pillTile(c, id, r, run, { blue: true });
    pillWord(c, r, word, touch ? 15 : 13, p.lift, 0, 1, app.theme.text);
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
