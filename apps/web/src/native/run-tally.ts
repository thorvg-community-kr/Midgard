// How long the run has held: the time and the enemies felled, in plain words under the clock while the game is
// played, and on the sheet that ends it. The user wrote on 2026-11-30, "It is simply a game of holding off all the
// numbers that come, for as long as you can: how far can you hold, without limit." Both numbers are saved facts:
// the game's clock and the chronicle's count.
import { Align, Rect, board, meter, tone } from '../../../../packages/native-ui/src';
import { roundOutlook, type RoundOutlook } from '../../../../packages/engine/src/raid-rounds';
import type { CombatTown } from '../../../../packages/engine/src/town-monsters';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { bossAfield, bossName } from '../../../../packages/engine/src/boss-raids';
import { experiment } from '../../../../packages/engine/src/experiments';
import { TownState } from '../../../../packages/engine/src/town-state';
import { treeBornGame } from '../../../../packages/engine/src/sprouts';
import { runOver } from '../../../../packages/engine/src/gate-seals';
import { stepNames, stepOfDay, stepRules, stepsOn } from '../../../../packages/engine/src/campaign-steps';
import { dawnCheer } from './sprout-sound';
import { topBarLayout } from './mobile-layout';
import { bestRun } from './best-run';
import type { GameHudApp } from './game-hud-contract';

/** Seconds the run has held, by the game's saved clock. */
export const heldSeconds = (town: TownState): number => Math.max(0, town.time - TownState.startingTime);
/** A span as the clock of a run reads: "4:07", and "1:02:03" from the first hour. */
export function heldWords(seconds: number): string {
  const whole = Math.floor(seconds),
    hours = Math.floor(whole / 3600),
    minutes = Math.floor((whole % 3600) / 60),
    two = (n: number) => String(n).padStart(2, '0');
  return hours ? `${hours}:${two(minutes)}:${two(whole % 60)}` : `${minutes}:${two(whole % 60)}`;
}
/** Enemies felled so far. */
export const felled = (town: TownState): number => town.chronicle.monstersSlain;
/** True while the tally stands under the clock: in a game of Odin's that is still being played. */
export const tallyShown = (town: GameHudApp['town']): boolean =>
  treeBornGame(town) && !town.combatField && !town.isTitleAutoplay() && !runOver(town);
/** The room the tally's card takes under the top bar without a boss, for what must keep clear of it (a short message
 * of the scene, `scene-application.ts`). `tallyHeight` is the room it takes now. */
export const tallyRoom = 62;
/**
 * The run's card under the clock (the user, 2026-12-03: "show it separated into card-shaped pieces, cleaner and more
 * intuitive"): one board of the windows' blue, `width` wide on a desktop and `touch` on a phone, `pad` inside its trim.
 * Its rows: the day and what comes next, a bar of how far the day or the night has gone, the time held and the
 * enemies felled; while a boss lives its name and its health below them.
 */
export const tallyRules = { width: 288, touch: 250, pad: 12, inset: 9, top: 6, head: 16, bar: 4, foot: 15, boss: 28 };
/** The card's rect under the clock this frame; a moment's words widen it to fit. */
function tallyCard(app: GameHudApp, width: number, words = ''): Rect {
  const clock = topBarLayout(width, app.touchMode).clock,
    base = Math.min(app.touchMode ? tallyRules.touch : tallyRules.width, width - 16),
    w = Math.min(width - 16, Math.max(base, words ? Math.ceil(app.context.textWidth(words, momentSize, true)) + 2 * tallyRules.pad : 0)),
    h = cardHeight(app.town);
  return new Rect(Math.round(clock.x + clock.w / 2 - w / 2), clock.y + clock.h + tallyRules.top, w, h);
}
const cardHeight = (town: GameHudApp['town']): number =>
  2 * tallyRules.inset + tallyRules.head + 4 + tallyRules.bar + 4 + tallyRules.foot + (experiment('bosses') && bossAfield(town) ? tallyRules.boss : 0);
/** The room under the top bar the card takes now: what a window and a guide card keep clear of (`topBand`). */
export const tallyHeight = (app: Pick<GameHudApp, 'town'>): number => (tallyShown(app.town) ? cardHeight(app.town) + 4 : 0);
const momentSize = 14;
/**
 * The felled count is the score, so its rising is felt: the line swells a little as the count climbs (once a beat,
 * however many fall in it) and more, in the accent ink, each time it passes a hundred. With reduced motion only the
 * hundred's ink shows.
 */
