// Odin in danger (the user, 2026-12-04: "when Odin is in danger (low health), show a vignette and play a heartbeat
// sound"). Below a third of his health the edges of the screen close in, in a few flat stepped bands of the dusk and of
// blood, stronger the lower he falls, and his heart is heard: a low lub-dub, quicker and louder as he weakens, each beat
// lifting the bands a little. Above two fifths again it goes. It stands over the world and under the interface, never
// over a window or the level's cards; it softens while the cards stand, stops while the player pauses, and fades with
// the sheet of his fall. Flat two tones and no gradient; with reduced motion the bands hold still. Nothing is saved.
import { Rect, type Context } from '../../../../packages/native-ui/src';
import { mixTone, palette, type Rgb } from '../../../../packages/content/src/midgard-palette';
import { hash01 } from '../../../../packages/engine/src/numeric';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { runOver } from '../../../../packages/engine/src/gate-seals';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { perkCardsOpen } from './odin-perk-hud';
import { buzz } from './haptics';
import type { GameHudApp } from './game-hud-contract';

export const dangerRules = {
  /** Health below which it begins, above which it ends (between, it keeps what it was), and at which it is whole. */
  begin: 0.35,
  end: 0.4,
  full: 0.1,
  /** Beats a minute at its start and when whole. */
  slowBeat: 70,
  quickBeat: 120,
  /** The beat's level at its start and when whole, and its share of that while the level's cards stand. */
  quiet: 0.35,
  loud: 0.8,
  cards: 0.55,
  /** How far the dub is drawn nearer when whole: the cue's `pitch`. */
  hurry: 0.25,
  /** Seconds to come in or go out, and to go with the sheet of his fall. */
  fade: 0.4,
  fallFade: 1,
  /** How strong the bands stand at its start and when whole, and how much of that a beat lifts. */
  least: 0.45,
  pulse: 0.4,
  /** Below this health a phone pulses with the beat. */
  buzz: 0.15,
  buzzPattern: [22, 110, 14] as number[],
};
/** The bands from the one that reaches farthest in to the edge: its reach (of the screen's shorter side), its material
 * and how dark it lays. Stacked, the edge is darkest and each step in is a flat tone lighter. */
/** The windows' backdrop ink (`windowBackdrop`): the one dusk deep enough to darken the land at night too. */
const deep: Rgb = [14, 12, 28],
  blood = mixTone(palette.bannerRed.shade, deep, 0.15);
const bands = [
  { reach: 0.26, tone: blood, alpha: 0.24 },
  { reach: 0.17, tone: blood, alpha: 0.3 },
  { reach: 0.1, tone: deep, alpha: 0.34 },
  { reach: 0.05, tone: deep, alpha: 0.44 },
] as const;

interface DangerState {
  on: boolean;
  /** How far it has come in, 0 to 1, eased on the interface clock. */
  shown: number;
  strength: number;
  last: number;
  nextBeat: number;
  beatAt: number;
}
const states = new WeakMap<object, DangerState>();

/** 0 at `begin`, 1 at `full` and below. */
export const dangerStrength = (health: number): number =>
  Math.min(1, Math.max(0, (dangerRules.begin - health) / (dangerRules.begin - dangerRules.full)));

