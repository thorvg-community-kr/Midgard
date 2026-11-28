// Both skills of every calling under the player's keys, buttons and cursor: who has them, why nothing fired,
// and the ground-aimed ones that wait for a point under the cursor.
import { Calling, type Person } from '../../../../packages/engine/src/person';
import type { AbilityState } from '../../../../packages/engine/src/combat-events';
import { SkillAim, secondSkillLevel, skillOfCalling, skillSpec, type SkillSpec } from '../../../../packages/engine/src/skill-catalog';
import { distance, type Point } from '../../../../packages/engine/src/geometry';
import type { Town } from '../../../../packages/engine/src/town';
import { Cue, Sound } from '../../../../packages/native-audio/src';
import { canControl } from '../../../../packages/engine/src/faction';
import type { GameAppState } from './game-app-state';

/** One skill slot of one calling across the selection. */
export interface SkillSlotGroup {
  spec: SkillSpec;
  /** State of the first resident who has it unlocked, or of the first one at all. */
  ability: AbilityState;
  /** Residents who have it (level high enough). */
  holders: Person[];
  /** Residents of the calling still below the level that grants it. */
  locked: Person[];
  ready: number;
  /** Seconds until the first holder is ready again. */
  soonest: number;
  /** Every holder uses it on their own. */
  auto: boolean;
  active: boolean;
}
export interface CallingSkills {
  calling: Calling;
  members: Person[];
  /** Index is the slot; a calling without skills is never listed. */
  slots: SkillSlotGroup[];
}

/** The callings of the selection that have skills, in the order their first member was chosen. */
export function callingSkills(town: Town, ids: readonly number[]): CallingSkills[] {
  const out = new Map<Calling, CallingSkills>();
  for (const id of ids) {
    const p = town.person(id);
    if (!p || !canControl(p)) continue;
    const states = town.skillsOf(p);
    if (!states.length) continue;
    let entry = out.get(p.calling);
    if (!entry) {
      entry = { calling: p.calling, members: [], slots: [] };
      out.set(p.calling, entry);
    }
    entry.members.push(p);
    for (const state of states) {
      const spec = skillSpec(state.id);
      let group = entry.slots[state.slot];
      if (!group) {
        group = { spec, ability: state, holders: [], locked: [], ready: 0, soonest: Infinity, auto: true, active: false };
        entry.slots[state.slot] = group;
      }
      if (state.locked) {
        group.locked.push(p);
        continue;
      }
      if (!group.holders.length) group.ability = state;
      group.holders.push(p);
      group.ready += Number(state.ready);
      group.soonest = Math.min(group.soonest, state.remaining);
      group.auto &&= state.auto;
      group.active ||= state.active;
    }
  }
  for (const entry of out.values())
    for (const group of entry.slots) if (group && !group.holders.length) group.soonest = 0;
  return [...out.values()];
}
function skillOf(town: Town, p: Person, slot: number): AbilityState | null {
  return town.skillsOf(p)[slot] ?? null;
}
const readyIn = (town: Town, ids: readonly number[], slot: number): Person[] =>
  ids
    .map((id) => town.person(id))
    .filter((p): p is Person => !!p && canControl(p) && !!skillOf(town, p, slot)?.ready);
/** The ground point under the cursor, or none over the HUD or off the map. */
export function cursorGround(app: GameAppState): Point | undefined {
  const overWorld =
    app.mouse.x >= 0 &&
    app.mouse.y >= 0 &&
    app.mouse.x < app.viewWidth &&
    app.mouse.y < app.viewHeight &&
    !app.context.controlAt(app.mouse.x, app.mouse.y) &&
    app.town.map().inside(app.cursor);
  return overWorld ? { ...app.cursor } : undefined;
}
/** Why a skill fired for no one although someone had it ready. */
function noTarget(spec: SkillSpec, caster: Person, target?: Point): string {
  if (spec.aim === SkillAim.Ground && target && distance(target, caster.position) > spec.range)
    return `Too far: out of reach of ${spec.name}`;
  switch (spec.aim) {
    case SkillAim.Self:
      return spec.id === 'sanctuary' || spec.id === 'rally'
        ? `${spec.name}: no one in reach`
        : `${spec.name}: no monster in reach`;
    case SkillAim.Enemy:
      return `${spec.name}: no enemy in reach`;
    case SkillAim.Ally:
      return `${spec.name}: no one in reach needs healing`;
    case SkillAim.Ground:
      return `${spec.name}: no monsters in reach`;
  }
}
/** Why no one in `ids` could fire the skill in `slot` at all: none has one, it is locked, or it is recovering. */
function notReady(town: Town, ids: readonly number[], slot: number): string {
  const groups = callingSkills(town, ids)
    .map((entry) => entry.slots[slot])
    .filter((g): g is SkillSlotGroup => !!g);
  if (!groups.length) return slot ? 'No one selected has a second skill' : 'No one selected has a skill';
  const unlocked = groups.filter((g) => g.holders.length);
  if (!unlocked.length)
    return groups.length === 1
      ? `${groups[0].spec.name} comes at level ${groups[0].spec.level}`
      : `Second skills come at level ${secondSkillLevel}`;
  const first = [...unlocked].sort((a, b) => a.soonest - b.soonest)[0];
  return unlocked.length === 1
    ? `${first.spec.name} is ready in ${Math.ceil(first.soonest)} s`
    : `Next skill in ${Math.ceil(first.soonest)} s`;
}
/** Fires the skill in `slot` for every one of `ids` who has it ready. False when no one there has that slot. */
export function fireSkill(app: GameAppState, ids: readonly number[], slot: number, target?: Point): boolean {
  const town = app.town;
  if (!ids.some((id) => canControl(town.person(id)) && skillOf(town, town.person(id)!, slot))) {
    app.status = notReady(town, ids, slot);
    return false;
  }
  const ready = readyIn(town, ids, slot);
  if (!ready.length) {
    app.status = notReady(town, ids, slot);
    return true;
  }
  const fired = town.useSkill(
    ready.map((p) => p.id),
    slot,
    target,
  );
  if (fired > 0) {
    app.status = '';
    if (app.cues.length < 32) app.cues.push(new Sound(Cue.Order));
    return true;
  }
  const caster = ready[0];
  app.status = noTarget(skillOfCalling(caster.calling, slot)!, caster, target);
  return true;
}