export const tallyBeat = {
  /** Seconds a beat takes, and how many pixels the words grow at its height. The words stay under 14 px, where bold
   * text would turn to Cinzel's capitals. */
  beat: 0.22,
  grow: 1.6,
  /** At each hundred: its seconds, its growth and how long the accent ink stays. */
  hundred: 0.5,
  hundredGrow: 1.9,
  inked: 1.4,
};
interface Beats {
  count: number;
  /** Interface seconds the last beat began, and the last hundred passed. */
  beat: number;
  hundred: number;
}
const beatsOf = new WeakMap<object, Beats>();
/** Under the clock, the run's card: the day and its phase, the time held and the enemies felled, a boss's health. */
export function runTally(app: GameHudApp, width: number): void {
  const town = app.town;
  if (!tallyShown(town)) return;
  const c = app.context,
    t = app.theme,
    now = c.time(),
    count = felled(town);
  let beats = beatsOf.get(town);
  if (!beats || count < beats.count) beatsOf.set(town, (beats = { count, beat: -1e9, hundred: -1e9 }));
  if (count > beats.count) {
    if (Math.floor(count / 100) > Math.floor(beats.count / 100)) beats.hundred = now;
    if (now - beats.beat >= tallyBeat.beat) beats.beat = now;
    beats.count = count;
  }
  const still = t.reducedMotion,
    swell = (since: number, span: number) => (since >= 0 && since < span ? Math.sin((Math.PI * since) / span) : 0),
    grow = still ? 0 : Math.max(swell(now - beats.beat, tallyBeat.beat) * tallyBeat.grow, swell(now - beats.hundred, tallyBeat.hundred) * tallyBeat.hundredGrow),
    inked = now - beats.hundred < tallyBeat.inked,
    rounds = shownRounds(town),
    line = rounds ? roundLine(app, rounds) : null,
    card = tallyCard(app, width, line?.moment ?? ''),
    pad = tallyRules.pad,
    head = new Rect(card.x + pad, card.y + tallyRules.inset, card.w - 2 * pad, tallyRules.head),
    bar = new Rect(head.x, head.y + head.h + 4, head.w, tallyRules.bar),
    foot = new Rect(head.x, bar.y + bar.h + 4, head.w, tallyRules.foot);
  board(c, card);
  if (line?.moment) {
    c.text(new Rect(head.x - pad, head.y - 2, head.w + 2 * pad, head.h + 4), line.moment, t.accent, momentSize, true, Align.Center);
  } else if (rounds) {
    // The first night, before day 1, is the timed first preparation (`firstNight`).
    const day = rounds.phase === 'night' && rounds.round === 0 ? 'Night' : rounds.round > 0 ? dayWords(rounds.round) : '';
    c.text(head, day, t.text, 13, true, Align.Start);
    if (line?.next) c.text(head, line.next, t.muted, 12, true, Align.End);
  } else {
    // Without the rounds the best kept in this browser; once this run has held longer, "New best" in gilt.
    const best = bestRun(),
      beyond = !!best && heldSeconds(town) > best.held;
    c.text(head, 'Defend the World Tree', t.text, 13, true, Align.Start);
    if (best) c.text(head, beyond ? 'New best' : `Best ${heldWords(best.held)}`, beyond ? t.accent : t.muted, 12, true, Align.End);
  }
  // How far the day (gilt) or the night (moonlight) has gone; an empty groove while nothing is counted down.
  if (rounds) meter(c, bar, line?.share ?? 0, rounds.phase === 'night' ? tone(t.text, t.surface, 0.35) : t.accent);
  c.text(foot, `Held ${heldWords(heldSeconds(town))}`, t.muted, 12, true, Align.Start);
  // The score swells about its own right edge, so nothing beside it moves.
  c.text(new Rect(foot.x, foot.y - grow / 2, foot.w, foot.h + grow), `${count} felled`, inked ? t.accent : t.text, 12 + grow, true, Align.End);
  bossBar(app, new Rect(head.x, foot.y + foot.h + 6, head.w, tallyRules.boss - 6));
  if (rounds || grow > 0 || inked) c.requestAnimationFrame();
}
/** In the run's card while a boss lives (`boss-raids.ts`): its name and one bar of its health. */
export function bossBar(app: GameHudApp, r: Rect): void {
  const boss = experiment('bosses') ? bossAfield(app.town) : undefined;
  if (!boss) return;
  const c = app.context,
    t = app.theme,
    share = boss.health / Math.max(1e-6, boss.vigor);
  c.rect(new Rect(r.x, r.y - 3, r.w, 1), tone(t.surface, t.dusk, 0.4));
  c.text(new Rect(r.x, r.y, r.w, 13), bossName(app.town, boss), t.text, 11, true, Align.Start);
  meter(c, new Rect(r.x, r.y + 15, r.w, 6), share, t.danger);
}
/** The day as the tally and the end's sheet tell it: with the campaign in steps (`campaign-steps.ts`), its step too. */
export const dayWords = (day: number): string => (stepsOn() ? `${stepNames[stepOfDay(day)]} · Day ${day}` : `Day ${day}`);
/** What is told as a day breaks: the first day of a step says which family comes. */
function dawnWords(day: number): string {
  if (stepsOn() && day > 1 && (day - 1) % stepRules.daysPerStep === 0)
    return stepOfDay(day) === 1 ? 'The frost comes down from the mountains.' : "Muspell's fire comes.";
  return 'Day breaks.';
}
/** The rounds of the experiment `rounds`, while it is on and the stream has begun. */
export const shownRounds = (town: GameHudApp['town']): RoundOutlook | undefined => roundOutlook(town);
/** The last day whose dawn's horn and whose holding were heard, by town. */
const heard = new WeakMap<object, { dawn: number; held: number }>();
/** Seconds the moments under the tally stand ("Day breaks.", "For Valhalla.", "Day 7 held"). */
export const clearedShown = 2.5;
/**
 * What the run's card says of the day with the rounds on (`raid-rounds.ts`; the user, 2026-12-01: "when day comes a horn
 * sounds, and it is unit placement time → the player is ready → the round starts → the battle goes on until night
 * comes"): through the battle the seconds to dusk, at dusk how many are left, through the night the seconds to dawn,
 * each with how far its span has gone; for a moment as a day breaks and as it is held, the words of that moment in
 * place of the day's line. The day's horn and the formation's cheer are heard here.
 */
