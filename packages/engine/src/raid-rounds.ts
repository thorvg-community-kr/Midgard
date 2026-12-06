// Rounds: an experiment behind the switch `rounds` (`experiments.ts`). The horde comes by days. The user wrote on
// 2026-12-01: "It would be better to have units created by day. And by day time stops for a while: when day comes a
// horn sounds, and it is unit placement time → the player is ready → the round starts → the battle goes on until night
// comes (the enemies must come out without end. They must come pressing in, as if pushing)." So a day is:
//   dawn   the horn sounds and the world's clock stands (`stands`): the player gives life, stakes, places and merges;
//          nothing presses, no timer runs out. Levels come in the battle as kills teach Odin, their cards at once;
//   round  the player begins the day ("Begin the day"); for the day's own length (`battleLength`) the horde pours in by the way in as a
//          flow without gaps, thickening through the day; a boss day's boss comes in its second half;
//   dusk   the flow stops but the battle goes on into the night (the user: "when it takes long, let the battle go on
//          continuing into the night"); what is left presses on Odin and his line; nothing withdraws but what reaches
//          nobody (after `withdraw` with none felled, the last few after `tailStuck`; never a boss); the day is held when
//          the field is clear;
//   night  the rest, from then until the night's end (`roundBreather` after dusk), skippable; then the next dawn;
//   rest   a field not clear when the night ends: "if the sync does not fit, that day just does not run a round and they
//          rest". The fight is finished; the settlement works, the player may prepare; no round comes this day, and
//          the next comes at the following dawn. The days counted are the rounds fought, never the sunrises.
// The day reached is one `round:<n>` entry of `town.told` (`roundReached`); the rest is transient: a load begins at
// dawn, or at dusk to fight out the raiders a save still holds.
import { closeDay } from './unit-deeds';
import { bandFill } from './band-press';
import { MonsterRank } from './combat-events';
import { distance, type Point } from './geometry';
import { eliteSlot, sendElite } from './elite-groups';
import { isBoss, sendBoss } from './boss-raids';
import { bossesOfDay, dayLength } from './campaign-steps';
import { experiment } from './experiments';
import { firstRaidSent } from './gate-progression';
import { hash01 } from './numeric';
import { odinOf } from './odin-identity';
import { flowRate, flowSwell, gameMinutes, groupRanks, invasionDials, pressBrutes, pressOn, raidRoom, siegeRaids } from './raid-progression';
import { boundForOdin, huntOdin } from './monster-navigation';
import { sendRanks, settlementMight, type CombatTown } from './town-monsters';
import { TownState } from './town-state';
import { poseFirstNight, tellSky } from './round-sky';
import { roundReached, setPhase, takeBanked, type DayPhase } from './battle-state';
import { gainExperience } from './level-up';
import { sagaWon } from './gate-seals';
import { isTreeBorn } from './sprout-rules';

