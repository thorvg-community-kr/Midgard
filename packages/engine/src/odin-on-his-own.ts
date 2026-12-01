// Odin when the player leaves him be. The user once asked that he work and give life by himself, then on 2026-12-01:
// "And he gives life automatically... don't do that. The only thing done automatically is attacking." So left be he
// does one thing: he strikes a foe within his weapon's reach where he stands (`fight`, from `stepOdin`), and his skills
// cast as they do (`odin-skills.ts`). He gives no tree life, fells, mines, builds or digs but by the player's own press,
// Act or click. This file keeps what tells whether the player is playing him.
import type { Point } from './geometry';
import type { Person } from './person';
import type { Town } from './town';
import type { TownState } from './town-state';

export const ownRules = {
  /** Tiles from where the player left him that the band's far rule measures from (`bandRules.far`). */
  chase: 12,
};
/** Any input from the player: Odin is played again. */
export function noteOdinInput(town: Town): void {
  town.behaviour.playedAt = town.time;
  town.behaviour.leftAt = null;
}
/**
 * Seconds since the player last moved Odin or had him act; a walk or an act the player gave him counts while it lasts.
 * Zero before the player's first input of a session: until then Odin and his band wait to be met.
 */
export function odinStillFor(town: TownState): number {
  const at = town.behaviour.playedAt;
  return at === -Infinity ? 0 : town.time - at;
}
/** Once a tick: a walk the player gave him, his keys and Give life he was given keep him played. */
export function trackOdin(town: TownState, odin: Person): void {
  const behaviour = town.behaviour;
  if (town.odinDirection || town.giving || (odin.ordered && odin.moving())) {
    behaviour.playedAt = town.time;
    behaviour.leftAt = null;
  } else behaviour.leftAt ??= { ...odin.position };
}
/** Where the player last left Odin. */
export const leftAt = (town: TownState, odin: Person): Point => town.behaviour.leftAt ?? odin.position;
