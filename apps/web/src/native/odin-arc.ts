// Odin's controls stand in a gentle arc beside him, where his hand is, instead of a dock at the foot of the screen.
// The user, 2026-11-29: "remove the buttons. The bottom buttons, the bottom UI. Just make the buttons come up to the
// right of Odin, like an interface, with their shortcut keys, in a slightly curved arc."
// The user, then (2026-11-30): "No icons: just unify them as white buttons. And delete the F/G buttons, and replace
// adjusting the units with a slider. And in the UI, Odin's level stats just as text: text without a background."
//
// The arc is a column of white buttons bent along a circle round him, from his upper right to his lower right, Act at
// the height of his hand, his stats as plain text over its head and the share's slider at its foot; the kinds of tree
// child stand in a column of their own beside it. It follows where he is drawn (`shownPosition`) at a fixed size on
// screen, always at his right as the player sees it (the user, 2026-11-30: "Make it always come on the right as the
// player sees it."): where the right has no room it is pushed in from the screen's edge, never swung to his left; only
// the kinds' column may stand on his other side. Windows open beside it (`panelBeside`), on touch at the foot of the
// screen.
import { Align, EventType, Rect, tone, litPlane, type Color, type Context, type State } from '../../../../packages/native-ui/src';
import { palette } from '../../../../packages/content/src/midgard-palette';
import { point, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { openTypes } from '../../../../packages/engine/src/odin-perks';
import { clamp } from '../../../../packages/engine/src/numeric';
import type { GameAppState } from './game-app-state';
import { shownPosition } from './presented-motion';
import { sheetOf } from './panel-places';
import { sproutTally } from './tree-born-hud';
import { topBarInset, topBarSize, touchHudTop } from './mobile-layout';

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
  /** 1 on Odin's right, -1 swung to his left. */
  side: 1 | -1;
  /** The white buttons, each its word. */
  tiles: Record<ArcSlot, Rect>;
  /** The share's slider: its stops along `track`, its words above it in the rest of the rect. */
  slider: Rect;
  track: Rect;
  kinds: Rect[];
  /** Odin's level, the tree children against their room, who follows and who works: plain text over the arc's head. */
  stats: Rect;
  /** On touch: the button that shows and hides the arc, right under Act. */
  handle: Rect | null;
  /** Everything the arc covers. */
  box: Rect;
  /** Odin and his mana bar, which the arc never covers. */
  body: Rect;
}
export type ArcApp = Pick<
  GameAppState,
  'town' | 'touchMode' | 'viewWidth' | 'viewHeight' | 'camera' | 'timeExpanded' | 'timePanelBounds' | 'context' | 'renderer'
> & { toScreen(at: Point): Point };

/**
 * Sizes on screen whatever the zoom. White pills a finger's height on touch (44; Act taller and at least 64 wide). The
 * rows stand stacked, each pushed out along a circle round Odin so the column bends gently past him: a long radius
 * where there is height, a shorter one on a phone held sideways.
 */
export const arcRules = {
  desk: { tile: 30, act: 44, kind: 44, gap: 6, font: 13, actFont: 15, line: 16, pad: 12, key: 18, radius: 260, slider: 150, track: 26 },
  touch: { tile: 44, act: 56, kind: 52, gap: 6, font: 14, actFont: 15, line: 17, pad: 14, key: 0, radius: 240, slider: 140, track: 44 },
  short: { tile: 44, act: 52, kind: 44, gap: 4, font: 14, actFont: 15, line: 16, pad: 14, key: 0, radius: 200, slider: 140, track: 44 },
  /** Between Odin (and his mana bar) and the arc's inner edge. */
  clear: 14,
  /** A pointer this near the arc brings it to full strength; otherwise it stands a little quieter. */
  near: 56,
  quiet: 0.8,
  /** The least width of a touch Act. */
  actWidth: 64,
};
/** Every word Act can show, measured once so its button does not change width as Odin walks. */
const actWords = ['Act', 'Attack', 'Build', 'Repair', 'Dig', 'Open', 'Give life', 'Fell', 'Mine', 'Gather', 'Hunt'];
const kindWords = ['worker', 'warrior', 'archer', 'mage', 'breaker'];
export const arcWords = { build: 'Build', inventory: 'Inventory', handle: 'Menu' } as const;
export const arcSize = (app: Pick<GameAppState, 'touchMode' | 'viewHeight'>) =>
  app.touchMode ? (app.viewHeight < 500 ? arcRules.short : arcRules.touch) : arcRules.desk;
