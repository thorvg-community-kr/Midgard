import { roundReached } from './battle-state';
import { Structure, isSeat } from './building-catalog';
import type { Building } from './town-models';
import type { Point } from './geometry';
import { distance } from './geometry';
import { TownState } from './town-state';
import { treeBornGame } from './sprouts';
import { Season } from './town-models';
import { MonsterRank } from './combat-events';
import { hash01 } from './numeric';

export function campTier(kind: Structure): number {
  return kind === Structure.Castle ? 3 : kind === Structure.Keep ? 2 : kind === Structure.Palisade ? 1 : 0;
}

/** The number in a wave stops growing with the calendar after this many weeks. */
export const threatWeeks = 12;
/** A creature keeps the level it had when it left its dungeon. */
const highestWaveLevel = 16;
export function siegeMonsterLevel(days: number, distanceFromCamp: number): number {
  const distanceLevels = Math.floor(Math.max(0, distanceFromCamp - 12) / 12);
  return Math.min(highestWaveLevel, 1 + Math.floor(days / 7) + distanceLevels);
}
/** A wave keeps the threat of its muster. Fortifying the target does not increase damage or health. */
export function dungeonThreat(days: number, origin: Point, buildings: readonly Building[], level?: number) {
  const nearest = buildings
    .filter((b) => isSeat(b.kind) && b.built() && distance(b.center, origin) <= TownState.campReach * 2)
    .sort((a, b) => distance(a.center, origin) - distance(b.center, origin))[0];
  const week = Math.max(0, Math.floor(days / 7)),
    growth = level === undefined ? Math.min(threatWeeks, week) : level - 1,
    tier = nearest ? campTier(nearest.kind) : 0;
  return {
    week,
    tier,
    count: Math.min(12, 2 + week),
    health: 1 + growth * 0.32,
    damage: 1 + growth * 0.08,
  };
}

export enum RaidKind {
  Pack,
  Horde,
  Brutes,
  Pincer,
}
/** The game of the tree children: Odin, his many small units and a settlement besieged without end (the title's showcase
 * sends its own gentle groups). A town with residents (only tests of their rules) keeps one warned raid a night. */
export function besieged(town: TownState): boolean {
  return treeBornGame(town);
}
/**
 * The invasion that never stops (the user, 2026-11-28: "Monsters always come to raid. At first one at a time, then two
 * at a time, then three at a time, then stronger ones, and mixed sets of ranged and melee... Make there always be an
 * enemy invasion."), and since 2026-11-30 a horde: "I want them to come like the incremental game I spoke of before,
 * where hordes keep coming without end." Every open place pours out a flow of raiders, a few at a time every few
 * seconds and never announced, that thickens with the minutes, swells and lulls by the world's seed and brings stronger
 * ranks as the game goes on: every number of it.
 */
