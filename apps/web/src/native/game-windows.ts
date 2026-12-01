// One kind of window. The user, 2026-12-01: "I think the UI system has to be overhauled, especially the building UI
// window... Right now, if you press a tent, the building's information comes up below, but the problem is that this UI
// window comes up out of the interface at Odin's right." So the build menu, the inventory and a building's window are
// one kind of thing: a board of its own with a header and a close mark, opened and closed by its own functions, laid
// out by one rule (`windowFrame`) and drawn in one layer (`drawWindows`), never growing out of Odin's buttons and never
// reading whether his arc or his drawer is shown. One stands at a time: opening one closes the others. The strip of the
// tool in hand (`tool-strip.ts`) is laid out here too, by its own rule, since it keeps clear of the ghost.
//
// Stacking, one rule for everything else on screen: the top band (the top bar, the run's tally, the line of the rounds
// and a boss's bar under it, `topBand`) is never covered by a window; what only informs (the notices and the line of
// guidance, the guide's cards) keeps out of the windows (`footWindowTop`, `openWindows`); the level's cards and the
// modal windows stand over all of them.
import { Rect, board, type Context } from '../../../../packages/native-ui/src';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { experiment } from '../../../../packages/engine/src/experiments';
import { bossAfield } from '../../../../packages/engine/src/boss-raids';
import type { GameAppState } from './game-app-state';
import type { GameHudApp } from './game-hud-contract';
import { actionButton } from './hud-actions';
import { odinBody, restFeet, type ArcApp } from './odin-arc';
import { bottomSheet, letGoPanel, noteSheet, noteWindow, panelHeader, placedPanel } from './panel-places';
import { topBarInset, topBarSize } from './mobile-layout';
import { menuTop } from './odin-drawer';
import { roundsRoom, tallyRoom, tallyShown } from './run-tally';
import { buildMenuSize, drawBuildMenu } from './build-window';
import { drawInventory, inventorySize } from './inventory-window';
import { buildingWindowSize, drawBuildingWindow, keepBuildingWindow } from './building-window';
import { drawToolStrip, toolStripRect } from './tool-strip';

export type WindowKey = 'build' | 'inventory' | 'building';
/** Sizes on screen: the header the window is moved by and its close mark, a finger's size on touch. */
export const windowRules = {
  header: { desk: 36, touch: 52 },
  mark: { desk: 28, touch: 44 },
  /** Between a window and the edge of the screen. */
  edge: 12,
};
export const windowHeader = (touch: boolean): number => (touch ? windowRules.header.touch : windowRules.header.desk);
/** Room a boss's name and bar take under the tally (`bossBar` in `run-tally.ts`). */
const bossRoom = 24;
/**
 * The foot of the top band: the top bar, and in a game being played the run's tally under the clock with the rounds'
 * line and a boss's bar. No window covers it, and a guide card stands under it.
 */
export function topBand(app: Pick<GameAppState, 'town' | 'touchMode'>): number {
  const tally = tallyShown(app.town)
    ? tallyRoom + roundsRoom(app.touchMode, app.town) + (experiment('bosses') && bossAfield(app.town) ? bossRoom : 0)
    : 0;
  return topBarInset + topBarSize(app.touchMode) + 8 + tally;
}
/** The window that is open, if any: one at a time. */
export function openWindow(app: Pick<GameAppState, 'globalCard' | 'inventoryOpen' | 'selected'>): WindowKey | null {
  if (app.selected >= 0) return 'building';
  if (app.inventoryOpen) return 'inventory';
  if (app.globalCard >= 0) return 'build';
  return null;
}
/** Closes every window but `keep`; each window's own open function calls this, so one stands at a time. */
export function closeOtherWindows(app: Pick<GameAppState, 'globalCard' | 'inventoryOpen' | 'selected'>, keep: WindowKey): void {
  if (keep !== 'building') app.selected = -1;
  if (keep !== 'inventory') app.inventoryOpen = false;
  if (keep !== 'build') app.globalCard = -1;
}
/**
 * Where a window the player has never moved first opens with a mouse: at the foot of the screen in the middle (the
 * user, 2026-11-30: "Make the build and inventory interface come up at the bottom centre... that is, the place of the
 * first opening."), standing on the top of Odin's menu there, where the menu stands when shown, so the window does not
 * move as the menu is shown or hidden; where that would cover Odin, under the top band instead.
 */
