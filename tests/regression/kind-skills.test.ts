// Merged tree children's skills, an experiment behind `kindUpgrades` (`kind-skills.ts`): a second-tier unit casts its
// kind's skill by itself when there is something for it, and nothing is cast with the experiment off.
import { afterEach, describe, expect, it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { castKindSkills, kindCasts, landKindSkill } from '../../packages/engine/src/kind-skills';
import { isMaulWarrior, varietyOf } from '../../packages/engine/src/kind-varieties';
import { heldFast } from '../../packages/engine/src/odin-skill-rows';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Activity } from '../../packages/engine/src/person';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { sendRanks, type CombatTown } from '../../packages/engine/src/town-monsters';
import { TownState } from '../../packages/engine/src/town-state';
import type { UnitType } from '../../packages/engine/src/unit-types';

const only = (on: Record<string, boolean> = {}) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), ...on });
afterEach(() => only());
/** A second-tier unit of `type` with plain raiders at `offsets` from it, past its first cooldown. */
function standing(type: UnitType, offsets: readonly [number, number][], tier = 2, maul = false) {
  const town = newOdinTown(5), odin = odinOf(town)!;
  town.time = TownState.startingTime + 60;
  const at = { x: odin.position.x + 1, y: odin.position.y + 1 };
  let p = makeSprout(town, TreeSpecies.GreenFir, at, type);
  // A healer or a skald grows its own gift instead of a tier skill (`kind-varieties.ts`): one of the fighting lot is used.
  // A maul warrior (the old breaker) is a warrior born with a club by lot.
  while (varietyOf(town, p) === 'healer' || varietyOf(town, p) === 'skald' || (maul && !isMaulWarrior(p))) {
    town.folk.splice(town.folk.indexOf(p), 1);
    p = makeSprout(town, TreeSpecies.GreenFir, at, type);
  }
  p.level = tier;
  p.position = { ...at };
  p.activity = Activity.Fighting;
  p.ready = 0;
  const foes = sendRanks(town, beyond, offsets.map(() => MonsterRank.Grunt));
  foes.forEach((m, i) => {
    m.position = { x: at.x + offsets[i][0], y: at.y + offsets[i][1] };
    m.path = [];
    m.health = 50;
  });
  const combat = town as unknown as CombatTown;
  // The first look only starts its cooldown; two seconds on it is ready.
  castKindSkills(combat);
  town.time += 2;
  castKindSkills(combat);
  return { town, combat, p, foes };
}
/** Plays the unit's cast to its contact and lands it. */
function land({ town, combat, p }: ReturnType<typeof standing>): void {
  while (town.time < p.swing!.contact) {
    town.time += 1 / 60;
    castKindSkills(combat);
  }
  landKindSkill(combat, p);
}

describe("merged tree children's skills", () => {
  it('a maul warrior leaps onto the enemies and its slam strikes them where it lands', () => {
    only({ merge: true, kindUpgrades: true });
    const fight = standing('warrior', [[2.4, 0], [2.6, 0.4], [2.6, -0.4], [-3, 0]], 2, true);
    expect(kindCasts(fight.combat).map((c) => c.skill)).toEqual(['slam']);
    const before = fight.foes.map((m) => m.health), from = { ...fight.p.position };
    land(fight);
    expect(fight.p.position.x - from.x).toBeGreaterThan(1.5);
    expect(fight.foes.map((m, i) => m.health < before[i])).toEqual([true, true, true, false]);
  });
  it("an archer's pinning shot strikes the line one after another and pins the last", () => {
    only({ merge: true, kindUpgrades: true });
    const fight = standing('archer', [[2, 0], [3.5, 0], [5, 0], [3, 2]]);
    expect(kindCasts(fight.combat).map((c) => c.skill)).toEqual(['pin']);
    const before = fight.foes.map((m) => m.health);
    land(fight);
    fight.town.time += 0.5;
    castKindSkills(fight.combat);
    expect(fight.foes.map((m, i) => m.health < before[i])).toEqual([true, true, true, false]);
    expect(heldFast(fight.foes[2], fight.town.time + 0.5)).toBe(true);
    expect(heldFast(fight.foes[0], fight.town.time + 0.5)).toBe(false);
  });
  it("every mage throws arcane missiles from its first tier, each at its own enemy, landing a flight later", () => {
    only({ merge: true, kindUpgrades: true });
    const fight = standing('mage', [[2, 0], [3, 0.5], [3, -0.5]], 1);
    expect(kindCasts(fight.combat).map((c) => c.skill)).toEqual(['missiles']);
    const before = fight.foes.map((m) => m.health);
    land(fight);
    expect(fight.foes.map((m, i) => m.health < before[i])).toEqual([false, false, false]);
    fight.town.time += 0.5;
    castKindSkills(fight.combat);
    expect(fight.foes.map((m, i) => m.health < before[i])).toEqual([true, true, true]);
  });
  it('casts nothing at the first tier or with the experiment off', () => {
    only({ merge: true, kindUpgrades: false });
    expect(kindCasts(standing('warrior', [[2.4, 0], [2.6, 0.4]], 2, true).combat)).toEqual([]);
    only({ merge: true, kindUpgrades: true });
    expect(kindCasts(standing('warrior', [[2.4, 0], [2.6, 0.4]], 1, true).combat)).toEqual([]);
  });
});
