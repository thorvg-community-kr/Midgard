// The days of battle told as moments (`raid-rounds.ts`): a day's card as its battle begins ("Day 4", its step's name and
// its line, in large edged lettering that rises and passes in about two seconds, on the dawn's horn and the formation's
// cheer), and on the first day of a new step its interlude (the world dimmed a step, the step's emblem, a little
// longer); a day held's summary on a strip of paper (the enemies felled, the tree children lost and Odin's levels
// gained that day, counted from what the presentation saw at dawn, so nothing is saved); and the first time in a day a
// large group of the horde meets the painted formation in view, a small kick of the view's zoom. None of it takes a press or
// stops the world: play goes on under every card. Timed on the frame clock; with reduced motion the cards simply stand
// and fall and the view does not kick.
import { Align, Rect, rgba, tag, type Color, type Context } from '../../../../packages/native-ui/src';
import { duskInk, palette } from '../../../../packages/content/src/midgard-palette';
import { CombatCue } from '../../../../packages/engine/src/combat-events';
import { roundOutlook } from '../../../../packages/engine/src/raid-rounds';
import { stepNames, stepOfDay, stepRules, stepsOn } from '../../../../packages/engine/src/campaign-steps';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { slotsOf } from '../../../../packages/engine/src/night-roles';
import { distance } from '../../../../packages/engine/src/geometry';
import type { GameAppState } from './game-app-state';
import { bossFallHolds } from './boss-fall-moment';
import { floatingWords, inkOf } from './floating-words';
import { dayAccount, lastDayAccount, type DayAccount, type DeedKind } from '../../../../packages/engine/src/unit-deeds';
import { kindColour } from '../../../../packages/engine/src/kind-colours';
import { unitTypeOf, type UnitType } from '../../../../packages/engine/src/unit-types';
import { varietyNames, varietyOf, workerVarietyNames, workerVarietyOf } from '../../../../packages/engine/src/kind-varieties';

/** The moments' times, in seconds of the frame clock. */
export const dayMomentRules = {
  /** A day's card: rises in by `in`, stands, and is gone by `end`; a new step's interlude stands to `stepEnd`. */
  in: 0.4,
  out: 0.5,
  end: 2.4,
  stepEnd: 3.2,
  /** How far the card rises as it comes and as it goes, in pixels. */
  rise: 16,
  /** The world's dimming under a step's interlude, of 255. */
  dim: 96,
  /** A day held's strip: in, counted up over `count`, gone by `end`. */
  heldIn: 0.3,
  heldCount: 0.7,
  heldEnd: 3.4,
  /** With the day's account under it the strip stands longer, so its lines can be read. */
  heldAccountEnd: 6,
  /** A card is shown only when its moment was seen within this many seconds of the world's clock. */
  fresh: 1.5,
  /** The formation's kick: this many raiders within `near` tiles of a placed tree child, once a day. */
  punchCrowd: 15,
  near: 1.6,
  punch: 0.03,
  punchIn: 0.08,
  punchOut: 0.6,
};
interface DayCard {
  day: number;
  at: number;
  /** The world's clock at it: a card the world has long passed (a jump, a load) is let go. */
  world: number;
  step: boolean;
}
interface HeldCard {
  day: number;
  at: number;
  world: number;
  felled: number;
  lost: number;
  levels: number;
  /** Whether the dawn's counts were seen, so the numbers are the day's own. */
  counted: boolean;
  /** Who did what this day (`unit-deeds.ts`), and the comparison with the day before. */
  account: AccountLine[];
  best: string;
  growth: string;
}
interface AccountLine {
  kind: DeedKind;
  name: string;
  felled: number;
  share: number;
}
const kindWords: Record<DeedKind, string> = { odin: 'Odin', warrior: 'Warriors', archer: 'Archers', mage: 'Mages', worker: 'Workers', other: 'Towers' };
const fighterKinds: DeedKind[] = ['warrior', 'archer', 'mage'];
const perFighter = (a: DayAccount): number =>
  a.fighters > 0 ? fighterKinds.reduce((n, k) => n + (a.kinds.get(k)?.felled ?? 0), 0) / a.fighters : 0;
