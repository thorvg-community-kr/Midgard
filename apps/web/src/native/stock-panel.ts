// Odin's stock on screen: every item the settlement has, by make, with how many lie in stock and how many are in hands.
import { Align, ButtonStyle, Rect, board, button, well } from '../../../../packages/native-ui/src';
import { gearEffect } from '../../../../packages/engine/src/gear-stats';
import { stockRows } from '../../../../packages/engine/src/odin-stock';
import { treeBornGame } from '../../../../packages/engine/src/sprouts';
import type { GameHudApp } from './game-hud-contract';
import { windowBackdrop } from './hud-window';
import { itemIllustration } from './item-icon';

interface StockView {
  open: boolean;
  page: number;
}
const views = new WeakMap<object, StockView>();
const viewOf = (app: object): StockView => {
  let view = views.get(app);
  if (!view) views.set(app, (view = { open: false, page: 0 }));
  return view;
};
export const stockOpen = (app: object): boolean => views.get(app)?.open ?? false;
/** The key I and the dock's Stock tile. Only a tree-born game has a stock. */
export function toggleStock(app: Pick<GameHudApp, 'town' | 'guide'>): void {
  const view = viewOf(app);
  view.open = !view.open && treeBornGame(app.town);
  // It stands where the Log stands.
  if (view.open) app.guide.logOpen = false;
  view.page = 0;
}
/** Esc and right click put the panel away; true when it was open. */
export function closeStock(app: object): boolean {
  const view = views.get(app);
  if (!view?.open) return false;
  view.open = false;
  return true;
}
export function stockPanel(app: GameHudApp, width: number, height: number): void {
  const view = viewOf(app);
  if (!view.open) return;
  if (!treeBornGame(app.town) || app.guide.logOpen) {
    view.open = false;
    return;
  }
  const c = app.context,
    t = app.theme,
    touch = app.touchMode,
    bh = touch ? 44 : 28,
    w = Math.min(400, width - 24),
    top = touch ? 64 : 56,
    h = Math.min(520, (touch ? height - 24 : Math.min(app.dockBounds.y - 54, height - 8) - top)),
    r = touch ? new Rect((width - w) / 2, (height - h) / 2, w, h) : new Rect(12, top, w, Math.max(200, h)),
    left = r.x + 16,
    inner = r.w - 32,
    close = () => void closeStock(app);
  if (touch) windowBackdrop(c, new Rect(0, 0, width, height), r, 'stock-panel', 'stock-panel/close', close);
  else c.control('stock-panel', r, undefined, true, false);
  board(c, r, { header: 56 });
  c.text(new Rect(left, r.y + 10, inner - bh - 8, 24), "Odin's stock", t.accent, 17, true);
  c.text(new Rect(left, r.y + 34, inner - bh - 8, 16), 'Who follows takes weapons. Who works takes tools.', t.muted, 10);
  const x = new Rect(r.x + r.w - 12 - bh, r.y + 10, bh, bh),
    closing = button(c, 'stock-panel/close', x, '', close, ButtonStyle.Quiet),
    ink = closing.hovered || closing.focused ? t.text : t.muted,
    m = bh / 2 - 5;
  c.line(x.x + m, x.y + m, x.x + bh - m, x.y + bh - m, ink, 1.5);
  c.line(x.x + bh - m, x.y + m, x.x + m, x.y + bh - m, ink, 1.5);
  const rows = stockRows(app.town),
    rowH = 46,
    y0 = r.y + 66,
    footer = r.y + r.h - 12 - bh,
    perPage = Math.max(1, Math.floor((footer - 6 - y0) / rowH)),
    pages = Math.max(1, Math.ceil(rows.length / perPage));
  view.page = Math.max(0, Math.min(view.page, pages - 1));
  if (!rows.length) c.text(new Rect(left, y0, inner, 18), 'The stock is empty.', t.muted, 12);
  rows.slice(view.page * perPage, (view.page + 1) * perPage).forEach((row, i) => {
    const y = y0 + i * rowH,
      countW = 92,
      textX = left + 42,
      textW = inner - 42 - countW - 6;
    well(c, new Rect(left, y, inner, rowH - 4), t.surface);
    itemIllustration(c, new Rect(left + 4, y + 4, 34, 34), row.item);
    c.text(new Rect(textX, y + 3, textW, 18), c.elideText(row.item.name, textW, 12, true), t.text, 12, true);
    c.text(new Rect(textX, y + 21, textW, 16), c.elideText(gearEffect(row.item, true), textW, 10), t.muted, 10);
    c.text(new Rect(left + inner - countW - 6, y + 4, countW, 16), `In stock ${row.stock}`, row.stock ? t.text : t.muted, 11, true, Align.End);
    c.text(new Rect(left + inner - countW - 6, y + 21, countW, 16), `In hands ${row.hands}`, row.hands ? t.accent : t.muted, 11, false, Align.End);
  });
  if (pages > 1) {
    button(c, 'stock-panel/back', new Rect(left, footer, 80, bh), 'Back', () => --view.page, ButtonStyle.Default, view.page > 0, undefined, false, { fontSize: 11 });
    c.text(new Rect(left + 80, footer, inner - 160, bh), `${view.page + 1}/${pages}`, t.muted, 10, false, Align.Center);
    button(c, 'stock-panel/more', new Rect(left + inner - 80, footer, 80, bh), 'More', () => ++view.page, ButtonStyle.Default, view.page < pages - 1, undefined, false, { fontSize: 11 });
  }
}
