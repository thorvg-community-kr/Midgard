import { runOver } from '../../../../packages/engine/src/gate-seals';
// The guide on screen: one card at a time, standing over Odin's head wherever he is, and the Log of everything that
// has happened so far.
import { localeRevision, translate } from '../../../../packages/localization/src/index';
import { windowBackdrop } from './hud-window';
import { Align, ButtonStyle, EventType, Rect, board, button, frame, groove, tag } from '../../../../packages/native-ui/src';
import { clamp, f32 } from '../../../../packages/engine/src/numeric';
import { toolStructure, type Tool } from '../../../../packages/engine/src/game-tools';
import { describe, structureSpec } from '../../../../packages/engine/src/building-catalog';
import { constructionIcon } from '../../../../packages/native-renderer/src/construction-icon';
import { buildingAppearanceRevision } from '../../../../packages/native-renderer/src/building-assets';
import type { GameHudApp } from './game-hud-contract';
import { wrapText } from './game-progress-hud';
import { hudPaint } from './hud-paint';
import { toolInfo, toolName } from './build-menu-tools';
import {
  dismissGuideCard,
  guideRules,
  guideShow,
  guideTimeline,
  toggleGuideLog,
  unlockOf,
  type GuideCard,
  type GuideEntry,
} from './game-guide';
import { fill, guideMoment, line, type Line } from './guide-moments';
import { guidePreferences, setGuidePreference } from './guide-preferences';
import { noticeMark, noticeTone, type NoticeRecord } from './notice-toast';
import { lastArc, odinBody, odinFeet } from './odin-arc';
import { openWindows, topBand } from './game-windows';
import { drawerTop } from './odin-drawer';
import { keysShown } from './key-words';

const sentence = (value: Line) => translate(fill(value));
const paragraph = (lines: readonly Line[]) => lines.map(sentence).join(' ');
function titleOf(entry: GuideEntry): Line {
  return guideMoment(entry.key)?.title ?? entry.key;
}
// Texts follow from the rules alone, so their wrapping is kept until the language or the width changes.
const wrapped = new Map<string, string[]>();
function bodyRows(app: GameHudApp, entry: GuideEntry, width: number, lines: number): string[] {
  const key = `${entry.key}|${localeRevision()}|${width}|${lines}|${keysShown(app)}`;
  let rows = wrapped.get(key);
  if (!rows) {
    if (wrapped.size > 400) wrapped.clear();
    rows = wrapText(app.context, paragraph(guideMoment(entry.key)?.text?.(app.town, !keysShown(app)) ?? []), width, 12, lines);
    wrapped.set(key, rows);
  }
  return rows;
}
/**
 * Where a card stands: always over Odin's head, following where he is drawn (the user, 2026-11-30: "the guide window
 * seems necessary after all. Instead, make it always come up above Odin."), kept on the screen and under the top bar,
 * and clear of his arc: beside it where there is room, else over it.
 */
