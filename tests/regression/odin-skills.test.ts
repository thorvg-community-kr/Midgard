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
  it('throws one Gungnir through the line, striking each of the first three once on the way out, and it does not come back', () => {
    only({ odinSkills: true });
    const { town, foes } = standing([[1.5, 0], [3, 0], [4.5, 0], [5.5, 0], [0, 4]]);
    town.told.push('perk:odinskill:spear');
    const before = foes.map((m) => m.health);
    castOdinSkills(town as unknown as CombatTown);
    expect(skillCasts(town as unknown as CombatTown).map((c) => c.skill)).toEqual(['spear']);
    // Nothing is struck during the wind-up; all is done once its flight is over.
    expect(foes.map((m, i) => m.health === before[i])).toEqual([true, true, true, true, true]);
    for (let k = 0; k < 40; ++k) {
      town.time += 0.05;
      castOdinSkills(town as unknown as CombatTown);
    }
    const lost = foes.map((m, i) => +(before[i] - m.health).toFixed(3));
    expect(lost.map((x) => x > 0)).toEqual([true, true, true, false, false]);
    // Struck once each: the same hurt for all three, no second pass.
    expect(new Set(lost.slice(0, 3)).size).toBe(1);
  });
  it('makes Gungnir fly farther, strike harder and run through more as it levels, never more spears', () => {
    expect([spearAt(1), spearAt(5)]).toEqual([
      { every: 4, reach: 6, power: 1.2, pierce: 3 },
      { every: 3, reach: 9, power: 2.4, pierce: 7 },
    ]);
  });
  it('holds a crowd round him with roots, and only a crowd', () => {
    only({ odinSkills: true });
    const few = standing([[1, 0], [0, 1]]);
    few.town.told.push('perk:odinskill:roots');
    castOdinSkills(few.town as unknown as CombatTown);
    expect(skillCasts(few.town as unknown as CombatTown).length).toBe(0);
    const crowd = standing([[1, 0], [0, 1], [-1, 0], [0, -1]]);
    crowd.town.told.push('perk:odinskill:roots');
    castOdinSkills(crowd.town as unknown as CombatTown);
    expect(crowd.foes.map((m) => heldFast(m, crowd.town.time + 1))).toEqual([true, true, true, true]);
    expect(crowd.foes.map((m) => heldFast(m, crowd.town.time + 1.5))).toEqual([false, false, false, false]);
  });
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
  it('hurls the first spear once as the day begins, striking the creatures in its round and none beyond', () => {
    only({ odinSkills: true, rounds: true });
    const town = newOdinTown(5), odin = odinOf(town)!;
    stepRounds(town, beyond);
    expect(callRound(town)).toBe(true);
    town.told.push('perk:odinskill:first');
    const foes = sendRanks(town, beyond, [0, 1, 2, 3, 4].map(() => MonsterRank.Grunt));
    [[6, 0], [6.5, 0.5], [6, -0.6], [5.6, 0.3], [6, 7]].forEach(([dx, dy], i) => {
      foes[i].position = { x: odin.position.x + dx, y: odin.position.y + dy };
      foes[i].path = [];
      foes[i].health = foes[i].vigor = 100;
    });
    for (let k = 0; k < 80; ++k) {
      castOdinSkills(town as unknown as CombatTown);
      town.time += 0.05;
    }
    expect(skillCasts(town as unknown as CombatTown).filter((c) => c.skill === 'first').length).toBe(1);
    expect(foes.map((m) => m.health < 100)).toEqual([true, true, true, true, false]);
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
  it('lets the Valkyrie catch a fallen tree child once and set it down alive, and not again', () => {
    only({ odinSkills: true });
    const town = newOdinTown(5), odin = odinOf(town)!;
    town.time = TownState.startingTime + 60;
    town.told.push('perk:odinskill:valkyrie');
    const child = makeSprout(town, TreeSpecies.GreenFir, { x: odin.position.x + 2, y: odin.position.y }, 'warrior');
    child.health = 0;
    town.strikeDown(child, 'test');
    expect(child.health).toBeGreaterThan(0);
    for (let k = 0; k < 40; ++k) {
      castOdinSkills(town as unknown as CombatTown);
      town.time += 0.25;
    }
    expect([child.inside, child.health]).toEqual([false, 0.5]);
    child.health = 0;
    town.strikeDown(child, 'test');
    expect(child.health).toBeLessThanOrEqual(0);
  });
  it('is never offered with the experiment off', () => {
    const town = newOdinTown(5);
    only({ odinSkills: false });
    expect(canTake(town, perkSpec('odinskill:spear')!)).toBe(false);
    only({ odinSkills: true });
    expect(canTake(town, perkSpec('odinskill:spear')!)).toBe(true);
  });
});
