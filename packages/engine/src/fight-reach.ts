// How far a unit recognises a foe. Every tree child and Odin on his own: one common range, `commonNotice` (the user
// first asked for each unit's own reach, then for "the longest range among the ranged units, times 1.25 ... common").
// A monster notices someone only within its bite or spit. Orders and goals are not recognising: Odin's Act, the band's
// call and post, a raid's march, the defence of a place struck (`settlement-defence.ts`).
import { contactReach, meleeContact } from './monster-engagement';
import { creaturesNear, peopleNear } from './nearby-units';
import { spitMarkOf } from './town-encounters';
import { animalSpec } from './wildlife';
import { bodyRadius } from './monster-navigation';
import { MonsterRank } from './combat-events';
import { rankRules } from './monster-ranks';
import { itemCatalog } from './equipment';
import type { Monster, Person } from './person';
import { distance, type Point } from './geometry';
import type { TownState } from './town-state';

export const noticeRules = {
  /** Tiles beyond the reach and the body at which a foe is noticed: a step, so that nothing flickers at the edge. */
  margin: 0.25,
  /** A foe already fought is kept this much farther, so that a shove or a step back does not break off the fight. */
  hold: 0.6,
  /** A person's own body, as a monster's bite sees it. */
  person: 0.12,
};
/** The body of a monster or an animal. */
export const bodyOf = (m: Monster): number => (m.animal !== null ? bodyRadius(MonsterRank.Grunt) : bodyRadius(m.rank));
/**
 * The one range at which every tree child, and Odin on his own, recognises a foe (the user, 2026-11-29: "Not within
 * reach: it should be wider. Take the longest range among the ranged units, times 1.25, and make that range common."):
 * 1.25 times the longest reach of any bow or staff in the catalog, with a plain foe's body and the margin added as
 * for every reach. Computed once from the catalog, so that a longer weapon widens it.
 */
export function commonNotice(): number {
  common ??=
    1.25 *
    (Math.max(...itemCatalog.filter((item) => item.category === 'weapon' && (item.visual === 'bow' || item.visual === 'staff')).map((item) => item.reach)) +
      bodyRadius(MonsterRank.Grunt) +
      noticeRules.margin);
  return common;
}
let common: number | undefined;
/** How far `p` recognises `m`: the common range; a foe already fought is kept a little farther, so nothing flickers. */
export function personNotice(_p: Person, _m: Monster, engaged = false): number {
  return commonNotice() + (engaged ? noticeRules.hold : 0);
}
/** The farthest anyone recognises anything. */
export function personNoticeMost(_p?: Person): number {
  return commonNotice() + noticeRules.hold;
}
/** How far a monster reaches: a spitter its spit, a guardian its slam, any other its bite. */
export function monsterReach(beast: Monster): number {
  return beast.rank === MonsterRank.Spitter ? rankRules.spitReach : beast.rank === MonsterRank.Guardian ? rankRules.slamRadius : contactReach;
}
/** How far a monster notices someone: its reach, their body and the margin. */
export function monsterNotice(beast: Monster): number {
  return monsterReach(beast) + noticeRules.person + noticeRules.margin;
}
/** Tiles from where a roused horde came out within which it goes for the attackers of its place: the mouth's own ground. */
export const hordeGround = 4;
/**
 * The one a place's roused horde goes for: the nearest of Odin's people standing within `hordeGround` of where it came
 * out, the attackers at its mouth. A goal tied to its place, not a scent: without it a horde that notices only by its
 * bite would calm down at once and never meet the band at its door. Null when nobody stands there.
 */
export function hordeTarget(town: TownState, beast: Monster): Person | null {
  if (!beast.angry || beast.raider || beast.giant() || beast.animal !== null || beast.insideLair || !town.sieges[beast.lair]) return null;
  let best: Person | null = null,
    gap = Infinity;
  for (const p of peopleNear(town, beast.home, hordeGround)) {
    if (p.health <= 0 || p.inside || p.downedAt >= 0 || p.faction !== town.controlFaction) continue;
    if (distance(p.position, beast.home) > hordeGround || !town.grid.sharesLand(beast.position, p.position)) continue;
    const d = distance(p.position, beast.position);
    if (d < gap) [best, gap] = [p, d];
  }
  return best;
}
/** Whom a monster strikes now: the one it stands against, or a spitter's mark. */
export function strikingAt(beast: Monster): Person | undefined {
  return meleeContact(beast) ?? (beast.rank === MonsterRank.Spitter ? spitMarkOf(beast) : undefined);
}
/** A foe that would fight: a raider or anything angry, never a place's sleeping guard. */
export function hostileFoe(m: Monster): boolean {
  if (!(m.health > 0) || m.insideLair || m.pen >= 0) return false;
  if (m.animal !== null) return m.angry && animalSpec(m.animal).defends;
  return (m.raider || m.angry) && (!m.giant() || m.angry);
}
/**
 * The nearest foe the band has met: one within the recognition range of a follower (or of a worker that ran to the
 * band), or one striking one. Not Odin's: what he meets on his own acts is his. Only the ground round `middle` is
 * looked at, through the buckets. Null with none.
 */
export function bandFoe(town: TownState, middle: Point, members: readonly Person[], leash: number): Monster | null {
  const ours = new Set<Person>(members);
  // A worker that ran to the band is among them: a foe on its heels is the band's.
  for (const id of town.behaviour.flights.keys()) {
    const p = town.person(id);
    if (p && distance(p.position, middle) <= leash) ours.add(p);
  }
  let best: Monster | null = null,
    gap = Infinity;
  for (const m of creaturesNear(town, middle, leash + personNoticeMost())) {
    if (!hostileFoe(m)) continue;
    const at = strikingAt(m);
    let met = !!at && ours.has(at);
    if (!met)
      for (const p of peopleNear(town, m.position, personNoticeMost()))
        if (ours.has(p) && distance(p.position, m.position) <= personNotice(p, m)) {
          met = true;
          break;
        }
    if (!met) continue;
    const d = distance(m.position, middle);
    if (d < gap) [best, gap] = [m, d];
  }
  return best;
}
