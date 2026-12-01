// On a phone the game is played upright (the user, 2026-12-01: "Just make it always played in portrait, that's all.").
// The browser is asked to keep portrait where it can (`keepPortrait`); where a phone is held sideways anyway, the game
// is not laid out for it: a calm card asks for the phone to be turned, the game stands still behind it, and play goes
// on when it is upright again.
//
// A phone held sideways: touch is the primary pointer (`pointer: coarse`, so never a desktop or a laptop whose screen
// also takes touch), the short side is under 500 CSS pixels (so never a tablet, whose short side is 600 or more), and
// the view is wider than it is tall.
import { Align, Rect, rgba, tag, type Context } from '../../../../packages/native-ui/src';
import { palette } from '../../../../packages/content/src/midgard-palette';
import type { GameAppState } from './game-app-state';

export const uprightRules = { shortSide: 500 };
/** Whether touch is the primary pointer; false wherever the browser cannot tell. */
export function touchPrimary(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}
/** True on a phone held sideways (see the rule above). */
export const heldSideways = (app: Pick<GameAppState, 'touchMode' | 'viewWidth' | 'viewHeight'>): boolean =>
  app.touchMode && app.viewWidth > app.viewHeight && Math.min(app.viewWidth, app.viewHeight) < uprightRules.shortSide && touchPrimary();
/**
 * Asks the browser to keep a phone upright. It is honoured only in fullscreen or an installed app; anywhere else the
 * promise is refused, and where the API is missing nothing happens.
 */
export function keepPortrait(): void {
  try {
    if (!touchPrimary() || typeof screen === 'undefined') return;
    if (Math.min(screen.width, screen.height) >= uprightRules.shortSide) return;
    const orientation = screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> };
    orientation?.lock?.('portrait')?.catch(() => {});
  } catch {
    // Nothing to keep.
  }
}
/** A phone's flat outline: its body in `body`, its glass in `glass`, `w` by `h` about (`x`, `y`). */
function phone(c: Context, x: number, y: number, w: number, h: number, body: readonly number[], glass: readonly number[]): void {
  c.paint(JSON.stringify(['turn-phone', x, y, w, h, body, glass]), () => {
    const scene = new c.tvg.Scene(),
      r = Math.min(w, h) * 0.18,
      edge = Math.min(w, h) * 0.12,
      outer = new c.tvg.Shape().appendRect(x - w / 2, y - h / 2, w, h, { rx: r, ry: r }).fill(body[0], body[1], body[2], 255),
      inner = new c.tvg.Shape()
        .appendRect(x - w / 2 + edge, y - h / 2 + edge, w - 2 * edge, h - 2 * edge, { rx: r * 0.5, ry: r * 0.5 })
        .fill(glass[0], glass[1], glass[2], 255);
    scene.add(outer);
    scene.add(inner);
    outer.dispose();
    inner.dispose();
    return scene;
  });
}
/** A short curved arrow from the sideways phone over to the upright one. */
function turnArrow(c: Context, x0: number, x1: number, y: number, ink: readonly number[]): void {
  c.paint(JSON.stringify(['turn-arrow', x0, x1, y, ink]), () => {
    const scene = new c.tvg.Scene(),
      mid = (x0 + x1) / 2,
      arc = new c.tvg.Shape()
        .moveTo(x0, y)
        .cubicTo(x0 + 6, y - 20, x1 - 6, y - 20, x1, y)
        .stroke({ width: 3, color: [ink[0], ink[1], ink[2], 255], cap: c.tvg.StrokeCap.Round }),
      head = new c.tvg.Shape()
        .moveTo(x1 + 5, y - 7)
        .lineTo(x1 + 2, y + 5)
        .lineTo(x1 - 8, y - 2)
        .close()
        .fill(ink[0], ink[1], ink[2], 255);
    void mid;
    scene.add(arc);
    scene.add(head);
    arc.dispose();
    head.dispose();
    return scene;
  });
}
/** The card over the whole screen, a modal, so no press reaches the game behind it. */
export function turnUprightCard(app: Pick<GameAppState, 'context' | 'theme'>, width: number, height: number): void {
  const c = app.context,
    t = app.theme,
    all = new Rect(0, 0, width, height);
  c.modal('');
  c.control('turn-upright', all, undefined, true, false);
  c.rect(all, rgba(t.dusk.r, t.dusk.g, t.dusk.b, 210));
  const w = Math.min(340, width - 32),
    h = 176,
    card = new Rect(Math.round((width - w) / 2), Math.round((height - h) / 2), w, h);
  tag(c, card, { cut: 6, lip: 4 });
  const mid = card.x + card.w / 2,
    top = card.y + 64,
    shade = palette.stone.shade,
    lit = palette.limewash.lit,
    ink = palette.stone.lit;
  // Sideways, then upright: the same phone, the upright one in the ink of the card.
  phone(c, mid - 52, top, 54, 30, ink, lit);
  turnArrow(c, mid - 20, mid + 14, top - 10, shade);
  phone(c, mid + 44, top, 30, 54, shade, lit);
  c.text(new Rect(card.x + 12, card.y + 112, card.w - 24, 40), 'Turn your phone upright', t.ink, 16, false, Align.Center);
}
