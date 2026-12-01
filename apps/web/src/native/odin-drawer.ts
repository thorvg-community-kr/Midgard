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
 * Sizes on screen. One row: `pad` inside the board's trim, one `gap` between items and two between the groups (the
 * stats, the kinds, the buttons). `desk` a mouse: compact buttons with their words and keys' chips. `touch` a phone: a
 * bar 44 pixels tall, square icon tiles, no words.
 */
export const drawerRules = {
  desk: { tile: 30, kind: 36, gap: 6, pad: 9, font: 13, statsFont: 13, line: 18, key: 18, text: 10 },
  touch: { tile: 36, kind: 36, gap: 4, pad: 4, font: 11, statsFont: 11, line: 14, key: 0, text: 0 },
  /** The least an icon tile shrinks to where a phone is too narrow for every kind. */
  least: 28,
  /** Room kept between Odin's feet and the menu when the view lifts him over it. */
  clear: 12,
  /** Room kept between the board's top and the notices or a window standing over it. */
  above: 10,
  /** Between the screen's foot and the board. */
  foot: 8,
};
export const drawerSize = (app: Pick<GameAppState, 'touchMode'>) => (app.touchMode ? drawerRules.touch : drawerRules.desk);

export interface DrawerLayout {
  /** The board; `tab` is its top edge, for what stacks above it. */
  panel: Rect;
  tab: Rect;
  /** The board's rect where a press is the menu's, not the world's. */
  grip: Rect;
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

/** Every size the menu is laid out from this frame, measured once. */
function measure(app: DrawerApp) {
  const base = drawerSize(app),
    c = app.context,
    touch = app.touchMode,
    types = choosableTypes(app.town).length,
    kinds = types > 1 ? types : 0,
    formation = formationShown(app.town),
    // The stats as one short line, measured at their widest so the board does not change width as the numbers climb.
    statsW = Math.ceil(c.textWidth(touch ? '999 · 160 / 160' : 'Lv 999 · 160 / 160', base.statsFont, true)) + 4,
    words = (word: string) => Math.ceil(c.textWidth(word, base.font, true)) + 2 * base.text + base.key,
    icons = 3 + (formation ? 1 : 0),
    width = (tile: number, kind: number) =>
      statsW +
      (kinds ? 2 * base.gap + kinds * kind + (kinds - 1) * base.gap : 0) +
      2 * base.gap +
      (touch ? icons * tile + (icons - 1) * base.gap : words('Build') + base.gap + words('Inventory') + (formation ? base.gap + words('Formation') : 0)),
    room = app.viewWidth - 16 - 2 * base.pad;
  // On a narrow phone the icon tiles shrink together until the row fits, never below `least`.
  let s = base;
  if (touch && width(base.tile, base.kind) > room) {
    const fixed = width(0, 0),
      count = icons + kinds,
      size = Math.max(drawerRules.least, Math.floor((room - fixed) / Math.max(1, count)));
    s = { ...base, tile: size, kind: size };
  }
  return {
    s,
    touch,
    kinds,
    statsW,
    formation,
    build: touch ? s.tile : words('Build'),
    inventory: touch ? s.tile : words('Inventory'),
    act: touch ? s.tile : 0,
    form: formation ? (touch ? s.tile : words('Formation')) : 0,
    content: width(s.tile, s.kind),
  };
}
/** The board's height: one row. */
function panelHeight(app: DrawerApp): number {
  const m = measure(app);
  return 2 * m.s.pad + Math.max(m.s.line, m.s.kind, m.s.tile);
}
/**
 * The menu laid out at `open` (0 hidden, 1 shown): one row on a board as wide as it, centred at the foot. From the
 * left: the stats as one short line, the kinds, then (touch) Act, Build, Inventory and Formation as icons, or (mouse)
 * Build, Inventory and Formation with their words.
 */
export function drawerLayout(app: DrawerApp, open: number): DrawerLayout {
  const m = measure(app),
    s = m.s,
    W = app.viewWidth,
    H = app.viewHeight,
    w = Math.min(W - 16, m.content + 2 * s.pad),
    h = panelHeight(app),
    x = Math.round((W - w) / 2),
    y = open > 0 ? H - drawerRules.foot - h : H,
    panel = new Rect(x, y, w, h),
    tab = new Rect(x, y, w, 0),
    rowH = h - 2 * s.pad,
    top = y + s.pad,
    none = new Rect(x + s.pad, top, 0, 0),
    stats = new Rect(x + s.pad, Math.round(top + (rowH - s.line) / 2), m.statsW, s.line),
    kinds = Array.from({ length: m.kinds }, (_, i) => new Rect(Math.round(stats.x + stats.w + 2 * s.gap + i * (s.kind + s.gap)), Math.round(top + (rowH - s.kind) / 2), s.kind, s.kind));
  let at = m.kinds ? kinds[kinds.length - 1].x + s.kind + 2 * s.gap : stats.x + stats.w + 2 * s.gap;
  const next = (bw: number): Rect => {
    if (bw <= 0) return none;
    const r = new Rect(Math.round(at), Math.round(top + (rowH - s.tile) / 2), bw, s.tile);
    at += bw + s.gap;
    return r;
  };
  const act = next(m.act),
    build = next(m.build),
    inventory = next(m.inventory),
    formation = next(m.form);
  return { panel, tab, grip: panel, stats, build, inventory, act, slider: formation, track: formation, kinds, open };
}
/** Whether the menu stands this frame (1) or not (0). */
export function drawerOpen(app: DrawerApp): number {
  return menuShown(app) ? 1 : 0;
}
/** The menu's board, the windows' blue. */
export function drawerBoard(c: Context, layout: DrawerLayout): void {
  if (layout.open > 0) board(c, layout.panel);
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
