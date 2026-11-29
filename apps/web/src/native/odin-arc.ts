// Odin's controls stand in a gentle arc beside him, where his hand is, instead of a dock at the foot of the screen.
// The user, 2026-11-29: "remove the buttons. The bottom buttons, the bottom UI. Just make the buttons come up to the
// right of Odin, like an interface, with their shortcut keys, in a slightly curved arc."
//
// The arc is a segment of a circle round him, from his upper right to his lower right, Act at its middle at the
// height of his hand; the kinds of tree child stand on a second, smaller arc outside its upper part. It follows where
// he is drawn (`shownPosition`) at a fixed size on screen, and swings to his left where the right side has no room or
// would cover the top bar's panels, a site's needs or the edge of the screen. Panels open beside it (`panelBeside`).
import { Align, EventType, Rect, tag, tone, litPlane, type Color, type Context, type State } from '../../../../packages/native-ui/src';
import { point, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { openTypes } from '../../../../packages/engine/src/odin-perks';
import { clamp } from '../../../../packages/engine/src/numeric';
import type { GameAppState } from './game-app-state';
import { shownPosition } from './presented-motion';
import { siteNeedsRects } from './site-needs-tag';
import { topBarInset, topBarSize, touchHudTop } from './mobile-layout';

export type ArcSlot = 'build' | 'inventory' | 'act' | 'call' | 'post' | 'fewer' | 'more';
/** Top to bottom: what is opened, then what is done, then the band. */
export const arcSlots: readonly ArcSlot[] = ['build', 'inventory', 'act', 'call', 'post', 'fewer', 'more'];
export interface Disc {
  x: number;
  y: number;
  d: number;
}
export interface ArcLayout {
  /** 1 on Odin's right, -1 swung to his left. */
  side: 1 | -1;
  discs: Record<ArcSlot, Disc>;
  kinds: Disc[];
  /** Everything the arc covers, its chips and the share's count included. */
  box: Rect;
  /** Odin and his mana bar, which the arc never covers. */
  body: Rect;
  /** Where the share's count stands: outside the fewer and more tiles. */
  count: Rect;
  /** Odin's level and the tree children: outside Call and Post, or over the arc's head where that has no room. */
  chip: Rect;
  /** On touch: the small tile that shows and hides the arc, outside Act. */
  handle: Disc | null;
}
export type ArcApp = Pick<
  GameAppState,
  'town' | 'touchMode' | 'viewWidth' | 'viewHeight' | 'camera' | 'questBounds' | 'timeExpanded' | 'timePanelBounds' | 'context' | 'renderer'
> & { toScreen(at: Point): Point };

/**
 * Sizes on screen whatever the zoom. Tiles a finger's size on touch (44 at least, Act 64 at least). The radius keeps
 * the arc gentle where there is height for it: about 70 degrees on a desktop, 90 on a phone held upright; on a phone
 * held sideways it bends more so that its seven tiles fit between the top bar and the foot of the screen.
 */
export const arcRules = {
  desk: { tile: 40, act: 58, kind: 34, gap: 7, radius: 260 },
  touch: { tile: 48, act: 68, kind: 44, gap: 6, radius: 240 },
  short: { tile: 44, act: 64, kind: 44, gap: 4, radius: 170 },
  /** Between Odin (and his mana bar) and the arc's inner edge. */
  clear: 14,
  /** A pointer this near the arc brings it to full strength; otherwise it stands a little quieter. */
  near: 56,
  quiet: 0.74,
  /** The share's count beside its two tiles. */
  count: { w: 76, h: 22 },
  /** Odin's level and the tree children, two cells on one small board. */
  chip: { desk: { w: 176, h: 36 }, touch: { w: 140, h: 44 } },
  /** The touch handle that shows and hides the arc. */
  handle: 44,
};
const sizes = (app: Pick<GameAppState, 'touchMode' | 'viewHeight'>) =>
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
/** The band the arc keeps to: under the top bar, above the foot of the screen. */
function band(app: ArcApp): { top: number; bottom: number } {
  return { top: topBarInset + topBarSize(app.touchMode) + 8, bottom: app.viewHeight - 8 };
}
/** What the arc keeps off: the quests, the speeds' panel, a fight's banners and the needs of sites near Odin. */
function keepOff(app: ArcApp): Rect[] {
  const out: Rect[] = [];
  if (app.questBounds.w > 0) out.push(app.questBounds);
  if (app.timeExpanded && app.timePanelBounds.w > 0) out.push(app.timePanelBounds);
  // A fight's banners under the top bar (a roused guardian, the game stopped for it) keep their buttons free.
  out.push(...app.context.controlBounds('auto-pause', 'guardian-status'));
  out.push(...siteNeedsRects(app));
  return out;
}
function place(app: ArcApp, feet: Point, side: 1 | -1, chipAtHead: boolean): ArcLayout {
  const s = sizes(app),
    body = odinBody(app, feet),
    hand = feet.y - 0.5 * Math.max(24, 34 * app.camera.zoom),
    { top, bottom } = band(app),
    diameters = arcSlots.map((slot) => (slot === 'act' ? s.act : s.tile)),
    along: number[] = [];
  let run = 0;
  for (const d of diameters) {
    along.push(run + d / 2);
    run += d + s.gap;
  }
  // Act stands at the middle of the arc, level with his hand; the rest by their length along it.
  const angles = along.map((at) => (at - along[2]) / s.radius),
    lows = angles.map((a, i) => s.radius * Math.sin(a) - diameters[i] / 2),
    highs = angles.map((a, i) => s.radius * Math.sin(a) + diameters[i] / 2),
    cy = Math.max(top - Math.min(...lows), Math.min(hand, bottom - Math.max(...highs))),
    edge = side > 0 ? body.x + body.w : body.x,
    at = (cx: number) =>
      // Whole pixels: a tile's bounds stay exactly its size once clipped to the screen.
      angles.map((a, i) => ({ x: Math.round(cx + side * s.radius * Math.cos(a)), y: Math.round(cy + s.radius * Math.sin(a)), d: diameters[i] }));
  // The circle's middle lies behind him; it moves out until no tile comes nearer him than `clear`.
  let cx = edge + side * (arcRules.clear + s.act / 2 - s.radius),
    discs = at(cx);
  const near = body.inset(-arcRules.clear);
  for (let k = 0; k < 120 && discs.some((d) => meet(discRect(d), near) > 0); ++k) discs = at((cx += side * 3));
  const outer = s.radius + s.act / 2 + s.gap + s.kind / 2 + (app.touchMode ? 0 : 6),
    types = openTypes(app.town).length,
    kinds: Disc[] = [];
  if (types > 1) {
    // The lowest kind stands clear above Act's tag (on touch, the handle); the others go up from it.
    const lowest = Math.asin(clamp(-((app.touchMode ? arcRules.handle / 2 : 14) + s.kind / 2 + 4) / outer, -1, 1));
    for (let i = 0; i < types; ++i) {
      const a = lowest - ((types - 1 - i) * (s.kind + s.gap)) / outer;
      kinds.push({ x: Math.round(cx + side * outer * Math.cos(a)), y: Math.round(cy + outer * Math.sin(a)), d: s.kind });
    }
  }
  const fewer = discs[5],
    more = discs[6],
    pad = s.tile / 2 + (app.touchMode ? 6 : 14),
    count = new Rect(
      side > 0 ? Math.max(fewer.x, more.x) + pad : Math.min(fewer.x, more.x) - pad - arcRules.count.w,
      (fewer.y + more.y) / 2 - arcRules.count.h / 2,
      arcRules.count.w,
      arcRules.count.h,
    ),
    act = discs[2],
    handle = app.touchMode
      ? { x: act.x + side * (s.act / 2 + 6 + arcRules.handle / 2), y: act.y, d: arcRules.handle }
      : null,
    size = app.touchMode ? arcRules.chip.touch : arcRules.chip.desk,
    call = discs[3],
    post = discs[4],
    head = discs[0],
    chip = chipAtHead
      ? new Rect(
          clamp(head.x - size.w / 2 + (side * size.w) / 4, 4, Math.max(4, app.viewWidth - 4 - size.w)),
          Math.min(head.y - head.d / 2, ...kinds.map((k) => k.y - k.d / 2)) - 8 - size.h,
          size.w,
          size.h,
        )
      : new Rect(
          side > 0 ? Math.max(call.x, post.x) + pad : Math.min(call.x, post.x) - pad - size.w,
          (call.y + post.y) / 2 - size.h / 2,
          size.w,
          size.h,
        ),
    rects = [...discs.map(discRect), ...kinds.map(discRect), count, chip, ...(handle ? [discRect(handle)] : [])];
  return {
    side,
    discs: Object.fromEntries(arcSlots.map((slot, i) => [slot, discs[i]])) as Record<ArcSlot, Disc>,
    kinds,
    box: union(rects).inset(app.touchMode ? -2 : -8),
    body,
    count,
    chip,
    handle,
  };
}
/** How badly a layout fits: what of it lies off the screen or over what it keeps off. */
function misfit(app: ArcApp, layout: ArcLayout, avoid: Rect[]): number {
  const screen = new Rect(4, 0, app.viewWidth - 8, app.viewHeight),
    pieces = [
      ...Object.values(layout.discs).map(discRect),
      ...layout.kinds.map(discRect),
      layout.count,
      layout.chip,
      ...(layout.handle ? [discRect(layout.handle)] : []),
    ];
  let sum = 0;
  // The chip and the count never lie over a tile.
  for (const own of [layout.chip, layout.count])
    for (const r of pieces) if (r !== own && r !== layout.chip && r !== layout.count) sum += 2 * meet(own, r);
  for (const r of pieces) {
    sum += 4 * (area(r) - meet(r, screen));
    for (const a of avoid) sum += meet(r, a);
  }
  return Math.max(0, sum);
}
// The arc as drawn and the arc at rest each keep their own side, so neither unsettles the other.
const sides = new WeakMap<object, { side: 1 | -1; head: boolean }>(),
  restSides = new WeakMap<object, { side: 1 | -1; head: boolean }>();
const shown = new WeakMap<object, ArcLayout>();
/**
 * The arc about Odin's feet at `feet`: as it stood last while that still fits, else the best of its two sides with the
 * level chip beside Call and Post or over its head.
 */
export function arcAt(app: ArcApp, feet: Point, also: Rect[] = [], rest = false): ArcLayout {
  const memory = rest ? restSides : sides;
  const avoid = [...keepOff(app), ...also];
  // At his right wherever it fits whole, the chip beside Call and Post, else over the arc's head.
  for (const head of [false, true]) {
    const right = place(app, feet, 1, head);
    if (misfit(app, right, avoid) < 1) {
      memory.set(app.town, { side: 1, head });
      return right;
    }
  }
  const last = memory.get(app.town) ?? { side: 1, head: false },
    kept = place(app, feet, last.side, last.head),
    keptMisfit = misfit(app, kept, avoid);
  if (keptMisfit < 1) return kept;
  let pick = kept,
    least = keptMisfit;
  for (const side of [1, -1] as const)
    for (const head of [false, true]) {
      if (side === last.side && head === last.head) continue;
      const other = place(app, feet, side, head),
        m = misfit(app, other, avoid);
      // Another way must be clearly better, so the arc does not hop back and forth at the edge of fitting.
      if (m < least * 0.5) [pick, least] = [other, m];
    }
  memory.set(app.town, { side: pick.side, head: pick.chip.y + pick.chip.h <= pick.discs.build.y });
  return pick;
}
/** Odin's feet on screen as drawn, the position the view and his tags follow. */
export function odinFeet(app: ArcApp): Point | null {
  const odin = odinOf(app.town);
  if (!odin) return null;
  const at = app.toScreen(shownPosition(app.town, odin));
  return point(Math.round(at.x), Math.round(at.y));
}
/** Where Odin stands on screen once the view has caught up with him: steady, for the panels beside the arc. */
export function restFeet(app: Pick<GameAppState, 'camera' | 'viewWidth' | 'viewHeight'>): Point {
  const at = app.camera.toScreen(point(app.camera.x, app.camera.y + 32), app.viewWidth, app.viewHeight);
  return point(Math.round(at.x), Math.round(at.y));
}
/**
 * This frame's arc as drawn, kept for what points at its tiles (a chosen card, a panel opening from a tile); `also`
 * is more for it to keep off (the joystick under the left thumb).
 */
export function arcShown(app: ArcApp, also: Rect[] = []): ArcLayout | null {
  const feet = odinFeet(app);
  if (!feet) return null;
  const layout = arcAt(app, feet, also);
  shown.set(app.town, layout);
  return layout;
}
export const lastArc = (app: Pick<GameAppState, 'town'>): ArcLayout | null => shown.get(app.town) ?? null;
/** A tile of the arc at rest, for a panel to open out of. */
export function restTile(app: ArcApp, slot: ArcSlot): Rect {
  return discRect(arcAt(app, restFeet(app), [], true).discs[slot]);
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

export interface DiscState extends State {
  /** How far the face's middle stands from the disc's middle. */
  lift: number;
}
/** A round raised tile: a face over its shaded thickness, lit along the top; it sinks when pressed. */
export function discTile(
  c: Context,
  id: string,
  disc: Disc,
  run: () => void,
  look: { enabled?: boolean; lit?: boolean } = {},
): DiscState {
  const enabled = look.enabled ?? true,
    state = c.control(
      id,
      discRect(disc),
      (event) => {
        if (event.type === EventType.Activate) run();
      },
      enabled,
    ),
    hover = c.animate(id + '/hover', enabled && (state.hovered || state.focused) ? 1 : 0, 0.12),
    press = c.animate(id + '/press', enabled && state.pressed ? 1 : 0, 0.08);
  return { ...state, lift: discFace(c, disc, look.lit ?? false, enabled, hover, press) };
}
/** Paints a round raised tile; the face's middle is returned as its offset from the disc's middle. */
export function discFace(c: Context, disc: Disc, lit: boolean, enabled = true, hover = 0, press = 0): number {
  const t = c.theme(),
    lip = disc.d >= 56 ? 4 : 3,
    sink = press * (lip - 1),
    r = disc.d / 2 - lip / 2,
    base: Color = lit ? t.accent : t.raised,
    fill = !enabled ? tone(t.surface, t.dusk, 0.12) : tone(base, tone(base, t.light, 0.16), hover),
    shine = enabled && hover > 0 ? tone(litPlane(t, fill), t.accent, hover * 0.7) : litPlane(t, fill, enabled ? 0.2 : 0.08),
    edge = tone(fill, t.dusk, 0.46),
    face = disc.y - lip / 2 + sink,
    bevel = Math.min(1.6, Math.max(0.5, lip - sink));
  c.paint(JSON.stringify(['disc', disc, fill, shine, edge, sink]), () => {
    const scene = new c.tvg.Scene(),
      circle = (y: number, radius: number, color: Color) => {
        const shape = new c.tvg.Shape().appendCircle(disc.x, y, radius, radius).fill(color.r, color.g, color.b, color.a);
        scene.add(shape);
        shape.dispose();
      };
    circle(disc.y + lip / 2, r, edge);
    circle(face, r, shine);
    circle(face + bevel, r - 0.4, fill);
    return scene;
  });
  return face - disc.y + bevel / 2;
}
/** A key's letter on a small chip of paper at a tile's rim, down and outward. */
export function keyChip(c: Context, disc: Disc, side: 1 | -1, key: string): void {
  const t = c.theme(),
    reach = disc.d / 2 - 2,
    x = disc.x + side * reach * 0.72,
    y = disc.y + reach * 0.72,
    r = new Rect(Math.round(x - 7), Math.round(y - 7), 14, 14);
  tag(c, r, { cut: 2, lip: 1 });
  c.text(r, key, t.ink, 9, true, Align.Center);
}
/** A word or two on paper beside a tile, outward; kept on the screen. */
export function sideTag(c: Context, disc: Disc, side: 1 | -1, text: string, width: number, size = 13, below = 0): Rect {
  const w = c.textWidth(text, size, true) + 16,
    h = size + 11,
    out = disc.d / 2 + 8,
    x = side > 0 ? disc.x + out : disc.x - out - w,
    r = new Rect(Math.round(clamp(x, 8, Math.max(8, width - w - 8))), Math.round(disc.y - h / 2 + below), w, h);
  tag(c, r);
  c.text(r, text, t(c).ink, size, true, Align.Center);
  return r;
}
const t = (c: Context) => c.theme();
