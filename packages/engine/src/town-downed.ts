import { putDown } from './ground-loads';
import { isOdin } from './odin-identity';
import type { Town } from './town';
import { Activity, Race, type Person } from './person';
import { dismissBand } from './odin-band';
import { sproutStyle } from './sprouts';
import { CombatCue } from './combat-events';

/** Already killed this tick, waiting to be removed. */
const dead = (p: Person): boolean => p.activity === Activity.Leaving && p.health <= -1;

/** A tree child struck down is gone at once: nothing is said, remembered or grieved. */
function loseSprout(town: Town, p: Person, cause: string): void {
  if (dead(p)) return;
  p.health = -1;
  p.downedAt = -1;
  p.activity = Activity.Leaving;
  p.path = [];
  town.emit(CombatCue.SproutLost, p.position, { person: p.id, amount: sproutStyle(p), text: cause });
  // What it held is gone with it; what it carried lies where it fell.
  putDown(town, p);
}
export const odinFallsNotice = 'Odin has fallen. He will stand again.';
/** The one way a lethal blow lands: a tree child is gone, Odin lies a moment, anyone else dies. */
export function strikeDown(this: Town, p: Person, cause: string, notice = `${p.name}: ${cause.toLowerCase()}`): void {
  // Callers pass the blow that crossed zero, however deep it went.
  if (p.downedAt >= 0 || dead(p)) return;
  if (!isOdin(p)) return this.killPerson(p, cause, notice);
  // Odin cannot die: he lies a moment and stands again at a fire, home or the place he fell (`stepOdin`). The band goes back to work
  // meanwhile, and the same share follows him again when he stands.
  p.health = 0;
  p.downedAt = this.time;
  p.activity = Activity.Downed;
  p.path = [];
  p.foe = -1;
  p.hunting = false;
  p.approachingOrder = false;
  this.combatState.downedBy.set(p.id, cause);
  dismissBand(this, true);
  this.giving = null;
  this.notify(odinFallsNotice);
}
/** Death; a tree child leaves only its cue. */
export function killPerson(this: Town, p: Person, cause: string, notice = `${p.name} has died`): void {
  if (dead(p)) return;
  if (p.race === Race.TreeBorn) return loseSprout(this, p, cause);
  p.health = -1;
  p.downedAt = -1;
  p.activity = Activity.Leaving;
  p.path = [];
  this.combatState.downedBy.delete(p.id);
  this.notify(notice);
}
