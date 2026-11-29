// Windows the player moves: a panel beside Odin's arc (the build menu, a building's panel) or the inventory can be
// dragged by its header to anywhere on screen, and stays where it was put until it is closed. Kept for the session in
// memory; nothing is saved. The user, 2026-11-30: "Windows like the inventory should be closable and movable."
import { EventType, Rect, type Context } from '../../../../packages/native-ui/src';
import { clamp } from '../../../../packages/engine/src/numeric';

interface Placed {
  x: number;
  y: number;
}
const places = new WeakMap<object, Map<string, Placed>>();
const grabs = new WeakMap<object, { key: string; dx: number; dy: number } | null>();
const placesOf = (owner: object): Map<string, Placed> => {
  let map = places.get(owner);
  if (!map) places.set(owner, (map = new Map()));
  return map;
};
/** Where a window of `key` stands: where the player put it, kept on the screen, else `r` as laid out. */
export function placedPanel(owner: object, key: string, r: Rect, width: number, height: number): Rect {
  const at = placesOf(owner).get(key);
  if (!at) return r;
  return new Rect(clamp(at.x, 0, Math.max(0, width - r.w)), clamp(at.y, 0, Math.max(0, height - r.h)), r.w, r.h);
}
/** True while the player drags the window of `key`. */
export const draggingPanel = (owner: object, key: string): boolean => grabs.get(owner)?.key === key;
/** A window closed: the next time it opens beside the arc again. */
export function forgetPanel(owner: object, key: string): void {
  placesOf(owner).delete(key);
  if (grabs.get(owner)?.key === key) grabs.set(owner, null);
}
/**
 * The header of a window, a strip `h` tall along its top, as the handle that moves it. Laid down before the window's
 * buttons, so those are still pressed where they stand on it.
 */
export function panelHeader(c: Context, owner: object, key: string, r: Rect, h: number): void {
  c.control(
    `panel-drag/${key}`,
    new Rect(r.x, r.y, r.w, h),
    (event) => {
      if (event.type === EventType.Press) grabs.set(owner, { key, dx: event.x - r.x, dy: event.y - r.y });
      else if (event.type === EventType.Drag) {
        const grab = grabs.get(owner);
        if (grab?.key === key) placesOf(owner).set(key, { x: event.x - grab.dx, y: event.y - grab.dy });
      } else if (event.type === EventType.Release || event.type === EventType.Cancel || event.type === EventType.Activate) grabs.set(owner, null);
    },
    true,
    false,
  );
}
/**
 * On touch a window is a sheet along the foot of the screen, nearly its full width (the user, 2026-11-30: "For mobile:
 * the building and inventory windows should come up as a bottom UI. In desktop mode, as popup windows that can be
 * moved."). One stands at a time; the newest replaces the old.
 */
export function bottomSheet(width: number, height: number, h: number): Rect {
  // Room is left over it for the top bar and for Act with the Menu button under it, so the thumb never loses them.
  const tall = Math.max(120, Math.min(h, Math.round(height * 0.62), height - 64 - 116));
  return new Rect(8, height - 8 - tall, Math.max(1, width - 16), tall);
}
const sheets = new WeakMap<object, Rect | null>();
/** The sheet on screen this frame, for Odin's arc to stand clear of it. */
export function noteSheet(owner: object, r: Rect | null): void {
  sheets.set(owner, r);
}
export const sheetOf = (owner: object): Rect | null => sheets.get(owner) ?? null;
