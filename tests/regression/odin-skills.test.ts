// Odin's automatic skills, an experiment behind `odinSkills` (`odin-skills.ts`): each casts by itself from where Odin
// stands when there is something for it, and none is ever offered with the experiment off.
import { afterEach, describe, expect, it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { heldFast } from '../../packages/engine/src/odin-skill-rows';
import { castOdinSkills, chainFromBlow, skillCasts, spearAt, wolvesOf } from '../../packages/engine/src/odin-skills';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { canTake, perkSpec } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { sendRanks, type CombatTown } from '../../packages/engine/src/town-monsters';
import { TownState } from '../../packages/engine/src/town-state';
import { callRound, stepRounds } from '../../packages/engine/src/raid-rounds';

/** Every experiment off but the ones named, as the suite's setup (`experiments-off.ts`) leaves them. */
const only = (on: Record<string, boolean> = {}) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), ...on });
afterEach(() => only());
function standing(offsets: readonly [number, number][]) {
  const town = newOdinTown(5), odin = odinOf(town)!;
  town.time = TownState.startingTime + 60;
  const foes = sendRanks(town, beyond, offsets.map(() => MonsterRank.Grunt));
  foes.forEach((m, i) => {
    m.position = { x: odin.position.x + offsets[i][0], y: odin.position.y + offsets[i][1] };
    m.path = [];
  });
  return { town, odin, foes };
}

describe("Odin's automatic skills", () => {
  it('leaps chain lightning of the second level from the struck enemy to exactly four more, nearest in turn', () => {
    only({ odinSkills: true });
    const { town, odin, foes } = standing([[1, 0], [2.5, 0], [4, 0], [5.5, 0], [7, 0], [8.5, 0]]);
    for (const m of foes) m.health = m.vigor = 100;
    town.told.push('perk:odinskill:chain', 'perk:odinskill:chain');
    chainFromBlow(town as unknown as CombatTown, odin, foes[0], []);
    expect(foes.map((m) => m.health < 100)).toEqual([false, true, true, true, true, false]);
    // Each leap deals less than the one before.
    const lost = foes.slice(1, 5).map((m) => 100 - m.health);
    expect(lost.every((x, i) => i === 0 || x < lost[i - 1])).toBe(true);
  });
  it("lands a raven's feather on an enemy within its reach, and on none beyond it", () => {
    only({ odinSkills: true });
    const { town, foes } = standing([[3, 0], [0, 12]]);
    for (const m of foes) m.health = m.vigor = 100;
    town.told.push('perk:odinskill:ravens');
    for (let k = 0; k < 60; ++k) {
      castOdinSkills(town as unknown as CombatTown);
      town.time += 0.05;
    }
    expect(foes.map((m) => m.health < 100)).toEqual([true, false]);
    expect(skillCasts(town as unknown as CombatTown).some((c) => c.skill === 'ravens')).toBe(true);
  });
  it("sends Geri and Freki at a foe near Odin, and their bites wound it", () => {
    only({ odinSkills: true });
    const { town, foes } = standing([[2.5, 0], [0, 12]]);
    for (const m of foes) m.health = m.vigor = 100;
    town.told.push('perk:odinskill:wolves');
    for (let k = 0; k < 180; ++k) {
      castOdinSkills(town as unknown as CombatTown);
      town.time += 1 / 60;
    }
    expect(foes.map((m) => m.health < 100)).toEqual([true, false]);
    expect(wolvesOf(town as unknown as CombatTown).length).toBe(2);
  });
  it('is never offered with the experiment off', () => {
    const town = newOdinTown(5);
    only({ odinSkills: false });
    expect(canTake(town, perkSpec('odinskill:chain')!)).toBe(false);
    only({ odinSkills: true });
    expect(canTake(town, perkSpec('odinskill:chain')!)).toBe(true);
  });
});
