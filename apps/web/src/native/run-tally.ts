// How long the run has held: the time and the enemies felled, in plain words under the clock while the game is
// played, and on the sheet that ends it. The user wrote on 2026-11-30, "It is simply a game of holding off all the
// numbers that come, for as long as you can: how far can you hold, without limit." Both numbers are saved facts:
// the game's clock and the chronicle's count.
import { Align, ButtonStyle, Rect, button, meter } from '../../../../packages/native-ui/src';
import { beginDay, callRound, roundOutlook, type RoundOutlook } from '../../../../packages/engine/src/raid-rounds';
import type { CombatTown } from '../../../../packages/engine/src/town-monsters';
import { keysShown, withKey } from './key-words';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { bossAfield, bossName } from '../../../../packages/engine/src/boss-raids';
import { experiment } from '../../../../packages/engine/src/experiments';
import { TownState } from '../../../../packages/engine/src/town-state';
import { treeBornGame } from '../../../../packages/engine/src/sprouts';
import { runOver } from '../../../../packages/engine/src/gate-seals';
import { stepNames, stepOfDay, stepRules, stepsOn } from '../../../../packages/engine/src/campaign-steps';
import { edgedText, keyChip, pillTile, pillWord } from './odin-arc';
import { hudGlyph } from './hud-glyphs';
import { palette } from '../../../../packages/content/src/midgard-palette';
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
/** The room the tally takes under the top bar, for what must keep clear of it (a guide card over Odin's head). */
export const tallyRoom = 32;
/** With the rounds on the line under the tally is a button a finger's height on touch: more room. */
export const roundsRoom = (touch = false, town?: GameHudApp['town']): number =>
  // While the placement waits the large "Begin the day" and its line take more (`beginButton`).
  !experiment('rounds') ? 0 : town && roundOutlook(town)?.phase === 'dawn' ? (touch ? 76 : 66) : touch ? 40 : 26;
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
/** Under the clock, plain words with no board: the time held and the enemies felled. */
export function runTally(app: GameHudApp, width: number): void {
  const town = app.town;
  if (!tallyShown(town)) return;
  const c = app.context,
    now = c.time(),
    count = felled(town);
  let beats = beatsOf.get(town);
  if (!beats || count < beats.count) beatsOf.set(town, (beats = { count, beat: -1e9, hundred: -1e9 }));
  if (count > beats.count) {
    if (Math.floor(count / 100) > Math.floor(beats.count / 100)) beats.hundred = now;
    if (now - beats.beat >= tallyBeat.beat) beats.beat = now;
    beats.count = count;
  }
  const still = app.theme.reducedMotion,
    swell = (since: number, span: number) => (since >= 0 && since < span ? Math.sin((Math.PI * since) / span) : 0),
    grow = still ? 0 : Math.max(swell(now - beats.beat, tallyBeat.beat) * tallyBeat.grow, swell(now - beats.hundred, tallyBeat.hundred) * tallyBeat.hundredGrow),
    inked = now - beats.hundred < tallyBeat.inked,
    clock = topBarLayout(width, app.touchMode).clock,
    wide = Math.max(clock.w, 220),
    // It swells about its own middle, so nothing beside it moves.
    words = new Rect(Math.round(clock.x + clock.w / 2 - wide / 2), clock.y + clock.h + 5 - grow / 2, wide, 16 + grow);
  const rounds = shownRounds(town),
    // At dawn the game is in placement (`placement-mode.ts`), and says so with the day it prepares.
    // The first night is the first preparation, before day 1 (`firstPreparation`).
    head = rounds?.phase === 'dawn' && rounds.round === 0 ? 'Night · Placement · '
      : rounds?.phase === 'dawn' ? `Placement · ${dayWords(rounds.round + 1)} · ` : rounds && rounds.round > 0 ? `${dayWords(rounds.round)} · ` : '';
  edgedText(c, words, `${head}Held ${heldWords(heldSeconds(town))} · ${count} felled`, 12 + grow, true, Align.Center, inked ? app.theme.inkAccent : undefined);
  // With the rounds on the line under it is the day's (`roundLine`) in place of the best, and the boss bar goes below.
  if (rounds) {
    roundLine(app, rounds, new Rect(words.x, clock.y + clock.h + 21, wide, 13));
    bossBar(app, clock.x + clock.w / 2, clock.y + clock.h + 21 + roundsRoom(app.touchMode, app.town));
    c.requestAnimationFrame();
    return;
  }
  // The best kept in this browser, small under it; once this run has held longer, "New best" in the accent ink.
  const best = bestRun();
  if (best) {
    const beyond = heldSeconds(town) > best.held,
      under = new Rect(words.x, clock.y + clock.h + 21, wide, 13);
    edgedText(c, under, beyond ? 'New best' : `Best ${heldWords(best.held)}`, 11, beyond, Align.Center, beyond ? app.theme.inkAccent : undefined);
  }
  bossBar(app, clock.x + clock.w / 2, clock.y + clock.h + (best ? 38 : 24));
  if (grow > 0 || inked) c.requestAnimationFrame();
}
/** Under the tally while a boss lives (`boss-raids.ts`, an experiment): its name and one small bar of its health. */
export function bossBar(app: GameHudApp, middle: number, top: number): void {
  const boss = experiment('bosses') ? bossAfield(app.town) : undefined;
  if (!boss) return;
  const c = app.context, w = 150, share = boss.health / Math.max(1e-6, boss.vigor);
  edgedText(c, new Rect(Math.round(middle - 110), top, 220, 14), bossName(app.town, boss), 11, true, Align.Center);
  meter(c, new Rect(Math.round(middle - w / 2), top + 16, w, 6), share, app.theme.danger);
}
/** The day as the tally and the end's sheet tell it: with the campaign in steps (`campaign-steps.ts`), its step too. */
export const dayWords = (day: number): string => (stepsOn() ? `${stepNames[stepOfDay(day)]} · Day ${day}` : `Day ${day}`);
/** What is told as a day breaks: the first day of a step says which family comes. */
function dawnWords(day: number): string {
  if (stepsOn() && day > 1 && (day - 1) % stepRules.daysPerStep === 0)
    return stepOfDay(day) === 1 ? 'The frost comes down from the mountains.' : "Muspell's fire comes.";
  return 'Day breaks.';
}
/**
 * "Begin the day" while the placement waits (the user, 2026-12-01: "'Begin the day': emphasise this... it would be good
 * to emphasise it like a tutorial"): a large white pill trimmed in gilt that swells a little, flat, every second and a
 * half (none with reduced motion), its key N with a mouse; on the first three dawns a short line under it, and in the
 * first night a gilt chevron beside it pointing at it, whatever the guide's switch, since it is the one thing the player
 * must do.
 */
