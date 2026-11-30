// Rounds: an experiment behind the switch `rounds` (`experiments.ts`). The user wrote on 2026-12-01, "And it would be
// good to have them come with a gap in between: Odin stops and the units hold → take up a formation → the next round →
// hold off the round (a round is [over] when all the enemies are felled". So the horde comes in rounds instead of a
// flow that never rests: a breather, then a round that crashes in by the way in as a few large groups, and the round is
// over when every one of its enemies is felled; then the next breather. A round brings what the stream would have
// poured out over `roundSpan` seconds at that minute, so the totals stay near the stream's.
// The round reached is kept in `town.told` as one `round:<n>` entry; the round in progress is transient: a load begins
// a breather, or fights out the raiders the save still holds.
import { MonsterRank } from './combat-events';
import { eliteSlot, sendElite } from './elite-groups';
import { isBoss, sendBoss } from './boss-raids';
import { experiment } from './experiments';
import { firstRaidSent } from './gate-progression';
import { hash01 } from './numeric';
import { odinOf } from './odin-identity';
import { gameMinutes, groupRanks, invasionDials, raidRoom, siegeRaids } from './raid-progression';
import { boundForOdin, huntOdin } from './monster-navigation';
import { placeFlow, sendRanks, type CombatTown } from './town-monsters';
import { TownState } from './town-state';
import { roundSkyRules, tellSky } from './round-sky';
import { setBattle, takeBanked } from './battle-state';
import { gainExperience } from './level-up';
import { sagaWon } from './gate-seals';
import type { Person } from './person';

export const roundRules = {
  /** Seconds between two groups of one round: a round of three hundred comes in over about fifteen seconds. */
  groupGap: 2,
  /** Raiders in one group of a round at most. */
  groupMost: 40,
  /** Raiders in a round at least. */
  least: 6,
  /** The first rounds come smaller, while the first tree children are only workers: round n brings (n / `ramp`)²
   * of its share of the stream, the full share from round `ramp` on. */
  ramp: 6,
  /** Experience a second of the breather skipped is worth when the next round is called early, as a share of the
   * raiders the stream would have sent in that second. */
  callReward: 0.5,
  /** Once all of a round has set out and no more than this many of it (or this share) are left, the last of it go for
   * Odin himself, so a round never ends in a long hunt for stragglers about the buildings. */
  tailMost: 5,
  tailShare: 0.05,
  /** Seconds the last of a round may keep away once they go for Odin, and seconds a day may last in all once all of
   * it has set out: then dusk comes and what is left of it withdraws into the land, unfelled (`crumble`). */
  tailSeconds: 20,
  /** Once all of a round has set out and had `walkIn` seconds to come in, a spell this long with nobody of it felled
   * sends all that is left at Odin. */
  stale: 15,
  walkIn: 40,
  dayMost: 150,
  /** Seconds of the first night, before the first dawn: Odin gives the first trees life and stakes the first tent. */
  firstNight: 45,
  /** A day held before dusk earns a longer night: this share of the day's seconds left (`roundSkyRules.day`). */
  earned: 0.25,
  /** Seconds after the day is held before the remains' experience is paid, as Odin draws them in. */
  payDelay: 1.6,
  /** The hour the first night stands at, as a share of the day: a little before the earliest sunrise. */
  firstHour: 0.15,
  /** Every `bossEvery`th round is a boss round (`bossRound`). */
  bossEvery: 5,
};
export type RoundPhase = 'breather' | 'round';
interface RoundState {
  round: number;
  phase: RoundPhase;
  /** In a breather, when the next round sets out; its length, for the countdown. */
  until: number;
  span: number;
  /** Raiders of the round still to send, and when the next group sets out. */
  left: number;
  nextGroup: number;
  /** Raiders the round brings in all; when it set out, and since when only its last few are left. */
  size: number;
  startedAt: number;
  tailSince: number;
  /** The chronicle's count of the felled when it last rose, and when. */
  felled: number;
  felledAt: number;
  /** When the last round was cleared, and the seconds the last early call skipped. */
  clearedAt: number;
  called: number;
}
const states = new WeakMap<TownState, RoundState>();
const roundTag = /^round:(\d+)$/;
/** The round reached, as the save keeps it. */
export function roundReached(town: TownState): number {
  for (const entry of town.told) {
    const m = roundTag.exec(entry);
    if (m) return Number(m[1]);
  }
  return 0;
}
function keepRound(town: TownState, round: number): void {
  const at = town.told.findIndex((entry) => roundTag.test(entry));
  if (at >= 0) town.told[at] = `round:${round}`;
  else town.told.push(`round:${round}`);
}
const raidersLeft = (town: TownState): number =>
  town.beasts.reduce((n, m) => n + Number(m.raider && m.health > 0), 0);
