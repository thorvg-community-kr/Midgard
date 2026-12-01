// Odin's controls live in a menu at the foot of the screen, not round him. On touch it is a drawer (the user,
// 2026-12-01: "on mobile a long press on the screen should not be the interface; just like before (very long ago...)
// make the UI show at the bottom when you slide. A completely different way."): closed, only a small handle shows at the
// bottom middle; a slide up on it, or a tap, opens the drawer, and a slide down, a tap or Esc closes it. A sheet at the
// foot of the screen (the build menu, the inventory, a building's panel) stands in its place while open, and closing the
// sheet brings the drawer back as it was. With a mouse it is the same board, always open while shown, with no handle
// and no slide (the user, 2026-12-02: "just put Odin's menu at the bottom. Pull it out into a bottom menu. Just like
// mobile, just at the bottom."); Q and a right click show and hide it. Its openness is `arcOpen` either way.
import { Tool } from '../../../../packages/engine/src/game-tools';
import { EventType, Rect, board, tone, type Context } from '../../../../packages/native-ui/src';
import { point, type Point } from '../../../../packages/engine/src/geometry';
import { clamp } from '../../../../packages/engine/src/numeric';
import { choosableTypes } from './odin-perk-hud';
import { preparing, roundsOn } from '../../../../packages/engine/src/battle-state';
import type { GameAppState } from './game-app-state';
import type { ArcLayout } from './odin-arc';

/**
 * Sizes on screen. The menu is a grid: `pad` inside the board's trim, one `gap` between items, every row's items
 * centred in its height. `tall` is a phone held upright, `short` a touch screen held sideways, `desk` a mouse.
 */
export const drawerRules = {
  tall: { tile: 44, act: 56, kind: 52, gap: 8, pad: 16, font: 14, actFont: 15, line: 17, key: 0, text: 16, count: 16 },
  short: { tile: 44, act: 48, kind: 44, gap: 8, pad: 12, font: 14, actFont: 15, line: 16, key: 0, text: 16, count: 14 },
  /** With a mouse: one slim row (the user, 2026-12-02: "just show it as one single line"), compact buttons with room for
   * their keys' chips, the kinds' counts on their tiles. */
  desk: { tile: 30, act: 44, kind: 36, gap: 6, pad: 9, font: 13, actFont: 15, line: 18, key: 18, text: 10, count: 0 },
  /** The handle: the grip tab drawn, and the strip at the very foot that belongs to it (a finger's height). */
  tab: { w: 72, h: 18, grip: 28 },
  target: { w: 168, h: 44 },
  /** The touch drawer's widest. */
  widest: 420,
  /** The drawer settles this share of the way each sixtieth of a second; a slide this far is no tap. */
  settle: 0.25,
  tapSlop: 8,
  /** A fling this fast (pixels a second) decides open or closed whatever the drawer's share. */
  fling: 500,
  /** A finger still this long before it lifts flings nothing. */
  rest: 0.1,
  /** Room kept between Odin's feet and the drawer's grip when the view lifts him over it. */
  clear: 12,
  /** Between a kind's tile and the line under it that counts its living tree children. */
  countGap: 4,
  /** Room kept between the board's top and the notices or a window standing over it. */
  above: 10,
};
export const drawerSize = (app: Pick<GameAppState, 'viewHeight' | 'touchMode'>) =>
  !app.touchMode ? drawerRules.desk : app.viewHeight < 500 ? drawerRules.short : drawerRules.tall;

export interface DrawerLayout {
  /** The panel and the tab on its top edge; with the drawer closed the panel lies below the screen and the tab peeks. */
  panel: Rect;
  tab: Rect;
  /** What a finger takes hold of: the tab's strip and the panel's top. */
  grip: Rect;
  stats: Rect;
  build: Rect;
  inventory: Rect;
  act: Rect;
  /** Formation's button (empty while it is not shown); `track` is the same rect. */
  slider: Rect;
  track: Rect;
  kinds: Rect[];
  /** 0 closed, 1 open. */
  open: number;
}
interface DrawerState {
  open: number;
  at: number;
  drag: { y: number; open: number; last: number; lastAt: number; speed: number; moved: boolean } | null;
}
const states = new WeakMap<object, DrawerState>();
const stateOf = (owner: object): DrawerState => {
  let s = states.get(owner);
  if (!s) states.set(owner, (s = { open: 0, at: -1, drag: null }));
  return s;
};
const actWords = ['Act', 'Attack', 'Build', 'Repair', 'Dig', 'Open', 'Give life', 'Fell', 'Mine', 'Gather', 'Hunt'];