export { roundReached };
export const roundRules = {
  /** Seconds between two groups of the day's flow, half again early or late by the world's seed. */
  groupGap: 2,
  /** Raiders in one group at most. */
  groupMost: 12,
  /** The day's flow is the stream's at `minutesPerDay` of play a day (day 1 at the stream's first minute). */
  minutesPerDay: 3,
  /** The day keeps this many raiders afield through its battle, `fillPerDay` more each day up to the cap: what falls is
   * sent again at the next group, and what the day's flow would send past it presses on as the cap's pressure
   * (`pressOn`), bulkier and tougher rather than more. Few and tough since 2026-12-03 (the user: "the enemies die far
   * too easily while ours barely die, or we don't really need so many units"): 36 on day 1 to 92 on day 9 (30 to 78 until a harder day 1 was asked for), each
   * raider several blows; it was 100 to 200, most of them felled in one. */
  /** The share of a night before a boss's day (the user, 2026-12-06: the waits before days 1, 4 and 7 are good, the
   * others a little shorter; a boss's day comes sooner). */
  bossEve: 0.7,
  // Near-symmetric since 2026-12-06: about as many afield as the band has fighters, 11 on day 1 to 51 on day 9 (it was
  // 36 and 8 a day), each worth about one tree child.
  fillFirst: 11,
  fillPerDay: 5,
  /** The day's flow against the stream's (it was 1.5 while 100 to 200 stood afield): with few afield most of the flow is
   * the cap's pressure, so a thin flow keeps the first days from hardening at once and the late ones pressing hard. */
  thick: 0.2,
  /** Within a day the flow thickens from `early` to `late` of its strength, so its last third presses hardest. */
  early: 0.6,
  late: 1.4,
  /** After dusk, with none felled for `withdraw` seconds what still keeps away withdraws, unfelled; never a boss. */
  withdraw: 60,
  /** After dusk no more than this many (or this share of the day's sending) are the last few (`tailStuck`). */
  tailMost: 5,
  tailShare: 0.05,
  /** Seconds the last few may go without one falling before they withdraw. */
  tailStuck: 25,
  /** Past dusk while a boss day's boss lives the flow rises by this share a minute, to this much more at most. */
  bossOvertime: 0.25,
  bossOvertimeMost: 0.75,
  /** After the main boss falls, a beat in seconds, then the wave of crumbling spreads this many tiles a second. */
  bossBeat: 0.6,
  bossWave: 14,
  /** A boss day's bosses set out at this share of the day. */
  bossAt: 0.5,
};
/** Seconds of a new game's first night: long enough for the first tent to rise before day 1 begins by itself. */
export const firstNightLength = 135;
export type RoundPhase = DayPhase;
/** Set on the tick a battle starts or its field clears. */
export type RoundBoundary = { round: number; phase: 'round' } | { round: number; phase: 'night'; nightLeft: number };
interface RoundState {
  boundary?: RoundBoundary;
  round: number;
  phase: RoundPhase;
  /** When the phase began. */
  since: number;
  /** In a night, when the dawn comes. */
  until: number;
  /** The day's groups: when the next sets out, and how many have set out today. */
  nextGroup: number;
  sent: number;
  /** Groups due today, sent or not: what draws each one's size and gap from the world's seed. */
  groups: number;
  /** How many of a boss day's bosses have set out; the main one's id (-1 none), where it stood last, and when it fell
   * (-1 while it stands). */
  bossSent: number;
  mainBoss: number;
  /** When the day reached its dusk (-1 before): a boss day's flow goes on past it while its boss lives. */
  duskAt: number;
  bossAt: Point;
  bossFell: number;
  /** In a rest day, when it ends. */
  restUntil: number;
  /** Whether a living tree child has stood in this day's battle (`stepAlone`). */
  hadChildren: boolean;
  /** After dusk: the chronicle's count of the felled when it last rose, and when. */
  felled: number;
  felledAt: number;
  /** When the last day was held. */
  heldAt: number;
}
const states = new WeakMap<TownState, RoundState>();
export const lastRoundBoundary = (town: TownState): RoundBoundary | undefined => states.get(town)?.boundary;
function keepRound(town: TownState, round: number): void {
  const at = town.told.findIndex((entry) => /^round:\d+$/.test(entry));
  if (at >= 0) town.told[at] = `round:${round}`;
  else town.told.push(`round:${round}`);
}
const raidersLeft = (town: TownState): number =>
  town.beasts.reduce((n, m) => n + Number(m.raider && m.health > 0), 0);
function stateOf(town: TownState): RoundState {
  let state = states.get(town);
  if (!state) {
    // A load (or the switch turned on) fights out the raiders still afield at a dusk, else stands at a dawn; a new game
    // (no day yet) begins in a short night by starlight (the user: "it would be better just to start from night").
    const fighting = raidersLeft(town) > 0, round = roundReached(town);
    // A new game opens in its first night, a timed preparation by starlight (`firstNightLength`); a load fights out at a
    // dusk the raiders it holds, else stands in a night.
    state = { round, phase: fighting ? 'dusk' : 'night', since: town.time,
      until: town.time + (fighting || round > 0 ? nightLength(round + 1) : firstNightLength), nextGroup: town.time, sent: 0, groups: 0, bossSent: 0, mainBoss: -1, duskAt: -1, bossAt: { x: 0, y: 0 }, bossFell: -1, restUntil: town.time, felled: town.chronicle.monstersSlain, felledAt: town.time, heldAt: -1e9, hadChildren: livingChildren(town) > 0 };
    states.set(town, state);
    // Experience an older save banked through a day is paid at once.
    payBanked(town);
  }
  return state;
}
const enter = (town: TownState, state: RoundState, phase: RoundPhase): void => {
  state.phase = phase;
  state.since = town.time;
  setPhase(town, phase);
};
/** True for a boss day (`bossesOfDay`: with the campaign the third and fifth of each step, else every fifth). */
export const bossRound = (round: number): boolean => bossesOfDay(round).length > 0;
/** Minutes of the stream a day stands for (day 1 at its first minute): what sets its ranks and its flow. */
export const dayMinutes = (day: number, progress = 0): number => (Math.max(1, day) - 1 + progress) * roundRules.minutesPerDay;
/** Raiders a minute in day `day` at `progress` of its battle (0 to 1): the stream's flow at the day's minutes,
 * thicker by `roundGrowth` each day and from early to late within the day. */
