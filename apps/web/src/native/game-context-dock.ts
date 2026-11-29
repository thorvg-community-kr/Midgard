import { playingOdin } from './odin-controls';
import { panelBeside, restTile, type ArcSlot } from './odin-arc';
import { bottomSheet, draggingPanel, forgetPanel, noteSheet, panelHeader, placedPanel } from './panel-places';
import { actionButton } from './hud-actions';
import { Rect, board, setTransform } from '../../../../packages/native-ui/src';
import { Tool } from '../../../../packages/engine/src/game-tools';
import { f32 as f, clamp } from '../../../../packages/engine/src/numeric';
import { DockView } from './game-app-state';
import { reducedMotionPreferred } from './game-theme';
import type { GameHudApp } from './game-hud-contract';
import { isCraftStation } from '../../../../packages/engine/src/equipment';
import { inspectorHeightLimit } from './mobile-layout';
const copy = (r: Rect) => new Rect(r.x, r.y, r.w, r.h);
const ease = (t: number) => f(1 - f(f(f(1 - t) * f(1 - t)) * f(1 - t)));
const lerp = (a: number, b: number, t: number) => {
  if ((a <= 0 && b >= 0) || (a >= 0 && b <= 0)) return f(f(t * b) + f(f(1 - t) * a));
  if (t === 1) return b;
  const x = f(a + f(t * f(b - a)));
  return t > 1 === b > a ? Math.max(b, x) : Math.min(b, x);
};
export function reducedMotion(): boolean {
  return reducedMotionPreferred();
}
export function dismissBuildDrawer(this: GameHudApp): void {
  this.globalCard = -1;
  this.drawerOpen = this.drawerPinned = false;
  this.drawerSuppressed = true;
  this.drawerBridge = new Rect();
}
export function updateContextDock(this: GameHudApp, width: number, height: number): void {
  const resized = this.dockViewportWidth !== width || this.dockViewportHeight !== height;
  this.dockViewportWidth = width;
  this.dockViewportHeight = height;
  const now = this.context.time(),
    advance = () => {
      this.dockProgress =
        this.dockStarted < 0 ? 1 : f(clamp((now - this.dockStarted) / this.dockDuration, 0, 1));
      const t = ease(this.dockProgress);
      this.dockBounds.w = Math.min(lerp(this.dockFrom.w, this.dockTarget.w, t), Math.max(1, f(width - 24)));
      this.dockBounds.h = lerp(this.dockFrom.h, this.dockTarget.h, t);
      this.dockBounds.x = lerp(this.dockFrom.x, this.dockTarget.x, t);
      this.dockBounds.y = lerp(this.dockFrom.y, this.dockTarget.y, t);
    };
  if (this.dockKey) advance();
  const covered = this.touchMode && this.guide.logOpen;
  this.drawerSuppressed = false;
  const eligible = !this.roadPress;
  if (!eligible) {
    this.globalCard = -1;
    this.drawerOpen = this.drawerPinned = false;
  }
  const menu = this.buildMenuBounds(width, height);
  if (!covered && this.drawerOpen && this.dockProgress === 1 && menu.contains(this.mouse.x, this.mouse.y)) {
    this.drawerPinned = false;
    this.drawerBridge = new Rect();
  }
  const global = eligible && this.globalCard >= 0;
  let next = DockView.Arc;
  if (global) next = DockView.Build;
  else if (this.tool !== Tool.Select) next = DockView.Placement;
  else if (this.selected >= 0) next = DockView.Inspector;
  const odin = playingOdin(this);
  let target = new Rect(0, 0, 0, 0),
    key = String(next);
  if (next === DockView.Build) {
    target = this.buildMenuBounds(width, height);
    key += ':' + this.globalCard;
  } else if (next === DockView.Inspector) {
    const building = this.town.building(this.selected),
      crafting = !!building?.built() && isCraftStation(building.kind);
    target.w = this.touchMode ? f(width - 16) : Math.min(460, f(width - 24));
    target.h = Math.min(this.inspector(new Rect(0, 0, target.w, 0), false), inspectorHeightLimit(height, crafting));
    key += ':' + this.selected;
  } else if (next === DockView.Placement) {
    target = this.placementPanelBounds(width, height);
    key += ':' + this.tool;
  }
  if (next === DockView.Arc) {
    // Nothing open: the last panel folds back into the tile it came from.
    if (odin) target = restTile(this, originSlot(this.dockView));
    else target = new Rect(f(width / 2), height - 12, 0, 0);
  } else if (odin && this.touchMode && next !== DockView.Placement) {
    // On touch the build menu and a building's panel are a sheet along the foot of the screen.
    target = bottomSheet(width, height, target.h);
  } else if (odin) {
    // A panel opens beside Odin's arc, never at the foot of the screen, unless the player has moved it elsewhere.
    const at = placedPanel(this, movable(next), panelBeside(this, target.w, target.h), width, height);
    target.x = at.x;
    target.y = at.y;
  } else {
    target.x = f(f(width - target.w) / 2);
    target.y = f(height - 12 - target.h);
  }
  if (
    resized || key !== this.dockKey ||
    target.w !== this.dockTarget.w ||
    target.h !== this.dockTarget.h ||
    target.x !== this.dockTarget.x ||
    target.y !== this.dockTarget.y
  ) {
    if (this.dockKey) {
      if (this.dockGhost) {
        const old = this.dockGhost;
        this.context.deferRelease(() => old.dispose());
      }
      this.dockGhost = null;
      if (!resized && key !== this.dockKey) {
        this.dockGhost = this.dockContent?.duplicate() ?? null;
        this.dockGhostBounds = copy(this.dockBounds);
      }
      if (this.dockView === DockView.Build && next === DockView.Build)
        this.drawerBridge = copy(this.dockBounds);
      if (key !== this.dockKey && !covered) this.context.cancelPointer();
      this.dockFrom = copy(this.dockBounds);
      this.dockStarted = now;
    } else {
      this.dockFrom = copy(target);
      this.dockStarted = -1;
    }
    // A window the player closes opens beside the arc again; one being dragged follows the pointer at once.
    if (key !== this.dockKey && this.dockView !== next) forgetPanel(this, movable(this.dockView));
    if (draggingPanel(this, movable(next))) {
      this.dockFrom = copy(target);
      this.dockStarted = -1;
    }
    this.dockKey = key;
    this.dockView = next;
    this.dockTarget = target;
    this.dockDuration = next === DockView.Arc ? f(0.18) : f(0.24);
    if (resized || this.reducedMotion()) this.dockStarted = -1;
    advance();
  }
  this.drawerOpen = this.dockView === DockView.Build;
  if (this.animatingUi()) this.context.requestAnimationFrame();
  else {
    if (this.dockGhost) {
      const old = this.dockGhost;
      this.context.deferRelease(() => old.dispose());
    }
    this.dockGhost = null;
    if (this.dockView === DockView.Arc) this.globalCard = -1;
  }
}
export function renderDockContent(this: GameHudApp, panel: Rect): void {
  switch (this.dockView) {
    case DockView.Arc:
      break;
    case DockView.Build:
      this.commandCard(panel);
      break;
    case DockView.Inspector:
      this.inspector(panel);
      break;
    case DockView.Placement:
      this.placementPanel(panel);
      break;
  }
}
/** The name a window keeps the place the player moved it to under. */
const movable = (view: DockView): string => `dock/${DockView[view]}`;
/** The tile of the arc a panel opens out of and folds back into. */
function originSlot(view: DockView): ArcSlot {
  return view === DockView.Inspector ? 'act' : 'build';
}
/** The panel beside the arc while one is open or folding. */
export function taskbar(this: GameHudApp, _width: number, _height: number): void {
  const c = this.context,
    sheet = this.touchMode && (this.dockView === DockView.Build || this.dockView === DockView.Inspector);
  noteSheet(this, sheet ? this.dockTarget : null);
  if (this.dockView === DockView.Arc && this.dockProgress === 1) {
    this.dockContent?.dispose();
    this.dockContent = null;
    return;
  }
  board(c, this.dockBounds);
  c.control('context-dock', this.dockBounds, () => {}, true, false);
  // The build menu and a building's panel are windows: moved by their header, closed by their mark.
  const window = this.dockView === DockView.Build || this.dockView === DockView.Inspector;
  if (window && playingOdin(this) && !this.touchMode) panelHeader(c, this, movable(this.dockView), this.dockBounds, this.touchMode ? 48 : 36);
  const layer = c.layer(this.dockBounds.inset(1), () => {
    if (this.dockGhost && this.dockProgress < f(0.55)) {
      c.add(this.dockGhost);
      const dx = f(
          f(f(this.dockBounds.x + f(this.dockBounds.w / 2)) - this.dockGhostBounds.x) -
            f(this.dockGhostBounds.w / 2),
        ),
        dy = f(
          f(f(f(this.dockBounds.y + this.dockBounds.h) - this.dockGhostBounds.y) - this.dockGhostBounds.h) -
            f(6 * ease(this.dockProgress)),
        );
      setTransform(this.dockGhost, {
        e11: 1,
        e12: 0,
        e13: dx,
        e21: 0,
        e22: 1,
        e23: dy,
        e31: 0,
        e32: 0,
        e33: 1,
      });
      this.dockGhost.opacity(Math.trunc(f(255 * f(1 - ease(clamp(f(this.dockProgress / f(0.55)), 0, 1))))));
    }
    const reveal = this.dockGhost ? ease(clamp(f(f(this.dockProgress - f(0.1)) / f(0.9)), 0, 1)) : 1;
    if (reveal > f(0.01) || this.dockProgress === 1) {
      const body = copy(this.dockTarget);
      // The content rides with the board while it moves to a new place beside the arc.
      body.x = this.dockBounds.x;
      body.y = f(this.dockTarget.y + f(8 * f(1 - reveal)));
      c.layer(this.dockBounds.inset(1), () => this.renderDockContent(body), Math.trunc(f(255 * reveal)));
    }
  });
  // Public WebCanvas paints expose duplication, not native ref(). Keep an owned
  // previous-frame snapshot for the same transition instead of retaining a borrowed wrapper.
  this.dockContent?.dispose();
  this.dockContent = layer?.duplicate() ?? null;
  if (window) {
    const size = this.touchMode ? 44 : 28,
      r = this.dockBounds,
      mark = new Rect(r.x + r.w - size - 6, r.y + 5, size, size);
    actionButton(c, 'panel-close', mark, 'close', 'Close', () => {
      if (this.dockView === DockView.Build) this.dismissBuildDrawer();
      else this.selected = -1;
    }, false, true, false);
  }
}