type DrawerApp = Pick<GameAppState, 'town' | 'context' | 'viewWidth' | 'viewHeight' | 'arcOpen' | 'touchMode'> & Partial<Pick<GameAppState, 'tool'>>;
/** With a mouse the menu stands aside while a tool is in hand, so a stroke or a ghost can start on the ground under it. */
export const toolInHand = (app: DrawerApp): boolean => !app.touchMode && app.tool !== undefined && app.tool !== Tool.Select;
/** The room the handle takes over the board: none; its grip reaches over the board's padding and the stats, which take no press. */
const gripRoom = (_app: DrawerApp) => 0;
/** Formation stands in the menu in the player's time (`formation-tool.ts`). */
export const formationShown = (town: DrawerApp['town']): boolean => roundsOn(town) && preparing(town);

/** Every size the menu is laid out from this frame, measured once. */
function measure(app: DrawerApp) {
  const s = drawerSize(app),
    c = app.context,
    desk = !app.touchMode,
    button = (word: string, size = s.font) => Math.ceil(c.textWidth(word, size, true)) + 2 * s.text + s.key,
    types = choosableTypes(app.town).length,
    kinds = types > 1 ? types : 0,
    // The stats' widest lines, so the board does not change width as the numbers climb: with a mouse one short line.
    statsW = desk
      ? Math.ceil(c.textWidth('Lv 999 · 160 / 160', 13, true)) + 4
      : Math.ceil(Math.max(c.textWidth('Odin · Level 999', 13, true), c.textWidth('Tree children 160 / 160', 13, true))) + 4,
    statsH = desk ? s.line : 2 * s.line + 2,
    kindsW = kinds ? kinds * s.kind + (kinds - 1) * s.gap : 0,
    formation = formationShown(app.town),
    build = button('Build'),
    inventory = button('Inventory'),
    // With a mouse there is no Act: E, a click and a held press act (the user, 2026-12-02).
    act = desk ? 0 : Math.max(96, ...actWords.map((word) => button(word, s.actFont))),
    form = formation ? button('Formation') : 0,
    buttonsW = build + s.gap + inventory + (act ? s.gap + act : 0) + (desk && form ? s.gap + form : 0);
  return { s, desk, kinds, statsW, statsH, kindsW, formation, build, inventory, act, form, buttonsW };
}
/** The panel's height: the handle's room on touch, then the rows with one gap between them. */
function panelHeight(app: DrawerApp): number {
  const m = measure(app),
    s = m.s,
    // A kind's row holds its tile and the count under it; with a mouse that row's height never changes.
    kindRow = s.kind + drawerRules.countGap + s.count,
    rows = m.desk
      ? [Math.max(m.statsH, s.kind, s.tile)]
      : [m.statsH, ...(m.kinds ? [kindRow] : []), s.act, ...(m.formation ? [s.tile] : [])];
  return gripRoom(app) + 2 * s.pad + rows.reduce((sum, h) => sum + h, 0) + (rows.length - 1) * s.gap;
}
/**
 * The drawer laid out at `open` (0 closed, 1 open). With a mouse one row on a slim board as wide as it: the stats as
 * one short line, the kinds, then Build, Inventory and Formation, each as wide as its word. On touch, rows: the stats, the kinds centred, Build, Inventory and Act centred,
 * Formation centred.
 */