/** Once a frame, first of the interface: the bands, and the heart on its beat. */
export function odinDanger(app: GameHudApp, width: number, height: number): void {
  const c = app.context,
    town = app.town,
    now = c.time(),
    odin = town && !town.titleShowcase && !town.combatField ? odinOf(town) : null,
    over = !!town && runOver(town);
  let state = states.get(app);
  if (!state) states.set(app, (state = { on: false, shown: 0, strength: 0, last: now, nextBeat: 0, beatAt: -1e9 }));
  const dt = Math.min(0.1, Math.max(0, now - state.last));
  state.last = now;
  const alive = !!odin && odin.downedAt < 0 && odin.health > 0 && !over;
  if (!alive) state.on = false;
  else if (odin.health < dangerRules.begin) state.on = true;
  else if (odin.health > dangerRules.end) state.on = false;
  if (state.on) state.strength = dangerStrength(odin!.health);
  const fade = over ? dangerRules.fallFade : dangerRules.fade;
  state.shown = Math.min(1, Math.max(0, state.shown + (state.on ? dt : -dt) / fade));
  if (state.shown <= 0) {
    state.nextBeat = now;
    return;
  }
  const s = state.strength,
    cards = perkCardsOpen(app),
    stopped = !state.on || (app.paused && !cards),
    still = app.theme.reducedMotion;
  // The heart: the next beat is due one beat's length after the last, at the pace it has now.
  if (!stopped && now >= state.nextBeat) {
    const beat = new Sound(Cue.Heartbeat, (dangerRules.quiet + (dangerRules.loud - dangerRules.quiet) * s) * state.shown * (cards ? dangerRules.cards : 1));
    beat.pitch = 1 + dangerRules.hurry * s;
    app.cues.push(beat);
    state.beatAt = now;
    state.nextBeat = now + 60 / (dangerRules.slowBeat + (dangerRules.quickBeat - dangerRules.slowBeat) * s);
    if (odin!.health < dangerRules.buzz && !cards) buzz(dangerRules.buzzPattern);
  } else if (stopped) state.nextBeat = Math.max(state.nextBeat, now);
  // The bands lift with the lub and again, less, with the dub.
  const since = now - state.beatAt,
    dub = 0.3 / (1 + dangerRules.hurry * s),
    lift = still || stopped ? 0.5 : Math.min(1, Math.exp(-since / 0.12) + (since > dub ? 0.7 * Math.exp(-(since - dub) / 0.1) : 0)),
    strength = dangerRules.least + (1 - dangerRules.least) * s,
    opacity = Math.round(255 * state.shown * strength * (1 - dangerRules.pulse + dangerRules.pulse * lift));
  if (!still && !stopped) c.requestAnimationFrame();
  if (opacity <= 0) return;
  const screen = new Rect(0, 0, width, height);
  c.layer(screen, () => vignette(c, width, height), opacity);
}

/** The bands for a screen of this size: built once for it, only the layer's opacity changing from frame to frame. */
function vignette(c: Context, width: number, height: number): void {
  const w = Math.round(width),
    h = Math.round(height);
  c.paint(JSON.stringify(['odin-danger', w, h]), () => {
    const scene = new c.tvg.Scene(),
      side = Math.min(w, h);
    bands.forEach((band, index) => {
      const shape = new c.tvg.Shape().appendRect(-8, -8, w + 16, h + 16);
      innerEdge(shape, w, h, band.reach * side, index);
      shape.fillRule(c.tvg.FillRule.EvenOdd);
      shape.fill(band.tone[0], band.tone[1], band.tone[2], Math.round(255 * band.alpha));
      scene.add(shape);
      shape.dispose();
    });
    return scene;
  });
}

interface PathSink {
  moveTo(x: number, y: number): unknown;
  cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): unknown;
  close(): unknown;
}
/** A band's inner edge: a rounded box `reach` in from the screen's edges, deeper at the corners, its line swelling a
 * little in and out like the mist's edge, laid as one smooth closed curve. */
function innerEdge(path: PathSink, w: number, h: number, reach: number, salt: number): void {
  const count = 28,
    cx = w / 2,
    cy = h / 2,
    a = cx - reach,
    b = cy - reach,
    power = 2 / 4,
    points: [number, number][] = [];
  for (let i = 0; i < count; ++i) {
    const angle = (i / count) * Math.PI * 2 + 0.05 * salt,
      cos = Math.cos(angle),
      sin = Math.sin(angle),
      // A superellipse: nearly the screen's own box, its corners rounded away.
      x = Math.sign(cos) * Math.abs(cos) ** power * a,
      y = Math.sign(sin) * Math.abs(sin) ** power * b,
      swell = 1 + 0.14 * reach / Math.max(1, Math.hypot(x, y)) * (hash01(0x0d1a, i, salt, 0x6e) * 2 - 1);
    points.push([cx + x * swell, cy + y * swell]);
  }
  // Catmull-Rom through the points, as cubics.
  path.moveTo(points[0][0], points[0][1]);
  for (let i = 0; i < count; ++i) {
    const p0 = points[(i + count - 1) % count],
      p1 = points[i],
      p2 = points[(i + 1) % count],
      p3 = points[(i + 2) % count];
    path.cubicTo(
      p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6,
      p2[0], p2[1],
    );
  }
  path.close();
}
