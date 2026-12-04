import { Rect, Align, ButtonStyle, board, button, type Color, type Context } from '../../../../packages/native-ui/src';
import { f32 } from '../../../../packages/engine/src/numeric';
import { Saga, sagaState } from '../../../../packages/engine/src/gate-seals';
import { windowBackdrop } from './hud-window';
import { dayWords, felled, heldSeconds, heldWords, shownRounds } from './run-tally';
import { bestRun, keepRun, type RunBeaten } from './best-run';
import { stepRules, stepsOn } from '../../../../packages/engine/src/campaign-steps';
import { topBarLayout } from './mobile-layout';
import type { GameHudApp } from './game-hud-contract';

/**
 * The end's moment on the interface clock: the player first sees Odin go down, then the world dims a little (never so
 * much that he cannot be seen lying there) and the sheet rises. With reduced motion it simply appears.
 */
export const fallRules = { wait: 1.1, dim: 0.6, shade: 0.42, rise: 0.4, lift: 14, count: 1.1, stamp: 0.3 };
const easeOut = (v: number) => 1 - (1 - Math.min(1, Math.max(0, v))) ** 3;

/**
 * The sheet that ends a run. The user wrote on 2026-11-30, "For now, the game ends when Odin dies.": the world stands,
 * the sheet says how long he held and how many he felled, and offers to begin again or to go back to the title. It
 * stands under the top bar, clear of the middle of the screen where the view keeps Odin, so he is seen where he fell.
 */