export const discRect = (d: Disc): Rect => new Rect(d.x - d.d / 2, d.y - d.d / 2, d.d, d.d);
const area = (r: Rect): number => r.w * r.h;
const meet = (a: Rect, b: Rect): number => area(a.intersect(b));
function union(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x)),
    y = Math.min(...rects.map((r) => r.y));
  return new Rect(x, y, Math.max(...rects.map((r) => r.x + r.w)) - x, Math.max(...rects.map((r) => r.y + r.h)) - y);
}
/** Odin standing at `feet` on screen, with his mana bar at his left. */
export function odinBody(app: Pick<GameAppState, 'camera'>, feet: Point): Rect {
  const zoom = app.camera.zoom,
    tall = Math.max(24, 34 * zoom),
    half = Math.max(12, 0.34 * tall),
    left = Math.max(half, Math.max(12, 9 * zoom) + 10);
  return new Rect(feet.x - left, feet.y - tall * 1.12, left + half, tall * 1.12 + 6);
}
/** The band the arc keeps to: under the top bar, above the foot of the screen or the sheet standing there. */
function band(app: ArcApp): { top: number; bottom: number } {
  // On touch a sheet at the foot of the screen is the arc's floor.
  const sheet = app.touchMode ? sheetOf(app) : null;
  return { top: topBarInset + topBarSize(app.touchMode) + 8, bottom: (sheet ? sheet.y : app.viewHeight) - 8 };
}
/** What the arc keeps off: the speeds' panel, a fight's banners and, on touch, the sheet. */
function keepOff(app: ArcApp): Rect[] {
  const out: Rect[] = [];
  if (app.timeExpanded && app.timePanelBounds.w > 0) out.push(app.timePanelBounds);
  // A fight's banners under the top bar (a roused guardian, the game stopped for it) keep their buttons free.
  out.push(...app.context.controlBounds('auto-pause', 'guardian-status'));
  // On touch the sheet along the foot of the screen, so Act and the arc stay above it.
  const sheet = app.touchMode ? sheetOf(app) : null;
  if (sheet) out.push(sheet);
  return out;
}
/** The two lines of Odin's stats, for measuring and drawing alike. */
export function statsLines(town: GameAppState['town']): string[] {
  const odin = odinOf(town);
  return [`Odin · Level ${odin?.level ?? 1}`, `Tree children ${sproutTally(town)}`];
}
/** A pill's width for its word: the word, its padding and, with a mouse, its key's chip. */
function pillWidth(c: Context, words: string[], size: number, s: ReturnType<typeof arcSize>, least = 0): number {
  return Math.ceil(Math.max(least, ...words.map((word) => c.textWidth(word, size, true))) + 2 * s.pad + s.key);
}
/**
 * The arc about Odin's feet: on `side` of him, its kinds outside it or `kindsAcross` on his other side. `collapsed`
 * keeps only Act and the touch handle (a sheet is open on touch).
 */
