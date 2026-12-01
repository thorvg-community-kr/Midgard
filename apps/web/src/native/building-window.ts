// A building's window (`game-windows.ts`): pressed with a mouse, by Act beside it or, on touch, by a tap on it, it opens
// wherever Odin stands and whether or not his buttons are shown: its name, its picture, its state, what it does in the
// present game (`building-purpose.ts`) and its actions. The building is ringed in the world while it is open
// (`selection-overlay.ts`); it closes on its mark, Esc or a right click, when the building is gone, when another
// window opens, or when the player walks Odin six tiles from where he stood when it opened (`keepBuildingWindow`). Opening another building's window replaces it. `selected` is the building whose window is open.
import { Align, ButtonStyle, Icon, Rect, button, frame, meter, type Color } from '../../../../packages/native-ui/src';
import { Tool } from '../../../../packages/engine/src/game-tools';
import { Structure, isStore, structureSpec } from '../../../../packages/engine/src/building-catalog';
import { affordable, train, trainingCost, trainingRows } from '../../../../packages/engine/src/training-ground';
import { perkCount } from '../../../../packages/engine/src/odin-perks';
import { isPlayerBuilding } from '../../../../packages/engine/src/faction';
import { structureIcon } from '../../../../packages/native-renderer/src/building-icon';
import { buildingAppearanceRevision } from '../../../../packages/native-renderer/src/building-assets';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { distance, type Point } from '../../../../packages/engine/src/geometry';
import type { GameAppState } from './game-app-state';
import type { GameHudApp } from './game-hud-contract';
import { closeOtherWindows, windowHeader, windowShell } from './game-windows';
import { buildingPurpose, buildingState, hasWorkers, type Line, type Tone } from './building-purpose';
import { wrapText, type InspectorRows } from './game-progress-hud';
import { clearRows } from './clear-order-hud';
import { hudPaint } from './hud-paint';
import { openInventory } from './inventory-window';

type WindowApp = Pick<GameAppState, 'town' | 'selected' | 'inventoryOpen' | 'globalCard' | 'tool' | 'cues'> & { selectTool(tool: Tool): void };
/** Opens the window of building `id`, replacing any other window; puts down the tool in hand. */
export function openBuildingWindow(app: WindowApp, id: number): void {
  const b = app.town.building(id);
  if (!b) return;
  if (app.tool !== Tool.Select) app.selectTool(Tool.Select);
  closeOtherWindows(app, 'building');
  if (app.selected !== id) app.cues.push(new Sound(Cue.Click));
  app.selected = id;
}
/** Where Odin stood when each app's building window opened: walked this far from there, it closes. */
const openedAt = new WeakMap<object, { id: number; at: Point }>();
export const buildingWindowRules = { walkAway: 6 };
/**
 * Once a frame: the window closes when its building is gone, or when the player has walked Odin away from where he
 * stood when it opened (so it may be opened from afar, and a window left open does not hold a level's cards forever).
 */
export function keepBuildingWindow(app: Pick<GameAppState, 'town' | 'selected'>): void {
  if (app.selected < 0) {
    openedAt.delete(app);
    return;
  }
  const odin = odinOf(app.town);
  if (!isPlayerBuilding(app.town.building(app.selected))) {
    app.selected = -1;
    return;
  }
  if (!odin) return;
  const known = openedAt.get(app);
  if (!known || known.id !== app.selected) openedAt.set(app, { id: app.selected, at: { ...odin.position } });
  else if (distance(known.at, odin.position) > buildingWindowRules.walkAway) app.selected = -1;
}
export function closeBuildingWindow(app: Pick<GameAppState, 'selected'>): boolean {
  if (app.selected < 0) return false;
  app.selected = -1;
  return true;
}
/** Only the player's own buildings have a window. */
export const hasWindow = (app: Pick<GameAppState, 'town'>, id: number): boolean => isPlayerBuilding(app.town.building(id));

const art = { w: 84, h: 94 };
const width = (app: Pick<GameAppState, 'touchMode'>, screen: number): number =>
  Math.min(screen - 24, app.touchMode ? 620 : 440);
