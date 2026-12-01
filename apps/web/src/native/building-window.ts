// A building's window (`game-windows.ts`): pressed with a mouse, by Act beside it or, on touch, by a tap on it, it opens
// wherever Odin stands and whether or not his buttons are shown: its name, its picture, its state, what it does in the
// present game (`building-purpose.ts`) and its actions. The building is ringed in the world while it is open
// (`selection-overlay.ts`); it closes on its mark, Esc or a right click, when the building is gone, when another
// window opens, or when the player walks Odin six tiles from where he stood when it opened (`keepBuildingWindow`). Opening another building's window replaces it. `selected` is the building whose window is open.
import { Align, ButtonStyle, EventType, Rect, button, faded, frame, meter, scrollArea, slab, well, type Color, type ScrollState } from '../../../../packages/native-ui/src';
import { Tool } from '../../../../packages/engine/src/game-tools';
import { Product, Structure, isHome, isStore, structureSpec } from '../../../../packages/engine/src/building-catalog';
import { affordable, train, trainingCost, trainingRows } from '../../../../packages/engine/src/training-ground';
import { upgradeCost, upgradeHome, upgradeProblem } from '../../../../packages/engine/src/home-upgrade';
import { perkCount, type PerkSpec } from '../../../../packages/engine/src/odin-perks';
import type { Building } from '../../../../packages/engine/src/town-models';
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
import { drawResourceIcon } from './resource-icon-hud';
import { trainingIcon } from './training-icon';

type WindowApp = Pick<GameAppState, 'town' | 'selected' | 'inventoryOpen' | 'globalCard' | 'tool' | 'cues'> & { selectTool(tool: Tool): void };
const trainingScroll = new WeakMap<object, { yard: number; state: ScrollState; thumbGrab?: number }>();
/** Opens the window of building `id`, replacing any other window; puts down the tool in hand. */
export function openBuildingWindow(app: WindowApp, id: number): void {
  const b = app.town.building(id);
  if (!b) return;
  if (app.tool !== Tool.Select) app.selectTool(Tool.Select);
  closeOtherWindows(app, 'building');
  if (app.selected !== id) {
    trainingScroll.delete(app);
    app.cues.push(new Sound(Cue.Click));
  }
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
    trainingScroll.delete(app);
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
  trainingScroll.delete(app);
  app.selected = -1;
  return true;
}
/** Only the player's own buildings have a window. */
export const hasWindow = (app: Pick<GameAppState, 'town'>, id: number): boolean => isPlayerBuilding(app.town.building(id));

const art = { w: 84, h: 94 };
const padding = { side: 12, top: 10, bottom: 12 };
const trainingRail = 14;
const showsTraining = (b: Building): boolean => b.kind === Structure.TrainingYard && b.built() && isPlayerBuilding(b);

function trainingUpgrade(app: GameHudApp, perk: PerkSpec, row: Rect, stock: { wood: number; stone: number }): void {
  const { context: c, theme: t, touchMode: touch, town } = app,
    iconSize = touch ? 42 : 38,
    buyW = touch ? 86 : 72,
    buyH = touch ? 44 : 34,
    nameX = row.x + iconSize + 10,
    buyX = row.x + row.w - buyW,
    words = buyX - nameX - 8,
    names = wrapText(c, perk.name, words - 3, 13, 2),
    top = row.y + Math.floor((row.h - (names.length + 1) * 16) / 2),
    cost = trainingCost(town, perk),
    level = `Lv ${perkCount(town, perk.id) + 1}`;
  trainingIcon(c, perk.id, new Rect(row.x, row.y + Math.round((row.h - iconSize) / 2), iconSize, iconSize));
  names.forEach((name, i) => c.text(new Rect(nameX, top + i * 16, words, 16), c.elideText(name, words, 13, true), t.text, 13, true));
  const priceY = top + names.length * 16,
    levelW = Math.min(Math.ceil(c.textWidth(level, 11)) + 12, words * 0.4),
    priceW = Math.min(55, (words - levelW) / 2);
  c.text(new Rect(nameX, priceY, levelW - 5, 16), c.elideText(level, levelW - 5, 11), t.muted, 11);
  const prices = [[Product.Wood, cost.wood, stock.wood], [Product.Stone, cost.stone, stock.stone]] as const;
  prices.forEach(([product, count, have], i) => {
    const x = nameX + levelW + i * priceW, labelW = priceW - 17;
    drawResourceIcon(c, product, x + 7, priceY + 8, 15);
    c.text(new Rect(x + 15, priceY, labelW, 16), c.elideText(String(count), labelW, 11), have >= count ? t.muted : t.danger, 11);
  });
  button(c, `train/${perk.id}`, new Rect(buyX, row.y + Math.floor((row.h - buyH) / 2), buyW, buyH), 'Train', () => {
    if (train(town, perk.id)) app.cues.push(new Sound(Cue.Growth));
  }, ButtonStyle.Primary, stock.wood >= cost.wood && stock.stone >= cost.stone);
}

