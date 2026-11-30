import { Rect, Align, ButtonStyle, board, button } from '../../../../packages/native-ui/src';
import { f32 } from '../../../../packages/engine/src/numeric';
import { Saga, sagaState, sealProgress } from '../../../../packages/engine/src/gate-seals';
import { windowBackdrop } from './hud-window';
import type { GameHudApp } from './game-hud-contract';

/** Purifying every hostile place completes the saga and lets the player return to the world. */
export function sagaBanner(this: GameHudApp, width: number, height: number): void {
  const state = sagaState(this.town);
  if (state === Saga.Playing) {
    this.sagaDismissed = false;
    return;
  }
  if (this.sagaDismissed) return;
  const c = this.context,
    t = this.theme,
    w = Math.min(440, f32(width - 24)),
    bounds = new Rect((width - w) / 2, (height - 148) / 2, w, 148),
    seals = sealProgress(this.town);
  const close = () => { this.sagaDismissed = true; };
  windowBackdrop(c, new Rect(0, 0, width, height), bounds, 'saga-banner', 'saga-continue', close);
  board(c, bounds, { trim: t.success, trimWidth: 2 });
  c.text(
    new Rect(bounds.x, f32(bounds.y + 18), w, 28),
    'Every dungeon is purified. Midgard is whole.',
    t.success,
    20,
    true,
    Align.Center,
  );
  c.text(new Rect(bounds.x, bounds.y + 58, w, 18),
    `Day ${this.town.days + 1} · Places purified ${seals.sealed} / ${seals.total}`, t.text, 12, false, Align.Center);
  button(
    c,
    'saga-continue',
    new Rect(f32(bounds.x + f32(w / 2) - 80), f32(bounds.y + 90), 160, this.touchMode ? 44 : 34),
    'Keep playing',
    close,
    ButtonStyle.Primary,
  );
}
