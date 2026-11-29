import { Structure, isSeat } from './building-catalog';
import type { Building } from './town-models';
import type { Point } from './geometry';
import { distance } from './geometry';
import { TownState } from './town-state';
import { treeBornGame } from './sprouts';
import { Season } from './town-models';
import { MonsterRank } from './combat-events';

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
/** The game of the tree children: Odin, his many small units and a seat besieged without end (the title's showcase
 * sends its own gentle groups). A town with residents (only tests of their rules) keeps one warned raid a night. */
export function besieged(town: TownState): boolean {
  return treeBornGame(town);
}
/**
 * The invasion that never stops (the user, 2026-11-28: "Monsters always come to raid. At first one at a time, then two
 * at a time, then three at a time, then stronger ones, and mixed sets of ranged and melee... Make there always be an
 * enemy invasion."). One stream of small groups from the open places, one group after another and never announced:
 * every number of its cadence and make-up.
 */
export const siegeRaids = {
  /** Seconds the first place keeps still after it wakes, with the first tree child, before its first raider sets out. */
  grace: 5,
  /** Each farther place wakes this many days into the game, or at once when the one before it is purified. */
  daysBetweenPlaces: 6,
  /** Seconds with no raider afield before the next group sets out whatever the gap: the invasion has no rest. */
  quietMost: 0,
  /** Seconds between two groups at first; each day takes `gapPerDay` off, never below `gapLeast`. */
  gapFirst: 10,
  gapPerDay: 1,
  gapLeast: 5,
  /** Each open place beyond the first shortens the gap by this share. */
  gapPerPlace: 0.3,
  /** A stronger settlement is visited more often: every `gapMight` of might beyond `mightFree` shortens it a tenth. */
  gapMight: 30,
  /** Share of the gap by which a group leaves early or late. */
  gapUneven: 0.5,
  /** The ramp, in minutes of the game: groups of one for `rampFirst` minutes, each larger size a minute longer than the one before. */
  rampFirst: 6,
  /** Might beyond `mightFree` adds one raider to every group for each `mightPerOne` more. */
  mightFree: 20,
  mightPerOne: 20,
  /** Each open place beyond the first adds this many to a group. */
  perPlace: 1,
  groupMost: 40,
  /** The night brings more: larger groups, and sooner. */
  nightSize: 1.15,
  nightGap: 0.8,
  /** Winter's groups are this much larger. */
  winter: 1.3,
  /** Groups of up to this many are plain fighters; a larger group brings the small, quick swarm in their place. */
  plainUpTo: 3,
  /** From this size a group brings a brute for every `bruteEvery` of it. */
  brutesFrom: 4,
  bruteEvery: 4,
  /** From this size a group brings a spitter, which fights from range, for every `rangedEvery` of it. */
  rangedFrom: 5,
  rangedEvery: 3,
  /** Raiders alive at once. */
  mostRaiders: 240,
  /** A raider is at the gates within this many tiles of a seat: what the game calls a raid on. */
  alarmReach: 16,
  /** Levels are for places purified, never for days: the many grow by number and rank. */
  highestLevel: 5,
  /** Tree children are small: a raider that keeps its low level bites this much harder than a scout of the old raids. */
  raiderBite: 8,
  /** How hard a raider's blow on the seat lands against each tier of it; a seat at nothing has fallen. */
  seatBlow: [0.06, 0.044, 0.032, 0.024],
};
/**
 * The invasion's dials, set live from the settings window (the user, 2026-11-29: "Difficulty is to be adjusted in the
 * settings window... just add the multipliers, a multiplier per hour of play"). Transient and never saved; the defaults
 * are the stream above.
 */