function stateOf(town: TownState): RoundState {
  let state = states.get(town);
  if (!state) {
    // A load (or the switch turned on) fights out the raiders still afield, else begins a breather.
    const fighting = raidersLeft(town) > 0, round = roundReached(town),
      breather = round ? invasionDials().roundBreather : Math.max(roundRules.firstNight, invasionDials().roundBreather);
    // Experience banked in a battle a save was made in is paid at once.
    payBanked(town);
    state = { round, phase: fighting ? 'round' : 'breather', until: town.time + breather, span: breather, left: 0, nextGroup: town.time, size: 0, startedAt: town.time, tailSince: -1, felled: town.chronicle.monstersSlain, felledAt: town.time, clearedAt: -1e9, called: 0 };
    states.set(town, state);
  }
  return state;
}
/** True for a boss round: every fifth. A hook for the bosses' experiment; rounds send no boss of their own. */
export const bossRound = (round: number): boolean => round > 0 && round % roundRules.bossEvery === 0;
/** Raiders in round `round` when it sets out: the stream's flow at this minute over `roundSpan`, grown per round. */
export function roundSize(town: CombatTown, gate: number, round: number): number {
  const dials = invasionDials();
  const ramp = Math.min(1, (round / roundRules.ramp) ** 2);
  return Math.max(roundRules.least, Math.round((placeFlow(town, gate) * dials.roundSpan) / 60 * ramp * (1 + dials.roundGrowth) ** Math.max(0, round - 1)));
}
/** One group of a round sets out from `gate`, of `size` at most and as much as the cap leaves room for. */
function sendRoundGroup(town: CombatTown, gate: number, size: number): number {
  const seed = town.world.seed(),
    count = town.raidCount,
    room = Math.min(size, raidRoom(town));
  if (room < 1) return 0;
  const ranks: MonsterRank[] = groupRanks(room, gameMinutes(town), (i) => hash01(seed, count, i, 0x7b1)),
    sent = sendRanks(town, gate, ranks);
  ++town.raidCount;
  firstRaidSent(town, gate);
  return sent.length;
}
/** The stream in rounds, in place of the flow (`sendStream`): `gate` is the way in that is open. */
export function stepRounds(town: CombatTown, gate: number): void {
  const state = stateOf(town);
  // The campaign won (`campaign-steps.ts`): no day comes after Surtr's.
  if (town.told.includes(sagaWon)) {
    setBattle(town, false);
    return;
  }
  setBattle(town, state.phase === 'round');
  if (state.phase === 'breather' && town.time - state.clearedAt >= roundRules.payDelay) payBanked(town);
  // A new game opens in the last of the night before its first day.
  tellSky(town, state.phase === 'round', state.until, state.round ? (town.time % TownState.secondsPerDay) / TownState.secondsPerDay : roundRules.firstHour);
  if (state.phase === 'breather') {
    if (town.time < state.until) return;
    state.round += 1;
    keepRound(town, state.round);
    state.phase = 'round';
    state.left = state.size = roundSize(town, gate, state.round);
    state.nextGroup = state.startedAt = town.time;
    state.tailSince = -1;
    setBattle(town, true);
    tellSky(town, true, state.until, roundRules.firstHour);
  }
  // With the bosses on (`boss-raids.ts`) a boss day's boss comes with its first groups, as soon as there is room; the
  // clock's bosses and elite groups do not come.
  if (experiment('bosses') && bossRound(state.round)) sendBoss(town, gate, state.round / roundRules.bossEvery - 1);
  if (state.left > 0 && town.time >= state.nextGroup) {
    // Without the bosses an elite group due by the clock comes with a day, never into a night.
    if (!experiment('bosses')) {
      const elite = eliteSlot(gameMinutes(town));
      if (elite >= 0) sendElite(town, gate);
    }
    const uneven = hash01(town.world.seed(), town.raidCount, 0x40d);
    state.left -= sendRoundGroup(town, gate, Math.min(roundRules.groupMost, siegeRaids.groupMost, state.left));
    state.nextGroup = town.time + roundRules.groupGap * (0.75 + 0.5 * uneven);
  }
  let alive = raidersLeft(town);
  if (town.chronicle.monstersSlain !== state.felled) [state.felled, state.felledAt] = [town.chronicle.monstersSlain, town.time];
  // The last few, or all that is left once nobody of it has fallen for a while (gone round the line after the workers,
  // who only run), go for Odin himself: the round comes to him and to those he leads.
  if (state.left <= 0 && alive > 0 && (alive <= Math.max(roundRules.tailMost, state.size * roundRules.tailShare) ||
    town.time - Math.max(state.felledAt, state.nextGroup + roundRules.walkIn) > roundRules.stale)) {
    if (state.tailSince < 0) state.tailSince = town.time;
    const tail = town.beasts.filter((m) => m.raider && m.health > 0 && !boundForOdin(m));
    huntOdin(town, tail);
    for (const m of tail) m.path = [];
  }
  // The last few that keep away (one stuck at the rim, out of every reach), or a night that outlasts the dark: dawn
  // comes and they crumble, so a round never stands open for ever.
  if (state.left <= 0 && alive > 0 && town.time > state.nextGroup + roundRules.walkIn && ((state.tailSince >= 0 && town.time - state.tailSince > roundRules.tailSeconds) ||
    town.time - state.startedAt > roundRules.dayMost)) {
    crumble(town);
    alive = raidersLeft(town);
  }
  if (state.left <= 0 && alive === 0) {
    // Held: every enemy of the day is felled. The night begins, the longer the sooner the day was held; what Odin
    // learned is paid as he draws the remains in (`payDelay`).
    state.phase = 'breather';
    state.span = Math.round(invasionDials().roundBreather + roundRules.earned * Math.max(0, roundSkyRules.day - (town.time - state.startedAt)));
    state.until = town.time + state.span;
    state.clearedAt = town.time;
    setBattle(town, false);
    tellSky(town, false, state.until, roundRules.firstHour);
  }
}
/** Pays Odin what he learned in the battle. */
function payBanked(town: TownState): void {
  const odin = odinOf(town), points = odin ? takeBanked(town) : 0;
  if (odin && points > 0) gainExperience(town, odin, points);
}
/** What is left of a round at dusk withdraws into the land: gone, not felled. */
function crumble(town: TownState): void {
  // A boss never withdraws: the day is not held until it is felled.
  town.beasts = town.beasts.filter((m) => !(m.raider && m.health > 0) || isBoss(m));
}
/**
 * The player calls the next round now: the breather's seconds left are paid to Odin as a little experience (half of
 * what the stream would have brought in them). Returns the seconds skipped; 0 when there was no breather to cut.
 */