export function sagaBanner(this: GameHudApp, width: number, height: number): void {
  const saga = sagaState(this.town);
  if (saga !== Saga.Fallen && saga !== Saga.Alone) {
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
  const since = t.reducedMotion ? 1e9 : now - this.fallenAt;
  // Odin left alone in a battle (the user, 2026-12-01: "'The failure of human prosperity'"): the counterpart of the
  // win's "The age of humans has begun". He is seen standing alone among the horde before the sheet rises.
  const alone = saga === Saga.Alone;
  runEndSheet(c, width, height, this.touchMode, since, alone ? aloneHeading : 'Odin has fallen', t.danger,
    (share) => {
      const shown = runLines(heldSeconds(this.town), felled(this.town), shownRounds(this.town)?.round ?? 0, this.runBeaten, share);
      if (alone) shown.unshift([aloneLine, 'note']);
      return shown;
    }, () => { this.runRequest = 'again'; }, () => { this.runRequest = 'title'; });
}

/** The heading and the line under it when Odin stands alone in a battle. */
export const aloneHeading = 'Odin stands alone';
export const aloneLine = 'The age of humans did not come';
/**
 * The lines of a sheet that ends a run: the time held (with the rounds on, the day reached is the headline), the
 * enemies felled, and "New best" in gilt when this run beat the best kept in this browser, else that best.
 */
export function runLines(held: number, slain: number, round: number, beaten: RunBeaten | null, share = 1): SheetLine[] {
  // `share` counts the numbers up as the sheet rises (`runEndSheet`); "New best" waits for them.
  const best = bestRun(),
    shownHeld = Math.round(held * share),
    lines: SheetLine[] = [
      [round ? `${dayWords(round)} · Held ${heldWords(shownHeld)}` : `Held ${heldWords(shownHeld)}`, 'held'],
      [`${Math.round(slain * share)} felled`, 'count'],
    ];
  if (beaten && (beaten.held || beaten.felled || beaten.round)) lines.push([share < 1 ? '' : 'New best', 'best']);
  // In the campaign the best is the day reached of its nine.
  else if (best && round && best.round) lines.push([stepsOn() ? `Best day ${best.round} of ${stepRules.lastDay} · ${heldWords(best.held)}` : `Best day ${best.round} · ${heldWords(best.held)}`, 'note']);
  else if (best) lines.push([`Best ${heldWords(best.held)} · ${best.felled} felled`, 'note']);
  return lines;
}
/** A line of the sheet and how it is set: the time held, a count, "New best" in gilt, or a small note. */
export type SheetLine = [text: string, kind: 'held' | 'count' | 'best' | 'note'];
/**
 * The sheet that ends a run, after `since` interface seconds of its moment: the world behind dims a step and the sheet
 * rises under the top bar with its heading, its lines and the two ways on. The run's fall and the ending
 * (`epilogue.ts`) both use it; only the heading, its trim and on a short wide screen its place differ.
 */
export function runEndSheet(
  c: Context,
  width: number,
  height: number,
  touch: boolean,
  since: number,
  heading: string,
  trim: Color,
  linesOf: (count: number) => readonly SheetLine[],
  again: () => void,
  title: () => void,
  beside = false,
): void {
  const t = c.theme(),
    dim = easeOut((since - fallRules.wait) / fallRules.dim),
    rise = easeOut((since - fallRules.wait - fallRules.dim * 0.5) / fallRules.rise),
    // The numbers count up from the sheet's rise, and "New best" stamps in once they stand.
    counted = since - fallRules.wait - fallRules.dim * 0.5 - fallRules.rise * 0.6,
    lines = linesOf(t.reducedMotion ? 1 : easeOut(counted / fallRules.count)),
    stamp = t.reducedMotion ? 1 : easeOut((counted - fallRules.count) / fallRules.stamp),
    w = Math.min(420, f32(width - 32)),
    // A fourth line (the alone end's words under the heading) makes the sheet a row taller.
    extra = lines.length > 3 ? 24 : 0,
    h = (touch ? 196 : 184) + 24 + extra,
    top = topBarLayout(width, touch).clock,
    // `beside` stands it at the right of a short wide screen, clear of what the picture shows at its left.
    y = (beside ? Math.max(8, (height - h) / 2) : top.y + top.h + (touch ? 20 : 28)) + Math.round((1 - rise) * fallRules.lift),
    bounds = new Rect(Math.round(beside ? width - w - 16 : (width - w) / 2), y, w, h),
    screen = new Rect(0, 0, width, height);
  // Nothing behind the sheet can be pressed, and nothing puts it away: the run is over.
  windowBackdrop(c, screen, bounds, 'saga-banner', 'saga-again', () => {}, dim * fallRules.shade);
  if (since < fallRules.wait + fallRules.dim + fallRules.rise + fallRules.count + fallRules.stamp + 0.2) c.requestAnimationFrame();
  if (rise <= 0) return;
  c.layer(screen, () => {
    board(c, bounds, { trim, trimWidth: 2 });
    c.text(new Rect(bounds.x, f32(bounds.y + 18), w, 28), heading, t.text, 22, true, Align.Center);
    const rows = extra ? [52, 80, 106, 130] : [58, 84, 108];
    lines.slice(0, rows.length).forEach(([text, kind], i) => {
      const row = new Rect(bounds.x, f32(bounds.y + rows[i]), w, kind === 'held' ? 22 : 18);
      if (kind === 'held') c.text(row, text, t.text, 17, true, Align.Center);
      else if (kind === 'best') {
        // Stamped in: large and faint, settling to its size.
        const size = Math.round(15 * (1 + 0.7 * (1 - stamp))),
          big = new Rect(row.x, f32(row.y + 9 - size * 0.6), row.w, f32(size * 1.2));
        if (text && stamp > 0) c.layer(bounds, () => c.text(big, text, t.accent, size, true, Align.Center), Math.round(255 * Math.min(1, stamp * 1.5)));
      }
      else c.text(row, text, t.muted, kind === 'note' ? 13 : 14, false, Align.Center);
    });
    // Begin again is the way on; the title is the way out, since Settings stands hidden behind the sheet.
    const tall = touch ? 44 : 34,
      gap = 10,
      each = Math.min(168, f32((w - 32 - gap) / 2)),
      row = f32(bounds.y + h - tall - 18),
      left = f32(bounds.x + (w - 2 * each - gap) / 2);
    button(c, 'saga-again', new Rect(left, row, each, tall), 'Begin again', again, ButtonStyle.Primary);
    button(c, 'saga-title', new Rect(f32(left + each + gap), row, each, tall), 'Back to Title', title);
  }, Math.round(255 * rise));
}