function beginButton(app: GameHudApp, line: Rect, round: number): void {
  const c = app.context, t = app.theme, touch = app.touchMode,
    words = 'Begin the day',
    swell = t.reducedMotion ? 0 : Math.max(0, Math.sin((c.time() * Math.PI * 2) / 1.5)) * 3,
    w = Math.ceil(c.textWidth(words, touch ? 17 : 16, true)) + (keysShown(app) ? 64 : 40) + swell * 2,
    h = (touch ? 48 : 40) + swell,
    r = new Rect(Math.round(line.x + (line.w - w) / 2), line.y - 2 - swell / 2, w, h),
    p = pillTile(c, 'round-begin', r, () => beginDay(app.town), { marked: true });
  pillWord(c, r, words, touch ? 17 : 16, p.lift, keysShown(app) ? 24 : 0, 1);
  if (keysShown(app)) keyChip(c, r, 1, 'N', p.lift);
  if (round < 3) edgedText(c, new Rect(line.x - 120, r.y + r.h + 4, line.w + 240, 16), 'When your line is ready, begin the day', 12, true, Align.Center);
  if (round === 0) {
    const nudge = t.reducedMotion ? 0 : Math.sin(c.time() * Math.PI * 2) * 4;
    const [gr, gg, gb] = palette.gilt.lit;
    hudGlyph(c, 'next', r.x - 18 + nudge, r.y + r.h / 2, { r: gr, g: gg, b: gb, a: 255 }, 1.2, t.ink);
  }
  if (!t.reducedMotion) c.requestAnimationFrame();
}
/** The rounds of the experiment `rounds`, while it is on and the stream has begun. */
export const shownRounds = (town: GameHudApp['town']): RoundOutlook | undefined => (experiment('rounds') ? roundOutlook(town) : undefined);
/** The last day whose dawn's horn and whose holding were heard, by town. */
const heard = new WeakMap<object, { dawn: number; held: number }>();
/** Seconds the moments under the tally stand ("Day breaks.", "For Valhalla.", "Day 7 held"). */
export const clearedShown = 2.5;
/**
 * Under the tally with the rounds on (`raid-rounds.ts`; the user, 2026-12-01: "when day comes a horn sounds, and it is
 * unit placement time → the player is ready → the round starts → the battle goes on until night comes"):
 * at dawn the horn and "Day breaks.", then the button that begins the day (N), a finger's height on touch, where
 * the drawer may be closed; as it begins "For Valhalla."; through the battle the seconds to dusk; at dusk how many are
 * left; held, "Day 7 held"; through the night the seconds to dawn on a button that calls it now (N).
 */