/** The day's account as lines for the strip: who felled what, the best of the day and the band's growth. */
function accountOf(app: GameAppState): Pick<HeldCard, 'account' | 'best' | 'growth'> {
  const town = app.town,
    now = dayAccount(town),
    last = lastDayAccount(town),
    total = [...now.kinds.values()].reduce((n, d) => n + d.damage, 0) || 1;
  const account = [...now.kinds].filter(([, d]) => d.felled > 0 || d.damage > 0)
    .map(([kind, d]) => ({ kind, name: kindWords[kind], felled: d.felled, share: d.damage / total }))
    .sort((a, b) => b.felled - a.felled);
  let best = '';
  const p = now.best ? town.person(now.best.id) : undefined;
  if (p && now.best) {
    const v = varietyOf(town, p), w = workerVarietyOf(p);
    best = `Best: ${v ? varietyNames[v] : w ? workerVarietyNames[w] : unitName(unitTypeOf(p))} · ${now.best.felled} felled`;
  }
  const growth = last && last.fighters > 0 && now.fighters > 0
    ? `Felled a fighter: ${perFighter(now).toFixed(1)} (yesterday ${perFighter(last).toFixed(1)})` : '';
  return { account, best, growth };
}
const unitName = (t: UnitType): string => ({ worker: 'Worker', warrior: 'Warrior', archer: 'Archer', mage: 'Mage' })[t];
interface Watch {
  town: object | null;
  now: number;
  /** The last day whose dawn and whose holding were seen. */
  dawnDay: number;
  heldDay: number;
  /** What stood at the day's dawn: the enemies felled, the tree children lost so far, Odin's level. */
  dawn: { day: number; felled: number; lost: number; level: number } | null;
  /** Tree children lost since the town was first seen, and the combat events heard. */
  lost: number;
  heard: bigint;
  card: DayCard | null;
  held: HeldCard | null;
  /** A day held waiting for a boss's fall to pass. */
  waiting: HeldCard | null;
  punchDay: number;
  punchAt: number;
}
const watches = new WeakMap<object, Watch>();
const ease = (v: number): number => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};
const firstOfStep = (day: number): boolean => stepsOn() && day > 1 && (day - 1) % stepRules.daysPerStep === 0;
/** What is told as a day breaks: the first day of a step says which family comes (as the tally once told it). */
export function dawnLine(day: number): string {
  if (firstOfStep(day)) return stepOfDay(day) === 1 ? 'The frost comes down from the mountains.' : "Muspell's fire comes.";
  return 'Day breaks. For Valhalla.';
}
function watchOf(app: GameAppState): Watch {
  let w = watches.get(app);
  if (!w || w.town !== app.town) {
    let heard = 0n;
    for (const e of app.town.combatEvents()) if (e.serial >= heard) heard = e.serial + 1n;
    watches.set(app, (w = { town: app.town, now: 0, dawnDay: -1, heldDay: -1, dawn: null, lost: 0, heard, card: null, held: null, waiting: null, punchDay: -1, punchAt: -1e9 }));
  }
  return w;
}
/** Once a frame after the world's ticks: sees a day begin, a day held and the horde meeting the formation. */
export function dayMomentsFrame(app: GameAppState, now: number): void {
  const w = watchOf(app),
    town = app.town;
  w.now = now;
  const odin = odinOf(town),
    rounds = roundOutlook(town);
  if (!odin || !rounds || town.combatField || town.titleShowcase || app.ending) return;
  for (const e of town.combatEvents()) {
    if (e.serial < w.heard) continue;
    w.heard = e.serial + 1n;
    if (e.cue === CombatCue.SproutLost) ++w.lost;
  }
  const r = dayMomentRules,
    day = rounds.round;
  if (rounds.phase === 'round' && w.dawnDay !== day) {
    // The day begins: its card stands only when its dawn was just now (a load into a battle shows none).
    w.dawnDay = day;
    w.dawn = { day, felled: town.chronicle.monstersSlain, lost: w.lost, level: odin.level };
    if (rounds.since < r.fresh) w.card = { day, at: now, world: town.time, step: firstOfStep(day) };
  }
  if (rounds.phase === 'night' && day > 0 && w.heldDay !== day && rounds.cleared < r.fresh) {
    w.heldDay = day;
    const dawn = w.dawn?.day === day ? w.dawn : null;
    w.waiting = {
      day,
      at: now,
      world: town.time,
      felled: dawn ? town.chronicle.monstersSlain - dawn.felled : 0,
      lost: dawn ? w.lost - dawn.lost : 0,
      levels: dawn ? Math.max(0, odin.level - dawn.level) : 0,
      counted: !!dawn,
      ...accountOf(app),
    };
  }
  // A boss's fall has its own strip; the day's summary comes when it has passed.
  if (w.waiting && !bossFallHolds(app)) {
    w.held = { ...w.waiting, at: now, world: town.time };
    w.waiting = null;
  }
  const past = (card: DayCard | HeldCard, end: number) => now - card.at > end || town.time - card.world > end * 4 + 2;
  if (w.card && past(w.card, w.card.step ? r.stepEnd : r.end)) w.card = null;
  if (w.held && past(w.held, w.held.account.length ? r.heldAccountEnd : r.heldEnd)) w.held = null;
  // The first time in a day that a large group of the horde stands at the formation.
  if ((rounds.phase === 'round' || rounds.phase === 'dusk') && w.punchDay !== day && !app.theme.reducedMotion) {
    const placed = slotsOf(town).flatMap((slot) => {
      const p = slot.unit >= 0 ? town.person(slot.unit) : undefined;
      return p && p.health > 0 ? [p.position] : [];
    });
    if (placed.length) {
      let near = 0;
      for (const m of town.beasts) {
        // Only a meeting the player sees: a kick for a fight off the screen would read as a jolt.
        if (!m.raider || m.health <= 0 || !app.renderer.visible(m.position)) continue;
        if (placed.some((at) => distance(at, m.position) <= r.near) && ++near >= r.punchCrowd) break;
      }
      if (near >= r.punchCrowd) {
        w.punchDay = day;
        w.punchAt = now;
      }
    }
  }
}
/** The view's zoom this frame is multiplied by this: a small kick in and out as the horde meets the formation. */
export function punchZoom(app: GameAppState): number {
  const w = watches.get(app);
  if (!w) return 1;
  const r = dayMomentRules,
    t = w.now - w.punchAt;
  if (t < 0 || t > r.punchIn + r.punchOut) return 1;
  const k = t < r.punchIn ? ease(t / r.punchIn) : 1 - ease((t - r.punchIn) / r.punchOut);
  return 1 + r.punch * k;
}
const tone = (rgb: readonly number[], a = 255): Color => rgba(rgb[0], rgb[1], rgb[2], a);
/** The moments' cards, drawn under the run's card and over the world; neither takes a press. */
export function dayMomentsHud(app: GameAppState, width: number, height: number): void {
  const w = watches.get(app);
  if (!w || w.town !== app.town || app.ending) return;
  if (w.card) dayCard(app, w.card, w.now - w.card.at, width, height);
  if (w.held) heldCard(app, w.held, w.now - w.held.at, width, height);
  if (w.card || w.held) app.context.requestAnimationFrame();
}
/** How far in (0 to 1) a card is at `t`, and its rise in pixels (from below as it comes, upward as it goes). */
function shownAt(t: number, end: number, still: boolean): { shown: number; lift: number } {
  const r = dayMomentRules;
  if (still) return { shown: t < end ? 1 : 0, lift: 0 };
  const come = ease(t / r.in),
    go = ease((t - (end - r.out)) / r.out);
  return { shown: come * (1 - go), lift: (1 - come) * r.rise - go * r.rise * 0.6 };
}
function dayCard(app: GameAppState, card: DayCard, t: number, width: number, height: number): void {
  const c = app.context,
    r = dayMomentRules,
    end = card.step ? r.stepEnd : r.end,
    { shown, lift } = shownAt(t, end, !!app.theme.reducedMotion);
  if (shown <= 0) return;
  const screen = new Rect(0, 0, width, height),
    step = stepOfDay(card.day);
  // A new step's interlude dims the world a step under it.
  if (card.step) c.rect(screen, tone(duskInk, Math.round(r.dim * shown)));
  const big = Math.round(Math.min(64, Math.max(40, width / 9))),
    name = stepsOn() ? stepNames[step] : '',
    nameSize = 16,
    line = dawnLine(card.day),
    lineSize = Math.min(18, Math.max(14, width / 26)),
    emblem = card.step ? Math.round(big * 1.1) : 0,
    top = Math.round(Math.max(170, height * 0.19) + lift),
    x = 0;
  c.layer(screen, () => {
    let y = top;
    if (emblem) {
      stepEmblem(c, width / 2, y + emblem / 2, emblem, step);
      y += emblem + 8;
    }
    if (name) {
      floatingWords(c, new Rect(x, y, width, nameSize + 6), name, inkOf(palette.gilt.lit), nameSize);
      y += nameSize + 8;
    }
    floatingWords(c, new Rect(x, y, width, big + 8), `Day ${card.day}`, inkOf(palette.limewash.lit), big);
    y += big + 10;
    // A rule of gilt under the day that opens out from the middle as the card comes.
    const rule = Math.round(Math.min(width - 64, c.textWidth(line, lineSize, true) + 24) * (app.theme.reducedMotion ? 1 : ease((t - 0.1) / 0.5)));
    if (rule > 2) {
      c.rect(new Rect(Math.round(width / 2 - rule / 2) + 1, y + 1, rule, 3), tone(palette.void.shade));
      c.rect(new Rect(Math.round(width / 2 - rule / 2), y, rule, 3), tone(palette.gilt.lit));
    }
    y += 12;
    floatingWords(c, new Rect(16, y, width - 32, lineSize + 8), line, inkOf(palette.limewash.lit), lineSize);
  }, Math.round(255 * shown));
}
function heldCard(app: GameAppState, card: HeldCard, t: number, width: number, height: number): void {
  const c = app.context,
    r = dayMomentRules,
    still = !!app.theme.reducedMotion,
    end = card.account.length ? r.heldAccountEnd : r.heldEnd,
    { shown, lift } = shownAt(t, end, still);
  if (shown <= 0) return;
  const title = `Day ${card.day} held`,
    size = Math.min(26, Math.max(19, width / 24)),
    count = still ? 1 : ease((t - r.heldIn) / r.heldCount),
    figures: [string, string][] = card.counted
      ? [
          [`${Math.round(card.felled * count)}`, 'felled'],
          [`${Math.round(card.lost * count)}`, 'lost'],
          [`+${Math.round(card.levels * count)}`, card.levels === 1 ? 'level' : 'levels'],
        ]
      : [],
    cell = 92,
    lineH = 20,
    lines = card.account.length + (card.best ? 1 : 0) + (card.growth ? 1 : 0),
    w = Math.min(width - 32, Math.max(c.textWidth(title, size, true) + 64, figures.length * cell + 32, lines ? 300 : 0)),
    h = Math.round(size * 1.6 + (figures.length ? 44 : 0) + 8 + (lines ? lines * lineH + 10 : 0)),
    strip = new Rect(Math.round((width - w) / 2), Math.round(Math.max(170, height * 0.19) + lift), Math.round(w), h);
  c.layer(new Rect(0, 0, width, height), () => {
    tag(c, strip, { cut: 6, lip: 3 });
    c.text(new Rect(strip.x, strip.y + 6, strip.w, size * 1.4), title, app.theme.ink, size, true, Align.Center);
    const row = strip.y + 6 + size * 1.4,
      left = strip.x + strip.w / 2 - (figures.length * cell) / 2;
    figures.forEach(([figure, word], i) => {
      const x = left + i * cell,
        // The lost in the danger ink when any were lost.
        ink = word === 'lost' && card.lost > 0 ? app.theme.inkDanger : app.theme.ink;
      c.text(new Rect(x, row, cell, 22), figure, ink, 20, true, Align.Center);
      c.text(new Rect(x, row + 22, cell, 16), word, app.theme.inkMuted, 12, true, Align.Center);
      if (i) c.rect(new Rect(Math.round(x), row + 6, 1, 28), tone(palette.hudPaper.shade));
    });
    accountLines(app, card, count, strip, row + (figures.length ? 44 : 0) + 4, lineH);
  }, Math.round(255 * shown));
}
/** The day's account under the strip's counts: a line a kind (a diamond of its colour, its name, what it felled and a
 * bar of its share of the day's harm), then the best unit and the band's growth against the day before. */