export const siegeRaids = {
  /** Seconds the first place keeps still after it wakes, with the first tree child, before its first raider sets out. */
  grace: 0,
  /** Each farther place wakes this many days into the game, or at once when the one before it is purified. */
  daysBetweenPlaces: 6,
  /** Seconds with no raider afield before every open place sends at once whatever the gap: the invasion has no rest. */
  quietMost: 0,
  /** Seconds between two groups from one place (the user, 2026-11-30: "Make the groups come every 3 seconds."); each
   * day takes `gapPerDay` off `gapFirst`, never below `gapLeast`. */
  gapFirst: 3,
  gapPerDay: 1,
  gapLeast: 3,
  /** Share of the gap by which a group leaves early or late. */
  gapUneven: 0.5,
  /** Raiders a minute out of one open place at the start, and how many more a minute for every minute played. */
  flowFirst: 110,
  thicken: 30,
  /** The flow swells and lulls by this share either way, over spells of `swellSeconds` drawn from the world's seed. */
  swell: 0.5,
  swellSeconds: 40,
  /** Before rank adjustments. Three times the health and half again the bite of the horde of 200 (2026-12-03), so a
   * plain raider takes three to six blows of a tree child and a held line loses some of its children each day. */
  /** Near-symmetric since 2026-12-06 (the user: "the opponents die far too easily, and our allies are just as many, so
   * it is too asymmetric"): a plain raider is worth about one tree child, so it is half again as tough (it was 10; 1.3
   * of it folded out of `dayPress`) and bites 7 times as hard (0.088), and a third as many stand afield. */
  health: 15,
  /** The horde's own raiders (not a boss) take this many times `health` (the user, 2026-12-04: "the common monsters
   * with 1.2 times the health"). */
  minionHealth: 1.2,
  /** Tougher and harder biting again on 2026-12-03 (the user: "harder from day 1, stronger enemies"; they were 7.5 and
   * 0.094). */
  // 0.8 of 0.11 since 2026-12-05 (the user had it halved, found that too easy, then: "make the enemies' attack 0.8 times").
  strength: 0.62,
  /** Might beyond `mightFree` adds `flowMight` raiders a minute to every place's flow for each point more, while the dial
   * `might` is on (off by default: with the rounds a day is the flow over its span, so a settlement that grew strong
   * brought ever larger days, levels and might again, and a day sixteen of a hundred thousand raiders that lasted half an
   * hour ended every run of the campaign). */
  mightFree: 20,
  flowMight: 0.25,
  /** Raiders in one group at most. */
  groupMost: 12,
  /** The night's flow is this much thicker, and winter's. */
  nightFlow: 1.3,
  winter: 1.3,
  /** Share of the flow that are plain fighters; the rest are the small, quick swarm unless a brute or a spitter. */
  plain: 0.4,
  /** From minute `brutesFrom` a brute's share of the flow grows by `bruteGrowth` a minute up to `bruteMost`. */
  brutesFrom: 4,
  bruteGrowth: 0.01,
  bruteMost: 0.15,
  /** Past the cap the horde grows in bulk, not count (the user, 2026-11-30: "In the late game bulky enemy units come
   * out, so that is fine."): from minute `bruteLateFrom` a brute's share keeps rising by `bruteLate` a minute up to
   * `bruteLateMost`, taken from the swarm. */
  bruteLateFrom: 20,
  bruteLate: 0.005,
  bruteLateMost: 0.35,
  /** The battle's tempo (the user, 2026-12-05: "The battle still seems to lack a sense of speed."): a raider but a boss
   * bites every `biteTempo` of its pause, each bite that much lighter, so what it takes a second is unchanged (as
   * `swingRules.interval` for Odin's side). It runs in ("when they first come out, they come running"): `rush` times its
   * pace from setting out until one of Odin's is within `rushNear` tiles, it is struck, or `rushMost` seconds pass
   * (`raider-rush.ts`). */
  biteTempo: 0.75,
  rush: 1.6,
  rushNear: 4,
  rushMost: 20,
  /** Share of a group that shoots from range (a spitter; an archer in the frost and the fire): `rangedFirst` on day 1
   * rising evenly to `rangedLast` by the flow's minute `rangedFull` (day 9's, at three minutes a day), taken from the
   * swarm (the user, 2026-12-05: "I'd like the enemies to have many ranged ones too."; it was none before minute 7 and
   * 15% at most). */
  rangedFirst: 0.22,
  rangedLast: 0.45,
  rangedFull: 24,
  /** Raiders alive at once, bosses and what a boss calls apart: few and tough (2026-12-03; it was 200, then 80, then
   * 100), the days' own numbers under it (`dayFill`), a strong band's more (`bandFill`). */
  mostRaiders: 60,
  /** Past the cap the horde grows in bulk and toughness, not count: every raider the flow would send while the cap
   * holds it back is pressure, a sum that fades over `pressSeconds` (`pressure`). Each point of it raises a brute's
   * share of the next groups by `pressBrutes`, up to `pressBrutesMost` more (a brute's share never past `brutesAll`),
   * and the health and bite of each raider that sets out by `pressTough`, up to `pressToughMost` more. */
  pressSeconds: 60,
  pressBrutes: 0.001,
  pressBrutesMost: 0.3,
  brutesAll: 0.5,
  pressTough: 0.001,
  pressToughMost: 0.5,
  /** A raider is at the gates within this many tiles of a standing building: what the game calls a raid on. */
  alarmReach: 16,
  /** Tree children are small: a raider that keeps its low level bites this much harder than a scout of the old raids. */
  raiderBite: 8,
  /** A raider's blow on a building is this much harder, so a group nobody answers fells a tent in one to three minutes
   * while a defended settlement keeps growing (the user, 2026-11-30, of sixteen: "Why raise it by 16 times... lower it."). */
  // Half of what it was (4) since each raider bites 7 times as hard and a third as many come (2026-12-06).
  wallBite: 2,
  /** A run must end, and later is harder, without more raiders on the field (the cap holds the frame): from minute
   * `hardenFrom` every raider that sets out has its health and bite raised by `harden` for every minute past it,
   * compounded (`hardness`). Hard by default (the user, 2026-12-01: "I like it hard."): the scripted player falls
   * between minutes 24 and 28; both are the player's dials. */
  hardenFrom: 5,
  harden: 0.2,
  /** Every `eliteEvery` minutes from minute `eliteFrom` an elite group sets out for Odin himself: a champion and
   * `eliteBrutes` brutes, one more for every elite group before it. It is seen coming, and the champion felled gives
   * Odin a level (`elite-groups.ts`). */
  eliteFrom: 10,
  eliteEvery: 5,
  eliteBrutes: 3,
  /** The champion is a brute this much tougher, harder biting and larger (drawn and spaced by `monsterSize`); its pace
   * is `championPace`'s against a plain raider's. */
  championHealth: 12,
  championBite: 2.5,
  championSize: 1.6,
  /** The last stand: from minute `hardenFrom`, while fewer than this many tree children stand, the whole horde, those
   * afield and every group that sets out, goes for Odin himself as an elite group does, so a run whose settlement is
   * gone ends in a fight, not a wait. */
  lastStandBelow: 10,
  /** In the last stand an elite group sets out every this many minutes, besides those every `eliteEvery`. */
  lastStandEvery: 1,
  /** In the last stand this many raiders afield a tick turn from what they went for to Odin. */
  lastStandTurns: 12,
  /** A champion strides where a brute lumbers, so it catches Odin where he does not stand to fight it. */
  championPace: 1.5,
};
/**
 * The invasion's dials, set live from the settings window (the user, 2026-11-29: "Difficulty is to be adjusted in the
 * settings window... just add the multipliers, a multiplier per hour of play"). Transient and never saved; the defaults
 * are the stream above.
 */