function roundLine(app: GameHudApp, rounds: RoundOutlook): { next: string; share: number; moment: string } {
  const sounds = heard.get(app.town) ?? { dawn: -1, held: -1 },
    span = (since: number, wait: number) => (since + wait > 0 ? Math.max(0, Math.min(1, since / (since + wait))) : 0);
  heard.set(app.town, sounds);
  switch (rounds.phase) {
    case 'dawn':
      // A dawn stands only while the stream is off: no day can begin.
      return { next: '', share: 0, moment: '' };
    case 'round':
      // The day begins by itself at the night's end: the horn, and the formation's cheer as it runs to its places.
      if (sounds.dawn !== rounds.round) {
        sounds.dawn = rounds.round;
        app.cues.push(new Sound(Cue.DuskHorn, 0.9));
        dawnCheer(app as never);
      }
      return {
        next: `Dusk in ${Math.ceil(rounds.wait)} s`,
        share: span(rounds.since, rounds.wait),
        moment: rounds.since < clearedShown ? `${dawnWords(rounds.round)} For Valhalla.` : '',
      };
    case 'dusk':
      // The flow has stopped; what is left is fought on in the day's last light, and night comes once it is cleared.
      return { next: `${rounds.left} left`, share: 1, moment: rounds.since < clearedShown ? 'The horde stops coming. Finish them.' : '' };
    case 'rest':
      // The field was not clear when the night ended: a day of rest, no round; the next comes at the following dawn.
      return { next: rounds.left ? `Rest · ${rounds.left} left` : 'Rest', share: 0, moment: '' };
    case 'night':
      if (rounds.cleared < clearedShown && sounds.held !== rounds.round) {
        sounds.held = rounds.round;
        app.cues.push(new Sound(Cue.Growth, 0.8));
      }
      // The dawn comes by itself; there is no button to call it (the user, 2026-12-02: "remove the call-the-dawn button").
      return {
        next: `Dawn in ${Math.ceil(rounds.wait)} s`,
        share: span(rounds.since, rounds.wait),
        moment: rounds.cleared < clearedShown && rounds.round > 0 ? `Day ${rounds.round} held` : '',
      };
  }
  return { next: '', share: 0, moment: '' };
}