export function callRound(town: CombatTown): number {
  const state = states.get(town);
  if (!state || state.phase !== 'breather' || !invasionDials().stream) return 0;
  const skipped = Math.max(0, state.until - town.time),
    odin: Person | null = odinOf(town);
  if (skipped <= 0) return 0;
  if (odin) {
    const points = Math.round((skipped * placeFlow(town, 0) / 60) * roundRules.callReward);
    if (points > 0) town.rewardExperience(odin, points);
  }
  state.until = town.time;
  state.called = skipped;
  return skipped;
}
/** What the interface tells of the rounds. Undefined before the stream has begun in a game of rounds. */
export interface RoundOutlook {
  round: number;
  phase: RoundPhase;
  /** Seconds of the breather left, and its length. */
  wait: number;
  span: number;
  /** Enemies of the round still to come or afield. */
  left: number;
  /** Seconds since the last round was cleared, and since the round now or last set out. */
  cleared: number;
  begun: number;
  boss: boolean;
}
export function roundOutlook(town: TownState): RoundOutlook | undefined {
  const state = states.get(town);
  if (!state) return undefined;
  return {
    round: state.round,
    phase: state.phase,
    wait: Math.max(0, state.until - town.time),
    span: state.span,
    left: state.left + raidersLeft(town),
    cleared: town.time - state.clearedAt,
    begun: state.round ? town.time - state.startedAt : Infinity,
    boss: bossRound(state.round + (state.phase === 'breather' ? 1 : 0)),
  };
}
/** Seconds before dawn in which the placed go to their places. */
export const duskSeconds = 5;
/** True in the day's battle with the rounds on (a round open, or dawn a few seconds off): the placed stand to their places. */
export function battleNow(town: TownState): boolean {
  const state = states.get(town);
  return !!state && (state.phase === 'round' || state.until - town.time < duskSeconds);
}
