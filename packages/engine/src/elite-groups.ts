// Elite groups. The user asked on 2026-11-30 to "improve this game recursively to make it more fun", by "more enemies,
// more growth, more dopamine"; a run is held "for as long as you can" and ends when Odin falls. So every few minutes
// from the tenth an elite group sets out for Odin himself, unannounced and seen coming: a champion, a brute larger and
// far tougher than any other, with brutes about it, one more each time. Felled, the champion gives Odin a level.
// When each group is due follows the saved clock; which have set out is kept in memory only, and a load sends none
// that was due before it.
import { MonsterRank } from './combat-events';
import { championLevel } from './monster-ranks';
import { f32 as f } from './numeric';
import { gameMinutes, invasionDials, raidRoom, siegeRaids } from './raid-progression';
import type { TownState } from './town-state';
import { sendRanks, type CombatTown } from './town-monsters';

/** The elite group due `minutes` into the game: 0 at `eliteFrom`, one more every `eliteEvery`; -1 before the first. */
export function eliteSlot(minutes: number): number {
  return minutes < siegeRaids.eliteFrom ? -1 : Math.floor((minutes - siegeRaids.eliteFrom) / siegeRaids.eliteEvery);
}
/** How many set out in the elite group of `slot`: the champion and its brutes. */
export const eliteSize = (slot: number): number => 1 + siegeRaids.eliteBrutes + slot;
/** The last elite group sent, by town, and when; not saved. */
const sent = new WeakMap<TownState, number>(),
  sentAt = new WeakMap<TownState, number>();
/**
 * Sends the elite group that is due, once, through the way in of `gate`, as soon as there is room under the cap: asked
 * before the stream's groups, it takes the first room that comes, the champion first. True when one set out. A group
 * whose minute had passed before this town was first asked (a load) is not sent. In the last stand (`lastStand` in
 * `town-monsters.ts`) one sets out every `lastStandEvery` minutes besides, so the end comes as a fight.
 */
export function sendElite(town: CombatTown, gate: number, lastStand = false): boolean {
  const minutes = gameMinutes(town), slot = eliteSlot(minutes);
  if (!sent.has(town)) {
    const fresh = minutes - siegeRaids.eliteFrom - slot * siegeRaids.eliteEvery < 0.25;
    sent.set(town, fresh ? slot - 1 : slot);
  }
  const again = lastStand && town.time - (sentAt.get(town) ?? -Infinity) >= siegeRaids.lastStandEvery * 60;
  if (slot < 0 || !invasionDials().elites || (sent.get(town)! >= slot && !again)) return false;
  const size = Math.min(eliteSize(slot), raidRoom(town));
  if (size < 1) return false;
  const group = sendRanks(town, gate, Array.from({ length: size }, () => MonsterRank.Brute), true);
  if (!group.length) return false;
  const champion = group[0];
  champion.level = championLevel;
  champion.health = f(champion.health * siegeRaids.championHealth);
  champion.vigor = f(champion.vigor * siegeRaids.championHealth);
  champion.strength = f(champion.strength * siegeRaids.championBite);
  sent.set(town, slot);
  sentAt.set(town, town.time);
  ++town.raidCount;
  return true;
}