function place(app: ArcApp, feet: Point, side: 1 | -1, kindsAcross: boolean, collapsed = false): ArcLayout {
  const s = arcSize(app),
    c = app.context,
    touch = app.touchMode,
    body = odinBody(app, feet),
    hand = feet.y - 0.5 * Math.max(24, 34 * app.camera.zoom),
    { top, bottom } = band(app),
    stats = statsLines(app.town),
    statsW = Math.ceil(Math.max(...stats.map((line) => c.textWidth(line, 13, true)))) + 4,
    statsH = stats.length * s.line,
    // The act's verb on its first line and, for Give life, the kind on a second.
    actW = Math.max(touch ? arcRules.actWidth : 0, pillWidth(c, actWords, s.actFont, s, Math.max(...kindWords.map((k) => c.textWidth(k, s.font, true))))),
    handleW = touch ? pillWidth(c, [arcWords.handle], s.font, s) : 0,
    sliderH = s.track + s.line,
    // Rows from the top: the stats, Build, Inventory, Act, on touch the handle right under Act (or, where the column
    // would not fit between the top bar and the foot of a short screen, beside Act), the slider.
    rowsOf = (paired: boolean): { h: number; widths: number[] }[] =>
      [
        { h: statsH, widths: [statsW] },
        { h: s.tile, widths: [pillWidth(c, [arcWords.build], s.font, s)] },
        { h: s.tile, widths: [pillWidth(c, [arcWords.inventory], s.font, s)] },
        { h: s.act, widths: paired ? [actW, handleW] : [actW] },
        ...(touch ? [paired ? { h: 0, widths: [0] } : { h: s.tile, widths: [handleW] }] : []),
        { h: sliderH, widths: [s.slider] },
      ]
        // Collapsed, every row but Act's and the handle's takes no room.
        .map((row, i) => (collapsed && i !== 3 && i !== 4 ? { h: 0, widths: row.widths.map(() => 0) } : row)),
    heightOf = (rows: { h: number }[]) => rows.reduce((sum, row) => sum + row.h + (row.h ? s.gap : 0), 0) - s.gap,
    paired = touch && heightOf(rowsOf(false)) > bottom - top,
    rows = rowsOf(paired),
    tops: number[] = [];
  let run = 0;
  for (const row of rows) {
    tops.push(run);
    run += row.h + (row.h ? s.gap : 0);
  }
  const actMiddle = tops[3] + rows[3].h / 2,
    height = run - s.gap,
    // Act level with his hand, the whole kept between the top bar and the foot of the screen.
    y0 = Math.max(top, Math.min(hand - actMiddle, bottom - height)),
    cy = y0 + actMiddle,
    edge = side > 0 ? body.x + body.w : body.x,
    lay = (cx: number) =>
      rows.map((row, i) => {
        const y = y0 + tops[i],
          dy = Math.min(s.radius, Math.abs(y + row.h / 2 - cy)),
          inner = Math.round(cx + side * Math.sqrt(s.radius * s.radius - dy * dy));
        let at = inner;
        return row.widths.map((w) => {
          const r = new Rect(side > 0 ? at : at - w, y, w, row.h);
          at += side * (w + s.gap);
          return r;
        });
      });
  // The circle's middle lies behind him; it moves out until no row comes nearer him than `clear`.
  let cx = edge + side * (arcRules.clear - s.radius),
    laid = lay(cx);
  const near = body.inset(-arcRules.clear),
    real = () => laid.flat().filter((r) => r.w > 0 && r.h > 0);
  for (let k = 0; k < 160 && real().some((r) => meet(r, near) > 0); ++k) laid = lay((cx += side * 3));
  // Past the screen's right edge it is pushed in whole, nearer him, rather than swung to his other side.
  const over = side > 0 ? Math.max(0, ...real().map((r) => r.x + r.w)) - (app.viewWidth - 4) : 0;
  if (over > 0) laid = lay((cx -= over));
  const flat = real(),
    types = collapsed ? 0 : openTypes(app.town).length,
    kinds: Rect[] = [];
  if (types > 1) {
    // The kinds stand in a column of their own, level with the arc's buttons: outside them, or on Odin's other side.
    // Each is a round tile with the picture of its kind (`kindPicture`), as wide as it is tall.
    const w = s.kind,
      tall = types * s.kind + (types - 1) * s.gap,
      middle = (laid[1][0].y + laid[3][0].y + laid[3][0].h) / 2,
      y = Math.max(top, Math.min(middle - tall / 2, bottom - tall)),
      reach = (from: number, to: number) => flat.filter((r) => r.y < to && r.y + r.h > from),
      x = kindsAcross
        ? side > 0
          ? body.x - arcRules.clear - w
          : body.x + body.w + arcRules.clear
        : side > 0
          ? Math.max(...reach(y, y + tall).map((r) => r.x + r.w)) + s.gap * 2
          : Math.min(...reach(y, y + tall).map((r) => r.x)) - s.gap * 2 - w;
    for (let i = 0; i < types; ++i) kinds.push(new Rect(Math.round(x), Math.round(y + i * (s.kind + s.gap)), w, s.kind));
  }
  const slider = laid[rows.length - 1][0],
    track = new Rect(slider.x, slider.y + s.line, slider.w, s.track);
  return {
    side,
    tiles: { build: laid[1][0], inventory: laid[2][0], act: laid[3][0] },
    slider,
    track,
    kinds,
    stats: laid[0][0],
    handle: touch ? (paired ? laid[3][1] : laid[4][0]) : null,
    box: union([...flat, ...kinds]).inset(touch ? -2 : -8),
    body,
  };
}
/** How badly a layout fits: what of it lies off the screen or over what it keeps off. */
function misfit(app: ArcApp, layout: ArcLayout, avoid: Rect[]): number {
  const screen = new Rect(4, 0, app.viewWidth - 8, app.viewHeight),
    pieces = [...Object.values(layout.tiles), layout.slider, layout.stats, ...layout.kinds, ...(layout.handle ? [layout.handle] : [])].filter(
      (r) => r.w > 0 && r.h > 0,
    );
  let sum = 0;
  for (const r of pieces) {
    sum += 4 * (area(r) - meet(r, screen));
    for (const a of avoid) sum += meet(r, a);
    sum += 4 * meet(r, layout.body);
  }
  return Math.max(0, sum);
}
// The arc as drawn and the arc at rest each keep where their kinds stood, so neither unsettles the other.
const sides = new WeakMap<object, boolean>(),
  restSides = new WeakMap<object, boolean>();