export function dayFlow(town: CombatTown, day: number, progress: number): number {
  const dials = invasionDials(), minutes = dayMinutes(day, progress),
    within = roundRules.early + (roundRules.late - roundRules.early) * Math.max(0, Math.min(1, progress));
  return flowRate(minutes, settlementMight(town), false, town.days) * flowSwell(town.world.seed(), day, minutes) *
    (1 + dials.roundGrowth) ** Math.max(0, day - 1) * within * roundRules.thick;
}
/** Raiders the day keeps afield through its battle (`fillFirst`), never past the cap: its floor and its own cap. */
export const dayFill = (day: number): number =>
  Math.min(siegeRaids.mostRaiders, roundRules.fillFirst + roundRules.fillPerDay * (Math.max(1, day) - 1));
/** The day's floor afield for this band: a band stronger than the day expects meets more of them at once (`bandFill`),
 * since toughness alone only made each die a little later at a line that holds (2026-12-06: day 7). */
const fillFor = (town: TownState, day: number): number => Math.min(siegeRaids.mostRaiders, dayFill(day) * bandFill(town));
/** One group of the day sets out from `gate`, of `size` at most and as much as the cap leaves room for. */
function sendRoundGroup(town: CombatTown, gate: number, size: number, minutes: number): number {
  const seed = town.world.seed(),
    count = town.raidCount,
    room = Math.min(size, raidRoom(town) - (siegeRaids.mostRaiders - fillFor(town, roundReached(town))));
  // What the cap holds back presses on: the next groups come bulkier and tougher (`pressure`).
  pressOn(town, size - room);
  if (room < 1) return 0;
  const ranks: MonsterRank[] = groupRanks(room, minutes, (i) => hash01(seed, count, i, 0x7b1), pressBrutes(town)),
    sent = sendRanks(town, gate, ranks);
  ++town.raidCount;
  firstRaidSent(town, gate);
  return sent.length;
}
/** The stream in days, in place of the flow (`sendStream`): `gate` is the way in. */
export function stepRounds(town: CombatTown, gate: number): void {
  const state = stateOf(town);
  // The campaign won (`campaign-steps.ts`): no day comes after Surtr's.
  if (town.told.includes(sagaWon)) {
    setPhase(town, 'night');
    return;
  }
  setPhase(town, state.phase);
  const dayLength = battleLength(state.round),
    progress = state.phase === 'round' ? (town.time - state.since) / dayLength : 0;
  // The sky: a battle and a rest day run through the day, and a battle fought on past its day (what is left after dusk,
  // a boss day's overtime) stays in the day's last light (the user, 2026-12-03: "when the battle runs long it turns to
  // night... better to keep it day all through the battle"); night comes once the field is clear, its hour running on to
  // the night's end.
  const fightingOn = state.phase === 'dusk' || (state.phase === 'round' && state.duskAt >= 0),
    sky = state.phase === 'rest' ? Math.min(1, (town.time - state.since) / dayLength)
      : fightingOn ? 1
      : state.phase === 'night' ? Math.min(1, 1 - Math.max(0, state.until - town.time) / nightLength(state.round + 1)) : progress;
  // A new game's first night is its first preparation (the user, 2026-12-01: "It would be good to start from night. That
  // way: build buildings, refine the units and place them → the first starting cycle."), timed like every night since
  // the user's 2026-12-02 word (see `dawn`), posed before the first frame (`poseFirstNight`).
  const first = firstNight(town, state);
  if (first) poseFirstNight(town);
  tellSky(town, first ? 'night' : state.phase === 'rest' || fightingOn ? 'round' : state.phase, first ? 0.9 : sky, (town.time % TownState.secondsPerDay) / TownState.secondsPerDay);
  // The day's main boss fallen: the day is its, and the rest of the horde dies by itself.
  if (bossFallWave(town, state)) return;
  switch (state.phase) {
    case 'dawn':
      // Only while the stream is off (no day can begin) does a dawn stand.
      beginDay(town);
      return;
    case 'round': {
      // A boss day's boss comes in the day's second half; while the cap keeps it back, the flow waits for it.
      const bossWaits = !sendDayBoss(town, state, gate, progress);
      if (town.time >= state.nextGroup && !bossWaits) {
        if (!experiment('bosses')) {
          const elite = eliteSlot(gameMinutes(town));
          if (elite >= 0) sendElite(town, gate);
        }
        const seed = town.world.seed(), n = ++state.groups,
          gap = roundRules.groupGap * (0.75 + 0.5 * hash01(seed, state.round, n, 0x40d)),
          // Past dusk (a boss day whose boss lives) at the day's late strength, rising by `bossOvertime` a minute to
          // `bossOvertimeMost` more, so stalling is punished but a line that holds is not simply erased.
          overtime = state.duskAt >= 0 ? 1 + Math.min(roundRules.bossOvertimeMost, (roundRules.bossOvertime * (town.time - state.duskAt)) / 60) : 1,
          due = (dayFlow(town, state.round, Math.min(1, progress)) * overtime * gap) / 60,
          flowed = Math.floor(due) + Number(hash01(seed, state.round, n, 0x40e) < due - Math.floor(due)),
          // Below the day's floor afield (`dayFill`) the group makes up what is missing.
          size = Math.max(flowed, Math.ceil(fillFor(town, state.round) - (siegeRaids.mostRaiders - raidRoom(town))));
        if (size > 0) state.sent += sendRoundGroup(town, gate, Math.min(roundRules.groupMost, siegeRaids.groupMost, size), dayMinutes(state.round, Math.min(1, progress)));
        state.nextGroup = town.time + gap;
      }
      // Dusk; but on a boss day while its main boss lives the flow goes on into the night ("if the boss is caught late,
      // the enemies keep coming out without end"), and the night's end is still counted from the dusk.
      if (progress >= 1 && state.duskAt < 0) {
        state.duskAt = town.time;
        state.until = town.time + nightLength(state.round + 1);
      }
      if (progress >= 1 && !bossLives(town, state)) {
        enter(town, state, 'dusk');
        state.felledAt = town.time;
      }
      return;
    }
    case 'dusk':
    case 'rest': {
      sendDayBoss(town, state, gate, 1);
      let alive = raidersLeft(town);
      if (town.chronicle.monstersSlain !== state.felled) [state.felled, state.felledAt] = [town.chronicle.monstersSlain, town.time];
      // After dusk what is left presses on Odin and those with him: none stands about the base in the dark.
      if (alive > 0) {
        const left = town.beasts.filter((m) => m.raider && m.health > 0 && !boundForOdin(m));
        if (left.length) {
          huntOdin(town, left);
          for (const m of left) m.path = [];
        }
      }
      // The last few that reach nobody (a spitter standing off at the rim, seen on day 4) withdraw once none has fallen
      // for `tailStuck`; any number of them after `withdraw`. Never a boss.
      const fewLeft = alive <= Math.max(roundRules.tailMost, state.sent * roundRules.tailShare);
      if (alive > 0 && town.time - state.felledAt > (fewLeft ? roundRules.tailStuck : roundRules.withdraw)) {
        town.beasts = town.beasts.filter((m) => !(m.raider && m.health > 0) || isBoss(m));
        alive = raidersLeft(town);
      }
      if (state.phase === 'dusk') {
        // The field clear before the night's end: the day is held and the rest of the night is rest. Still fighting when
        // the night ends: the next day simply begins, and what is left fights on (the user, 2026-12-02: "Apart from
        // level-ups, let the play continue linearly."; it was a rest day with no round).
        if (alive === 0 && town.time < state.until) {
          enter(town, state, 'night');
          state.heldAt = town.time;
          state.boundary = { round: state.round, phase: 'night', nightLeft: state.until - town.time };
        } else if (town.time >= state.until) dawn(town, state);
      } else if (alive === 0 && town.time >= state.restUntil) {
        // The rest day over and its field clear: its night, then a dawn with a round.
        enter(town, state, 'night');
        state.until = town.time + nightLength(state.round + 1);
      }
      return;
    }
    case 'night':
      if (town.time >= state.until) dawn(town, state);
      return;
  }
}
/** Sends a boss day's bosses (`bossesOfDay`) once `progress` has passed `bossAt`, the day's own first. False only while
 * one is due and has not set out. */