/** The rows beside the picture, measured or drawn; returns how tall they stand. */
function rows(app: GameHudApp, r: Rect, draw: boolean): number {
  const c = app.context,
    t = app.theme,
    touch = app.touchMode,
    b = app.town.building(app.selected);
  if (!b) return 0;
  const left = r.x + 12 + art.w + 16,
    inner = r.w - (left - r.x) - 12,
    top = r.y + windowHeader(touch) + 10,
    ink = (tone: Tone): Color =>
      tone === 'danger' ? t.danger : tone === 'accent' ? t.accent : tone === 'good' ? t.success : tone === 'muted' ? t.muted : t.text,
    rowsOut: (() => void)[] = [];
  let y = 0;
  const line = ({ text, tone, bold }: Line, size = 13) => {
    for (const words of wrapText(c, text, inner, size, 3)) {
      const at = y;
      rowsOut.push(() => c.text(new Rect(left, top + at, inner, size + 7), words, ink(tone), size, !!bold));
      y += size + 8;
    }
  };
  const state = buildingState(app.town, b);
  for (const row of state.lines.slice(0, 1)) line(row);
  if (state.gauge) {
    const at = y,
      gauge = state.gauge;
    rowsOut.push(() => meter(c, new Rect(left, top + at, Math.min(inner, 220), 6), gauge.share, ink(gauge.tone)));
    y += 14;
  }
  for (const row of state.lines.slice(1)) line(row, 12);
  if (state.lines.length) y += 6;
  for (const row of buildingPurpose(app.town, b)) line(row, 12);
  if (hasWorkers(b)) {
    const spec = structureSpec(b.kind),
      at = (y += 4),
      id = b.id,
      workers = b.workers,
      hands = app.town.idle() > 0 || app.town.employed() > workers,
      size = touch ? 44 : 28;
    rowsOut.push(() => {
      c.text(new Rect(left, top + at, inner - 2 * size - 16, size), `Working here ${workers} / ${spec.jobs}`, t.text, 13);
      button(c, 'workers-less', new Rect(left + inner - 2 * size - 8, top + at, size, size), '-', () => void app.town.setWorkers(id, workers - 1), ButtonStyle.Default, workers > 0);
      button(c, 'workers-more', new Rect(left + inner - size, top + at, size, size), '+', () => void app.town.setWorkers(id, workers + 1), ButtonStyle.Default, workers < spec.jobs && hands);
    });
    y += size + 6;
  }
  // Every store shares Odin's pouch: its button opens the same inventory as the arc's Inventory and I.
  if (isStore(b.kind) && b.built() && isPlayerBuilding(b)) {
    const at = (y += 4),
      size = touch ? 44 : 28;
    rowsOut.push(() => button(c, 'store/inventory', new Rect(left, top + at, touch ? 150 : 120, size), 'Inventory', () => openInventory(app), ButtonStyle.Primary));
    y += size + 4;
  }
  // The training ground (`training-ground.ts`): each strengthening it offers now, its level, its cost and a button to buy.
  if (b.kind === Structure.TrainingYard && b.built() && isPlayerBuilding(b)) {
    const size = touch ? 44 : 28, offered = trainingRows(app.town);
    y += 4;
    if (!offered.length) line({ text: 'Nothing more to train now.', tone: 'muted' }, 12);
    for (const row of offered) {
      const at = y, cost = trainingCost(app.town, row), level = perkCount(app.town, row.id), id = row.id,
        price = `Lv ${level + 1}`, can = affordable(app.town, row), label = `Train: ${cost.wood} wood, ${cost.stone} stone`,
        // A narrow window (a phone held upright) gives the name more room: the button narrows to its words, which
        // shrink a step if they must, and the name may take two lines.
        wide = inner - 178 >= 120,
        buyW = wide ? (touch ? 200 : 170) : Math.min(inner - 90, Math.max(120, Math.ceil(c.textWidth(label, 11)) + 16)),
        fits = c.textWidth(label, 13) <= buyW - 14,
        words = inner - buyW - 8,
        names = wrapText(c, row.name, words - 8, 13, wide ? 1 : 2);
      rowsOut.push(() => {
        names.forEach((name, i) => c.text(new Rect(left, top + at + i * 15, words, 16), c.elideText(name, words, 13, true), t.text, 13, true));
        c.text(new Rect(left, top + at + names.length * 15 + 1, words, 14), c.elideText(price, words, 11), can ? t.muted : t.danger, 11);
        // The next level's cost stands on its button, so each step reads dearer than the last.
        button(c, `train/${id}`, new Rect(left + inner - buyW, top + at, buyW, size), label, () => {
          if (train(app.town, id)) app.cues.push(new Sound(Cue.Growth));
        }, ButtonStyle.Primary, can, Icon.None, false, fits ? {} : { fontSize: 11 });
      });
      y += Math.max(size, 32, names.length * 15 + 16) + 6;
    }
  }
  if (isPlayerBuilding(b)) {
    const footer: InspectorRows = { rows: [], left, inner, top: top + y, y: 0 };
    clearRows(app, { kind: 'building', id: b.id }, footer);
    rowsOut.push(...footer.rows);
    y += footer.y;
  }
  if (draw) for (const row of rowsOut) row();
  return y;
}
/** The window's size: as wide as the screen allows, as tall as its picture or its rows. */
export function buildingWindowSize(app: GameHudApp, screen: number): { w: number; h: number } {
  const w = width(app, screen),
    header = windowHeader(app.touchMode),
    tall = rows(app, new Rect(0, 0, w, 0), false);
  return { w, h: header + 10 + Math.max(art.h, tall) + 12 };
}
/** The window: its shell with the building's name in the header, its picture and its rows. */
export function drawBuildingWindow(app: GameHudApp, r: Rect): void {
  const c = app.context,
    t = app.theme,
    b = app.town.building(app.selected);
  if (!b) return;
  const touch = app.touchMode,
    header = windowHeader(touch),
    mark = touch ? 50 : 34;
  windowShell(c, app, 'building', r, () => void closeBuildingWindow(app));
  c.text(new Rect(r.x + 14, r.y, r.w - 28 - mark, header), c.elideText(structureSpec(b.kind).name, r.w - 28 - mark, 15, true), t.text, 15, true, Align.Start);
  const picture = new Rect(r.x + 12, r.y + header + 10, art.w, art.h);
  frame(c, picture);
  const inside = picture.inset(10),
    kind = b.kind;
  c.paint(`inspect-${buildingAppearanceRevision(kind)}-${kind}-${inside.w}-${Math.trunc(inside.x)}-${Math.trunc(inside.y)}`, () => {
    const holder = new c.tvg.Scene(),
      icon = hudPaint(c, structureIcon(kind, inside.w, inside.h));
    holder.add(icon);
    icon.dispose();
    holder.translate(inside.x, inside.y);
    return holder;
  });
  rows(app, r, true);
}
