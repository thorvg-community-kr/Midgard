import { Rect } from '../../../../packages/native-ui/src';

/** All HUD measurements are logical CSS pixels. The backing canvas owns the display density. */
export const touchTarget = 44;
export const topBarInset = 12, topBarGap = 8;
export const topBarSize = (touch: boolean): number => touch ? touchTarget : 36;
export function topBarEndButton(width: number, touch: boolean, slot = 0): Rect {
  const size = topBarSize(touch);
  return new Rect(width - topBarInset - size - slot * (size + topBarGap), topBarInset, size, size);
}
/**
 * The game's top bar: the clock in the middle with Settings at its left and the time speed at its right (the user,
 * 2026-11-29: "Time speed → to the right of the clock. Settings → to the left of the clock."). The scene's Settings
 * button and the game's clock both stand by this.
 */
export function topBarLayout(width: number, touch: boolean): { clock: Rect; settings: Rect; speed: Rect } {
  const size = topBarSize(touch),
    // The wolf mural at its own width on a desktop (the user, 2026-11-30: "I like the wolf one"); the time alone on touch.
    clockW = touch ? 104 : Math.max(150, Math.min(300, width - 2 * (topBarInset + size + topBarGap))),
    clock = new Rect(Math.round((width - clockW) / 2), topBarInset, clockW, size);
  return {
    clock,
    settings: new Rect(clock.x - topBarGap - size, topBarInset, size, size),
    speed: new Rect(clock.x + clockW + topBarGap, topBarInset, size, size),
  };
}
export const speedColumns = (width: number): number => width < 300 ? 3 : 6;
/** The speeds' panel, whole: beside the speed button where it fits, else under it. */
export function speedPanelBounds(width: number, touch: boolean): { panel: Rect; below: boolean } {
  const { speed } = topBarLayout(width, touch),
    columns = touch ? speedColumns(width) : 6,
    w = touch ? columns * 46 + 8 : 6 * 34 + 8,
    h = touch ? (6 / columns) * 46 + 6 : 36,
    beside = speed.x + speed.w + topBarGap;
  if (beside + w <= width - topBarInset) return { panel: new Rect(beside, topBarInset, w, h), below: false };
  const x = Math.max(topBarInset, Math.min(width - topBarInset - w, speed.x + speed.w - w));
  return { panel: new Rect(x, topBarInset + topBarSize(touch) + 6, w, h), below: true };
}
/** Where the row under the top bar begins on touch: lower while the speeds' panel stands open under it. */
export const touchHudTop = (width: number, expanded: boolean): number =>
  expanded && speedPanelBounds(width, true).below ? 70 + (6 / speedColumns(width)) * 46 : 64;
export const compactViewport = (width: number, height: number): boolean => width < 600 || height < 500;
/** In landscape a station or dungeon can use the space immediately below the sky controls. */
export function inspectorHeightLimit(height: number, expanded = false): number {
  const spaceAbove = expanded ? Math.min(180, Math.max(60, height - 360)) : 180;
  return Math.max(120, Math.fround(height - spaceAbove));
}
export const touchPlacementHeight = 110;
/** Where the reticle may stand: under the top bar and clear of the screen's foot, where the fingertip is. */
export function placementMapBounds(width: number, height: number): Rect {
  const top = Math.min(120, height * 0.3),
    bottom = height - 40;
  return new Rect(32, top, Math.max(1, width - 64), Math.max(1, bottom - top));
}