function sendDayBoss(town: CombatTown, state: RoundState, gate: number, progress: number): boolean {
  const bosses = experiment('bosses') ? bossesOfDay(state.round) : [];
  if (state.bossSent >= bosses.length || progress < roundRules.bossAt) return true;
  while (state.bossSent < bosses.length) {
    const boss = bosses[state.bossSent];
    if (!sendBoss(town, gate, boss.slot)) break;
    // The day's boss: its fall ends the day (`bossFallWave`).
    state.mainBoss = [...town.beasts].reverse().find((m) => isBoss(m) && m.health > 0)?.id ?? -1;
    ++state.bossSent;
  }
  return state.bossSent >= bosses.length;
}
/**
 * A boss day is its boss's (the user, 2026-12-01: "Make it so that when just the boss is felled, the rest all die by
 * themselves."): when the day's main boss falls, the flow stops, and every raider afield (the echo too) crumbles where it
 * stands in a wave spreading from where the boss fell (`bossWave` tiles a second, after a beat of `bossBeat`); they
 * count as felled, leave their remains for Odin to draw in and teach him as any kill of his (the user: "It is right that
 * the crumbled enemies ... give experience too."). Then the day is held as any other. True while the wave runs.
 */
function bossFallWave(town: CombatTown, state: RoundState): boolean {
  if (state.mainBoss < 0) return false;
  const boss = town.beasts.find((m) => m.id === state.mainBoss);
  if (boss && boss.health > 0) {
    state.bossAt = { ...boss.position };
    return false;
  }
  if (state.bossFell < 0) state.bossFell = town.time;
  const reach = Math.max(0, town.time - state.bossFell - roundRules.bossBeat) * roundRules.bossWave,
    odin = odinOf(town);
  let left = 0;
  for (const m of town.beasts) {
    if (!m.raider || m.health <= 0) continue;
    // Felled as by Odin's own hand: counted, and his to learn from (the user: "the crumbled enemies ... give
    // experience too").
    if (distance(m.position, state.bossAt) <= reach) town.hurtCreature(m, m.health + 1, odin);
    else ++left;
  }
  if (left) {
    // The flow stops at once: the day goes to its dusk, its night counted from now.
    if (state.phase === 'round') {
      enter(town, state, 'dusk');
      state.felledAt = town.time;
      if (state.duskAt < 0) state.until = town.time + nightLength(state.round + 1);
    }
    return true;
  }
  state.mainBoss = -1;
  if (state.phase === 'round') {
    enter(town, state, 'dusk');
    if (state.duskAt < 0) state.until = town.time + nightLength(state.round + 1);
  }
  return false;
}
/** A boss day's main boss is due or afield and not yet fallen. */
function bossLives(town: TownState, state: RoundState): boolean {
  if (!experiment('bosses') || !bossesOfDay(state.round).length) return false;
  if (state.mainBoss < 0) return state.bossSent === 0;
  return town.beasts.some((m) => m.id === state.mainBoss && m.health > 0);
}
/** Seconds from dusk to the dawn of day `next` (`roundBreather`): the night's battle, then its rest; shorter before a
 * boss's day (`bossEve`), so only the night before a step's first day is a long one. */
