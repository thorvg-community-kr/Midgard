// Fighting in the player's eyes and ears.
import { withKey } from './key-words';
import { translate } from '../../../../packages/localization/src/index';
import { Rect, Align, ButtonStyle, board, button, tag, type Context, type Color } from '../../../../packages/native-ui/src';
import { type Monster } from '../../../../packages/engine/src/person';
import { CombatCue, type CombatEvent } from '../../../../packages/engine/src/combat-events';
import { project, type Point } from '../../../../packages/engine/src/geometry';
import { f32, clamp } from '../../../../packages/engine/src/numeric';
import { dungeonStatus } from '../../../../packages/engine/src/dungeon-siege';
import { monsterEntrance } from '../../../../packages/engine/src/town-monsters';
import { worldName } from '../../../../packages/engine/src/world-map';
import type { Town } from '../../../../packages/engine/src/town';
import { Cue, Sound } from '../../../../packages/native-audio/src';
import { combatSounds, CombatSoundState } from './game-combat-sound';
import type { GameAppState } from './game-app-state';
import type { GameHudApp } from './game-hud-contract';

interface AutoPause {
  title: string;
  detail: string;
  at: Point;
  /** The guardian roused. */
  creature: number;
}
/** Combat HUD bookkeeping, owned by one game app and reset whenever its town is replaced. */
export class CombatHudState {
  town: object | null = null;
  heardEvent = 0n;
  pendingGuardians: number[] = [];
  autoPause: AutoPause | null = null;
  sound = new CombatSoundState();
  dispose(): void {}
}
export interface CombatFrameApp extends GameAppState {
  spatial(cue: Cue, at: Point): Sound;
  gameSpeed(): number;
}

// ---------------------------------------------------------------- shared bits

export function wrapText(c: Context, text: string, width: number, size: number, lines = 3, bold = false): string[] {
  // Translate before breaking: a line of a sentence is not a phrase the tables know.
  text = translate(text);
  const rows: string[] = [];
  let row = '';
  for (const word of text.split(' ')) {
    const next = row ? row + ' ' + word : word;
    if (row && c.textWidth(next, size, bold) > width) {
      rows.push(row);
      row = word;
    } else row = next;
  }
  if (row) rows.push(row);
  if (rows.length > lines) {
    rows.length = lines;
    rows[lines - 1] = c.elideText(rows[lines - 1] + ' ' + '…', width, size, bold);
  }
  return rows;
}
const faded = (color: Color, a: number): Color => ({ ...color, a: Math.round(clamp(a, 0, 255)) });
/** A multi-line tooltip above the anchor control while it is hovered. */
export function tooltip(c: Context, id: string, hovered: boolean, lines: readonly string[]): void {
  if (!hovered || !lines.length) return;
  c.deferOverlay(
    (area, controls) => {
      const anchor = controls.find((control) => control.id === id)?.bounds;
      if (!anchor) return;
      const t = c.theme(),
        width = Math.min(area.w - 16, 300),
        rows = lines.flatMap((line, i) => wrapText(c, line, width - 20, 11, 3, i === 0));
      const h = 10 + rows.length * 16,
        x = clamp(f32(anchor.x + f32(anchor.w / 2) - f32(width / 2)), area.x + 8, f32(area.x + area.w - width - 8)),
        above = f32(anchor.y - h - 6),
        y = above >= area.y + 4 ? above : f32(anchor.y + anchor.h + 6),
        r = new Rect(x, y, width, h);
      tag(c, r);
      rows.forEach((row, i) =>
        c.text(new Rect(f32(x + 10), f32(y + 5 + i * 16), f32(width - 20), 16), row, i === 0 ? t.ink : t.inkMuted, 11, i === 0),
      );
    },
    'combat-tooltip',
    1,
  );
}
// ---------------------------------------------------------------- per frame: events, sound, auto-pause

function nextSerial(town: Town): bigint {
  let next = 0n;
  for (const e of town.combatEvents()) if (e.serial >= next) next = e.serial + 1n;
  return next;
}
/** Hears the engine's combat cues once each: sounds and the pause when a guardian is roused. */
export function combatFrame(app: CombatFrameApp, seconds: number): void {
  const state = app.combatHud,
    town = app.town;
  if (state.town !== town) {
    state.town = town;
    state.heardEvent = nextSerial(town);
    state.pendingGuardians = [];
    state.autoPause = null;
  }
  const autoplay = town.isTitleAutoplay(),
    heard: CombatEvent[] = [];
  for (const e of town.combatEvents()) {
    if (e.serial < state.heardEvent) continue;
    state.heardEvent = e.serial + 1n;
    if (autoplay) continue;
    heard.push(e);
    if (e.cue === CombatCue.SiegeHorde && e.creature >= 0) state.pendingGuardians.push(e.creature);
  }
  combatSounds(app, heard, seconds);
  // The Combat Simulator is only watched: a guardian never stops it.
  if (autoplay || town.combatField || app.paused || app.gameSpeed() <= 0) return;
  let guardian: Monster | null = null;
  while (state.pendingGuardians.length && !guardian) {
    const candidate = town.creature(state.pendingGuardians.shift()!);
    if (candidate && candidate.health > 0) guardian = candidate;
  }
  if (!guardian) return;
  app.paused = true;
  const site = town.map().dungeons()[guardian.lair];
  state.autoPause = {
    title: `The guardian of ${site ? worldName(town.map().destination(site)) : 'this world'} is roused`,
    detail: 'Avoid the marked ground.',
    at: { ...guardian.position },
    creature: guardian.id,
  };
}

// ---------------------------------------------------------------- overlays