export interface InvasionDials {
  /** The stream sends groups at all. */
  stream: boolean;
  /** Seconds between groups in place of `gapFirst` and `gapLeast`; undefined keeps the tuned gap. */
  gap: number | undefined;
  /** Seconds with no enemy afield before a group is sent at once (`quietMost`). */
  quiet: number;
  /** Scale on the size of a group. */
  size: number;
  /** Minutes of groups of one, each larger size a minute longer (`rampFirst`). */
  ramp: number;
  /** Groups grow by this share for every hour of play, compounded: 0.2 is "+20% an hour". */
  growth: number;
  /** Groups come more often by this share for every hour of play, compounded. */
  pace: number;
  /** Groups bring brutes and spitters as their size calls for them. */
  brutes: boolean;
  ranged: boolean;
}
export const invasionDefaults: Readonly<InvasionDials> = Object.freeze({
  stream: true,
  gap: undefined,
  quiet: siegeRaids.quietMost,
  size: 1,
  ramp: siegeRaids.rampFirst,
  growth: 0,
  pace: 0,
  brutes: true,
  ranged: true,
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
/**
 * The size of a group by the ramp alone, `minutes` into the game: ones for three minutes, twos for four, threes for five
 * and so on. Paced by the clock, not by the groups sent: a stream that sends more often does not grow faster.
 */
export function rampSize(minutes: number): number {
  let size = 1;
  const first = dials.ramp;
  for (let left = Math.max(0, minutes); left >= first + size - 1; ++size) left -= first + size - 1;
  return size;
}
/** Minutes of the game so far, by the saved clock. */
export const gameMinutes = (town: TownState): number => Math.max(0, town.time - TownState.startingTime) / 60;
/** How many set out in a group `minutes` into the game, against the settlement's `might` and the places still `open`. */
export function groupSize(minutes: number, might: number, open: number, night: boolean, days: number): number {
  const base = rampSize(minutes) + Math.floor(Math.max(0, might - siegeRaids.mightFree) / siegeRaids.mightPerOne) +
    siegeRaids.perPlace * Math.max(0, open - 1);
  const swell = (night ? siegeRaids.nightSize : 1) * (winterOf(days) ? siegeRaids.winter : 1);
  const scale = dials.size * (1 + dials.growth) ** (Math.max(0, minutes) / 60);
  return Math.max(1, Math.min(siegeRaids.groupMost, Math.round(base * swell * scale)));
}
/** The ranks of a group of `size`, in the order they leave: brutes, the plain or the swarm, the spitters last. */
export function groupRanks(size: number): MonsterRank[] {
  const brutes = dials.brutes && size >= siegeRaids.brutesFrom ? Math.floor(size / siegeRaids.bruteEvery) : 0,
    ranged = dials.ranged && size >= siegeRaids.rangedFrom ? Math.floor(size / siegeRaids.rangedEvery) : 0,
    rest = size - brutes - ranged,
    melee = size <= siegeRaids.plainUpTo ? MonsterRank.Grunt : MonsterRank.Swarmer;
  return [
    ...Array<MonsterRank>(brutes).fill(MonsterRank.Brute),
    ...Array<MonsterRank>(rest).fill(melee),
    ...Array<MonsterRank>(ranged).fill(MonsterRank.Spitter),
  ];
}
/** Seconds until the next group sets out. `uneven` is a number in [0, 1) drawn from the world's seed. */
export function groupGap(days: number, open: number, might: number, night: boolean, uneven: number, minutes = 0): number {
  const gap = (dials.gap ?? Math.max(siegeRaids.gapLeast, siegeRaids.gapFirst - siegeRaids.gapPerDay * days)) /
    (1 + siegeRaids.gapPerPlace * Math.max(0, open - 1)) /
    (1 + 0.1 * Math.max(0, might - siegeRaids.mightFree) / siegeRaids.gapMight);
  return gap * (night ? siegeRaids.nightGap : 1) * (1 - siegeRaids.gapUneven / 2 + siegeRaids.gapUneven * uneven) /
    (1 + dials.pace) ** (Math.max(0, minutes) / 60);
}
export const siegeLevel = (purified: number): number => Math.min(siegeRaids.highestLevel, 1 + purified);
/** Raiders still on the field share the population limit with the next night's reinforcements. */
export function raidRoom(town: TownState): number {
  const alive = town.beasts.reduce((count, m) => count + Number(m.raider && m.health > 0), 0);
  return Math.max(0, (besieged(town) ? siegeRaids.mostRaiders : TownState.maxRaiders) - alive);
}
/** How a raid answers what the settlement has. */
export const raidMuster = {
  /** Might of each resident at home: their blow times their vitality, so arms and levels count. */
  perBlow: 1,
  /** Might of each completed watchtower and of each tier of a fortified seat. */
  perTower: 2,
  perTier: 2.5,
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