const nightLength = (next: number): number => Math.max(1, invasionDials().roundBreather * (bossRound(next) ? roundRules.bossEve : 1));
/**
 * The dawn comes by itself and the day begins at once (the user, 2026-12-02: "Remove the start button we press. Just:
 * round end → spending the night, with a time limit, and during it formations can be drawn. (Moving into the
 * formation: just in the morning when the battle starts, automatically, the horn sounds and they go 'wa-wa-wa-wa' into
 * the formation, and the horde rushes in.)"): the horn and the cheer are the interface's, on the day's start.
 */
function dawn(town: TownState, state: RoundState): void {
  enter(town, state, 'dawn');
  beginDay(town);
}
/** Pays Odin what an older save banked through a day (`takeBanked`). */
function payBanked(town: TownState): void {
  const odin = odinOf(town), points = odin ? takeBanked(town) : 0;
  if (odin && points > 0) gainExperience(town, odin, points);
}
/** Seconds day `day`'s battle lasts: its own length (`dayLength`) times the Invasion row "Day length". */
export const battleLength = (day: number): number => Math.max(10, dayLength(day) * invasionDials().dayScale);
/** The day begins (at a dawn, by itself, `dawn`). False when it is not dawn or the stream is off. */
export function beginDay(town: TownState): boolean {
  const state = states.get(town);
  if (!state || state.phase !== 'dawn' || !invasionDials().stream || town.told.includes(sagaWon)) return false;
  state.round += 1;
  closeDay(town, state.round);
  keepRound(town, state.round);
  enter(town, state, 'round');
  state.nextGroup = town.time;
  state.sent = state.groups = 0;
  state.bossSent = 0;
  state.mainBoss = state.bossFell = state.duskAt = -1;
  state.hadChildren = livingChildren(town) > 0;
  state.boundary = { round: state.round, phase: 'round' };
  return true;
}
/** A boundary save is taken on the transition tick itself. Resume its phase without beginning another day. */
export function restoreRoundBoundary(town: TownState, value: unknown): void {
  if (!value || typeof value !== 'object') return;
  const { round, phase, nightLeft } = value as Record<string, unknown>;
  if (typeof round !== 'number' || !Number.isInteger(round) || round < 1 ||
      round !== roundReached(town) || town.told.includes(sagaWon)) return;
  if (phase === 'round') {
    enter(town, stateOf(town), phase);
    return;
  }
  if (phase !== 'night' || typeof nightLeft !== 'number' || !Number.isFinite(nightLeft) || nightLeft < 0) return;
  const state = stateOf(town);
  enter(town, state, phase);
  state.until = town.time + nightLeft;
  state.heldAt = town.time;
}
/** Tree children standing, of every kind. */
function livingChildren(town: TownState): number {
  let n = 0;
  for (const p of town.folk) if (isTreeBorn(p) && p.health > 0 && p.downedAt < 0) ++n;
  return n;
}
/** The night skipped: the dawn comes now. False when it is not night. */
export function callRound(town: TownState): boolean {
  const state = states.get(town);
  if (!state || state.phase !== 'night') return false;
  dawn(town, state);
  return true;
}
/** True in a new game's first night, before day 1, by starlight. */
const firstNight = (_town: TownState, state: RoundState): boolean => state.round === 0 && state.phase === 'night';
/** True at dawn with the rounds on: the world's clock stands (no renewal, no shift work, no daily regrowth). */
export const stands = (town: TownState): boolean => states.get(town)?.phase === 'dawn';
/** What the interface tells of the days. Undefined before the rounds have looked at the town. */
export interface RoundOutlook {
  round: number;
  phase: RoundPhase;
  /** Seconds the phase has lasted; in the battle, to dusk; in the night, to dawn. */
  since: number;
  wait: number;
  /** Enemies afield. */
  left: number;
  /** Seconds since the last day was held. */
  cleared: number;
  /** A boss day: the day now, or at dawn and night the next. */
  boss: boolean;
}
export function roundOutlook(town: TownState): RoundOutlook | undefined {
  const state = states.get(town);
  if (!state) return undefined;
  const day = battleLength(state.round + (state.phase === 'dawn' ? 1 : 0));
  return {
    round: state.round,
    phase: state.phase,
    since: town.time - state.since,
    wait: state.phase === 'round' ? Math.max(0, state.since + day - town.time) : state.phase === 'night' ? Math.max(0, state.until - town.time) : 0,
    left: raidersLeft(town),
    cleared: town.time - state.heldAt,
    boss: bossRound(state.round + (state.phase === 'dawn' || state.phase === 'night' ? 1 : 0)),
  };
}
/** True from dawn to dusk with the rounds on: the placed stand to their places. */
export function battleNow(town: TownState): boolean {
  const state = states.get(town);
  return !!state && state.phase !== 'night';
}
