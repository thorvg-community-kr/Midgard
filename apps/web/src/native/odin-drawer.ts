// Odin's controls live in one line at the foot of the screen, not round him. With a mouse (the user, 2026-12-02: "just
// put Odin's menu at the bottom... Just like mobile, just at the bottom.", then "Simplify the bottom UI more: just show
// it as one single line.") a slim board shown and hidden by Q and a right click. On touch (the user, 2026-12-02: "Mobile
// is uncomfortable.... Improve the mobile UI too: one line, shown with icons. The mobile UI/UX now is the worst: it
// takes up too much of the screen.") one thin bar of icons, always shown: no handle, no slide, no rows. Both stand aside
// while a building or a road is in hand. `arcOpen` is the mouse's show-and-hide.
import { Tool } from '../../../../packages/engine/src/game-tools';
import { Rect, board, type Context } from '../../../../packages/native-ui/src';
import { point, type Point } from '../../../../packages/engine/src/geometry';
import { choosableTypes } from './odin-perk-hud';
import { preparing, roundsOn } from '../../../../packages/engine/src/battle-state';
import type { GameAppState } from './game-app-state';
import type { ArcLayout } from './odin-arc';

/**
 * Sizes on screen. The menu is three cards side by side, `gap` apart, each a board of its own with `pad` inside its
 * trim (the user, 2026-12-03: "show it separated into card-shaped pieces, cleaner and more intuitive"): Odin (his level,
 * the experience to the next, the room), the kinds of tree child, and what the player opens. `desk` a mouse: cards
 * `card` tall, the kinds' tiles with their counts under them, the buttons a glyph over a word. `touch` a phone: one
 * bar `card` tall of small cards, square icon tiles, no words.
 */
export const drawerRules = {
  desk: { card: 64, tile: 48, kind: 34, gap: 10, inner: 6, pad: 8, odin: 118, button: 64, font: 12, glyph: 0.85, count: 13 },
  touch: { card: 44, tile: 36, kind: 36, gap: 5, inner: 3, pad: 4, odin: 0, button: 0, font: 10, glyph: 0, count: 0 },
  /** The least an icon tile shrinks to where a phone is too narrow for every kind. */
  least: 28,
  /** Room kept between Odin's feet and the menu when the view lifts him over it. */
  clear: 12,
  /** Room kept between the cards' top and the notices or a window standing over them. */
  above: 10,
  /** Between the screen's foot and the cards. */
  foot: 8,
};
export const drawerSize = (app: Pick<GameAppState, 'touchMode'>) => (app.touchMode ? drawerRules.touch : drawerRules.desk);

export interface DrawerLayout {
  /** Everything the cards cover, the gaps between them included; `tab` is its top edge, for what stacks above it. */
  panel: Rect;
  tab: Rect;
  /** The rect where a press is the menu's, not the world's. */
  grip: Rect;
  /** The cards' boards: Odin's, the kinds' (while more than workers are open) and the buttons'. */
  cards: Rect[];
  /** Odin's card inside its trim: his level, the experience bar and the room. */
  stats: Rect;
  build: Rect;
  inventory: Rect;
  /** Act: on touch only, where there is no E. */
  act: Rect;
  /** Formation's button (empty while it is not shown); `track` is the same rect. */
  slider: Rect;
  track: Rect;
  kinds: Rect[];
  /** 0 hidden, 1 shown. */
  open: number;
}
type DrawerApp = Pick<GameAppState, 'town' | 'context' | 'viewWidth' | 'viewHeight' | 'arcOpen' | 'touchMode'> & Partial<Pick<GameAppState, 'tool'>>;
/** The menu stands aside while a tool is in hand, so a stroke or a ghost can start on the ground under it. */
export const toolInHand = (app: DrawerApp): boolean => app.tool !== undefined && app.tool !== Tool.Select;
/** Formation stands in the menu in the player's time (`formation-tool.ts`). */
export const formationShown = (town: DrawerApp['town']): boolean => roundsOn(town) && preparing(town);
/** Whether the menu stands now: on touch always, with a mouse while Q shows it; never with a tool in hand. */
export const menuShown = (app: DrawerApp): boolean => !toolInHand(app) && (app.touchMode || app.arcOpen);
/** The words of the buttons with a mouse, the widest of which sets every button's width. */
export const menuWords = ['Build', 'Inventory', 'Formation'] as const;

/** Every size the menu is laid out from this frame, measured once. */
function measure(app: DrawerApp) {
  const base = drawerSize(app),
    c = app.context,
    touch = app.touchMode,
    types = choosableTypes(app.town).length,
    kinds = types > 1 ? types : 0,
    formation = formationShown(app.town),
    buttons = (touch ? 3 : 2) + (formation ? 1 : 0),
    // Odin's card on touch: the level over the room in small type, as wide as its widest so it never changes width.
    odinW = touch ? Math.ceil(Math.max(c.textWidth('Lv 999', 11, true), c.textWidth('160/160', 10, true))) + 4 : base.odin,
    // Every button with a mouse as wide as the widest word, so the three read as one set.
    buttonW = touch ? 0 : Math.max(base.button, ...menuWords.map((word) => Math.ceil(c.textWidth(word, base.font, true)) + 20)),
    row = (n: number, size: number) => (n ? n * size + (n - 1) * base.inner + 2 * base.pad : 0),
    width = (tile: number, kind: number) =>
      odinW + 2 * base.pad + (touch ? 4 : 0) + (kinds ? base.gap + row(kinds, kind) : 0) + base.gap + row(buttons, touch ? tile : buttonW),
    room = app.viewWidth - 16;
  // On a narrow phone the icon tiles shrink together until the row fits, never below `least`.
  let s = base;
  if (touch && width(base.tile, base.kind) > room) {
    const fixed = width(0, 0),
      count = buttons + kinds,
      size = Math.max(drawerRules.least, Math.floor((room - fixed) / Math.max(1, count)));
    s = { ...base, tile: size, kind: size };
  }
  return { s, touch, kinds, formation, buttons, odinW, buttonW, row, content: width(s.tile, s.kind) };
}
/**
 * The menu laid out at `open` (0 hidden, 1 shown): its cards in one row centred at the foot. From the left: Odin's card,
 * the kinds' card, then the buttons' card, on touch Act, Build, Inventory and Formation as icons, with a mouse Build,
 * Inventory and Formation as a glyph over a word.
 */
