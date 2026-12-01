// The build menu is a window of its own, the same kind as the inventory and a building's window (`game-windows.ts`;
// the user, 2026-11-30: "Change the build interface → make it the same form as the inventory. The interface itself
// stays as it is, of course, only the frame..."). Its page is `globalCard` (-1 while it is closed), the one source of
// whether it is open; everything opens and closes it through these three functions.
import type { Rect } from '../../../../packages/native-ui/src';
import { Tool } from '../../../../packages/engine/src/game-tools';
import type { GameAppState } from './game-app-state';
import type { GameHudApp } from './game-hud-contract';
import { closeOtherWindows, windowShell } from './game-windows';

type BuildApp = Pick<GameAppState, 'globalCard' | 'selected' | 'inventoryOpen'> & { selectTool(tool: Tool): void };
/** The page each app's menu was on when it closed, so it reopens there. */
const pages = new WeakMap<object, number>();
/** Opens the build menu on `page` (0 is the list of groups), else on the page it was left on; puts down the tool in hand. */
export function openBuildMenu(app: BuildApp, page?: number): void {
  app.selectTool(Tool.Select);
  closeOtherWindows(app, 'build');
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
/** The menu's size for its page (`buildMenuBounds`). */
export function buildMenuSize(app: GameHudApp, width: number, height: number): { w: number; h: number } {
  const size = app.buildMenuBounds(width, height);
  return { w: size.w, h: size.h };
}
/** The build menu in its window: the shell, then the menu's own content (`commandCard`). */
export function drawBuildMenu(app: GameHudApp, r: Rect): void {
  windowShell(app.context, app, 'build', r, () => closeBuildMenu(app));
  app.commandCard(r);
}
