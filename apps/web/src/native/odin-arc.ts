// The parts of Odin's buttons: the white pills, their keys' chips and words, the plain edged text of his stats, his
// figure's box on screen, and what points at his buttons (a chosen card, the level's pop) through `noteArc`/`lastArc`.
// The buttons stood once in an arc beside him; they now stand in his menu at the foot of the screen (`odin-drawer.ts`;
// the user, 2026-12-02: "just put Odin's menu at the bottom. Pull it out into a bottom menu. Just like mobile, just at
// the bottom."), which is laid out there and noted here as an `ArcLayout` for what points at it.
import { Align, EventType, Rect, tone, litPlane, slab, well, type Color, type Context, type State } from '../../../../packages/native-ui/src';
import { palette } from '../../../../packages/content/src/midgard-palette';
import { point, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import type { GameAppState } from './game-app-state';
import { shownPosition } from './presented-motion';
import { viewShift } from './odin-drawer';

export type ArcSlot = 'build' | 'inventory' | 'act';
/** Top to bottom under the stats: what is opened, then what is done; the share's slider at the foot. */
export const arcSlots: readonly ArcSlot[] = ['build', 'inventory', 'act'];
/** A round tile's middle and its size: the joystick's knob. */
export interface Disc {
  x: number;
  y: number;
  d: number;
}
export interface ArcLayout {
  /** The side a key's chip stands on: 1, its outer end at the right. */
  side: 1 | -1;
  /** The white buttons, each its word. */
  tiles: Record<ArcSlot, Rect>;
  /** The share's slider: its stops along `track`, its words above it in the rest of the rect. */
  slider: Rect;
  track: Rect;
  kinds: Rect[];
  /** Odin's level and the tree children against their room, on the menu's strip of paper. */
  stats: Rect;
  /** Everything the menu covers. */
  box: Rect;
  /** Odin and his mana bar. */
  body: Rect;
}
export type ArcApp = Pick<
  GameAppState,
  'town' | 'touchMode' | 'viewWidth' | 'viewHeight' | 'camera' | 'timeExpanded' | 'timePanelBounds' | 'context' | 'renderer' | 'arcOpen'
> & { toScreen(at: Point): Point };

export const arcWords = { build: 'Build', inventory: 'Inventory' } as const;
/** Odin standing at `feet` on screen, with his mana bar at his left. */
export function odinBody(app: Pick<GameAppState, 'camera'>, feet: Point): Rect {
  const zoom = app.camera.zoom,
    tall = Math.max(24, 34 * zoom),
    half = Math.max(12, 0.34 * tall),
    left = Math.max(half, Math.max(12, 9 * zoom) + 10);
  return new Rect(feet.x - left, feet.y - tall * 1.12, left + half, tall * 1.12 + 6);
}
const shown = new WeakMap<object, ArcLayout>();
/** Odin's feet on screen as drawn, the position the view and his tags follow. */
export function odinFeet(app: ArcApp): Point | null {
  const odin = odinOf(app.town);
  if (!odin) return null;
  const at = app.toScreen(shownPosition(app.town, odin));
  return point(Math.round(at.x), Math.round(at.y));
}
/** Where Odin stands on screen once the view has caught up with him: steady, for a window to keep off him. */
export function restFeet(app: ArcApp): Point {
  const at = app.camera.toScreen(point(app.camera.x, app.camera.y + 32), app.viewWidth, app.viewHeight);
  const shift = viewShift(app);
  return point(Math.round(at.x) - shift.x, Math.round(at.y) - shift.y);
}
export const lastArc = (app: Pick<GameAppState, 'town'>): ArcLayout | null => shown.get(app.town) ?? null;
/** The menu at the foot, noted for what points at Odin's buttons (`drawerArc` in `odin-drawer.ts`). */
export function noteArc(app: Pick<GameAppState, 'town'>, layout: ArcLayout): void {
  shown.set(app.town, layout);
}
// ------------------------------------------------------------------ painting

export interface PillState extends State {
  /** How far the face's middle stands from the rect's middle. */
  lift: number;
}
/**
 * A white button: a pill of paper over its shaded thickness, lit along the top; it sinks when pressed. `marked` trims
 * it in gilt (the kind chosen, a window it opened).
 */
export function pillTile(
  c: Context,
  id: string,
  r: Rect,
  run: () => void,
  look: { enabled?: boolean; marked?: boolean; blue?: boolean } = {},
): PillState {
  const enabled = look.enabled ?? true,
    state = c.control(
      id,
      r,
      (event) => {
        if (event.type === EventType.Activate) run();
      },
      enabled,
    ),
    hover = c.animate(id + '/hover', enabled && (state.hovered || state.focused) ? 1 : 0, 0.12),
    press = c.animate(id + '/press', enabled && state.pressed ? 1 : 0, 0.08);
  const lift = look.blue ? blueFace(c, r, look.marked ?? false, enabled, hover, press) : pillFace(c, r, look.marked ?? false, enabled, hover, press);
  return { ...state, lift };
}
/**
 * The windows' own raised tile (`slab` of `relief.ts`) for Odin's menu: the board's raised blue, lit along the top,
 * brighter under the pointer, sinking into its thickness when pressed, trimmed in gilt when `marked`. The face's middle
 * is returned as its offset from the rect's middle.
 */
export function blueFace(c: Context, r: Rect, marked: boolean, enabled = true, hover = 0, press = 0): number {
  const t = c.theme(),
    base = enabled ? t.raised : tone(t.surface, t.dusk, 0.12),
    fill = enabled ? tone(base, tone(base, t.light, 0.16), hover) : base,
    face = slab(c, r, fill, {
      lip: enabled ? 3 : 1,
      cut: Math.min(3, r.h / 6),
      pressed: press,
      lit: marked ? tone(litPlane(t, fill), t.accent, 0.85) : litPlane(t, fill, enabled ? 0.2 : 0.08),
      trim: marked ? { ...t.accent, a: 255 } : undefined,
    });
  return face.y + face.h / 2 - (r.y + r.h / 2);
}
/** Paints a white pill; the face's middle is returned as its offset from the rect's middle. */
export function pillFace(c: Context, r: Rect, marked: boolean, enabled = true, hover = 0, press = 0): number {
  const t = c.theme(),
    lip = r.h >= 40 ? 4 : 3,
    sink = press * (lip - 1),
    radius = (r.h - lip) / 2,
    paper = enabled ? t.paper : tone(t.paper, t.dusk, 0.28),
    fill = tone(paper, t.light, hover * 0.35),
    shine = tone(fill, t.light, 0.45),
    edge = tone(paper, t.dusk, 0.42),
    gilt = palette.gilt.lit,
    face = r.y + sink,
    bevel = Math.min(1.6, Math.max(0.5, lip - sink));
  c.paint(JSON.stringify(['pill', r, fill, edge, sink, marked]), () => {
    const scene = new c.tvg.Scene(),
      round = (y: number, color: Color) => {
        const shape = new c.tvg.Shape()
          .appendRect(r.x, y, r.w, r.h - lip, { rx: radius, ry: radius })
          .fill(color.r, color.g, color.b, color.a);
        scene.add(shape);
        shape.dispose();
      };
    round(r.y + lip, edge);
    round(face, shine);
    const body = new c.tvg.Shape()
      .appendRect(r.x, face + bevel, r.w, r.h - lip - bevel, { rx: radius, ry: radius - bevel / 2 })
      .fill(fill.r, fill.g, fill.b, fill.a);
    scene.add(body);
    body.dispose();
    if (marked) {
      const ring = new c.tvg.Shape()
        .appendRect(r.x + 1.5, face + 1.5, r.w - 3, r.h - lip - 3, { rx: radius - 1.5, ry: radius - 1.5 })
        .fill(0, 0, 0, 0)
        .stroke({ width: 2.5, color: [gilt[0], gilt[1], gilt[2], 255] });
      scene.add(ring);
      ring.dispose();
    }
    return scene;
  });
  return sink - lip / 2;
}
/** Paints a round raised tile, the joystick's knob; the face's middle is returned as its offset from the disc's middle. */
export function discFace(c: Context, disc: Disc, lit: boolean): number {
  const t = c.theme(),
    lip = disc.d >= 56 ? 4 : 3,
    r = disc.d / 2 - lip / 2,
    base: Color = lit ? t.accent : t.raised,
    shine = litPlane(t, base, 0.2),
    edge = tone(base, t.dusk, 0.46),
    face = disc.y - lip / 2;
  c.paint(JSON.stringify(['disc', disc, base]), () => {
    const scene = new c.tvg.Scene(),
      circle = (y: number, radius: number, color: Color) => {
        const shape = new c.tvg.Shape().appendCircle(disc.x, y, radius, radius).fill(color.r, color.g, color.b, color.a);
        scene.add(shape);
        shape.dispose();
      };
    circle(disc.y + lip / 2, r, edge);
    circle(face, r, shine);
    circle(face + 1.5, r - 0.4, base);
    return scene;
  });
  return face - disc.y + 0.75;
}
/**
 * A key's letter on a small chip at a button's outer end: a dark chip on a white button, a small recess (the windows'
 * `well`) with the letter in the muted ink on a blue one.
 */
export function keyChip(c: Context, r: Rect, side: 1 | -1, key: string, lift = 0, blue = false): void {
  const t = c.theme(),
    size = 14,
    x = side > 0 ? r.x + r.w - 8 - size : r.x + 8,
    chip = new Rect(Math.round(x), Math.round(r.y + r.h / 2 + lift - size / 2), size, size);
  if (blue) {
    well(c, chip);
    c.text(chip, key, t.muted, 9, true, Align.Center);
    return;
  }
  c.rect(chip, t.ink, 3);
  c.text(chip, key, t.paper, 9, true, Align.Center);
}
/** A button's word, centred on its face beside the key's chip. */
export function pillWord(c: Context, r: Rect, word: string, size: number, lift: number, keyRoom: number, side: 1 | -1, ink?: Color, dy = 0, h = 0): void {
  const face = new Rect(side > 0 ? r.x : r.x + keyRoom, r.y + lift + dy, r.w - keyRoom, h || r.h);
  c.text(face, word, ink ?? c.theme().ink, size, true, Align.Center);
}
/**
 * Plain words over any ground with no board behind them: dark ink edged by a one-pixel line of the paper's light, so
 * they read on grass, sand, snow and the dark alike.
 */
export function edgedText(c: Context, r: Rect, text: string, size: number, bold: boolean, align: Align, ink?: Color): void {
  const t = c.theme(),
    lit = t.paper;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]])
    c.text(new Rect(r.x + dx, r.y + dy, r.w, r.h), text, lit, size, bold, align);
  c.text(r, text, ink ?? t.ink, size, bold, align);
}
