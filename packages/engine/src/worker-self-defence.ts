// Workers fight back: a level card of self-defence. The user, 2026-12-04: a card with which workers no longer only
// strike back once struck, "a means of SELF-DEFENCE": a worker at the base still hunts nothing, answers no defence and
// leaves its work for no far foe, but strikes a foe that comes close to it, or one that strikes it, and then goes back
// to its work (`after-fight.ts`). Its blow is light: a quarter of a warrior's. Without the card a worker works until
// struck (`worker-strikes.ts`), and with the days of battle on it runs instead (`night-roles.ts`). Not saved: the card
// is a `perk:` entry of `town.told`.
import { itemSpec } from './equipment';
import { hasPerk, birthMake, unitStatsFor } from './odin-perks';
import type { Person } from './person';
import { atMake, sproutGearRules } from './sprout-gear';
import { sproutCombatRules, sproutRules, sproutTier } from './sprout-rules';
import { isSprout } from './sprouts';
import type { TownState } from './town-state';
import { isFighterType } from './unit-types';

export const workerFightRules = {
  /** The card's row. */
  perk: 'units:workers-fight',
  /** Tiles within which a foe is close enough for a worker to strike it of itself. */
  close: 1.5,
  /** How much farther a foe it already fights may step before it lets it go. */
  keep: 0.6,
  /** A worker's blow beside a warrior's of the same tier (`warriorBlow`). */
  share: 0.25,
};
/** True while the card is taken. */
export const workersFight = (town: TownState): boolean => hasPerk(town, workerFightRules.perk);
/** True for a worker tree child, in the band or not. */
const worker = (p: Person): boolean => isSprout(p) && !isFighterType(p);
/** True for a worker that defends itself now: the card is taken. */
export const defendsItself = (town: TownState, p: Person): boolean => worker(p) && workersFight(town);
/**
 * A warrior's blow of `tier`, as `attackDamage` reckons it, averaged over the weapons a warrior is born with by their
 * lot (`sproutGearRules.arms`) at the make the choices have raised: its own blow and the weapon's share, set against the
 * scout the weapons were tuned on. A worker's blow with the card is a share of it.
 */
export function warriorBlow(town: TownState, tier: number): number {
  const stats = unitStatsFor(town, 'warrior', tier),
    { scoutHealth, swordHits, meleeHits } = sproutCombatRules,
    wood = sproutRules.unit.blow + sproutRules.unit.gear;
  let sum = 0, shares = 0;
  for (const [id, share] of sproutGearRules.arms.warrior) {
    const item = itemSpec(atMake(id, birthMake(town))),
      reference = Math.ceil((scoutHealth / (item?.visual === 'sword' ? swordHits : meleeHits)) * 100) / 100;
    sum += share * (((stats.blow + (item?.attackBonus ?? 0) * stats.gear) * reference) / wood);
    shares += share;
  }
  return sum / shares;
}
/** The blow of a worker defending itself with the card, else null. */
export const selfDefenceBlow = (town: TownState, p: Person): number | null =>
  defendsItself(town, p) ? warriorBlow(town, sproutTier(p)) * workerFightRules.share : null;