export function panelAtFoot(app: ArcApp & Pick<GameAppState, 'town'>, w: number, h: number): Rect {
  const W = app.viewWidth,
    H = app.viewHeight,
    x = Math.round((W - w) / 2),
    floor = odinOf(app.town) ? menuTop(app) : H,
    foot = new Rect(x, Math.round(Math.max(8, floor - windowRules.edge - h)), w, h);
  if (!odinOf(app.town)) return foot;
  const body = odinBody(app, restFeet(app)),
    meet = foot.intersect(body);
  return meet.w > 0 && meet.h > 0 ? new Rect(x, Math.round(Math.min(topBand(app), Math.max(0, H - h))), w, h) : foot;
}
/**
 * The one rule a window is laid out by: on touch a sheet at the foot of the screen in the middle (`bottomSheet`); with
 * a mouse first at the foot (`panelAtFoot`), then where the player last left it, never over the top band.
 */
export function windowFrame(app: ArcApp & Pick<GameAppState, 'town'>, key: WindowKey, w: number, h: number): Rect {
  const W = app.viewWidth,
    H = app.viewHeight,
    top = topBand(app);
  // On touch a sheet standing on the thin bar at the foot.
  if (app.touchMode) return bottomSheet(W, menuTop(app) + 4, w, h, top);
  const at = placedPanel(app, key, panelAtFoot(app, w, h), W, H);
  return new Rect(at.x, Math.max(Math.min(top, Math.max(0, H - h)), at.y), at.w, at.h);
}
/** A window's board, the header it is moved by (with a mouse) and its close mark; its content is drawn after. */
export function windowShell(c: Context, app: Pick<GameAppState, 'touchMode'>, key: WindowKey, r: Rect, close: () => void): void {
  const touch = app.touchMode,
    header = windowHeader(touch),
    mark = touch ? windowRules.mark.touch : windowRules.mark.desk;
  board(c, r, { header });
  // Its board is the interface: a press on it never reaches the world beneath.
  c.control(`window/${key}`, r, () => {}, true, false);
  if (!touch) panelHeader(c, app, key, r, header);
  actionButton(c, 'panel-close', new Rect(r.x + r.w - mark - 6, r.y + Math.round((header - mark) / 2), mark, mark), 'close', 'Close', close, false, true, false);
}
interface Laid {
  key: WindowKey | null;
  window: Rect | null;
  strip: Rect | null;
}
const laidOut = new WeakMap<object, Laid>();
/** Every window on screen this frame, for what only informs to keep out of. */
export function openWindows(app: object): Rect[] {
  const laid = laidOut.get(app);
  return [laid?.window, laid?.strip].filter((r): r is Rect => !!r);
}
type WindowsApp = GameHudApp;
/**
 * Lays the windows out for this frame, before anything that keeps clear of them is drawn: the open window, the tool's
 * strip, the sheet on touch (which Odin's drawer gives way to) and the rects the notices stack above.
 */
export function layoutWindows(app: WindowsApp, width: number, height: number): void {
  keepBuildingWindow(app);
  const key = openWindow(app);
  let window: Rect | null = null;
  if (key) {
    const size = key === 'build' ? buildMenuSize(app, width, height) : key === 'inventory' ? inventorySize(app, width)
      : buildingWindowSize(app, width, height - topBand(app) - windowRules.edge);
    window = windowFrame(app, key, size.w, size.h);
  }
  for (const other of ['build', 'inventory', 'building'] as const) if (other !== key) letGoPanel(app, other);
  const strip = toolStripRect(app, width, height);
  laidOut.set(app, { key, window, strip });
  noteSheet(app, app.touchMode ? window : null);
  noteWindow(app, 'window', window);
  noteWindow(app, 'tool', strip);
}
/** Draws the windows laid out this frame, in one layer: the open window, then the tool's strip. */
export function drawWindows(app: WindowsApp): void {
  const laid = laidOut.get(app);
  if (!laid) return;
  if (laid.window && laid.key === openWindow(app)) {
    if (laid.key === 'build') drawBuildMenu(app, laid.window);
    else if (laid.key === 'inventory') drawInventory(app, laid.window);
    else if (laid.key === 'building') drawBuildingWindow(app, laid.window);
  }
  if (laid.strip) drawToolStrip(app, laid.strip);
}