export interface InvasionDials {
  /** The stream sends groups at all. */
  stream: boolean;
  /** Seconds between groups from one place in place of `gapFirst` and `gapLeast`; undefined keeps the tuned gap. A
   * longer gap sends the same flow in larger groups. */
  gap: number | undefined;
  /** Seconds with no enemy afield before a group is sent at once (`quietMost`). */
  quiet: number;
  /** Scale on the flow: how many come. */
  size: number;
  /** Raiders a minute more out of each place for every minute played (`thicken`). */
  thicken: number;
  /** The flow grows by this share for every hour of play, compounded: 0.2 is "+20% an hour". */
  growth: number;
  /** Groups come more often, and so more raiders, by this share for every hour of play, compounded. */
  pace: number;
  /** The flow brings brutes and spitters as the minutes call for them. */
  brutes: boolean;
  ranged: boolean;
  /** Raiders grow tougher and bite harder by this share for every minute past `hardenFrom` (`harden`). */
  harden: number;
  /** The minute the hardening begins (`hardenFrom`), and with it the last stand. */
  hardenFrom: number;
  /** The flow grows with the settlement's might (`flowMight`). */
  might: boolean;
  /** Elite groups with a champion set out every `eliteEvery` minutes. */
  elites: boolean;
  /** With the experiment `rounds` (`raid-rounds.ts`): seconds of the night between a day held and the next dawn,
   * how much each day's battle is lengthened or shortened over its own length, and how much thicker each day's flow is than
   * the one before, compounded. */
  roundBreather: number;
  /** A multiplier over each day's own length (`dayLength` in `campaign-steps.ts`). */
  dayScale: number;
  roundGrowth: number;
  /** With the experiment `steps` (`campaign-steps.ts`): how much tougher and harder-biting each step of the campaign
   * is than the one before, compounded. */
  stepHarden: number;
  /** With the rounds on, the hardening's share a day (from day `roundRules.hardenFrom`) in place of `harden` a minute:
   * the days are of a fixed length and the dawn stands, so the run hardens by the day, never by the clock. */
  roundHarden: number;
}
export const invasionDefaults: Readonly<InvasionDials> = Object.freeze({
  stream: true,
  gap: undefined,
  quiet: siegeRaids.quietMost,
  size: 1,
  thicken: siegeRaids.thicken,
  growth: 0,
  pace: 0,
  brutes: true,
  ranged: true,
  harden: siegeRaids.harden,
  hardenFrom: siegeRaids.hardenFrom,
  might: false,
  elites: true,
  roundBreather: 150,
  dayScale: 1,
  roundGrowth: 0.05,
  roundHarden: 0.15,
  stepHarden: 0.5,
});
let dials: Readonly<InvasionDials> = invasionDefaults;
export const invasionDials = (): Readonly<InvasionDials> => dials;
export function setInvasionDials(change: Partial<InvasionDials>): void {
  dials = Object.freeze({ ...dials, ...change });
}
export function resetInvasionDials(): void {
  dials = invasionDefaults;
}
const winterOf = (days: number): boolean => Math.trunc((Math.trunc(days / TownState.daysPerMonth) % 12) / 3) === Season.Winter;
/** Minutes of the game so far, by the saved clock. */
export const gameMinutes = (town: TownState): number => Math.max(0, town.time - TownState.startingTime) / 60;
/** The swell of one place's flow `minutes` into the game: a smooth share of the flow, between one less and one more
 * `swell`, eased between spells drawn from the world's `seed`. */
