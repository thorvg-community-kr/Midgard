// The one inventory: Odin's pouch is the seat's stores (the user: "the seat → a button → view the inventory; make the
// inventory button the same. That is, Odin's pouch = all the seat's resources"). One grid of slots, an icon and its
// count a resource, a window of its own opened by `openInventory` (the dock's bag tile, I, the seat panel's Inventory
// button), and the same grid beside a hovered camp. It only shows: nothing is moved from here.
import { Align, ButtonStyle, Rect, board, button, meter, well, type Context, type Theme } from '../../../../packages/native-ui/src';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { Product, productKeys, storedResourceKeys } from '../../../../packages/engine/src/building-catalog';
import { resourceAmount } from '../../../../packages/engine/src/construction-materials';
import { productItem } from '../../../../packages/engine/src/equipment';
import { poolVillage } from '../../../../packages/engine/src/odin-pouch';
import type { Town } from '../../../../packages/engine/src/town';
import { DockView, type GameAppState } from './game-app-state';
import { tooltip } from './game-combat-hud';
import { drawResourceIcon } from './resource-icon-hud';
import { panelBeside } from './odin-arc';
import { bottomSheet, forgetPanel, noteSheet, panelHeader, placedPanel } from './panel-places';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import type { Point } from '../../../../packages/engine/src/geometry';

/** The kinds the stores can hold, in the order they stand. Wood and stone always stand; the others while held. */
const kinds: readonly Product[] = [
  Product.Wood,
  Product.Stone,
  Product.Bones,
  Product.Hides,
  Product.Food,
  Product.Water,
  Product.Planks,
  Product.CutStone,
  Product.Frostwood,
  Product.BoundFrostwood,
  Product.IronOre,
  Product.CinderOre,
  Product.IronIngot,
  Product.Embersteel,
  Product.Goods,
  Product.Mana,
];
const always: readonly Product[] = [Product.Wood, Product.Stone];
export interface InventorySlot {
  product: Product;
  count: number;
  /** What the stores hold of it at most, or 0 where they set no limit. */
  limit: number;
}
/** The slots of the inventory: the stores of the seat, which are Odin's pouch. */
export function inventorySlots(town: Town, village = poolVillage(town)): InventorySlot[] {
  const stock = town.stock(village),
    room = town.capacity(village);
  return kinds
    .map((product) => {
      const key = productKeys[product],
        limited = !!key && (storedResourceKeys as readonly string[]).includes(key);
      return { product, count: resourceAmount(stock, product), limit: limited ? resourceAmount(room, product) : 0 };
    })
    .filter((slot) => slot.count > 0 || always.includes(slot.product));
}
const slotSize = (touch: boolean) => (touch ? 66 : 62);
const gap = 6;
/** The grid's height in `width` pixels. */
export function inventoryGridHeight(town: Town, width: number, touch: boolean, village?: number): number {
  const size = slotSize(touch),
    columns = Math.max(1, Math.floor((width + gap) / (size + gap)));
  return Math.ceil(inventorySlots(town, village).length / columns) * (size + gap) - gap;
}
/** The grid of slots, left to right from the top left of `area`: a well, the icon, the count and a meter of the room. */
export function inventoryGrid(c: Context, t: Theme, town: Town, area: Rect, touch: boolean, id: string, village?: number, tips = true): void {
  const size = slotSize(touch),
    columns = Math.max(1, Math.floor((area.w + gap) / (size + gap)));
  inventorySlots(town, village).forEach((slot, i) => {
    const r = new Rect(area.x + (i % columns) * (size + gap), area.y + Math.floor(i / columns) * (size + gap), size, size),
      empty = slot.count <= 0,
      name = productItem(slot.product)?.name ?? '';
    well(c, r);
    drawResourceIcon(c, slot.product, r.x + r.w / 2, r.y + 21, 28, empty ? 90 : 255);
    c.text(new Rect(r.x + 2, r.y + 36, r.w - 4, 16), String(slot.count), empty ? t.muted : t.text, 14, true, Align.Center);
    if (slot.limit) meter(c, new Rect(r.x + 8, r.y + r.h - 8, r.w - 16, 4), slot.count / slot.limit, t.accent);
    if (!tips) return;
    const state = c.control(`${id}/${slot.product}`, r, undefined, true, false);
    tooltip(c, `${id}/${slot.product}`, state.hovered, slot.limit ? [name, `${slot.count} of ${slot.limit}`] : [name]);
  });
}
export function openInventory(app: GameAppState): void {
  app.inventoryOpen = true;
  app.selected = -1;
  app.globalCard = -1;
  app.cues.push(new Sound(Cue.Click));
}
export function toggleInventory(app: GameAppState): void {
  if (app.inventoryOpen) closeInventory(app);
  else openInventory(app);
}
export function closeInventory(app: Pick<GameAppState, 'inventoryOpen'>): boolean {
  if (!app.inventoryOpen) return false;
  app.inventoryOpen = false;
  return true;
}
const header = 36;
const footer = (touch: boolean) => (touch ? 58 : 42);
/**
 * The inventory, when it is open: a board of its own, over the world and under the guide, beside Odin's arc like the
 * other panels (`panelBeside`), at the foot of the screen only where nobody plays Odin. The game keeps running. Opened
 * and closed only by `openInventory`, `closeInventory` and `toggleInventory`, which every button and key calls.
 */
