import { MonsterRank } from './combat-events';
import type { Monster, Person } from './person';
import { distance } from './geometry';
import { f32 as f } from './numeric';
import { armorProtection, combatItem, shortBowReach } from './equipment';
import { siegeRaids } from './raid-progression';
import { rangeRules } from './sprout-rules';
const shotWeapon = (p: Person): boolean => combatItem(p)?.visual === 'bow' || combatItem(p)?.visual === 'staff';

export const rankRules = {
  /** A brute is worth about three tree children (2026-12-06; it was 1.8 and 1.5). */
  bruteHealth: 3,
  bruteStrength: 2,
  brutePace: 0.75,
  stalkerHealth: 0.6,
  stalkerPace: 1.4,
  /** The smallest body in a brood. A raiding pack also has the endurance of its march. */
  /** No longer one-blow fodder (2026-12-06): about 0.6 of a grunt in health and in bite a second (with `swarmBite` and
   * its quicker pause); it was 0.45 and 1.4, as much bite a second as a grunt. */
  swarmerHealth: 0.6,
  swarmerStrength: 0.8,
  swarmerPace: 1.3,
  swarmerPause: 0.6,
  /** About one tree child with its shots (2026-12-06; it was 0.3). */
  spitterHealth: 0.6,
  /** A spitter bites a little less a second than a grunt (1.4 over its 1.8 pause), since it strikes from afar; it was
   * 0.7, about two fifths. */
  spitterStrength: 1.4,
  spitterPace: 0.9,
  spitterPause: 1.8,
  /** Tiles a spitter spits from, `rangedOver` times the first bow's reach (the user, 2026-12-05: "The enemies' range
   * should by default be longer"; it was 4.5), and how close it lets anyone come before backing off. */
  spitReach: shortBowReach * rangeRules.enemyOver,
  spitShy: 2,
  /** Farthest a spitter backs off from its home. */
  spitRoam: 4,
  /** Hide absorbs this much of a blow. A strong, well-matched weapon cuts through it more readily.
   * A blow always keeps a fifth of its force. */
  hide: 0.9,
  denHealth: 4,
  /** Seconds between swarmers of a roused den, the first sooner; slower while it was struck in the last `denStruck`
   * seconds. Its brood alive at once is at most `denBrood`, shrinking with the den's wounds. */
  denPause: 4,
  denPauseStruck: 8,
  denStruck: 2,
  denFirst: 1.5,
  denBrood: 6,
  /** Guardian slam: seconds between wind-ups while fighting, the first one sooner. */
  slamPause: 9,
  slamFirst: 5,
  /** Seconds before the next wind-up after an Aimed Shot breaks one. */
  slamBroken: 6,
  slamWindup: 2.2,
  firstSlamWindup: 3.2,
  slamRadius: 2.2,
  /** The slam hits as hard as this many of the guardian's bites; armour only softens half as much. */
  slamPower: 15,
};
/** What a kill of each rank is worth in experience, bounty and spoils, against a grunt. */
const worth: Record<MonsterRank, number> = {
  [MonsterRank.Grunt]: 1,
  [MonsterRank.Brute]: 1.6,
  [MonsterRank.Stalker]: 0.8,
  [MonsterRank.Guardian]: 1,
  [MonsterRank.Swarmer]: 0.17,
  [MonsterRank.Spitter]: 0.35,
  [MonsterRank.Den]: 2.5,
};
/** A champion of an elite group (`elite-groups.ts`): a brute of the stream with the champion's level. The level is
 * saved with every monster, so a champion is still one after a load; stream raiders are otherwise level one. */
export const championLevel = 2;
export const isChampion = (beast: Monster): boolean =>
  beast.raider && beast.rank === MonsterRank.Brute && beast.level === championLevel;
/** Told when a champion falls. */
export const championFallsNotice = 'A champion has fallen. Odin grows stronger.';
export const rankWorth = (beast: Monster): number => worth[beast.rank] ?? 1;

const monsterBalance = { health: 1.3, attack: 0.8 };