export function flowSwell(seed: number, place: number, minutes: number): number {
  const at = (Math.max(0, minutes) * 60) / siegeRaids.swellSeconds,
    spell = Math.floor(at),
    ease = (1 - Math.cos((at - spell) * Math.PI)) / 2,
    from = hash01(seed, place, spell, 0x5e11),
    to = hash01(seed, place, spell + 1, 0x5e11);
  return 1 + siegeRaids.swell * (2 * (from + (to - from) * ease) - 1);
}
/** Raiders a minute out of one open place `minutes` into the game, against the settlement's `might`, before its swell. */
export function flowRate(minutes: number, might: number, night: boolean, days: number): number {
  const hours = Math.max(0, minutes) / 60,
    base = siegeRaids.flowFirst + dials.thicken * Math.max(0, minutes) +
      (dials.might ? siegeRaids.flowMight : 0) * Math.max(0, might - siegeRaids.mightFree);
  return base * (night ? siegeRaids.nightFlow : 1) * (winterOf(days) ? siegeRaids.winter : 1) * dials.size *
    (1 + dials.growth) ** hours * (1 + dials.pace) ** hours;
}
/** Seconds until a place's next group sets out. `uneven` is a number in [0, 1) drawn from the world's seed. */
export function groupGap(days: number, uneven: number, minutes = 0): number {
  const gap = dials.gap ?? Math.max(siegeRaids.gapLeast, siegeRaids.gapFirst - siegeRaids.gapPerDay * days);
  return gap * (1 - siegeRaids.gapUneven / 2 + siegeRaids.gapUneven * uneven) / (1 + dials.pace) ** (Math.max(0, minutes) / 60);
}
/** How many leave in one group: the flow of `rate` a minute over `gap` seconds, its fraction taken by `roll` in [0, 1). */
export function groupSize(rate: number, gap: number, roll: number): number {
  const due = (rate * gap) / 60;
  return Math.min(siegeRaids.groupMost, Math.floor(due) + Number(roll < due - Math.floor(due)));
}
/** The rank of one raider `minutes` into the game, by `roll` in [0, 1): brutes and spitters grow in share with time,
 * and brutes by `press` more while the cap holds the flow back (`pressBrutes`). */
