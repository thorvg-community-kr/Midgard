// On touch Odin's controls live in a drawer at the foot of the screen, not round him (the user, 2026-12-01: "on mobile
// a long press on the screen should not be the interface; just like before (very long ago...) make the UI show at the
// bottom when you slide. A completely different way."). Closed, only a small handle shows at the bottom middle; a slide
// up on it, or a tap, opens the drawer, and a slide down, a tap or Esc closes it. Its openness is `arcOpen`, the same
// flag Q sets for the arc on a desktop. A sheet at the foot of the screen (the build menu, the inventory, a building's
// panel) stands in its place while open, and closing the sheet brings the drawer back as it was.
import { EventType, Rect, board, tag, tone, type Context } from '../../../../packages/native-ui/src';
import { point, type Point } from '../../../../packages/engine/src/geometry';
import { clamp } from '../../../../packages/engine/src/numeric';
import { openTypes } from '../../../../packages/engine/src/odin-perks';
import type { GameAppState } from './game-app-state';
import type { ArcLayout } from './odin-arc';

/** Sizes on screen: pills a finger's height, Act taller; the short rules for a phone held sideways. */
export const drawerRules = {
  tall: { tile: 44, act: 56, kind: 52, gap: 8, pad: 12, font: 14, actFont: 15, line: 17, track: 44, widest: 420 },
  short: { tile: 44, act: 48, kind: 44, gap: 8, pad: 10, font: 14, actFont: 15, line: 16, track: 44, widest: 640 },
  /** The handle: the grip tab drawn, and the strip at the very foot that belongs to it (a finger's height). */
  tab: { w: 72, h: 18, grip: 28 },
  target: { w: 168, h: 44 },
  /** The drawer settles this share of the way each sixtieth of a second; a slide this far is no tap. */
  settle: 0.25,
  tapSlop: 8,
  /** A fling this fast (pixels a second) decides open or closed whatever the drawer's share. */
  fling: 500,
  /** A finger still this long before it lifts flings nothing. */
  rest: 0.1,
  /** Room kept between Odin's feet and the drawer's grip when the view lifts him over it. */
  clear: 12,
};
export const drawerSize = (app: Pick<GameAppState, 'viewHeight'>) => (app.viewHeight < 500 ? drawerRules.short : drawerRules.tall);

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
const pill = (c: Context, word: string, size: number, pad: number) => Math.ceil(c.textWidth(word, size, true)) + 2 * pad;
const actWords = ['Act', 'Attack', 'Build', 'Repair', 'Dig', 'Open', 'Give life', 'Fell', 'Mine', 'Gather', 'Hunt'];

