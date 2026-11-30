import { Rect, Align, ButtonStyle, board, button } from '../../../../packages/native-ui/src';
import { f32 } from '../../../../packages/engine/src/numeric';
import { Saga, sagaState } from '../../../../packages/engine/src/gate-seals';
import { windowBackdrop } from './hud-window';
import { felled, heldSeconds, heldWords, shownRounds } from './run-tally';
import { bestRun, keepRun } from './best-run';
import { topBarLayout } from './mobile-layout';
import type { GameHudApp } from './game-hud-contract';

/**
 * The end's moment on the interface clock: the player first sees Odin go down, then the world dims a little (never so
 * much that he cannot be seen lying there) and the sheet rises. With reduced motion it simply appears.
 */
export const fallRules = { wait: 1.1, dim: 0.6, shade: 0.42, rise: 0.4, lift: 14 };
const easeOut = (v: number) => 1 - (1 - Math.min(1, Math.max(0, v))) ** 3;

/**
 * The sheet that ends a run. The user wrote on 2026-11-30, "For now, the game ends when Odin dies.": the world stands,
 * the sheet says how long he held and how many he felled, and offers to begin again or to go back to the title. It
 * stands under the top bar, clear of the middle of the screen where the view keeps Odin, so he is seen where he fell.
 */
export function sagaBanner(this: GameHudApp, width: number, height: number): void {
  if (sagaState(this.town) !== Saga.Fallen) {
    this.fallenAt = -1;
    return;
  }
  const c = this.context,
    t = this.theme,
    now = c.time();
  if (this.fallenAt < 0) {
    this.fallenAt = now;
    this.runBeaten = keepRun(heldSeconds(this.town), felled(this.town), shownRounds(this.town)?.round ?? 0);
  }
  const since = t.reducedMotion ? 1e9 : now - this.fallenAt,
    dim = easeOut((since - fallRules.wait) / fallRules.dim),
    rise = easeOut((since - fallRules.wait - fallRules.dim * 0.5) / fallRules.rise),
    touch = this.touchMode,
    w = Math.min(420, f32(width - 32)),
    beaten = this.runBeaten,
    newBest = !!beaten && (beaten.held || beaten.felled || beaten.round),
    // With the rounds on, the round reached is the headline.
    round = shownRounds(this.town)?.round ?? 0,
    best = bestRun(),
    h = (touch ? 196 : 184) + 24,
    top = topBarLayout(width, touch).clock,
    y = top.y + top.h + (touch ? 20 : 28) + Math.round((1 - rise) * fallRules.lift),
    bounds = new Rect(Math.round((width - w) / 2), y, w, h),
    screen = new Rect(0, 0, width, height);
  // Nothing behind the sheet can be pressed, and nothing puts it away: the run is over.
  windowBackdrop(c, screen, bounds, 'saga-banner', 'saga-again', () => {}, dim * fallRules.shade);
  if (since < fallRules.wait + fallRules.dim + fallRules.rise) c.requestAnimationFrame();
  if (rise <= 0) return;
  c.layer(screen, () => {
    board(c, bounds, { trim: t.danger, trimWidth: 2 });
    c.text(new Rect(bounds.x, f32(bounds.y + 18), w, 28), 'Odin has fallen', t.text, 22, true, Align.Center);
    c.text(new Rect(bounds.x, f32(bounds.y + 58), w, 22), round ? `Day ${round} · Held ${heldWords(heldSeconds(this.town))}` : `Held ${heldWords(heldSeconds(this.town))}`, t.text, 17, true, Align.Center);
    c.text(new Rect(bounds.x, f32(bounds.y + 84), w, 18), `${felled(this.town)} felled`, t.muted, 14, false, Align.Center);
    // The best kept in this browser, and "New best" in gilt when this run beat it.
    if (newBest) c.text(new Rect(bounds.x, f32(bounds.y + 108), w, 18), 'New best', t.accent, 15, true, Align.Center);
    else if (best && round && best.round) c.text(new Rect(bounds.x, f32(bounds.y + 108), w, 18), `Best day ${best.round} · ${heldWords(best.held)}`, t.muted, 13, false, Align.Center);
    else if (best) c.text(new Rect(bounds.x, f32(bounds.y + 108), w, 18), `Best ${heldWords(best.held)} · ${best.felled} felled`, t.muted, 13, false, Align.Center);
    // Begin again is the way on; the title is the way out, since Settings stands hidden behind the sheet.
    const tall = touch ? 44 : 34,
      gap = 10,
      each = Math.min(168, f32((w - 32 - gap) / 2)),
      row = f32(bounds.y + h - tall - (touch ? 18 : 18)),
      left = f32(bounds.x + (w - 2 * each - gap) / 2);
    button(c, 'saga-again', new Rect(left, row, each, tall), 'Begin again', () => { this.runRequest = 'again'; }, ButtonStyle.Primary);
    button(c, 'saga-title', new Rect(f32(left + each + gap), row, each, tall), 'Back to Title', () => { this.runRequest = 'title'; });
  }, Math.round(255 * rise));
}