/** Lay out the rows once so the scrolled body measures and draws the same content. */
function buildingRows(app: GameHudApp, b: Building, body: Rect, training: boolean) {
  const c = app.context,
    t = app.theme,
    touch = app.touchMode,
    left = body.x + (training ? 0 : art.w + 16),
    inner = Math.max(0, body.w - (training ? trainingRail : art.w + 16)),
    ink = (tone: Tone): Color =>
      tone === 'danger' ? t.danger : tone === 'accent' ? t.accent : tone === 'good' ? t.success : tone === 'muted' ? t.muted : t.text,
    rowsOut: { at: number; height: number; draw(top: number): void }[] = [];
  let y = 0;
  const add = (height: number, draw: (top: number) => void, gap = 0) => {
    rowsOut.push({ at: y, height, draw });
    y += height + gap;
  };
  const line = ({ text, tone, bold }: Line, size = 13) => {
    for (const words of wrapText(c, text, inner, size, 3))
      add(size + 7, (top) => c.text(new Rect(left, top, inner, size + 7), words, ink(tone), size, !!bold), 1);
  };
  const state = buildingState(app.town, b);
  for (const row of state.lines.slice(0, 1)) line(row);
  if (state.gauge) {
    const gauge = state.gauge;
    add(6, (top) => meter(c, new Rect(left, top, Math.min(inner, 220), 6), gauge.share, ink(gauge.tone)), 8);
  }
  for (const row of state.lines.slice(1)) line(row, 12);
  if (state.lines.length) y += 6;
  if (!training) for (const row of buildingPurpose(app.town, b)) line(row, 12);
  if (hasWorkers(b)) {
    const spec = structureSpec(b.kind),
      id = b.id,
      workers = b.workers,
      hands = app.town.idle() > 0 || app.town.employed() > workers,
      size = touch ? 44 : 28;
    y += 4;
    add(size, (top) => {
      c.text(new Rect(left, top, inner - 2 * size - 16, size), `Working here ${workers} / ${spec.jobs}`, t.text, 13);
      button(c, 'workers-less', new Rect(left + inner - 2 * size - 8, top, size, size), '-', () => void app.town.setWorkers(id, workers - 1), ButtonStyle.Default, workers > 0);
      button(c, 'workers-more', new Rect(left + inner - size, top, size, size), '+', () => void app.town.setWorkers(id, workers + 1), ButtonStyle.Default, workers < spec.jobs && hands);
    }, 6);
  }
  // Every store shares Odin's pouch: its button opens the same inventory as the arc's Inventory and I.
  if (isStore(b.kind) && b.built() && isPlayerBuilding(b)) {
    const size = touch ? 44 : 28;
    y += 4;
    add(size, (top) => button(c, 'store/inventory', new Rect(left, top, touch ? 150 : 120, size), 'Inventory', () => openInventory(app), ButtonStyle.Primary), 4);
  }
  if (training) {
    const offered = trainingRows(app.town), height = touch ? 58 : 52, stock = app.town.stock();
    if (!offered.length) line({ text: 'Nothing more to train now.', tone: 'muted' }, 12);
    for (const perk of offered)
      add(height, (top) => {
        trainingUpgrade(app, perk, new Rect(left, top, inner, height - 1), stock);
        c.line(left, top + height - 1, left + inner, top + height - 1, faded(t.border, 78));
      });
  }
  // A home grows by hand (`home-upgrade.ts`): its next step's cost stands on the button, greyed with why it cannot.
  if (isPlayerBuilding(b) && b.built() && isHome(b.kind)) {
    const size = touch ? 44 : 28, cost = upgradeCost(b.kind), problem = upgradeProblem(app.town, b), id = b.id,
      buyW = touch ? 220 : 190;
    y += 4;
    add((cost ? size + 2 : 0) + (problem ? 18 : 0), (top) => {
      if (cost) button(c, 'home/upgrade', new Rect(left, top, buyW, size), `Upgrade: ${cost.wood} wood, ${cost.stone} stone`, () => {
        if (upgradeHome(app.town, id)) app.cues.push(new Sound(Cue.Growth));
      }, ButtonStyle.Primary, !problem);
      if (problem) c.text(new Rect(left, top + (cost ? size + 2 : 0), inner, 16), c.elideText(problem, inner, 12), t.muted, 12);
    }, 4);
  }
  if (isPlayerBuilding(b)) {
    const footer: InspectorRows = { rows: [], left, inner, top: 0, y: 0 };
    clearRows(app, { kind: 'building', id: b.id }, footer);
    add(footer.y, (top) => {
      footer.top = top;
      for (const draw of footer.rows) draw();
    });
  }
  return {
    height: y,
    draw(top: number, visible?: Rect) {
      for (const row of rowsOut) {
        const at = top + row.at;
        if (!visible || (at < visible.y + visible.h && at + row.height > visible.y)) row.draw(at);
      }
    },
  };
}

