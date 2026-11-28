// A station in a tree-born game: one row a make, ordered for Odin's stock.
import { Align, ButtonStyle, Rect, button, well } from '../../../../packages/native-ui/src';
import { describe } from '../../../../packages/engine/src/building-catalog';
import { upgradeCost, type ItemSpec } from '../../../../packages/engine/src/equipment';
import { gearEffect, gearStats } from '../../../../packages/engine/src/gear-stats';
import { f32 } from '../../../../packages/engine/src/numeric';
import { isPlayerBuilding } from '../../../../packages/engine/src/faction';
import type { StockOffer } from '../../../../packages/engine/src/town-equipment';
import type { Building } from '../../../../packages/engine/src/town-models';
import type { GameHudApp } from './game-hud-contract';
import type { InspectorRows } from './game-progress-hud';
import { tooltip } from './game-combat-hud';
import { actionButton } from './hud-actions';
import { itemIllustration } from './item-icon';
import { recipeGroup, type RecipeGroup } from './craft-station-hud';

const groupOrder: readonly RecipeGroup[] = ['Tools', 'Weapons', 'Shields', 'Armor', 'Gear'];
const views = new WeakMap<object, Map<number, { group?: RecipeGroup; page: number }>>();
function viewOf(app: object, station: number) {
  let map = views.get(app);
  if (!map) views.set(app, (map = new Map()));
  let view = map.get(station);
  if (!view) map.set(station, (view = { page: 0 }));
  return view;
}
/** What the settlement has of a make, in the words of the row. */
export const stockTally = (offer: Pick<StockOffer, 'stock' | 'hands'>): string =>
  offer.stock + offer.hands ? `In stock ${offer.stock} · In hands ${offer.hands}` : 'None yet';
/** What an order of the row costs: a first make is made new, a better one from one of the make below. */
export const stockOrderCost = (offer: Pick<StockOffer, 'item' | 'from'>) => (offer.from ? upgradeCost(offer.item) : offer.item.cost);
export function stockStationRecipes(app: GameHudApp, station: Building, out: InspectorRows): void {
  const c = app.context,
    t = app.theme,
    town = app.town,
    owned = isPlayerBuilding(station),
    { left, inner, top } = out,
    offers = town.stockOffers(station.id),
    view = viewOf(app, station.id),
    tabs = groupOrder.filter((group) => offers.some((offer) => recipeGroup(offer.item) === group)),
    group = view.group && tabs.includes(view.group) ? view.group : (tabs[0] ?? 'Tools'),
    listed = offers.filter((offer) => recipeGroup(offer.item) === group);
  if (tabs.length > 1) {
    const at = out.y,
      gap = 6,
      w = f32((inner - gap * (tabs.length - 1)) / tabs.length);
    out.rows.push(() =>
      tabs.forEach((tab, i) =>
        button(c, `station-group-${tab.toLowerCase()}-${station.id}`, new Rect(f32(left + i * (w + gap)), f32(top + at), w, 26), tab, () => {
          view.group = tab;
          view.page = 0;
        }, ButtonStyle.Default, true, undefined, tab === group, { fontSize: 11 }),
      ),
    );
    out.y = f32(out.y + 32);
  }
  const rowH = 50,
    pager = app.touchMode ? 44 : 28,
    room = (out.bottom ?? Infinity) - out.y,
    fits = Math.max(1, Math.floor(room / rowH)),
    perPage = listed.length > fits ? Math.max(1, Math.floor((room - pager - 6) / rowH)) : fits,
    pages = Math.max(1, Math.ceil(listed.length / perPage));
  view.page = Math.max(0, Math.min(view.page, pages - 1));
  const shown = listed.slice(view.page * perPage, (view.page + 1) * perPage),
    at = out.y;
  out.rows.push(() =>
    shown.forEach((offer, i) => {
      const item: ItemSpec = offer.item,
        y = f32(top + at + i * rowH),
        orderW = 96,
        textX = left + 44,
        textW = inner - 44 - orderW - 8,
        cost = describe(stockOrderCost(offer)),
        id = `station-stock-${item.id}`,
        ready = owned && !offer.reason;
      const row = c.control(`station-stock-row-${item.id}`, new Rect(left, y, inner - orderW - 6, rowH - 4), undefined, true, false);
      well(c, new Rect(left, y, inner, rowH - 4), t.surface);
      itemIllustration(c, new Rect(left + 4, y + 5, 36, 36), item);
      c.text(new Rect(textX, y + 2, textW, 17), c.elideText(item.name, textW, 12, true), t.text, 12, true);
      c.text(new Rect(textX, y + 17, textW, 14), c.elideText(gearEffect(item, true), textW, 10), t.muted, 10);
      const status = offer.reason || (offer.making ? `${stockTally(offer)} · Making ${offer.making}` : stockTally(offer));
      c.text(new Rect(textX, y + 30, textW, 14), c.elideText(status, textW, 10), offer.reason ? t.danger : t.accent, 10);
      const r = new Rect(left + inner - orderW - 3, y + 3, orderW, rowH - 10),
        state = button(c, id, r, '', () => {
          if (town.orderStockCraft(station.id, item.id)) app.status = `${item.name} ordered for the stock`;
          else app.status = offer.reason || 'Could not start this order';
        }, ButtonStyle.Primary, ready, undefined, false, { fontSize: 11 }),
        ink = ready ? t.accentText : t.muted,
        half = Math.floor(r.h / 2);
      c.text(new Rect(r.x + 2, r.y + 2 + (state.lift ?? 0), r.w - 4, half), offer.from ? 'Make better' : 'Make', ink, 11, true, Align.Center);
      c.text(new Rect(r.x + 2, r.y + half + (state.lift ?? 0), r.w - 4, r.h - half - 2), c.elideText(cost, r.w - 4, 10), ink, 10, false, Align.Center);
      const lines = [item.name, ...gearStats(item, undefined, true), offer.from ? `Made from one ${offer.from.name}` : 'Made new', `Materials · ${cost}`];
      tooltip(c, `station-stock-row-${item.id}`, row.hovered, lines);
      tooltip(c, id, state.hovered, [...lines, offer.reason].filter(Boolean));
    }),
  );
  out.y = f32(out.y + shown.length * rowH);
  if (pages > 1) {
    const pagerAt = out.y + 2;
    out.rows.push(() => {
      const y = f32(top + pagerAt);
      actionButton(c, `station-page-prev-${station.id}`, new Rect(f32(left + inner - pager * 2 - 36), y, pager, pager), 'back', 'Previous recipes', () => --view.page, false, view.page > 0);
      c.text(new Rect(f32(left + inner - pager - 34), y, 32, pager), `${view.page + 1}/${pages}`, t.muted, 10, false, Align.Center);
      actionButton(c, `station-page-next-${station.id}`, new Rect(f32(left + inner - pager), y, pager, pager), 'next', 'Next recipes', () => ++view.page, false, view.page < pages - 1);
    });
    out.y = f32(out.y + pager + 6);
  }
}