export function flowRank(minutes: number, roll: number, press = 0): MonsterRank {
  const share = (from: number, growth: number, most: number) => Math.min(most, Math.max(0, (minutes - from) * growth)),
    late = Math.max(0, minutes - siegeRaids.bruteLateFrom) * siegeRaids.bruteLate,
    brutes = dials.brutes ? Math.min(siegeRaids.brutesAll, Math.min(siegeRaids.bruteLateMost, share(siegeRaids.brutesFrom, siegeRaids.bruteGrowth, siegeRaids.bruteMost) + late) + press) : 0,
    ranged = dials.ranged ? siegeRaids.rangedFirst + (siegeRaids.rangedLast - siegeRaids.rangedFirst) * Math.min(1, Math.max(0, minutes) / siegeRaids.rangedFull) : 0;
  if (roll < brutes) return MonsterRank.Brute;
  if (roll < brutes + ranged) return MonsterRank.Spitter;
  return roll < brutes + ranged + siegeRaids.plain ? MonsterRank.Grunt : MonsterRank.Swarmer;
}
/** The ranks of a group, each drawn by `roll(i)`, in the order they leave: brutes, the plain and the swarm, spitters last. */
export function groupRanks(size: number, minutes: number, roll: (i: number) => number, press = 0): MonsterRank[] {
  const order = [MonsterRank.Brute, MonsterRank.Grunt, MonsterRank.Swarmer, MonsterRank.Spitter],
    ranks = Array.from({ length: size }, (_, i) => flowRank(minutes, roll(i), press));
  return ranks.sort((a, b) => order.indexOf(a) - order.indexOf(b));
}
/** What a raider setting out `minutes` into the game has of health and bite against one of the first ten minutes. */
export const hardness = (minutes: number): number => (1 + dials.harden) ** Math.max(0, minutes - dials.hardenFrom);
/** The day from which the rounds harden (`roundHarden` a day, compounded). */
export const roundHardenFrom = 5;
/** How tough and hard-biting a raider setting out now is: with the rounds on by the day reached (the days are of one
 * length and the dawn stands, so nothing hardens by waiting), else by the minutes held. */
export const hardnessNow = (town: TownState): number => {
  const day = roundReached(town);
  return earlyWeakness(day) * (dayPress[day - 1] ?? 1) * (1 + dials.roundHarden) ** Math.max(0, day - roundHardenFrom);
};
/** Each campaign day's own share of health and bite on top of the curve, day 1 first: a step's opening day has no boss
 * to carry it, so its raiders press harder (the user, 2026-12-05: "once rounds 1-2-3 are cleared it gets easy"). */
/** Raised by 1.3 across the board on 2026-12-06 (the user, playing it: "the game is far too easy"); it was
 * [1.1, 0.5, 0.65, 0.95, 0.8, 0.8, 1.1, 0.8, 1.1], tuned to a scripted player that a person outplays. */
/** With the band's press off (`bandPressRules.on`, the same day) the later days carry in fixed numbers what a strong
 * band used to be pressed by: days 4 to 6 a quarter more, days 7 to 9 half again (it was
 * [1.45, 0.65, 0.85, 1.25, 1.05, 1.05, 1.45, 1.05, 1.45]). */
