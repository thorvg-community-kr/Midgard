// The arc, the I key and each store's Inventory button open the same pool of supplies.
import { Align, Rect, board, well, type Context, type Theme } from '../../../../packages/native-ui/src';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { Product } from '../../../../packages/engine/src/building-catalog';
import { resourceAmount } from '../../../../packages/engine/src/construction-materials';
import { productItem } from '../../../../packages/engine/src/equipment';
import { pooledStores } from '../../../../packages/engine/src/odin-pouch';
import type { Town } from '../../../../packages/engine/src/town';
import type { GameAppState } from './game-app-state';
import { tooltip, wrapText } from './game-combat-hud';
import { drawResourceIcon } from './resource-icon-hud';
import { closeOtherWindows, windowHeader, windowShell } from './game-windows';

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
}
/** The slots of the inventory: the settlement's shared supplies. */
export function inventorySlots(town: Town, village = pooledStores): InventorySlot[] {
  const stock = town.stock(village);
  return kinds
    .map((product) => ({ product, count: resourceAmount(stock, product) }))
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
/** The grid of slots, left to right from the top left of `area`: a well, the icon over its count. The stores have no limit. */
export function inventoryGrid(c: Context, t: Theme, town: Town, area: Rect, touch: boolean, id: string, village?: number, tips = true): void {
  const size = slotSize(touch),
    columns = Math.max(1, Math.floor((area.w + gap) / (size + gap)));
  inventorySlots(town, village).forEach((slot, i) => {
    const r = new Rect(area.x + (i % columns) * (size + gap), area.y + Math.floor(i / columns) * (size + gap), size, size),
      empty = slot.count <= 0,
      name = productItem(slot.product)?.name ?? '';
    well(c, r);
    drawResourceIcon(c, slot.product, r.x + r.w / 2, r.y + r.h / 2 - 7, 28, empty ? 90 : 255);
    c.text(new Rect(r.x + 2, r.y + r.h / 2 + 10, r.w - 4, 16), String(slot.count), empty ? t.muted : t.text, 14, true, Align.Center);
    if (!tips) return;
    const state = c.control(`${id}/${slot.product}`, r, undefined, true, false);
    tooltip(c, `${id}/${slot.product}`, state.hovered, [name]);
  });
}
export function openInventory(app: GameAppState): void {
  closeOtherWindows(app, 'inventory');
  app.inventoryOpen = true;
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
/** The inventory's size: its header over the grid of the stores. */
export function inventorySize(app: GameAppState, width: number): { w: number; h: number } {
  const touch = app.touchMode,
    w = Math.min(480, width - 24);
  return { w, h: windowHeader(touch) + 4 + inventoryGridHeight(app.town, w - 24, touch) + 14 };
}
/**
 * The inventory in its window (`game-windows.ts`): its title in the header, the shared stores in a grid of slots. The
 * game keeps running. Opened and closed only by `openInventory`, `closeInventory` and `toggleInventory`, which every
 * button and key calls.
 */
export function drawInventory(app: GameAppState, r: Rect): void {
  const c = app.context,
    t = app.theme,
    touch = app.touchMode,
    header = windowHeader(touch),
    inner = r.w - 24,
    x = r.x + 12,
    mark = touch ? 50 : 34;
  windowShell(c, app, 'inventory', r, () => void closeInventory(app));
  c.text(new Rect(x, r.y, inner * 0.45, header), 'Inventory', t.text, 15, true);
  // The line beside the title breaks onto a second line in a narrow window rather than being cut.
  const from = x + Math.max(inner * 0.35, c.textWidth('Inventory', 15, true) + 12), room = x + inner - mark - from,
    rows = wrapText(c, 'Odin and the stores share these supplies', room, 11, 2);
  rows.forEach((row, i) =>
    c.text(new Rect(from, r.y + (header - rows.length * 13) / 2 + i * 13, room, 13), row, t.muted, 11, false, Align.End));
  inventoryGrid(c, t, app.town, new Rect(x, r.y + header + 4, inner, 0), touch, 'inventory');
}
/** The same stores beside a hovered store, on a board of their own: a title, the grid and the room for tree children. */
export function storesBoard(c: Context, t: Theme, town: Town, camp: number, panel: Rect, title: string, children: string): void {
  board(c, panel, { header: 32 });
  c.text(new Rect(panel.x + 12, panel.y + 5, panel.w * 0.6, 24), title, t.text, 13, true);
  c.text(new Rect(panel.x + panel.w * 0.4, panel.y + 7, panel.w * 0.6 - 12, 22), children, t.muted, 11, false, Align.End);
  inventoryGrid(c, t, town, new Rect(panel.x + 12, panel.y + 40, panel.w - 24, 0), false, 'camp-stores', camp, false);
}
export const storesBoardHeight = (town: Town, width: number, camp: number): number =>
  40 + inventoryGridHeight(town, width - 24, false, camp) + 12;
