// The strip of the tool in hand: what is in hand, its cost or why the spot is refused, and Place, Rotate, Build and
// Cancel. A strip of its own, laid out by `game-windows.ts` and never opened out of Odin's buttons: at the foot of the
// screen in the middle (above Odin's menu, on touch just above the drawer's handle), and under the top band whenever the ghost stands
// where the strip would cover it, so it never hides the spot being chosen.
import { Align, ButtonStyle, Rect, board, button } from '../../../../packages/native-ui/src';
import { Tool, toolStructure } from '../../../../packages/engine/src/game-tools';
import { describe, structureSpec } from '../../../../packages/engine/src/building-catalog';
import { project, unproject, type Point } from '../../../../packages/engine/src/geometry';
import type { GameHudApp } from './game-hud-contract';
import { actionButton } from './hud-actions';
import { openBuildMenu } from './build-window';
import { toolInfo } from './build-menu-tools';
import { topBand } from './game-windows';
import { drawerRules, drawerTop } from './odin-drawer';
import { withKey } from './key-words';

export const toolStripRules = {
  desk: { w: 400, h: 70 },
  touch: { w: 380, h: 110 },
  /** Kept between the strip and the ghost; once at the top it comes back only when the ghost is this much clearer. */
  clear: 12,
  back: 36,
};
type StripApp = Pick<GameHudApp, 'tool' | 'touchMode' | 'viewWidth' | 'viewHeight' | 'camera' | 'mouse' | 'touchPlacement' | 'town'>;
/** The ghost on screen: the footprint of the building in hand with room for its height, or a small box at the stroke. */
export function ghostRect(app: StripApp): Rect | null {
  if (app.tool === Tool.Select) return null;
  // With a mouse the ghost is under the pointer, even while the pointer rests on the strip and the ghost is not drawn.
  let at: Point | null = app.touchPlacement ?? null;
  if (!app.touchMode) {
    if (app.mouse.x < 0) return null;
    const world = app.camera.toWorld(app.mouse, app.viewWidth, app.viewHeight);
    at = unproject(world.x, world.y);
  }
  if (!at) return null;
  const kind = toolStructure(app.tool),
    half = kind !== undefined ? structureSpec(kind).size / 2 : 0.5,
    corners = [
      [at.x - half, at.y - half],
      [at.x + half, at.y - half],
      [at.x + half, at.y + half],
      [at.x - half, at.y + half],
    ].map(([x, y]) => app.camera.toScreen(project(x, y), app.viewWidth, app.viewHeight)),
    x0 = Math.min(...corners.map((p) => p.x)),
    x1 = Math.max(...corners.map((p) => p.x)),
    y0 = Math.min(...corners.map((p) => p.y)),
    y1 = Math.max(...corners.map((p) => p.y)),
    // A building rises over its footprint; give it as much again above.
    rise = kind !== undefined ? (x1 - x0) * 0.8 : 0;
  return new Rect(x0, y0 - rise, x1 - x0, y1 - y0 + rise);
}
const atTop = new WeakMap<object, boolean>();
/** The strip this frame, or null with nothing in hand: at the foot, or under the top band while the ghost is there. */
export function toolStripRect(app: StripApp, width: number, height: number): Rect | null {
  if (app.tool === Tool.Select) {
    atTop.delete(app);
    return null;
  }
  const size = app.touchMode ? toolStripRules.touch : toolStripRules.desk,
    w = Math.min(size.w, width - 24),
    h = size.h,
    x = Math.round((width - w) / 2),
    // On touch the drawer's handle keeps the very foot of the screen; with a mouse it stands above Odin's menu.
    floor = app.touchMode ? height - drawerRules.target.h - 6 : Math.min(height - 12, drawerTop(app as never) - 8),
    foot = new Rect(x, floor - h, w, h),
    top = new Rect(x, topBand(app), w, h),
    ghost = ghostRect(app),
    meets = (r: Rect, margin: number) => {
      if (!ghost) return false;
      const m = ghost.intersect(r.inset(-margin));
      return m.w > 0 && m.h > 0;
    },
    over = (r: Rect, margin: number) => {
      if (!ghost) return 0;
      const m = ghost.intersect(r.inset(-margin));
      return m.w > 0 && m.h > 0 ? m.w * m.h : 0;
    },
    up = atTop.get(app) ?? false,
    // To the top while the ghost meets the foot and the top covers less of it; at the top it stays until the ghost is
    // clearly away from the foot, so it does not hop at the edge.
    next = up
      ? meets(foot, toolStripRules.back) && over(top, toolStripRules.clear) <= over(foot, toolStripRules.back)
      : meets(foot, toolStripRules.clear) && over(top, toolStripRules.clear) < over(foot, toolStripRules.clear);
  atTop.set(app, next);
  return next ? top : foot;
}
/** The strip's content on its board. */
export function drawToolStrip(app: GameHudApp, r: Rect): void {
  const c = app.context,
    t = app.theme,
    touch = app.touchMode,
    kind = app.toolStructure(),
    problem = app.current.problem,
    tool = toolInfo[app.tool];
  board(c, r);
  c.control('tool-strip', r, () => {}, true, false);
  if (touch) {
    const detail =
        kind !== undefined
          ? problem || `${describe(structureSpec(kind).cost)} · Tap or drag to position`
          : app.tool === Tool.Road || app.tool === Tool.Wall
            ? problem || 'Draw with one finger · Move or zoom with two'
            : 'Tap a target · Drag to move the map',
      y = r.y + 56;
    c.text(new Rect(r.x + 12, r.y + 8, r.w - 24, 22), tool.label, t.text, 14, true);
    c.text(new Rect(r.x + 12, r.y + 32, r.w - 24, 18), c.elideText(detail, r.w - 24, 11), problem ? t.danger : t.muted, 11);
    actionButton(c, 'placement-build', new Rect(r.x + 10, y, 44, 44), 'build', 'Buildings', () => openBuildMenu(app));
    if (kind !== undefined) {
      actionButton(c, 'placement-rotate', new Rect(r.x + 62, y, 44, 44), 'rotate', 'Rotate', () => app.rotate(Math.PI / 12));
      button(c, 'placement-confirm', new Rect(r.x + 116, y, r.w - 180, 44), 'Place', () => app.confirmTouchPlacement(), ButtonStyle.Primary, !!app.touchPlacement && app.current.preview.valid);
    } else c.text(new Rect(r.x + 60, y, r.w - 124, 44), 'Two fingers to move / zoom', t.muted, 11, false, Align.Center);
    actionButton(c, 'placement-cancel', new Rect(r.x + r.w - 54, y, 44, 44), 'close', 'Cancel placement', () => app.selectTool(Tool.Select), false, true, false);
    return;
  }
  const buttons = kind !== undefined ? 3 : 2,
    room = r.w - 24 - buttons * 74;
  c.text(new Rect(r.x + 12, r.y + 9, room, 22), tool.label, t.text, 14, true);
  const detail = kind !== undefined ? problem || describe(structureSpec(kind).cost) : problem || tool.hint;
  c.text(new Rect(r.x + 12, r.y + 36, r.w - 24, 18), c.elideText(detail, r.w - 24, 11), problem ? t.danger : t.muted, 11);
  let x = r.x + r.w - 12;
  const quiet = (id: string, word: string, run: () => void) => {
    x -= 70;
    button(c, id, new Rect(x, r.y + 9, 68, 24), word, run, ButtonStyle.Quiet);
    x -= 4;
  };
  quiet('placement-cancel', 'Cancel', () => app.selectTool(Tool.Select));
  quiet('placement-build', 'Build', () => openBuildMenu(app));
  if (kind !== undefined) quiet('placement-rotate', withKey(app, 'Rotate', 'R'), () => app.rotate(Math.PI / 12));
}
