// Disengage: archers and mages struck in melee run off a short way and shoot again. The user, 2026-12-02: "Ranged
// units: when they are attacked in melee, have them open distance, by running. Make this a skill, and make it appear on
// the cards ("Disengage +1")." One card a kind (`units:disengage-archer`, `units:disengage-mage`, `odin-perks.ts`);
// without it they stand and shoot as before. The dash is a fight's run (`runHurry`), so it plays the run clip and its
// dust. Nothing is saved: a load forgets dashes and cooldowns.
import { MonsterRank } from './combat-events';
import { distance, point, type Point } from './geometry';
import { meleeContact } from './monster-engagement';
import { nightRules, slotOf } from './night-roles';
import { creaturesNear } from './nearby-units';
import { perkCount } from './odin-perks';
import { Activity, type Person } from './person';
import { inBounds } from './play-area';
import { hostileFoe } from './fight-reach';
import { noteFight } from './sprout-run';
import { isSprout } from './sprouts';
import { swinging } from './swing';
import type { TownState } from './town-state';
import { unitTypeOf } from './unit-types';

export const disengageRules = {
  /** Most levels of each kind's card. */
  most: 5,
  /** Tiles run at the first level, and more for each further level. */
  run: 2.5,
  runPerLevel: 0.5,
  /** Seconds before it disengages again, and less for each further level. */
  cooldown: 6,
  cooldownPerLevel: 0.75,
  /** A melee foe this near (tiles) sets it off even before it bites. */
  bite: 0.6,
  /** Foes within this of it give the way away. */
  attackers: 1.6,
  /** Its landing keeps this clear of any foe. */
  clear: 1.2,
  /** Seconds a dash may last before it gives up. */
  longest: 2.5,
  /** Turns (radians) tried either side of straight away, in order. */
  turns: [0, 0.45, -0.45, 0.9, -0.9, 1.3, -1.3],
};
export const disengageRow = (kind: 'archer' | 'mage'): string => 'units:disengage-' + kind;

interface Dash {
  to: Point;
  until: number;
}
interface State {
  dashes: Map<number, Dash>;
  next: Map<number, number>;
}
const states = new WeakMap<TownState, State>();
function stateOf(town: TownState): State {
  let s = states.get(town);
  if (!s) states.set(town, (s = { dashes: new Map(), next: new Map() }));
  return s;
}
/** The card's level for `p`'s kind: 0 for any tree child that is not an archer or a mage. */
export function disengageLevel(town: TownState, p: Person): number {
  if (!isSprout(p)) return 0;
  const kind = unitTypeOf(p);
  return kind === 'archer' || kind === 'mage' ? perkCount(town, disengageRow(kind)) : 0;
}
const melee = (m: { rank: MonsterRank }): boolean => m.rank !== MonsterRank.Spitter && m.rank !== MonsterRank.Den;

interface DashTown extends TownState {
  walk(p: Person, dt: number): void;
  walkTo(p: Person, at: Point): boolean;
}
/**
 * Once a tick in a ranged tree child's fight: runs a dash under way, or starts one when a melee foe has it. True while
 * it dashes (the caller leaves it be).
 */
export function disengage(town: DashTown, p: Person, dt: number): boolean {
  const s = states.get(town),
    dash = s?.dashes.get(p.id);
  if (dash) {
    if (town.time >= dash.until || distance(p.position, dash.to) < 0.2 || p.inside) {
      s!.dashes.delete(p.id);
      p.path = [];
      return false;
    }
    return step(town, p, dash, dt);
  }
  const level = disengageLevel(town, p);
  if (!level || p.inside || swinging(p, town.time) || town.time < (s?.next.get(p.id) ?? -Infinity)) return false;
  let pressed = false,
    ax = 0,
    ay = 0;
  for (const m of creaturesNear(town, p.position, disengageRules.attackers)) {
    if (m.animal !== null || !hostileFoe(m) || !melee(m)) continue;
    const gap = distance(m.position, p.position);
    if (gap > disengageRules.attackers) continue;
    if (meleeContact(m) === p || gap <= disengageRules.bite) pressed = true;
    // Nearer attackers push harder.
    const w = 1 / Math.max(0.2, gap);
    ax += (p.position.x - m.position.x) * w;
    ay += (p.position.y - m.position.y) * w;
  }
  if (!pressed) return false;
  const to = landing(town, p, ax, ay, level);
  const state = stateOf(town);
  // With nowhere to run it tries again a little later.
  if (!to) {
    state.next.set(p.id, town.time + 0.5);
    return false;
  }
  state.next.set(p.id, town.time + disengageRules.cooldown - disengageRules.cooldownPerLevel * (level - 1));
  const made: Dash = { to, until: town.time + disengageRules.longest };
  state.dashes.set(p.id, made);
  return step(town, p, made, dt);
}
function step(town: DashTown, p: Person, dash: Dash, dt: number): boolean {
  p.activity = Activity.Fighting;
  noteFight(town, p);
  if (town.grid.clear(p.position, dash.to, Infinity, true)) p.path = [dash.to];
  else if (!p.path.length && !town.walkTo(p, dash.to)) {
    stateOf(town).dashes.delete(p.id);
    return false;
  }
  town.walk(p, dt);
  return true;
}
/** Where it runs: straight away from its attackers, else turned a little, on its own ground and clear of foes. */
function landing(town: TownState, p: Person, ax: number, ay: number, level: number): Point | null {
  let len = Math.hypot(ax, ay);
  // Attackers all but on top of it: away from where it faces is as good as any.
  if (len < 1e-6) [ax, ay, len] = [1, 0, 1];
  const base = Math.atan2(ay / len, ax / len),
    far = disengageRules.run + disengageRules.runPerLevel * (level - 1),
    slot = slotOf(town, p.id);
  for (const reach of [far, far * 0.6])
    for (const turn of disengageRules.turns) {
      const a = base + turn,
        at = point(p.position.x + Math.cos(a) * reach, p.position.y + Math.sin(a) * reach);
      if (!inBounds(town, at) || !town.grid.walkable(at) || !town.grid.clear(p.position, at, Infinity, true)) continue;
      if (slot && distance(at, slot.at) > nightRules.guard) continue;
      if (creaturesNear(town, at, disengageRules.clear).some((m) => m.animal === null && hostileFoe(m) && distance(m.position, at) <= disengageRules.clear)) continue;
      return at;
    }
  return null;
}