export function inventoryWindow(app: GameAppState & { toScreen(at: Point): Point }, width: number, height: number): void {
  if (!app.inventoryOpen) {
    // Closed: the next time it opens beside the arc again.
    forgetPanel(app, 'inventory');
    if (app.touchMode && app.dockView === DockView.Arc) noteSheet(app, null);
    return;
  }
  const c = app.context,
    t = app.theme,
    touch = app.touchMode,
    w = touch ? width - 16 : Math.min(480, width - 24),
    inner = w - 24,
    h = header + inventoryGridHeight(app.town, inner, touch) + 8 + footer(touch),
    beside = !!odinOf(app.town) && !app.town.titleShowcase,
    // On touch a sheet along the foot of the screen; with a mouse a window beside the arc, or where it was moved.
    r = touch
      ? bottomSheet(width, height, h)
      : placedPanel(
          app,
          'inventory',
          beside ? panelBeside(app, w, h) : new Rect(Math.round((width - w) / 2), Math.round(Math.max(8, height - 12 - h)), w, h),
          width,
          height,
        );
  if (touch) noteSheet(app, r);
  board(c, r, { header: 32 });
  c.control('inventory', r, () => {}, true, false);
  // Moved by its header (the user, 2026-11-30: "Windows like the inventory should be closable and movable").
  if (!touch) panelHeader(c, app, 'inventory', r, header);
  const x = r.x + 12;
  c.text(new Rect(x, r.y + 6, inner * 0.55, 22), 'Inventory', t.text, 15, true);
  c.text(new Rect(x + inner * 0.4, r.y + 8, inner * 0.6, 20), "Odin's pouch is the seat's stores", t.muted, 11, false, Align.End);
  inventoryGrid(c, t, app.town, new Rect(x, r.y + header + 4, inner, 0), touch, 'inventory');
  const close = new Rect(x + inner - (touch ? 110 : 90), r.y + h - footer(touch) + 8, touch ? 110 : 90, touch ? 44 : 28);
  button(c, 'inventory/close', close, 'Close', () => void closeInventory(app), ButtonStyle.Quiet);
}
/** The same stores beside a hovered camp, on a board of their own: a title, the grid and the room for tree children. */
export function storesBoard(c: Context, t: Theme, town: Town, camp: number, panel: Rect, title: string, children: string): void {
  board(c, panel, { header: 32 });
  c.text(new Rect(panel.x + 12, panel.y + 5, panel.w * 0.6, 24), title, t.text, 13, true);
  c.text(new Rect(panel.x + panel.w * 0.4, panel.y + 7, panel.w * 0.6 - 12, 22), children, t.muted, 11, false, Align.End);
  inventoryGrid(c, t, town, new Rect(panel.x + 12, panel.y + 40, panel.w - 24, 0), false, 'camp-stores', camp, false);
}
export const storesBoardHeight = (town: Town, width: number, camp: number): number =>
  40 + inventoryGridHeight(town, width - 24, false, camp) + 12;