/** Re-centred near 1 on 2026-12-06 with the near-symmetric raiders: 1.3 of it is in `siegeRaids.health` and `strength`
 * now, and the fire's days a little less, since a grunt of day 9 felled a tree child in four seconds (it was
 * [1.45, 0.65, 0.85, 1.55, 1.3, 1.3, 2.2, 1.6, 2.2]). */
export const dayPress: readonly number[] = [1.12, 0.5, 0.65, 1.19, 1, 1, 1.3, 1, 1.3];
/** The first days' raiders may be weaker: day 1 at `first` of their health and bite, rising evenly to whole by day
 * `whole`. Whole from day 1 since 2026-12-03 (the user: "harder from day 1, stronger enemies"; it was 0.6, so that
 * Odin's thrust felled a first raider in one blow: now it takes two). */
// 0.65 since 2026-12-06 (it was 0.8): with each raider worth about one tree child, Odin and the first night's handful
// must still hold day 1.
export const earlyRaiders = { first: 0.65, whole: 3 };
const earlyWeakness = (day: number): number =>
  day < 1 ? 1 : Math.min(1, earlyRaiders.first + ((1 - earlyRaiders.first) * (day - 1)) / (earlyRaiders.whole - 1));
/** What a boss calls (its swarm, its raised dead) stands outside the cap with the boss; kept in memory only, so after a
 * load they count as any raider. */
const freeOfCap = new WeakSet<object>();
export const outsideCap = (m: object): void => void freeOfCap.add(m);
/** Raiders still on the field share the population limit with the next night's reinforcements; a boss (a raider of the
 * Guardian rank) and what it called do not count. */
export function raidRoom(town: TownState): number {
  const alive = town.beasts.reduce((count, m) => count + Number(m.raider && m.health > 0 && m.rank !== MonsterRank.Guardian && !freeOfCap.has(m)), 0);
  return Math.max(0, (besieged(town) ? siegeRaids.mostRaiders : TownState.maxRaiders) - alive);
}
/** The cap's pressure, by town: raiders held back, fading over `pressSeconds`. Kept in memory only. */
const pressed = new WeakMap<TownState, { sum: number; at: number }>();
/** Raiders held back by the cap now, faded by the time since. */
export function pressure(town: TownState): number {
  const press = pressed.get(town);
  return press ? press.sum * Math.exp(-(town.time - press.at) / siegeRaids.pressSeconds) : 0;
}
/** `count` raiders the flow would have sent were held back by the cap. */
export function pressOn(town: TownState, count: number): void {
  if (count > 0) pressed.set(town, { sum: pressure(town) + count, at: town.time });
}
/** A brute's share more, and the health and bite a raider setting out has more, for the cap's pressure now. */
export const pressBrutes = (town: TownState): number => Math.min(siegeRaids.pressBrutesMost, siegeRaids.pressBrutes * pressure(town));
export const pressToughness = (town: TownState): number => 1 + Math.min(siegeRaids.pressToughMost, siegeRaids.pressTough * pressure(town));
/** How a raid answers what the settlement has. */
export const raidMuster = {
  /** Might of each resident at home: their blow times their vitality, so arms and levels count. */
  perBlow: 1,
  /** Might of each completed watchtower that stands in the settlement. */
  perTower: 2,
  /** Might the dungeons add each week on their own. */
  perWeek: 3,
  /** How much of a settlement's fighting strength an opening gate can match in the first week. */
  openingMight: 6,
  /** Swarmers per point of might; a leader for every `leaderMight`, an extra brute for every `bruteMight`. */
  swarm: 2.2,
  leastSwarm: 10,
  leaderMight: 6,
  bruteMight: 14,
  /** A swarmer bites more softly than the wave's larger fighters. */
  swarmBite: 0.46,
};
