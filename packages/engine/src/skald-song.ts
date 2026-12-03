// The skald's song (`kind-varieties.ts`). The user, 2026-12-03: archers are born "as either an Archer or a Bard": a
// ranged support who plays, with a weaker shot and a song on cooldown that heartens tree children near it. With a fight
// near it a skald sings: for a few seconds every tree child about it swings quicker and strikes harder
// (`heartening.ts`). Its tier widens the song and makes it last. Nothing is saved: a load forgets cooldowns and songs.
import { CombatCue } from './combat-events';
import { combatItem } from './equipment';
import { commonNotice } from './fight-reach';
import { hearten } from './heartening';
import { isSkald } from './kind-varieties';
import { creaturesNear, peopleNear } from './nearby-units';
import { Activity, type Person } from './person';
import { isTreeBorn, sproutTier } from './sprout-rules';
import { beginSwing, swinging } from './swing';
import type { TownState } from './town-state';

export const songRules = {
  /** Seconds between songs. */
  interval: 10,
  /** Tiles the song carries, and more for each tier past the first. */
  reach: 4,
  reachPerTier: 0.75,
  /** Seconds it heartens, and more for each tier past the first. */
  seconds: 5,
  secondsPerTier: 1.5,
  /** Blows this many times as quick and as strong meanwhile. */
  quick: 1.2,
  blow: 1.12,
  /** The most it heartens at once, the nearest first. */
  most: 12,
};
const readyAt = new WeakMap<Person, number>();
/** Songs sung and tree children heartened, for the studies. */
export const songTally = { songs: 0, heartened: 0 };

/** A skald whose song is ready and that has a fight near begins to sing. True when it has begun. */
export function trySong(town: TownState, skald: Person): boolean {
  if (!isTreeBorn(skald) || skald.health <= 0 || skald.inside || skald.activity === Activity.Leaving ||
    town.time < skald.ready || swinging(skald, town.time) || (readyAt.get(skald) ?? -Infinity) > town.time ||
    town.band.called.includes(skald.id) || combatItem(skald)?.visual !== 'bow' || !isSkald(town, skald)) return false;
  if (skald.moving() && skald.activity === Activity.Fighting) return false;
  if (!creaturesNear(town, skald.position, commonNotice()).some((m) => m.health > 0 && m.animal === null)) {
    readyAt.set(skald, town.time + 0.5);
    return false;
  }
  skald.path = [];
  beginSwing(town, skald, { song: true }, false);
  readyAt.set(skald, town.time + songRules.interval);
  return true;
}

/** The song lands at the contact: the nearest tree children within its reach are heartened. */
export function landSong(town: TownState, skald: Person): boolean {
  const tier = sproutTier(skald) - 1,
    reach = songRules.reach + songRules.reachPerTier * tier,
    seconds = songRules.seconds + songRules.secondsPerTier * tier,
    near = peopleNear(town, skald.position, reach, (p) => p.health > 0 && isTreeBorn(p) && p.downedAt < 0 && !p.inside && p.faction === skald.faction, true)
      .sort((a, b) => Math.hypot(a.position.x - skald.position.x, a.position.y - skald.position.y) - Math.hypot(b.position.x - skald.position.x, b.position.y - skald.position.y) || a.id - b.id)
      .slice(0, songRules.most);
  for (const p of near) hearten(town, p, town.time + seconds, songRules.quick, songRules.blow);
  ++songTally.songs;
  songTally.heartened += near.length;
  town.emit(CombatCue.SkaldSong, skald.position, { person: skald.id, radius: reach, amount: near.length, duration: seconds });
  return true;
}