const shown = new WeakMap<object, ArcLayout>();
/**
 * The arc about Odin's feet at `feet`, always on his right as the player sees it. Only its kinds' column moves: outside
 * the arc wherever that fits whole, else where it stood last while that still fits, else across on his other side when
 * that is clearly better.
 */
export function arcAt(app: ArcApp, feet: Point, also: Rect[] = [], rest = false, collapsed = false): ArcLayout {
  const memory = rest ? restSides : sides,
    avoid = [...keepOff(app), ...also],
    outside = place(app, feet, 1, false, collapsed);
  if (misfit(app, outside, avoid) < 1) {
    memory.set(app.town, false);
    return outside;
  }
  const last = memory.get(app.town) ?? false,
    kept = last ? place(app, feet, 1, true, collapsed) : outside,
    keptMisfit = misfit(app, kept, avoid);
  if (keptMisfit < 1) return kept;
  const other = last ? outside : place(app, feet, 1, true, collapsed);
  // The other place must be clearly better, so the column does not hop back and forth at the edge of fitting.
  if (misfit(app, other, avoid) < keptMisfit * 0.5) {
    memory.set(app.town, !last);
    return other;
  }
  return kept;
}
/**
 * How far right of Odin, in screen pixels, the middle of the view stands: on touch in portrait, half the way from him to
 * the middle of his buttons, so he stands left of the screen's middle and the buttons have room at his right (the user,
 * 2026-11-30: "in portrait the space is narrow, so make the camera's centre not Odin but between Odin and the
 * interface."). The same whether the buttons are shown or hidden, so showing them never moves the view. Nothing on
 * landscape or a desktop, where the right half of the screen has room for them.
 */
export function viewLead(app: ArcApp): number {
  if (!app.touchMode || app.viewHeight <= app.viewWidth || !odinOf(app.town)) return 0;
  // Laid about feet at the screen's left edge, where nothing pushes it in: its own width from him.
  const feet = point(0, Math.round(app.viewHeight / 2)),
    a = place(app, feet, 1, false),
    pieces = [...Object.values(a.tiles), a.slider, a.stats, ...(a.handle ? [a.handle] : [])].filter((r) => r.w > 0),
    box = union(pieces);
  return Math.max(0, Math.round((box.x + box.w / 2 - feet.x) / 2));
}
/** Odin's feet on screen as drawn, the position the view and his tags follow. */
export function odinFeet(app: ArcApp): Point | null {
  const odin = odinOf(app.town);
  if (!odin) return null;
  const at = app.toScreen(shownPosition(app.town, odin));
  return point(Math.round(at.x), Math.round(at.y));
}
/** Where Odin stands on screen once the view has caught up with him: steady, for the panels beside the arc. */
export function restFeet(app: ArcApp): Point {
  const at = app.camera.toScreen(point(app.camera.x, app.camera.y + 32), app.viewWidth, app.viewHeight);
  return point(Math.round(at.x) - viewLead(app), Math.round(at.y));
}
/**
 * This frame's arc as drawn, kept for what points at its tiles (a chosen card, a panel opening from a tile); `also`
 * is more for it to keep off (the joystick under the left thumb).
 */