function accountLines(app: GameAppState, card: HeldCard, count: number, strip: Rect, top: number, lineH: number): void {
  const c = app.context,
    pad = 14,
    left = strip.x + pad,
    right = strip.x + strip.w - pad,
    barW = Math.min(90, Math.round(strip.w * 0.28)),
    barX = right - barW;
  let y = top;
  if (card.account.length) c.rect(new Rect(left, y - 4, right - left, 1), tone(palette.hudPaper.shade));
  for (const line of card.account) {
    const colour = line.kind === 'odin' ? palette.woad : line.kind === 'other' ? palette.stone : kindColour(line.kind as UnitType),
      cy = y + lineH / 2,
      d = 5;
    // A diamond of the kind's colour, two flat tones.
    c.paint(JSON.stringify(['deed-diamond', line.kind, Math.round(left), Math.round(cy)]), () => {
      const scene = new c.tvg.Scene();
      for (const [dx, rgb] of [[1, colour.shade], [0, colour.lit]] as const) {
        const s = new c.tvg.Shape().moveTo(left + d + dx, cy - d + dx).lineTo(left + 2 * d + dx, cy + dx).lineTo(left + d + dx, cy + d + dx).lineTo(left + dx, cy + dx).close();
        s.fill(rgb[0], rgb[1], rgb[2], 255);
        scene.add(s);
        s.dispose();
      }
      return scene;
    });
    c.text(new Rect(left + 2 * d + 8, y, barX - left - 24, lineH), `${line.name} ${Math.round(line.felled * count)} felled`, app.theme.ink, 13, true, Align.Start);
    c.rect(new Rect(barX, cy - 2, barW, 4), tone(palette.hudPaper.shade));
    const fill = Math.round(barW * line.share * count);
    if (fill > 0) {
      c.rect(new Rect(barX, cy - 2, fill, 4), tone(colour.shade));
    }
    y += lineH;
  }
  for (const words of [card.best, card.growth]) {
    if (!words) {
      continue;
    }
    c.text(new Rect(left, y, right - left, lineH), words, app.theme.inkMuted, 13, true, Align.Start);
    y += lineH;
  }
}
/**
 * A step's emblem, flat in two tones: for the frost a six-armed rune of rime, sharp as ice is; for Muspell a flame of
 * smooth curves with its tongue inside. `size` is its height in pixels, centred on `x`, `y`.
 */