function column(width: number): { x: number; w: number } {
  const w = Math.min(390, f32(width - 24));
  return { x: f32(f32(width - w) / 2), w };
}
/** Select one battle for both overlays. A fallen guardian leaves its clock at the entrance. */
function siegeInView(app: GameHudApp, width: number, height: number) {
  const town = app.town;
  let bestDistance = Infinity, gate = -1, guardian: Monster | null = null;
  const visibleDistance = (at: Point) => {
    if (!app.renderer.visible(at)) return Infinity;
    const screen = app.camera.toScreen(project(at.x, at.y), width, height);
    if (screen.x < 0 || screen.x > width || screen.y < 0 || screen.y > height) return Infinity;
    return Math.hypot(screen.x - width / 2, screen.y - height / 2);
  };
  for (let i = 0; i < town.sieges.length; ++i) {
    const siege = town.sieges[i];
    if (!siege || siege.health > 0 || siege.guardian < 0) continue;
    const boss = town.creature(siege.guardian);
    const atBoss = boss && boss.health > 0 ? visibleDistance(boss.position) : Infinity;
    const visibleBoss = Number.isFinite(atBoss) ? boss : null;
    if (guardian && !visibleBoss) continue;
    const gap = visibleBoss ? atBoss : visibleDistance(monsterEntrance(town.map().dungeons()[i]));
    if ((visibleBoss && !guardian) || gap < bestDistance) {
      gate = i;
      guardian = visibleBoss;
      bestDistance = gap;
    }
  }
  return { gate, guardian };
}
function guardianStatus(app: GameHudApp, width: number, y: number, guardian: Monster | null): number {
  const town = app.town;
  if (!guardian || !(guardian.angry || app.renderer.visible(guardian.position))) return y;
  const c = app.context,
    t = app.theme,
    { x, w } = column(width),
    clock = town.clock(),
    windup = guardian.windupUntil > clock,
    site = town.map().dungeons()[guardian.lair],
    name = site ? worldName(town.map().destination(site)) : '',
    h = windup ? 46 : 26,
    r = new Rect(x, y, w, h),
    pulse = windup && !app.reducedMotion() ? f32(0.5 + 0.5 * Math.sin(c.time() * 12)) : 1;
  c.control('guardian-status', r, undefined, true, false);
  board(c, r, { trim: windup ? faded(t.danger, 140 + 115 * pulse) : t.border, trimWidth: windup ? 2 : 1 });
  const title = name ? `Guardian of ${name}` : 'Guardian';
  const titleWidth = f32(w - 24);
  c.text(new Rect(f32(x + 12), f32(y + 4), titleWidth, 18), c.elideText(title, titleWidth, 12, true), t.text, 12, true);
  if (windup) {
    c.text(
      new Rect(f32(x + 12), f32(y + 24), f32(w - 24), 16),
      `Slam in ${Math.max(0, guardian.windupUntil - clock).toFixed(1)} s`,
      faded(t.danger, 170 + 85 * pulse),
      11,
      true,
      Align.Center,
    );
    c.requestAnimationFrame();
  }
  return f32(y + h + 6);
}
/** Keep the revival clock visible after the guardian falls, until the last defender is gone. */
function siegeClock(app: GameHudApp, width: number, y: number, gate: number): number {
  const town = app.town;
  if (gate < 0) return y;
  const { remaining, creatures } = dungeonStatus(town, gate), { x, w } = column(width);
  const r = new Rect(x, y, w, 26), c = app.context;
  board(c, r);
  c.text(r.inset(4), `Defenders left: ${creatures} · Dungeon rises in ${Math.ceil(remaining)}s`, app.theme.text, 11, true, Align.Center);
  return y + r.h + 4;
}

function autoPauseBanner(app: GameHudApp, width: number, y: number): number {
  const pause = app.combatHud.autoPause;
  if (!pause) return y;
  const c = app.context,
    t = app.theme,
    { x, w } = column(width),
    bh = app.touchMode ? 44 : 26,
    detail = wrapText(c, pause.detail, f32(w - 24), 11, 2),
    h = 43 + detail.length * 15 + bh,
    r = new Rect(x, y, w, h);
  c.control('auto-pause', r, undefined, true, false);
  board(c, r, { trim: t.accent, trimWidth: 2 });
  c.text(new Rect(f32(x + 12), f32(y + 6), f32(w - 24), 20), c.elideText(pause.title, f32(w - 24), 14, true), t.accent, 14, true);
  detail.forEach((row, i) => c.text(new Rect(f32(x + 12), f32(y + 28 + i * 15), f32(w - 24), 15), row, t.text, 11));
  const resume = () => {
    app.paused = false;
    app.combatHud.autoPause = null;
  };
  // The view is Odin's: a roused guardian only asks to go on.
  button(c, 'auto-pause-resume', new Rect(f32(x + 12), f32(y + h - bh - 8), f32(w - 24), bh), withKey(app, 'Resume', 'Space'), resume, ButtonStyle.Primary, true, undefined, false, { fontSize: 12 });
  return f32(y + h + 6);
}
/** Top-centre combat overlays for the guardian, the siege clock and the auto-pause banner. */
export function combatOverlays(app: GameHudApp, width: number, height: number): void {
  const state = app.combatHud;
  if (!app.paused) state.autoPause = null;
  if (!app.town.isTitleAutoplay() && height >= 360) {
    let y = f32(f32(app.skyBounds.y + app.skyBounds.h) + 8);
    const siege = siegeInView(app, width, height);
    y = guardianStatus(app, width, y, siege.guardian);
    y = siegeClock(app, width, y, siege.gate);
    autoPauseBanner(app, width, y);
  }
}
