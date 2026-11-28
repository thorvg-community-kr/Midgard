import { Structure, isSeat } from './building-catalog';
import type { Building } from './town-models';
import type { Point } from './geometry';
import { distance } from './geometry';
import { TownState } from './town-state';
import { hash01 } from './numeric';
import { treeBornGame } from './sprouts';
import { countsAsResident, firstPeopleDeed, isOdin } from './odin-identity';
import { Season } from './town-models';

export function campTier(kind: Structure): number {
  return kind === Structure.Castle ? 3 : kind === Structure.Keep ? 2 : kind === Structure.Palisade ? 1 : 0;
}

/** The number in a wave stops growing with the calendar after this many weeks. */
export const threatWeeks = 12;
/** A creature keeps the level it had when it left its dungeon. */
const highestWaveLevel = 16;
export function raidMonsterLevel(days: number, previousRaids: number): number {
  if (previousRaids === 0) return 1;
  return Math.min(highestWaveLevel, 1 + Math.max(Math.floor(days / 7), Math.floor((previousRaids + 1) / 2)));
}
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
/** The game of the tree children: Odin, his many small units and a seat besieged without end. A game with
 * residents (an older save, the title's village, the demo) keeps one warned raid a night. */
export function besieged(town: TownState): boolean {
  return !town.titleShowcase && !town.titleAutoplay && treeBornGame(town);
}
/** The raids that never stop: every number of their cadence and size. */
export const siegeRaids = {
  /** Quiet days from the game's first morning before the nearest place wakes. */
  graceDays: 2,
  /** Each farther place wakes this many days after the one before it, or at once when that one is purified. */
  daysBetweenPlaces: 8,
  /** Seconds between two packs of one open place, and the shorter gap of winter. */
  packEvery: 75,
  packEveryWinter: 50,
  /** Share of that gap a pack may leave early or late, and the share of gaps in which none leaves. */
  packUneven: 0.7,
  packQuiet: 0.2,
  /** A pack: a handful of the smallest at first, more with the days and with the settlement's might. */
  packLeast: 3,
  packPerDay: 0.4,
  packPerMight: 0.12,
  packMost: 24,
  /** From this day a pack brings a brute for every `packBruteEvery` of its number. */
  packBrutesFromDay: 6,
  packBruteEvery: 8,
  /** The night wave answers this share of the settlement's might, and grows by the day and with every open place. */
  waveShare: 0.9,
  wavePerDay: 0.8,
  wavePerPlace: 3,
  /** A horde night brings this many times the swarm of a plain one. */
  hordeSwell: 1.3,
  /** The first night wave is held to this might, and each wave after it may be this much mightier than the last. */
  waveRamp: 5,
  /** The wave is warned late in the afternoon, at this part of the day, and sets out no sooner than this many
   * seconds after its warning: time to call the band home and stand ready. */
  warnHour: 0.56,
  warnLead: 60,
  /** Winter's packs and waves are this much larger. */
  winter: 1.3,
  /** Raiders alive at once. */
  mostRaiders: 240,
  /** A raider is at the gates within this many tiles of a seat: the alarm and the slower clock. */
  alarmReach: 16,
  /** A pack this near a seat is at the seat itself: the screen cries "Raid!" (the night's wave does so anywhere). */
  packAlarm: 9,
  /** A fight this near Odin slows the clock; one farther off, away from every seat, does not. */
  fightReach: 14,
  /** Levels are for places purified, never for days: the many grow by number and rank. */
  highestLevel: 5,
  /** Tree children are small: a raider that keeps its low level bites this much harder than a scout of the old raids. */
  raiderBite: 8,
  /** How hard a raider's blow on the seat lands against each tier of it; a seat at nothing has fallen. */
  seatBlow: [0.06, 0.044, 0.032, 0.024],
  /** A bare camp throws stones at what comes near; a fortified seat shoots as before. */
  campVolley: { reach: 7, pause: 1.5, damage: 1 },
};
const winterOf = (days: number): boolean => Math.trunc((Math.trunc(days / TownState.daysPerMonth) % 12) / 3) === Season.Winter;
export const raidSeason = (days: number): number => (winterOf(days) ? siegeRaids.winter : 1);
export const packGap = (days: number): number => (winterOf(days) ? siegeRaids.packEveryWinter : siegeRaids.packEvery);
/** Clock time the pack of this `slot` leaves the place `gate`, or -1 for a quiet spell. */
export function packDeparture(seed: number, gate: number, slot: number, gap: number): number {
  if (hash01(seed, gate, slot, 411) < siegeRaids.packQuiet) return -1;
  return (slot + (1 - siegeRaids.packUneven) / 2 + siegeRaids.packUneven * hash01(seed, gate, slot, 412)) * gap;
}
/** How many leave in a pack, and how many of them are brutes. `days` are counted from the first place's waking. */
export function packShape(days: number, might: number, season = 1) {
  const count = Math.round(
      Math.min(siegeRaids.packMost, siegeRaids.packLeast + siegeRaids.packPerDay * days + siegeRaids.packPerMight * might) * season,
    ),
    brutes = days >= siegeRaids.packBrutesFromDay ? Math.floor(count / siegeRaids.packBruteEvery) : 0;
  return { swarm: count - brutes, brutes };
}
/** The might a night wave of the besieged game is sized to. */
export function waveMight(settlement: number, days: number, openPlaces: number, wavesBefore: number, season = 1): number {
  const might = siegeRaids.waveShare * settlement + siegeRaids.wavePerDay * days + siegeRaids.wavePerPlace * Math.max(0, openPlaces - 1);
  return Math.min(might, siegeRaids.waveRamp * (wavesBefore + 1)) * season;
}
export const siegeLevel = (purified: number): number => Math.min(siegeRaids.highestLevel, 1 + purified);
/** Raiders still on the field share the population limit with the next night's reinforcements. */
export function raidRoom(town: TownState): number {
  const alive = town.beasts.reduce((count, m) => count + Number(m.raider && m.health > 0), 0);
  return Math.max(0, (besieged(town) ? siegeRaids.mostRaiders : TownState.maxRaiders) - alive);
}
export function raidKind(seed: number, day: number): RaidKind {
  // The first raids are plain packs so the shapes are learned one at a time.
  if (day < 6) return RaidKind.Pack;
  const pick = hash01(seed, day, 11, 302);
  return pick < 0.4 ? RaidKind.Pack : pick < 0.62 ? RaidKind.Horde : pick < 0.82 ? RaidKind.Brutes : RaidKind.Pincer;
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
/** Gates learn to field larger forces over time. Well-armed founders still get a first week of scouting packs. */
export function raidMight(settlement: number, week: number): number {
  const age = Math.min(threatWeeks, week);
  return Math.min(settlement, raidMuster.openingMight + age) + raidMuster.perWeek * age;
}
/** A raid is a wave sized to the settlement's `might`: `count` leaders (grunts, or brutes for a brute raid) with
 * the shape's `health` and `damage`, a few extra `brutes`, and a `swarm` of swarmers. The first raids on a young
 * camp are probes: a few swarmers and no leader. */
export function raidShape(kind: RaidKind, might: number, hordeSwell = 1.6) {
  const swarm = Math.max(raidMuster.leastSwarm, Math.round(raidMuster.swarm * might)),
    leaders = Math.floor(might / raidMuster.leaderMight);
  if (kind === RaidKind.Horde)
    return { count: Math.floor(leaders / 2), health: 0.8, damage: 0.9, brutes: 0, swarm: Math.round(swarm * hordeSwell) };
  if (kind === RaidKind.Brutes)
    return { count: Math.max(1, Math.ceil(leaders / 2)), health: 1.8, damage: 1.25, brutes: 0, swarm: Math.round(swarm / 2) };
  return { count: leaders, health: 1, damage: 1, brutes: Math.floor(might / raidMuster.bruteMight), swarm };
}
export const raidWarning = (kind: RaidKind, gate: string, camp: number): string =>
  kind === RaidKind.Horde
    ? `A horde from ${gate} will raid Camp #${camp + 1} tonight`
    : kind === RaidKind.Brutes
      ? `Brutes from ${gate} will raid Camp #${camp + 1} tonight`
      : kind === RaidKind.Pincer
        ? `One wing from ${gate} will raid Camp #${camp + 1} tonight`
        : `A pack from ${gate} will raid Camp #${camp + 1} tonight`;
/** What the besieged game says at dusk: where the night's wave gathers, in plain words. */
export const waveWarning = (kind: RaidKind, place: string): string =>
  kind === RaidKind.Horde
    ? `A horde gathers at ${place}. It comes tonight.`
    : kind === RaidKind.Brutes
      ? `Brutes gather at ${place}. They come tonight.`
      : kind === RaidKind.Pincer
        ? `Raiders gather at ${place}. They come from two sides tonight.`
        : `A pack gathers at ${place}. It comes tonight.`;
/** A fortified seat shoots at raiders; a bare camp cannot. */
export const seatVolley = { reach: 8, pause: 1.5, damagePerTier: 1.5 };
