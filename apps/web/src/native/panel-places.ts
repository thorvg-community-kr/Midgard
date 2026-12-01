// Windows the player moves: the build menu, the inventory and a building's window (`game-windows.ts`) can be dragged
// by their header to anywhere on screen, and opens again where it was left when it was last closed. Kept for the
// session in memory; nothing is saved. The user, 2026-11-30: "Windows like the inventory should be closable and
// movable.", then "Make windows such as the build menu and the inventory open where they were when last closed."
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
/** A window closed: a drag on it ends, and where it stood is kept for the next time it opens. */
export function letGoPanel(owner: object, key: string): void {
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
 * On touch a window of `w` by `h` stands at the foot of the screen in the middle, 12 pixels up, as the windows did
 * before the arc (the user, 2026-11-30: "on mobile, just make them appear at the bottom, as it was a very long time
 * ago."). One stands at a time; the newest replaces the old. It is never taller than the screen under `top`, the top
 * band, so nothing of it is cut off on a short screen.
 */
export function bottomSheet(width: number, height: number, w: number, h: number, top = 64): Rect {
  const wide = Math.max(1, Math.min(w, width - 24)),
    tall = Math.max(120, Math.min(h, height - 12 - top));
  return new Rect(Math.round((width - wide) / 2), height - 12 - tall, wide, tall);
}
const windows = new WeakMap<object, Map<string, Rect>>();
/** A window on screen this frame (null once it is closed), for what stands at the foot of the screen to keep above it. */
export function noteWindow(owner: object, key: string, r: Rect | null): void {
  let map = windows.get(owner);
  if (!map) windows.set(owner, (map = new Map()));
  if (r) map.set(key, r);
  else map.delete(key);
}
/**
 * The top of the windows that stand at the foot of the screen, or null: the notice feed and the line of guidance there
 * stack above them. A window standing on another at the foot (a window on Odin's menu) counts with it.
 */
export function footWindowTop(owner: object, height: number): number | null {
  const all = [...(windows.get(owner)?.values() ?? [])];
  let top: number | null = null,
    reach = height - 40;
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of all)
      if (r.y + r.h >= reach && (top === null || r.y < top)) {
        top = r.y;
        reach = r.y - 40;
        grew = true;
      }
  }
  return top;
}
const sheets = new WeakMap<object, Rect | null>();
/** The sheet on screen this frame, for Odin's arc to stand clear of it. */
export function noteSheet(owner: object, r: Rect | null): void {
  sheets.set(owner, r);
}
export const sheetOf = (owner: object): Rect | null => sheets.get(owner) ?? null;