function roundLine(app: GameHudApp, rounds: RoundOutlook, line: Rect): void {
  const c = app.context, t = app.theme,
    sounds = heard.get(app.town) ?? { dawn: -1, held: -1 },
    moment = (words: string, since: number) => {
      const swell = t.reducedMotion ? 0 : Math.sin(Math.PI * Math.min(1, since / 0.6)) * 3;
      edgedText(c, new Rect(line.x - 40, line.y - swell / 2, line.w + 80, 18 + swell), words, 15 + swell, true, Align.Center, t.inkAccent);
    },
    pill = (id: string, words: string, act: () => unknown, style = ButtonStyle.Default) => {
      const w = Math.max(line.w, Math.ceil(c.textWidth(words, 14, false)) + 32), h = app.touchMode ? 36 : 22;
      button(c, id, new Rect(Math.round(line.x + (line.w - w) / 2), line.y - 2, w, h), words, () => act(), style);
    };
  heard.set(app.town, sounds);
  switch (rounds.phase) {
    case 'dawn':
      // The first night's preparation has no horn and no dawn's words: they come as the player begins day 1.
      if (rounds.round > 0 && sounds.dawn !== rounds.round) {
        sounds.dawn = rounds.round;
        app.cues.push(new Sound(Cue.DuskHorn, 0.9));
      }
      if (rounds.round > 0 && rounds.since < clearedShown) moment(dawnWords(rounds.round + 1), rounds.since);
      else beginButton(app, line, rounds.round);
      return;
    case 'round':
      // Day 1 begun from the first night: the horn at its dawn.
      if (rounds.round === 1 && sounds.dawn < 1) {
        sounds.dawn = 1;
        app.cues.push(new Sound(Cue.DuskHorn, 0.9));
      }
      if (rounds.since < clearedShown) moment(rounds.round === 1 ? 'Day breaks. For Valhalla.' : 'For Valhalla.', rounds.since);
      else edgedText(c, line, `Dusk in ${Math.ceil(rounds.wait)} s`, 11, false, Align.Center);
      return;
    case 'dusk':
      // The flow has stopped; what is left is fought on into the night.
      if (rounds.since < clearedShown) moment('Night falls. Hold on.', rounds.since);
      else edgedText(c, line, `${rounds.left} left`, 11, false, Align.Center);
      return;
    case 'rest':
      // The field was not clear when the night ended: a day of rest, no round; the next comes at the following dawn.
      edgedText(c, line, rounds.left ? `Rest · ${rounds.left} left · Day ${rounds.round + 1} comes at dawn` : `Rest · Day ${rounds.round + 1} comes at dawn`, 11, true, Align.Center);
      return;
    case 'night':
      if (rounds.cleared < clearedShown) {
        if (sounds.held !== rounds.round) {
          sounds.held = rounds.round;
          app.cues.push(new Sound(Cue.Growth, 0.8));
        }
        moment(`Day ${rounds.round} held`, rounds.cleared);
      } else pill('round-call', withKey(app, `Dawn in ${Math.ceil(rounds.wait)} s · Call the dawn`, 'N'), () => callRound(app.town));
  }
}