function aboveOdin(app: GameHudApp, w: number, h: number, width: number, height: number): Rect | null {
  const feet = odinFeet(app);
  if (!feet) return null;
  const body = odinBody(app, feet),
    // Under the top band: the top bar and the run's tally beneath the clock.
    top = topBand(app),
    // Hidden, nothing of the arc stands; on touch the arc is the drawer, and the card keeps above its handle too.
    arc = app.arcOpen ? lastArc(app) : null,
    floor = app.touchMode ? Math.min(height, drawerTop(app)) : height,
    room = (x: number) => clamp(x, 8, Math.max(8, width - 8 - w));
  let r = new Rect(room(body.x + body.w / 2 - w / 2), Math.max(top, body.y - 10 - h), w, h);
  const box = arc?.box;
  if (arc && box && r.intersect(box).w > 0 && r.intersect(box).h > 0) {
    const x = arc.side > 0 ? box.x - 8 - w : box.x + box.w + 8,
      beyond = arc.side > 0 ? box.x + box.w + 8 : box.x - 8 - w,
      fits = (at: number) => at >= 8 && at + w <= width - 8,
      over = Math.min(r.y, box.y - 8 - h);
    // Beside the arc on his other side where it fits on the screen, else over the arc's head, else (a short screen)
    // beyond the arc, so the card never lies over Act.
    if (fits(x)) r = new Rect(x, r.y, w, h);
    else if (over >= top || !fits(beyond)) r = new Rect(r.x, Math.max(top, over), w, h);
    else r = new Rect(beyond, Math.max(top, Math.min(r.y, floor - 8 - h)), w, h);
  }
  r = new Rect(Math.round(r.x), Math.round(Math.min(r.y, Math.max(top, floor - 8 - h))), w, h);
  // Like everything that only informs, it keeps out of the windows: over one, else under it.
  for (const window of openWindows(app)) {
    const meet = r.intersect(window);
    if (meet.w <= 0 || meet.h <= 0) continue;
    const over = window.y - 8 - h;
    r = new Rect(r.x, over >= top ? over : Math.min(height - h, window.y + window.h + 8), w, h);
  }
  return r;
}
/**
 * A building that has just come into the build menu: its picture, what it is for, what it costs, and a button
 * that goes straight to placing it.
 */
