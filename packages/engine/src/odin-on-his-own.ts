// Odin when the player leaves him be. The user asked on 2026-11-28: "Odin too: when the user gives no control, he does
// work nearby by himself (felling trees, or hitting enemies)", then "Make things like Odin's E all automatic", and on
// 2026-11-30: "Make Odin not move on his own." So left be he does only what lies within his reach from where he stands,
// by Act's own order (`ownOrder` in `odin-act.ts`): works a tree, rock, site or road there, gives a tree there life,
// and strikes a foe that comes within his weapon's reach (`stepOdin`, holding his ground). He never takes a step for it;
// any input from the player ends it at once.
import { distance, type Point } from './geometry';
import { actReach, doAct, ownActWithin, type ActKind, type OdinAct } from './odin-act';
import { odinOf } from './odin-identity';
import { Activity, type Person } from './person';
import type { Town } from './town';
import type { TownState } from './town-state';
import { siteHasWork } from './construction-work';

export const ownRules = {
  /** Seconds without input before Odin takes something up himself (the user, of automatic work: "just make it 0.1 seconds"). */
  after: 0.1,
  /**
   * Tiles from where the player left him that his own acts could once take him to fight a foe. He no longer walks on
   * his own; the band's far rule (`bandRules.far`) still measures from it.
   */
  chase: 12,
  /** Tiles his work may lie off where he stands: the work spot of what is in reach, his own feet, not a step more. */
  step: 0.5,
  /** Seconds between his looks round for something to do. */
  look: 0.25,
  /** Seconds a thing he could not do from where he stands is left alone. */
  refused: 10,
};
/** What he takes up on his own: work and Give life within Act's own reach, never a foe (he strikes what comes to him) or prey. */
const ownKinds: readonly ActKind[] = ['build', 'dig', 'wake', 'fell', 'mine'];
/** How far from where he stands Odin takes up an act of `kind`: Act's own reach. */
export const ownReach = (kind: ActKind): number => actReach[kind];
/** Any input from the player: Odin is played again, and what he took up himself is dropped at once. */
export function noteOdinInput(town: Town): void {
  const behaviour = town.behaviour;
  behaviour.playedAt = town.time;
  behaviour.leftAt = null;
  const own = behaviour.own;
  if (!own) return;
  behaviour.own = null;
  if (own.kind === 'wake') town.giving = null;
  const odin = odinOf(town);
  if (odin?.ordered) town.orderStop([odin.id]);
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
  if (town.odinDirection || (!behaviour.own && (town.giving || (odin.ordered && odin.moving())))) {
    behaviour.playedAt = town.time;
    behaviour.leftAt = null;
  } else behaviour.leftAt ??= { ...odin.position };
}
/** Where the player last left Odin: the middle of the ground he works on his own. */
export const leftAt = (town: TownState, odin: Person): Point => town.behaviour.leftAt ?? odin.position;
/** True while Odin is about something he took up himself. */
export const actingOnHisOwn = (town: TownState, p: Person): boolean => !!town.behaviour.own && odinOf(town) === p;
/** True while he is still about it: an order, a walk, Give life or a job under way. */
function busy(town: Town, odin: Person): boolean {
  return (
    odin.ordered ||
    odin.moving() ||
    !!town.giving ||
    odin.task !== Activity.Idle ||
    ![Activity.Idle, Activity.Holding, Activity.Moving, Activity.Fighting].includes(odin.activity)
  );
}
/** Ends his own act when it is done, or when it would take him off where he stands. */
function keepOwn(town: Town, odin: Person): void {
  const own = town.behaviour.own;
  if (!own) return;
  if (!busy(town, odin)) {
    endOwn(town);
    return;
  }
  // Given something else meanwhile (an order not of his own): that is not his own act, and is left to run.
  if (!onOwn(town, odin, own)) {
    endOwn(town);
    return;
  }
  // He does not walk on his own: an act that would take him off where he stands is left.
  const going = odin.path.length ? odin.path[odin.path.length - 1] : null;
  if ((going && distance(going, odin.position) > ownRules.step) || distance(own.from, odin.position) > ownRules.step) {
    town.behaviour.refused.set(refusedKey(own), town.time + ownRules.refused);
    town.orderStop([odin.id]);
    endOwn(town);
    return;
  }
  // The next tree or rock there is in another's hand and his order would stand and wait: he leaves it for other work.
  if ((own.kind === 'fell' || own.kind === 'mine') && odin.activity === Activity.Holding) {
    town.behaviour.refused.set(refusedKey(own), town.time + ownRules.refused);
    town.orderStop([odin.id]);
    endOwn(town);
  }
}
/** True while what Odin is about is still the act he took up himself. */
function onOwn(town: Town, odin: Person, own: { kind: ActKind; id: number }): boolean {
  if (own.kind === 'wake') return !!town.giving;
  if (own.kind === 'fell' || own.kind === 'mine') return odin.task === Activity.Felling || odin.task === Activity.Mining ? odin.tree === own.id || odin.tree < 0 : !odin.ordered;
  return !odin.ordered || odin.taskSite === own.id;
}
/** His own act is over: he looks for the next at once, not after the pause between looks he kept while at it. */
function endOwn(town: Town): void {
  town.behaviour.own = null;
  town.behaviour.lookAt = town.time;
}
const refusedKey = (act: Pick<OdinAct, 'kind' | 'id'>): string => `${act.kind}:${act.id}`;
/** What he may take up himself: nothing he could not do from where he stood lately. */
function allowed(town: Town, act: OdinAct): boolean {
  if ((town.behaviour.refused.get(refusedKey(act)) ?? -Infinity) > town.time) return false;
  // A site whose lack others are already bringing, with nothing to hammer on, is no work for him.
  if (act.kind === 'build' || act.kind === 'dig') return siteHasWork(town, act.kind === 'dig' ? Activity.Roadwork : Activity.Building, act.id);
  if (act.kind === 'fell' || act.kind === 'mine')
    return !town.folk.some((p) => p.tree === act.id && (p.activity === Activity.Felling || p.activity === Activity.Mining));
  return true;
}
/**
 * Called each tick while Odin stands with nothing to do. A moment after the player's input ends he does what Act would
 * do within his reach from where he stands. True when he took something up: it runs on the ordinary tick.
 */