export function arcShown(app: ArcApp, also: Rect[] = [], collapsed = false): ArcLayout | null {
  const feet = odinFeet(app);
  if (!feet) return null;
  const layout = arcAt(app, feet, also, false, collapsed);
  shown.set(app.town, layout);
  return layout;
}
export const lastArc = (app: Pick<GameAppState, 'town'>): ArcLayout | null => shown.get(app.town) ?? null;
/** A tile of the arc at rest, for a panel to open out of. */
export function restTile(app: ArcApp, slot: ArcSlot): Rect {
  return arcAt(app, restFeet(app), [], true).tiles[slot];
}
/**
 * Where a window the player has never moved first opens with a mouse: at the foot of the screen in the middle, as on
 * touch (the user, 2026-11-30: "Make the build and inventory interface come up at the bottom centre... that is, the
 * place of the first opening."). Where that would cover Odin it opens beside the arc instead.
 */
export function panelAtFoot(app: ArcApp, w: number, h: number): Rect {
  const r = new Rect(Math.round((app.viewWidth - w) / 2), Math.round(Math.max(8, app.viewHeight - 12 - h)), w, h);
  return meet(r, odinBody(app, restFeet(app))) > 0 ? panelBeside(app, w, h) : r;
}
/**
 * A panel of `w` by `h` beside the arc at rest: outside it where there is room, else on Odin's other side, else over
 * his head, else at the top; clamped to the screen and never at its foot.
 */
export function panelBeside(app: ArcApp, w: number, h: number): Rect {
  const arc = arcAt(app, restFeet(app), [], true),
    W = app.viewWidth,
    top = app.touchMode ? touchHudTop(W, app.timeExpanded) + topBarSize(true) + 8 : topBarInset + topBarSize(false) + 12,
    bottom = app.viewHeight - 12,
    middle = arc.body.y + arc.body.h * 0.55,
    y = clamp(middle - h / 2, top, Math.max(top, bottom - h)),
    centred = clamp(arc.body.x + arc.body.w / 2 - w / 2, 12, Math.max(12, W - 12 - w)),
    outside = arc.side > 0 ? arc.box.x + arc.box.w + 14 : arc.box.x - 14 - w,
    across = arc.side > 0 ? arc.body.x - 14 - w : arc.body.x + arc.body.w + 14,
    candidates = [
      new Rect(outside, y, w, h),
      new Rect(across, y, w, h),
      new Rect(centred, clamp(arc.body.y - 12 - h, top, Math.max(top, bottom - h)), w, h),
      new Rect(centred, top, w, h),
    ],
    screen = new Rect(12, top, W - 24, Math.max(1, bottom - top)),
    avoid = keepOff(app),
    cost = (r: Rect) =>
      8 * (area(r) - meet(r, screen)) + 3 * meet(r, arc.box) + 3 * meet(r, arc.body) + avoid.reduce((sum, a) => sum + meet(r, a), 0);
  let best = candidates[0],
    least = cost(best);
  for (const r of candidates.slice(1)) {
    const c = cost(r);
    if (c < least) [best, least] = [r, c];
  }
  return new Rect(
    clamp(best.x, 12, Math.max(12, W - 12 - w)),
    clamp(best.y, Math.min(top, Math.max(0, bottom - h)), Math.max(0, bottom - h)),
    w,
    h,
  );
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
  look: { enabled?: boolean; marked?: boolean } = {},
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
  return { ...state, lift: pillFace(c, r, look.marked ?? false, enabled, hover, press) };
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
/** A key's letter on a small dark chip at a white button's outer end. */
export function keyChip(c: Context, r: Rect, side: 1 | -1, key: string, lift = 0): void {
  const t = c.theme(),
    size = 14,
    x = side > 0 ? r.x + r.w - 8 - size : r.x + 8,
    chip = new Rect(Math.round(x), Math.round(r.y + r.h / 2 + lift - size / 2), size, size);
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
