// The build menu is a window of its own, the same kind as the inventory (the user, 2026-11-30: "Change the build
// interface → make it the same form as the inventory. The interface itself stays as it is, of course, only the
// frame..."): a board over the world first at the foot of the screen in the middle, dragged by its header with a mouse
// and reopened where it was left, at the foot on touch, closed by its mark. Its page is `globalCard` (-1 while it is
// closed), the one source of whether it is open; everything opens and closes it through these three functions.
import { Rect, board } from '../../../../packages/native-ui/src';
import { Tool } from '../../../../packages/engine/src/game-tools';
import type { GameAppState } from './game-app-state';
import type { GameHudApp } from './game-hud-contract';
import { actionButton } from './hud-actions';
import { closeInventory } from './inventory-window';
import { panelAtFoot } from './odin-arc';
import { bottomSheet, letGoPanel, noteSheet, noteWindow, panelHeader, placedPanel } from './panel-places';

type BuildApp = Pick<GameAppState, 'globalCard' | 'selected' | 'inventoryOpen'> & { selectTool(tool: Tool): void };
/** The page each app's menu was on when it closed, so it reopens there. */
const pages = new WeakMap<object, number>();
/** Opens the build menu on `page` (0 is the list of groups), else on the page it was left on; puts down the tool in hand. */
export function openBuildMenu(app: BuildApp, page?: number): void {
  app.selectTool(Tool.Select);
  app.selected = -1;
  closeInventory(app);
  app.globalCard = page ?? pages.get(app) ?? 0;
}
/** Closes the build menu, keeping its page for the next time. */
export function closeBuildMenu(app: Pick<GameAppState, 'globalCard'>): void {
  if (app.globalCard >= 0) pages.set(app, app.globalCard);
  app.globalCard = -1;
}
export function toggleBuildMenu(app: BuildApp): void {
  if (app.globalCard >= 0) closeBuildMenu(app);
  else openBuildMenu(app);
}
const header = 36;
/** The build menu, when it is open: its board, header and close mark round the menu's own content (`commandCard`). */
export function buildWindow(app: GameHudApp, width: number, height: number): void {
  if (app.globalCard < 0) {
    letGoPanel(app, 'build');
    noteWindow(app, 'build', null);
    return;
  }
  const c = app.context,
    touch = app.touchMode,
    size = app.buildMenuBounds(width, height),
    r = touch ? bottomSheet(width, height, size.w, size.h) : placedPanel(app, 'build', panelAtFoot(app, size.w, size.h), width, height);
  if (touch) noteSheet(app, r);
  noteWindow(app, 'build', r);
  board(c, r);
  c.control('build-window', r, () => {}, true, false);
  if (!touch) panelHeader(c, app, 'build', r, header);
  app.commandCard(r);
  const mark = touch ? 44 : 28;
  actionButton(c, 'panel-close', new Rect(r.x + r.w - mark - 6, r.y + 5, mark, mark), 'close', 'Close', () => closeBuildMenu(app), false, true, false);
}