function stepEmblem(c: Context, x: number, y: number, size: number, step: number): void {
  c.paint(JSON.stringify(['step-emblem', step, Math.round(x), Math.round(y), size]), () => {
    const scene = new c.tvg.Scene(),
      add = (shape: InstanceType<typeof c.tvg.Shape>, rgb: readonly number[]) => {
        shape.fill(rgb[0], rgb[1], rgb[2], 255);
        scene.add(shape);
        shape.dispose();
      },
      R = size / 2;
    if (step === 1) {
      // Six arms, each a long thin diamond with a barb either side two thirds out.
      const arm = (dx: number, dy: number) => {
        const s = new c.tvg.Shape();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k - Math.PI / 2,
            ux = Math.cos(a),
            uy = Math.sin(a),
            vx = -uy,
            vy = ux,
            at = (along: number, side: number) => [x + dx + ux * along * R + vx * side * R, y + dy + uy * along * R + vy * side * R] as const,
            pts = [at(0.08, 0), at(0.5, 0.1), at(1, 0), at(0.5, -0.1)];
          s.moveTo(...pts[0]);
          for (const p of pts.slice(1)) s.lineTo(...p);
          s.close();
          for (const side of [1, -1]) {
            const b = [at(0.55, 0.03 * side), at(0.82, 0.3 * side), at(0.7, 0.05 * side)];
            s.moveTo(...b[0]);
            s.lineTo(...b[1]);
            s.lineTo(...b[2]);
            s.close();
          }
        }
        return s;
      };
      add(arm(2, 3), palette.rimeCrest.shade);
      add(arm(0, 0), palette.rime.lit);
      const core = new c.tvg.Shape().appendCircle(x, y, R * 0.16, R * 0.16);
      add(core, palette.rimeCrest.lit);
    } else {
      // A flame: a teardrop pointed at the top, its foot round, leaning a little; its tongue inside it.
      const flame = (dx: number, dy: number, k: number, lean: number) => {
        const s = new c.tvg.Shape(),
          cx = x + dx,
          foot = y + dy + R * 0.9 * k,
          top = y + dy - R * k,
          hw = R * 0.62 * k;
        s.moveTo(cx + lean * R, top)
          .cubicTo(cx + hw * 0.5, top + R * 0.55 * k, cx + hw * 1.25, foot - R * 0.75 * k, cx + hw, foot - R * 0.35 * k)
          .cubicTo(cx + hw * 0.8, foot + R * 0.02 * k, cx - hw * 0.8, foot + R * 0.02 * k, cx - hw, foot - R * 0.35 * k)
          .cubicTo(cx - hw * 1.2, foot - R * 0.85 * k, cx - hw * 0.3, top + R * 0.7 * k, cx + lean * R, top)
          .close();
        return s;
      };
      add(flame(2, 3, 1, 0.12), palette.fire.shade);
      add(flame(0, 0, 1, 0.12), palette.fire.lit);
      add(flame(0, R * 0.38, 0.5, 0.04), palette.lava.lit);
    }
    return scene;
  });
}