/** Small opening scouts used their breed's unscaled health in earlier archives. */
function healthScale(beast: Monster, vigor = beast.vigor): number {
  return beast.raider && beast.level === 1 && vigor <= 1 ? 1 : monsterBalance.health;
}

/** Apply once to the original combat stats, keeping the same fraction of health when wounded. */
export function applyMonsterBalance(beast: Monster): void {
  const scale = healthScale(beast);
  beast.health = f(beast.health * scale);
  beast.vigor = f(beast.vigor * scale);
  beast.strength = f(beast.strength * monsterBalance.attack);
}

/** Four extra ordinary blows in a scouting pack. Veteran leaders gain up to four more. */
function raidEndurance(beast: Monster): number {
  return 4 + (beast.rank === MonsterRank.Swarmer ? 0 : Math.min(4, beast.level - 1));
}

/** Converts old saves whose raiders predate march endurance. New stream groups use their rank at birth. */
export function hardenRaider(beast: Monster): void {
  if (beast.vigor > 0) {
    const remaining = beast.health / beast.vigor;
    beast.vigor = f(beast.vigor + raidEndurance(beast));
    beast.health = f(beast.vigor * remaining);
  }
  beast.strength = f(beast.strength * 0.5);
}

/** The extra blows a raider withstands do not increase its share of the wave's gold and experience, nor does `hardness`. */
export function raidRewardHealth(beast: Monster, hardness = 1): number {
  const muster = Math.max(0, beast.vigor / hardness - raidEndurance(beast));
  return f(muster / healthScale(beast, muster));
}

/** Sets a new monster's rank and full health; `scale` applies the rank's health and strength. */
export function rankMonster(beast: Monster, rank: MonsterRank, scale = true): Monster {
  beast.rank = rank;
  if (scale) {
    const [health, strength] =
      rank === MonsterRank.Brute
        ? [rankRules.bruteHealth, rankRules.bruteStrength]
        : rank === MonsterRank.Stalker
          ? [rankRules.stalkerHealth, 1]
          : rank === MonsterRank.Swarmer
            ? [rankRules.swarmerHealth, rankRules.swarmerStrength]
            : rank === MonsterRank.Spitter
              ? [rankRules.spitterHealth, rankRules.spitterStrength]
              : rank === MonsterRank.Den
                ? [rankRules.denHealth, 1]
                : [1, 1];
    beast.health = f(beast.health * health);
    beast.strength = f(beast.strength * strength);
  }
  beast.vigor = beast.health;
  applyMonsterBalance(beast);
  return beast;
}
export const rankPace = (beast: Monster): number =>
  isChampion(beast)
    ? siegeRaids.championPace
    : beast.rank === MonsterRank.Brute
    ? rankRules.brutePace
    : beast.rank === MonsterRank.Stalker
      ? rankRules.stalkerPace
      : beast.rank === MonsterRank.Swarmer
        ? rankRules.swarmerPace
        : beast.rank === MonsterRank.Spitter
          ? rankRules.spitterPace
          : beast.rank === MonsterRank.Den
            ? 0
            : 1;
/** Share of the breed's pause between two bites. */
export const rankPause = (beast: Monster): number =>
  beast.rank === MonsterRank.Swarmer
    ? rankRules.swarmerPause
    : beast.rank === MonsterRank.Spitter
      ? rankRules.spitterPause
      : 1;

/** Stalkers prefer exposed residents and unarmoured or ranged opponents. */
export function preyScore(beast: Monster, p: Person, candidates: readonly Person[], gap: number): number {
  if (beast.rank !== MonsterRank.Stalker) return gap;
  let alone = 4;
  for (const other of candidates)
    if (other !== p) alone = Math.min(alone, distance(other.position, p.position));
  return gap - alone - (shotWeapon(p) || armorProtection(p) <= 0 ? 3 : 0);
}
export function choosePrey(beast: Monster, candidates: readonly Person[]): Person | null {
  let best: Person | null = null,
    bestScore = Infinity;
  for (const p of candidates) {
    const score = preyScore(beast, p, candidates, distance(p.position, beast.position));
    if (score < bestScore) {
      best = p;
      bestScore = score;
    }
  }
  return best;
}