export function drawerLayout(app: DrawerApp, open: number): DrawerLayout {
  const m = measure(app),
    s = m.s,
    W = app.viewWidth,
    H = app.viewHeight,
    w = Math.min(W - 16, m.content),
    h = s.card,
    x = Math.round((W - w) / 2),
    y = open > 0 ? H - drawerRules.foot - h : H,
    panel = new Rect(x, y, w, h),
    tab = new Rect(x, y, w, 0),
    top = y + s.pad,
    inner = h - 2 * s.pad,
    none = new Rect(x + s.pad, top, 0, 0),
    cards: Rect[] = [];
  let at = x;
  const card = (cw: number): Rect => {
    const r = new Rect(Math.round(at), y, Math.round(cw), h);
    cards.push(r);
    at += cw + s.gap;
    return r;
  };
  // Odin's words keep a little more room from the card's edge than the tiles do.
  const odin = card(m.odinW + 2 * s.pad + (m.touch ? 4 : 0)),
    stats = new Rect(odin.x + s.pad + (m.touch ? 2 : 0), top + (m.touch ? 1 : 0), m.odinW, inner - (m.touch ? 2 : 0)),
    kindCard = m.kinds ? card(m.row(m.kinds, s.kind)) : null,
    // With a mouse a kind's count stands under its tile; on touch the tile fills the bar.
    kindTop = m.touch ? Math.round(top + (inner - s.kind) / 2) : top,
    kinds = kindCard ? Array.from({ length: m.kinds }, (_, i) => new Rect(kindCard.x + s.pad + i * (s.kind + s.inner), kindTop, s.kind, s.kind)) : [],
    tileW = m.touch ? s.tile : m.buttonW,
    tileH = m.touch ? s.tile : inner,
    buttonCard = card(m.row(m.buttons, tileW));
  let slot = 0;
  const next = (shown: boolean): Rect => {
    if (!shown) return none;
    const r = new Rect(buttonCard.x + s.pad + slot * (tileW + s.inner), Math.round(top + (inner - tileH) / 2), tileW, tileH);
    ++slot;
    return r;
  };
  const act = next(m.touch),
    build = next(true),
    inventory = next(true),
    formation = next(m.formation);
  return { panel, tab, grip: panel, cards, stats, build, inventory, act, slider: formation, track: formation, kinds, open };
}
/** Whether the menu stands this frame (1) or not (0). */
export function drawerOpen(app: DrawerApp): number {
  return menuShown(app) ? 1 : 0;
}
/** The menu's cards, each a board of the windows' blue; on the thin touch bar without the painted trim, which would
 * crowd their tiles. */
export function drawerBoard(c: Context, layout: DrawerLayout, touch = false): void {
  if (layout.open > 0) for (const card of layout.cards) board(c, card, touch ? { trim: { r: 0, g: 0, b: 0, a: 0 } } : {});
}
/** The top of what the menu covers this frame, for cards, notices and the tool's strip to keep above. */
export function drawerTop(app: DrawerApp): number {
  return drawerLayout(app, drawerOpen(app)).tab.y;
}
/** The top of the menu as it stands when shown, for a window to open above whether the menu is shown or not. */
export const menuTop = (app: DrawerApp): number => drawerLayout(app, 1).tab.y;
/**
 * How far the view's middle stands from Odin's rest: lifted just enough that the menu does not hide him, else none.
 * `lean` is the view's own lean toward the land beyond (world pixels down the screen), which moves him.
 */
export function viewShift(app: DrawerApp & Pick<GameAppState, 'touchMode' | 'camera'>, lean = 0): Point {
  if (!menuShown(app)) return point(0, 0);
  const feet = app.viewHeight / 2 + (32 - lean) * app.camera.zoom,
    top = menuTop(app) - drawerRules.clear;
  return point(0, Math.max(0, Math.round(feet - top)));
}
/** The drawer as the arc's stand-in for what points at Odin's buttons (a chosen card, the level's pop). */
export function drawerArc(layout: DrawerLayout, body: Rect): ArcLayout {
  const shut = layout.open < 0.5,
    t = layout.tab;
  return {
    side: 1,
    tiles: shut ? { build: t, inventory: t, act: t } : { build: layout.build, inventory: layout.inventory, act: layout.act },
    slider: layout.slider,
    track: layout.track,
    kinds: shut ? [] : layout.kinds,
    stats: shut ? new Rect(t.x - 40, t.y - 40, t.w + 80, 34) : layout.stats,
    box: shut ? t : new Rect(layout.panel.x, t.y, layout.panel.w, layout.panel.y + layout.panel.h - t.y),
    body,
  };
}