function unlockCard(app: GameHudApp, shown: GuideCard, tool: Tool, width: number, height: number): void {
  const c = app.context,
    t = app.theme,
    s = app.guide,
    now = c.time(),
    touch = app.touchMode,
    kind = toolStructure(tool),
    w = Math.min(width < 600 ? f32(width - 24) : 340, f32(width - 24)),
    art = 68,
    textW = f32(w - 28 - art - 12),
    rows = wrapText(c, kind !== undefined ? structureSpec(kind).description : toolInfo[tool].hint, textW, 11, 4),
    cost = kind !== undefined ? describe(structureSpec(kind).cost) : '',
    bh = touch ? 44 : 28,
    body = Math.max(art, 42 + rows.length * 15 + (cost ? 18 : 0)),
    h = f32(14 + body + 12 + bh + 14),
    r = aboveOdin(app, w, h, width, height);
  if (!r) return;
  s.drawnAt = now;
  c.requestAnimationFrame();
  const state = c.control('guide-card', r, undefined, true, false);
  if (state.hovered) shown.until = Math.max(shown.until, now + 1.5);
  tag(c, r, { cut: 5, lip: 3 });
  const picture = new Rect(f32(r.x + 16), f32(r.y + 16), f32(art - 4), f32(art - 6)),
    left = f32(r.x + 14 + art + 12);
  frame(c, picture);
  c.paint(
    `unlock-art-${kind === undefined ? 0n : buildingAppearanceRevision(kind)}${JSON.stringify([tool, picture.x, picture.y])}`,
    () => {
      const holder = new c.tvg.Scene(),
        icon = hudPaint(c, constructionIcon(tool, picture.w - 8, picture.h - 8));
      holder.add(icon);
      icon.dispose();
      holder.translate(picture.x + 4, picture.y + 4);
      return holder;
    },
  );
  let y = f32(r.y + 12);
  c.text(new Rect(left, y, textW, 16), 'New', t.inkAccent, 10, true);
  y = f32(y + 16);
  c.text(new Rect(left, y, textW, 24), c.elideText(toolName(tool), textW, 15, true), t.ink, 15, true);
  y = f32(y + 26);
  for (const row of rows) {
    c.text(new Rect(left, y, textW, 15), row, t.ink, 11);
    y = f32(y + 15);
  }
  if (cost) c.text(new Rect(left, f32(y + 2), textW, 16), c.elideText(cost, textW, 11, true), t.inkAccent, 11, true);
  const buttons = f32(r.y + r.h - 14 - bh),
    wide = touch ? 104 : 88;
  button(
    c,
    'guide-card/build',
    new Rect(f32(r.x + r.w - 14 - wide), buttons, wide, bh),
    'Build',
    () => {
      dismissGuideCard(app);
      app.selectTool(tool);
    },
    ButtonStyle.Primary,
    true,
    undefined,
    false,
    { fontSize: 12 },
  );
  button(c, 'guide-card/later', new Rect(f32(r.x + r.w - 22 - wide * 2), buttons, wide, bh), 'Later', () => dismissGuideCard(app), ButtonStyle.Default, true, undefined, false, { fontSize: 12 });
  if (s.queue.length)
    c.text(new Rect(f32(r.x + 14), buttons, 110, bh), fill(line('{0} more waiting', s.queue.length)), t.inkMuted, 10);
  const left01 = clamp((shown.until - now) / guideRules.cardSeconds, 0, 1);
  c.rect(new Rect(f32(r.x + 6), f32(r.y + r.h - 5), f32((r.w - 12) * left01), 2), { ...t.inkAccent, a: 170 }, 0);
  c.requestFrameAt(Math.min(shown.until, now + 0.5));
}
function card(app: GameHudApp, width: number, height: number): void {
  const s = app.guide,
    shown = s.card;
  if (!shown || s.logOpen) return;
  const unlocked = unlockOf(shown.entry);
  if (unlocked !== null) {
    unlockCard(app, shown, unlocked, width, height);
    return;
  }
  const c = app.context,
    t = app.theme,
    entry = shown.entry,
    now = c.time(),
    touch = app.touchMode,
    w = Math.min(width < 600 ? f32(width - 24) : 340, f32(width - 24)),
    inner = f32(w - 28),
    rows = bodyRows(app, entry, inner, 9),
    detail = entry.detail.slice(0, 2),
    bh = touch ? 44 : 28,
    h = f32(14 + 16 + 24 + rows.length * 17 + detail.length * 16 + 10 + bh + 14),
    r = aboveOdin(app, w, h, width, height);
  if (!r) return;
  s.drawnAt = now;
  // It follows Odin as he walks.
  c.requestAnimationFrame();
  const state = c.control(
    'guide-card',
    r,
    (event) => {
      if (event.type === EventType.Activate) dismissGuideCard(app);
    },
    true,
    false,
  );
  if (state.hovered) shown.until = Math.max(shown.until, now + 1.5);
  // An explanation is a note on paper, apart from the boards that take orders.
  tag(c, r, { cut: 5, lip: 3 });
  const left = f32(r.x + 14);
  let y = f32(r.y + 12);
  c.text(new Rect(left, y, f32(inner - 80), 16), 'Guide', t.inkAccent, 10, true);
  if (entry.day !== null)
    c.text(new Rect(f32(left + inner - 80), y, 80, 16), fill(line('Day {0}', entry.day)), t.inkMuted, 10, false, Align.End);
  y = f32(y + 16);
  c.text(new Rect(left, y, inner, 24), c.elideText(fill(titleOf(entry)), inner, 15, true), t.ink, 15, true);
  y = f32(y + 26);
  for (const row of rows) {
    c.text(new Rect(left, y, inner, 17), row, t.ink, 12);
    y = f32(y + 17);
  }
  for (const text of detail) {
    c.text(new Rect(left, y, inner, 16), c.elideText(text, inner, 11), t.inkMuted, 11);
    y = f32(y + 16);
  }
  const buttons = f32(r.y + r.h - 14 - bh),
    got = touch ? 104 : 88;
  button(c, 'guide-card/ok', new Rect(f32(r.x + r.w - 14 - got), buttons, got, bh), 'Got it', () => dismissGuideCard(app), ButtonStyle.Primary, true, undefined, false, { fontSize: 12 });
  if (entry.at && !shown.looked)
    button(c, 'guide-card/look', new Rect(f32(r.x + r.w - 22 - got * 2), buttons, got, bh), 'Look', () => {
      shown.looked = true;
      guideShow(app, entry);
    }, ButtonStyle.Default, true, undefined, false, { fontSize: 12 });
  if (s.queue.length)
    c.text(new Rect(left, buttons, 110, bh), fill(line('{0} more waiting', s.queue.length)), t.inkMuted, 10);
  // What is left of the card's time, as a thin line along its foot.
  const left01 = clamp((shown.until - now) / guideRules.cardSeconds, 0, 1);
  c.rect(new Rect(f32(r.x + 6), f32(r.y + r.h - 5), f32((r.w - 12) * left01), 2), { ...t.inkAccent, a: 170 }, 0);
  c.requestFrameAt(Math.min(shown.until, now + 0.5));
}
interface EntryLayout {
  entry: GuideEntry | NoticeRecord;
  rows: string[];
  /** It has a body to unfold, and whether that body shows. */
  folds: boolean;
  open: boolean;
  height: number;
}
const isNotice = (entry: GuideEntry | NoticeRecord): entry is NoticeRecord => !('key' in entry);
/** A notice in the log is its strip from the feed; one too long for a line unfolds to all of its words. */
function noticeRows(app: GameHudApp, notice: NoticeRecord, width: number): string[] {
  const key = `notice|${notice.text}|${localeRevision()}|${width}`;
  let rows = wrapped.get(key);
  if (!rows) {
    if (wrapped.size > 400) wrapped.clear();
    rows = wrapText(app.context, notice.text, width, 12, 6);
    wrapped.set(key, rows);
  }
  return rows;
}
/** The title row of an entry, and the room at its right for the day and the fold mark. */
const titleRow = (app: GameHudApp) => (app.touchMode ? 44 : 26),
  trailing = 76;