export function actOnHisOwn(town: Town, odin: Person): boolean {
  const behaviour = town.behaviour;
  keepOwn(town, odin);
  // Not before the player has played him once (the saga's arrival, a load): he waits to be met.
  if (behaviour.own || behaviour.playedAt === -Infinity || town.giving || odin.inside || odin.downedAt >= 0)
    return false;
  if (odinStillFor(town) < ownRules.after || town.time < behaviour.lookAt) return false;
  behaviour.lookAt = town.time + ownRules.look;
  const act = ownActWithin(town, odin.position, ownReach, (a) => allowed(town, a), ownKinds);
  return !!act && takeUp(town, odin, act);
}
/** Does `act` as his own. False when he could not: the thing is left alone for a while. */
function takeUp(town: Town, odin: Person, act: OdinAct): boolean {
  const behaviour = town.behaviour;
  // Taken up before it is done, so that Give life, which keeps him busy, is known for his own.
  behaviour.own = { kind: act.kind, id: act.id, from: { ...odin.position } };
  if (!doAct(town, act, false)) {
    behaviour.own = null;
    behaviour.refused.set(refusedKey(act), town.time + ownRules.refused);
    return false;
  }
  // It must be done from where he stands: an act that sends him walking is left for a while.
  const going = odin.path.length ? odin.path[odin.path.length - 1] : null;
  if (going && distance(going, odin.position) > ownRules.step) {
    behaviour.own = null;
    behaviour.refused.set(refusedKey(act), town.time + ownRules.refused);
    town.orderStop([odin.id]);
    if (act.kind === 'wake') town.giving = null;
    return false;
  }
  ++behaviour.tally.ownActs;
  behaviour.tally.ownByKind[act.kind] = (behaviour.tally.ownByKind[act.kind] ?? 0) + 1;
  // A raise sent someone of the band: Odin himself has nothing to keep doing.
  if (!busy(town, odin)) behaviour.own = null;
  return true;
}
/**
 * Odin leaves a site he cannot supply (`deferAutomaticConstruction`): he does not take it up himself again for a while,
 * and whatever he was about on his own is over, so that he looks for his next act at once.
 */
export function odinLeavesSite(town: Town, kind: 'build' | 'dig', id: number): void {
  town.behaviour.refused.set(refusedKey({ kind, id }), town.time + ownRules.refused);
  if (town.behaviour.own) endOwn(town);
}
/** Once a tick for Odin, whatever he does: his own act is kept or ended. */
export const keepOdinOwnAct = keepOwn;