/** Leave room for the top HUD and cap a long training list on large displays. */
export function buildingWindowSize(app: GameHudApp, screen: number, availableHeight: number): { w: number; h: number } {
  const b = app.town.building(app.selected), training = !!b && showsTraining(b),
    widest = training ? (app.touchMode ? 540 : 460) : (app.touchMode ? 620 : 440),
    w = Math.max(1, Math.min(screen - 2 * padding.side, widest)),
    rows = b ? buildingRows(app, b, new Rect(0, 0, w - 2 * padding.side, 0), training).height : 0,
    h = windowHeader(app.touchMode) + padding.top + Math.max(training ? 0 : art.h, rows) + padding.bottom;
  return { w, h: training ? Math.max(1, Math.min(h, availableHeight, 496)) : h };
}

function drawTraining(app: GameHudApp, yard: number, body: Rect, rows: ReturnType<typeof buildingRows>): void {
  const c = app.context;
  let scroll = trainingScroll.get(app);
  if (scroll?.yard !== yard) trainingScroll.set(app, (scroll = { yard, state: { offset: 0 } }));
  if (rows.height <= body.h) {
    scroll.state.offset = 0;
    scroll.state.grabbed = undefined;
    scroll.thumbGrab = undefined;
    rows.draw(body.y);
    return;
  }
  const current = scroll,
    offset = scrollArea(c, 'training/scroll', body, rows.height, current.state, app.touchMode ? 58 : 52);
  c.clip(body, () => rows.draw(body.y - offset, body));
  const overflow = rows.height - body.h,
    rail = new Rect(body.x + body.w - 6, body.y, 6, body.h),
    thumbH = Math.min(rail.h, Math.max(18, (rail.h * body.h) / rows.height)),
    travel = rail.h - thumbH,
    thumb = new Rect(rail.x, rail.y + travel * offset / overflow, rail.w, thumbH);
  well(c, rail, undefined, { cut: 1 });
  slab(c, thumb, app.theme.accent, { lip: 1, cut: 1 });
  if (travel <= 0) return;
  const gutter = new Rect(body.x + body.w - trainingRail, body.y, trainingRail, body.h);
  c.control('training/scrollbar', gutter, (event) => {
    if (event.type === EventType.Press)
      current.thumbGrab = event.y >= thumb.y && event.y < thumb.y + thumb.h ? event.y - thumb.y : thumb.h / 2;
    if ((event.type === EventType.Press || event.type === EventType.Drag) && current.thumbGrab !== undefined) {
      const share = Math.max(0, Math.min(1, (event.y - rail.y - current.thumbGrab) / travel));
      current.state.offset = share * overflow;
    }
    if (event.type === EventType.Release || event.type === EventType.Cancel) current.thumbGrab = undefined;
  }, true, false, false, true);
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
  const body = new Rect(r.x + padding.side, r.y + header + padding.top, r.w - 2 * padding.side,
    Math.max(0, r.h - header - padding.top - padding.bottom)),
    training = showsTraining(b),
    rows = buildingRows(app, b, body, training);
  if (training) {
    drawTraining(app, b.id, body, rows);
    return;
  }
  const picture = new Rect(body.x, body.y, art.w, art.h);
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
  rows.draw(body.y);
}