/** An entry as it stands now, folded or not; `room` cuts the body of one too tall for a page of its own. */
function measure(app: GameHudApp, entry: GuideEntry | NoticeRecord, inner: number, room: number): EntryLayout {
  const head = titleRow(app),
    wanted = app.guide.logUnfolded.has(entry);
  if (isNotice(entry)) {
    const all = noticeRows(app, entry, f32(inner - 32 - trailing)),
      folds = all.length > 1,
      open = folds && wanted,
      rows = open ? all.slice(0, Math.max(1, Math.floor((room - head - 8) / 16) + 1)) : all.slice(0, 1);
    return { entry, rows, folds, open, height: head + (rows.length - 1) * 16 + 8 };
  }
  const folds = !!entry.at || entry.detail.length > 0 || bodyRows(app, entry, inner, 12).length > 0;
  if (!folds || !wanted) return { entry, rows: [], folds, open: false, height: head + 6 };
  const fixed = head + entry.detail.length * 15 + (entry.at ? head + 6 : 0) + 12,
    rows = bodyRows(app, entry, inner, 12).slice(0, Math.max(1, Math.floor((room - fixed) / 16)));
  return { entry, rows, folds: true, open: true, height: fixed + rows.length * 16 };
}
/** A solid triangle: pointing right on a folded entry, down on an unfolded one. */
function foldMark(app: GameHudApp, x: number, y: number, open: boolean, ink: { r: number; g: number; b: number; a: number }): void {
  const c = app.context;
  c.paint(JSON.stringify(['fold-mark', x, y, open, ink]), () => {
    const shape = new c.tvg.Shape();
    if (open) shape.moveTo(f32(x - 5), f32(y - 3)).lineTo(f32(x + 5), f32(y - 3)).lineTo(x, f32(y + 4)).close();
    else shape.moveTo(f32(x - 3), f32(y - 5)).lineTo(f32(x + 4), y).lineTo(f32(x - 3), f32(y + 5)).close();
    return shape.fill(ink.r, ink.g, ink.b, ink.a);
  });
}
/** The whole title row is the control that folds and unfolds its entry. */
function foldControl(app: GameHudApp, layout: EntryLayout, row: Rect, index: number) {
  const open = app.guide.logUnfolded;
  return app.context.control(`guide-log/fold/${index}`, row, (event) => {
    if (event.type !== EventType.Activate) return;
    if (!open.delete(layout.entry)) open.add(layout.entry);
  });
}
function noticeRow(app: GameHudApp, layout: EntryLayout, notice: NoticeRecord, x: number, y: number, inner: number, index: number): void {
  const c = app.context,
    t = app.theme,
    head = titleRow(app),
    { paper, ink } = noticeTone(t, notice.kind),
    strip = new Rect(x, y, inner, f32(layout.height - 8)),
    width = f32(inner - 32 - trailing),
    top = f32(y + (head - 16) / 2);
  if (layout.folds) foldControl(app, layout, strip, index);
  tag(c, strip, { cut: 4, lip: 2, fill: paper });
  noticeMark(c, t, notice.kind, f32(x + 16), f32(y + head / 2));
  if (layout.open) layout.rows.forEach((text, row) => c.text(new Rect(f32(x + 32), f32(top + row * 16), width, 16), text, ink, 12));
  else c.text(new Rect(f32(x + 32), top, width, 16), layout.folds ? c.elideText(notice.text, width, 12) : layout.rows[0], ink, 12);
  c.text(new Rect(f32(x + inner - 70), top, 48, 16), fill(line('Day {0}', notice.day)), t.inkMuted, 10, false, Align.End);
  if (layout.folds) foldMark(app, f32(x + inner - 12), f32(y + head / 2), layout.open, t.inkMuted);
}
function logPanel(app: GameHudApp, width: number): void {
  const c = app.context,
    t = app.theme,
    s = app.guide,
    prefs = guidePreferences(),
    touch = app.touchMode,
    short = touch && app.viewHeight < 450 && width >= 480,
    bh = touch ? 44 : 28,
    top = touch ? 64 : 56,
    w = Math.min(short ? 600 : 440, f32(width - 24)),
    // Ends above the line of guidance at the foot of the screen.
    bottom = Math.max(f32(top + 260), f32(app.viewHeight - 54)),
    h = Math.min(620, app.viewHeight - 24),
    r = touch ? new Rect((width - w) / 2, (app.viewHeight - h) / 2, w, h)
      : new Rect(12, top, w, f32(Math.min(bottom, app.viewHeight - 8) - top)),
    inner = f32(w - 32),
    left = f32(r.x + 16);
  if (touch) windowBackdrop(c, new Rect(0, 0, width, app.viewHeight), r, 'guide-log', 'guide-log/close', () => toggleGuideLog(app));
  else c.control('guide-log', r, undefined, true, false);
  board(c, r, { header: 56 });
  c.text(new Rect(left, f32(r.y + 12), short ? 76 : f32(inner - 50), short ? 32 : 24), 'Log', t.accent, 17, true);
  const close = new Rect(f32(r.x + r.w - 12 - bh), f32(r.y + 10), bh, bh),
    closing = button(c, 'guide-log/close', close, '', () => toggleGuideLog(app), ButtonStyle.Quiet),
    ink = closing.hovered || closing.focused ? t.text : t.muted,
    m = f32(bh / 2 - 5);
  c.line(f32(close.x + m), f32(close.y + m), f32(close.x + bh - m), f32(close.y + bh - m), ink, f32(1.5));
  c.line(f32(close.x + bh - m), f32(close.y + m), f32(close.x + m), f32(close.y + bh - m), ink, f32(1.5));
  let y = f32(r.y + (short ? 10 : 44));
  const prefX = short ? left + 80 : left, endX = short ? close.x - 8 : left + inner;
  const half = (endX - prefX - 8) / 2;
  button(c, 'guide-log/focus', new Rect(prefX, y, half, bh), prefs.focus ? 'Camera focus: On' : 'Camera focus: Off', () => setGuidePreference('focus', !prefs.focus), ButtonStyle.Default, true, undefined, prefs.focus, { fontSize: touch ? 13 : 11 });
  button(c, 'guide-log/cards', new Rect(f32(prefX + half + 8), y, half, bh), prefs.cards ? 'Cards: On' : 'Cards: Off', () => setGuidePreference('cards', !prefs.cards), ButtonStyle.Default, true, undefined, prefs.cards, { fontSize: touch ? 13 : 11 });
  y = f32(y + bh + 12);
  groove(c, left, y, inner);
  y = f32(y + 10);
  const newest = guideTimeline(s),
    footer = f32(r.y + r.h - 12 - bh),
    room = f32(footer - 8 - y);
  if (!newest.length) {
    for (const row of wrapText(c, 'No entries yet.', inner, 12, 4)) {
      c.text(new Rect(left, y, inner, 17), row, t.muted, 12);
      y = f32(y + 17);
    }
    return;
  }
  const first = clamp(s.logPages.at(-1) ?? 0, 0, newest.length - 1);
  let used = 0,
    index = first;
  for (; index < newest.length; ++index) {
    const layout = measure(app, newest[index], inner, room);
    if (index > first && used + layout.height > room) break;
    entryRow(app, layout, left, f32(y + used), inner, index);
    used += layout.height;
  }
  button(c, 'guide-log/newer', new Rect(left, footer, 96, bh), 'Newer', () => s.logPages.pop(), ButtonStyle.Default, s.logPages.length > 1, undefined, false, { fontSize: 11 });
  button(c, 'guide-log/older', new Rect(f32(left + inner - 96), footer, 96, bh), 'Older', () => s.logPages.push(index), ButtonStyle.Default, index < newest.length, undefined, false, { fontSize: 11 });
}
function entryRow(app: GameHudApp, layout: EntryLayout, x: number, y: number, inner: number, index: number): void {
  const { entry, rows } = layout;
  if (isNotice(entry)) return noticeRow(app, layout, entry, x, y, inner, index);
  const c = app.context,
    t = app.theme,
    head = titleRow(app),
    look = app.touchMode ? 76 : 56,
    day = entry.day === null ? 'Earlier' : fill(line('Day {0}', entry.day)),
    titleWidth = f32(inner - trailing),
    state = layout.folds ? foldControl(app, layout, new Rect(x, y, inner, head), index) : undefined,
    ink = state?.hovered || state?.focused ? t.accent : t.text;
  c.text(new Rect(x, y, titleWidth, head), c.elideText(fill(titleOf(entry)), titleWidth, 13, true), ink, 13, true);
  c.text(new Rect(f32(x + inner - 82), y, 60, head), day, t.muted, 10, false, Align.End);
  if (layout.folds) foldMark(app, f32(x + inner - 12), f32(y + head / 2), layout.open, ink);
  let row = f32(y + head);
  for (const text of rows) {
    c.text(new Rect(x, row, inner, 16), text, t.text, 12);
    row = f32(row + 16);
  }
  if (layout.open)
    for (const text of entry.detail) {
      c.text(new Rect(x, row, inner, 15), c.elideText(text, inner, 11), t.muted, 11);
      row = f32(row + 15);
    }
  if (layout.open && entry.at)
    button(c, `guide-log/look/${index}`, new Rect(f32(x + inner - look), f32(row + 4), look, app.touchMode ? head : f32(head - 2)), 'Look', () => {
      if (app.touchMode) toggleGuideLog(app);
      guideShow(app, entry);
    }, ButtonStyle.Default, true, undefined, false, { fontSize: 11 });
  groove(c, x, f32(y + layout.height - (layout.open ? 6 : 3)), inner);
}
/** Once per HUD frame, after every other panel: the Log (opened from Settings or F1) or the card. */
export function guideHud(app: GameHudApp, width: number, height: number): void {
  if (app.town.isTitleAutoplay()) return;
  const c = app.context;
  if (app.guide.logOpen) logPanel(app, width);
  // No first-time card stands over the end of a run.
  else if (!runOver(app.town)) card(app, width, height);
  if (app.guide.glide) c.requestAnimationFrame();
}