type DrawerApp = Pick<GameAppState, 'town' | 'context' | 'viewWidth' | 'viewHeight' | 'arcOpen'>;
/** The panel's height for this screen: the stats, the kinds when shown, the buttons and the share's slider. */
function panelHeight(app: DrawerApp): number {
  const s = drawerSize(app),
    wide = app.viewHeight < 500,
    kinds = openTypes(app.town).length > 1;
  // Portrait: stats; kinds; Build, Inventory, Act; the slider. Sideways: stats and kinds side by side; the buttons and the slider.
  const rows = wide
    ? [Math.max(2 * s.line + 8, kinds ? s.kind : 0), Math.max(s.act, s.line + s.track)]
    : [2 * s.line + 8, ...(kinds ? [s.kind] : []), s.act, s.line + s.track];
  return drawerRules.tab.grip + rows.reduce((sum, h) => sum + h, 0) + (rows.length - 1) * s.gap + s.pad;
}
/** The drawer laid out at `open` (0 closed, 1 open). */
export function drawerLayout(app: DrawerApp, open: number): DrawerLayout {
  const s = drawerSize(app),
    c = app.context,
    W = app.viewWidth,
    H = app.viewHeight,
    wide = H < 500,
    w = Math.min(W - 24, s.widest),
    h = panelHeight(app),
    x = Math.round((W - w) / 2),
    shut = H,
    up = H - 8 - h,
    y = Math.round(shut + (up - shut) * open),
    panel = new Rect(x, y, w, h),
    tab = new Rect(Math.round(W / 2 - drawerRules.tab.w / 2), y - drawerRules.tab.h, drawerRules.tab.w, drawerRules.tab.h),
    target = new Rect(Math.round(W / 2 - drawerRules.target.w / 2), tab.y + tab.h - drawerRules.target.h + 6, drawerRules.target.w, drawerRules.target.h),
    grip = open > 0 ? new Rect(x, target.y, w, y + drawerRules.tab.grip - target.y) : target,
    inner = new Rect(x + s.pad, y + drawerRules.tab.grip, w - 2 * s.pad, h - drawerRules.tab.grip - s.pad),
    types = openTypes(app.town).length,
    kindRow = (top: number, from: number, to: number): Rect[] => {
      if (types < 2) return [];
      const size = s.kind,
        all = types * size + (types - 1) * s.gap,
        left = Math.round(from + Math.max(0, (to - from - all) / 2));
      return Array.from({ length: types }, (_, i) => new Rect(left + i * (size + s.gap), top, size, size));
    },
    statsW = Math.min(inner.w, 220),
    buildW = pill(c, 'Build', s.font, s.pad + 4),
    invW = pill(c, 'Inventory', s.font, s.pad + 4),
    actW = Math.max(96, ...actWords.map((word) => pill(c, word, s.actFont, s.pad + 4)));
  let top = inner.y,
    stats: Rect,
    kinds: Rect[],
    build: Rect,
    inventory: Rect,
    act: Rect,
    slider: Rect;
  if (wide) {
    const rowA = Math.max(2 * s.line + 8, types > 1 ? s.kind : 0);
    stats = new Rect(inner.x, top + (rowA - 2 * s.line - 8) / 2, statsW, 2 * s.line + 8);
    kinds = kindRow(top + (rowA - s.kind) / 2, inner.x + statsW + s.gap, inner.x + inner.w);
    top += rowA + s.gap;
    const rowB = Math.max(s.act, s.line + s.track);
    build = new Rect(inner.x, top + (rowB - s.tile) / 2, buildW, s.tile);
    inventory = new Rect(build.x + build.w + s.gap, build.y, invW, s.tile);
    act = new Rect(inventory.x + inventory.w + s.gap, top + (rowB - s.act) / 2, actW, s.act);
    const sx = act.x + act.w + 2 * s.gap;
    slider = new Rect(sx, top + (rowB - s.line - s.track) / 2, Math.max(120, inner.x + inner.w - sx), s.line + s.track);
  } else {
    stats = new Rect(inner.x, top, statsW, 2 * s.line + 8);
    top += stats.h + s.gap;
    kinds = kindRow(top, inner.x, inner.x + inner.w);
    if (kinds.length) top += s.kind + s.gap;
    build = new Rect(inner.x, top + (s.act - s.tile) / 2, buildW, s.tile);
    inventory = new Rect(build.x + build.w + s.gap, build.y, invW, s.tile);
    act = new Rect(inventory.x + inventory.w + s.gap, top, Math.max(actW, inner.x + inner.w - inventory.x - inventory.w - s.gap), s.act);
    top += s.act + s.gap;
    slider = new Rect(inner.x, top, inner.w, s.line + s.track);
  }
  const track = new Rect(slider.x, slider.y + s.line, slider.w, s.track);
  return { panel, tab, grip, stats, build, inventory, act, slider, track, kinds, open };
}
/** The drawer's share open this frame: following the finger while it slides, else settling by the frame's own time. */
export function drawerOpen(app: DrawerApp & { theme: { reducedMotion: boolean } }): number {
  const state = stateOf(app.town),
    now = app.context.time(),
    target = app.arcOpen ? 1 : 0,
    dt = state.at < 0 ? 1 : Math.max(0, now - state.at);
  state.at = now;
  if (state.drag) return state.open;
  if (app.theme.reducedMotion) state.open = target;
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
/** The panel's board, its stats on a strip of paper, and the tab with its grip. */
export function drawerBoard(c: Context, layout: DrawerLayout): void {
  const t = c.theme(),
    tab = layout.tab;
  if (layout.open > 0) {
    board(c, layout.panel);
    tag(c, layout.stats);
  }
  c.rect(tab, tone(t.surface, t.light, 0.06), 6);
  c.rect(new Rect(tab.x + tab.w / 2 - 16, tab.y + tab.h / 2 - 2, 32, 4), tone(t.surface, t.light, 0.45), 2);
}
/** The top of what the drawer covers this frame (its tab), for cards and notices to keep above. */
export function drawerTop(app: DrawerApp): number {
  const state = states.get(app.town);
  return drawerLayout(app, state?.open ?? (app.arcOpen ? 1 : 0)).tab.y;
}
/**
 * How far the view's middle stands from Odin's rest: on touch, lifted just enough that the open drawer does not hide
 * him, else none. `lean` is the view's own lean toward the land beyond (world pixels down the screen), which moves him.
 */
export function viewShift(app: DrawerApp & Pick<GameAppState, 'touchMode' | 'camera'>, lean = 0): Point {
  if (!app.touchMode || !app.arcOpen) return point(0, 0);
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
    stats: shut ? new Rect(t.x - 40, t.y - 40, t.w + 80, 34) : new Rect(layout.stats.x + 8, layout.stats.y + 4, layout.stats.w - 16, layout.stats.h - 8),
    box: shut ? t : new Rect(layout.panel.x, t.y, layout.panel.w, layout.panel.y + layout.panel.h - t.y),
    body,
  };
}