export function drawerLayout(app: DrawerApp, open: number): DrawerLayout {
  const m = measure(app),
    s = m.s,
    desk = m.desk,
    W = app.viewWidth,
    H = app.viewHeight,
    // With a mouse one row: the stats, the kinds, the buttons, a wider gutter between the three groups.
    content = desk ? m.statsW + (m.kinds ? 2 * s.gap + m.kindsW : 0) + 2 * s.gap + m.buttonsW : 0,
    w = Math.min(W - 24, desk ? content + 2 * s.pad : drawerRules.widest),
    h = panelHeight(app),
    x = Math.round((W - w) / 2),
    shut = H,
    up = H - 8 - h,
    y = Math.round(shut + (up - shut) * open),
    panel = new Rect(x, y, w, h),
    // With a mouse there is no handle: the tab is the board's top edge.
    tab = desk ? new Rect(x, y, w, 0) : new Rect(Math.round(W / 2 - drawerRules.tab.w / 2), y - drawerRules.tab.h, drawerRules.tab.w, drawerRules.tab.h),
    target = desk ? tab : new Rect(Math.round(W / 2 - drawerRules.target.w / 2), tab.y + tab.h - drawerRules.target.h + 6, drawerRules.target.w, drawerRules.target.h),
    grip = open > 0 && !desk ? new Rect(x, target.y, w, y + drawerRules.tab.grip - target.y) : target,
    inner = new Rect(x + s.pad, y + gripRoom(app) + s.pad, w - 2 * s.pad, h - gripRoom(app) - 2 * s.pad),
    none = new Rect(inner.x, inner.y, 0, 0),
    kindRow = (top: number, left: number): Rect[] =>
      Array.from({ length: m.kinds }, (_, i) => new Rect(Math.round(left + i * (s.kind + s.gap)), Math.round(top), s.kind, s.kind)),
    // A row of buttons from `left`, each its own width, centred in a row `rowH` tall from `top`.
    row = (top: number, rowH: number, left: number, items: [number, number][]): Rect[] => {
      let at = left;
      return items.map(([bw, bh]) => {
        const r = bw > 0 ? new Rect(Math.round(at), Math.round(top + (rowH - bh) / 2), bw, bh) : none;
        if (bw > 0) at += bw + s.gap;
        return r;
      });
    };
  let top = inner.y,
    stats: Rect,
    kinds: Rect[],
    build: Rect,
    inventory: Rect,
    act: Rect,
    formation: Rect;
  const kindH = s.kind + drawerRules.countGap + s.count;
  if (desk) {
    const rowH = Math.max(m.statsH, s.kind, s.tile);
    stats = new Rect(inner.x, Math.round(top + (rowH - m.statsH) / 2), m.statsW, m.statsH);
    // The kinds after the stats, their counts on their tiles; then the buttons.
    kinds = kindRow(top + (rowH - s.kind) / 2, stats.x + stats.w + 2 * s.gap);
    const from = m.kinds ? kinds[kinds.length - 1].x + s.kind + 2 * s.gap : stats.x + stats.w + 2 * s.gap;
    [build, inventory, formation] = row(top, rowH, from, [
      [m.build, s.tile],
      [m.inventory, s.tile],
      [m.form, s.tile],
    ]);
    act = none;
  } else {
    stats = new Rect(inner.x, top, Math.min(inner.w, m.statsW), m.statsH);
    top += m.statsH + s.gap;
    kinds = kindRow(top, inner.x + (inner.w - m.kindsW) / 2);
    if (m.kinds) top += kindH + s.gap;
    const three = m.build + m.inventory + m.act + 2 * s.gap;
    [build, inventory, act] = row(top, s.act, inner.x + Math.max(0, (inner.w - three) / 2), [
      [m.build, s.tile],
      [m.inventory, s.tile],
      [m.act, s.act],
    ]);
    top += s.act + s.gap;
    formation = m.form ? new Rect(Math.round(inner.x + (inner.w - m.form) / 2), top, m.form, s.tile) : none;
  }
  return { panel, tab, grip, stats, build, inventory, act, slider: formation, track: formation, kinds, open };
}
/** The drawer's share open this frame: following the finger while it slides, else settling by the frame's own time. */
export function drawerOpen(app: DrawerApp & { theme: { reducedMotion: boolean } }): number {
  const state = stateOf(app.town),
    now = app.context.time(),
    target = app.arcOpen ? 1 : 0,
    dt = state.at < 0 ? 1 : Math.max(0, now - state.at);
  state.at = now;
  if (state.drag) return state.open;
  // With a mouse the menu has no slide: it stands or it does not.
  if (app.theme.reducedMotion || !app.touchMode) state.open = target;
  else {
    state.open += (target - state.open) * (1 - Math.pow(1 - drawerRules.settle, dt * 60));
    if (Math.abs(target - state.open) < 0.004) state.open = target;
  }
  return state.open;
}
/** The grip: a slide moves the drawer with the finger and it settles open or closed; a tap opens or shuts it. */
export function drawerGrip(app: DrawerApp & { theme: { reducedMotion: boolean } }, layout: DrawerLayout): void {
  const c = app.context,
    state = stateOf(app.town),
    run = panelHeight(app) + 8;
  c.control(
    'odin/drawer-grip',
    layout.grip,
    (event) => {
      const now = c.time();
      if (event.type === EventType.Press) state.drag = { y: event.y, open: state.open, last: event.y, lastAt: now, speed: 0, moved: false };
      else if (event.type === EventType.Drag && state.drag) {
        const d = state.drag;
        if (Math.abs(event.y - d.y) > drawerRules.tapSlop) d.moved = true;
        // Only a move tells the speed: a finger that rests keeps none (see the release).
        if (event.y !== d.last && now > d.lastAt) {
          d.speed = (event.y - d.last) / (now - d.lastAt);
          d.last = event.y;
          d.lastAt = now;
        }
        state.open = clamp(d.open + (d.y - event.y) / run, 0, 1);
      } else if ((event.type === EventType.Release || event.type === EventType.Cancel) && state.drag) {
        const d = state.drag;
        state.drag = null;
        if (now - d.lastAt > drawerRules.rest) d.speed = 0;
        if (!d.moved) app.arcOpen = !app.arcOpen;
        else if (Math.abs(d.speed) > drawerRules.fling) app.arcOpen = d.speed < 0;
        else app.arcOpen = state.open > 0.5;
        if (app.theme.reducedMotion) state.open = app.arcOpen ? 1 : 0;
      }
    },
    true,
    false,
    false,
    true,
  );
}
/** The panel's board, the windows' blue, and the tab with its grip. */
export function drawerBoard(c: Context, layout: DrawerLayout): void {
  const t = c.theme(),
    tab = layout.tab;
  if (layout.open > 0) board(c, layout.panel);
  if (tab.h <= 0) return;
  c.rect(tab, tone(t.surface, t.light, 0.06), 6);
  c.rect(new Rect(tab.x + tab.w / 2 - 16, tab.y + tab.h / 2 - 2, 32, 4), tone(t.surface, t.light, 0.45), 2);
}
/** The top of what the drawer covers this frame (its tab), for cards and notices to keep above. */
export function drawerTop(app: DrawerApp): number {
  const state = states.get(app.town);
  return drawerLayout(app, app.touchMode ? (state?.open ?? (app.arcOpen ? 1 : 0)) : app.arcOpen && !toolInHand(app) ? 1 : 0).tab.y;
}
/** The top of the menu as it stands when shown, for a window to open above whether the menu is shown or not. */
export const menuTop = (app: DrawerApp): number => drawerLayout(app, 1).tab.y;
/**
 * How far the view's middle stands from Odin's rest: lifted just enough that the open menu does not hide him, else
 * none. `lean` is the view's own lean toward the land beyond (world pixels down the screen), which moves him.
 */
export function viewShift(app: DrawerApp & Pick<GameAppState, 'touchMode' | 'camera'>, lean = 0): Point {
  if (!app.arcOpen) return point(0, 0);
  const feet = app.viewHeight / 2 + (32 - lean) * app.camera.zoom,
    top = drawerLayout(app, 1).grip.y - drawerRules.clear;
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
