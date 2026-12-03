// The campaign in three steps (`campaign-steps.ts`, the switch `steps`, on by default): nine days, the frost family from
// day 4 and the fire family from day 7, each step's mid-boss alone on its second day and its boss alone on its third,
// and Surtr's fall on day 9 wins the run.
import { afterEach, describe, expect, it } from 'vitest';
import { bossLevel, bossNumber, isBoss } from '../../packages/engine/src/boss-raids';
import { Family, FoeArms, FoeBody, foeLook, lookOf, shootsArrows } from '../../packages/engine/src/campaign-steps';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { experiment, experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { beyond } from '../../packages/engine/src/gate-progression';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { battleLength, callRound, roundOutlook, stepRounds } from '../../packages/engine/src/raid-rounds';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { Monster } from '../../packages/engine/src/person';
import type { Town } from '../../packages/engine/src/town';

const only = (on: Record<string, boolean> = {}) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), ...on });
afterEach(() => {
  only();
  resetInvasionDials();
});
const raiders = (town: Town) => town.beasts.filter((m) => m.raider && m.health > 0);
/** A few raiders of the stream's make, set out now. */
const makeRaiders = (town: Town) => sendRanks(town, beyond, [MonsterRank.Grunt, MonsterRank.Grunt, MonsterRank.Grunt]);
/** A town in the second half of `day`'s battle: the day before it is kept as reached, the player begins the day at its
 * dawn and three fifths of it pour in. */
function dawnOf(day: number): Town {
  const town = newOdinTown(5);
  town.told.push(`round:${day - 1}`);
  // A tree child stands with Odin: alone in the battle, the run would end (`stepAlone`).
  makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position, 'worker');
  stepRounds(town, beyond);
  callRound(town);
  // Three fifths of the day's own length: its boss, if any, has set out at its half.
  for (let t = 0; t < battleLength(day) * 0.6; t += 2) {
    town.time += 2;
    stepRounds(town, beyond);
  }
  expect(roundOutlook(town)).toMatchObject({ round: day, phase: 'round' });
  return town;
}

describe('the campaign in steps', () => {
  it('brings the bosses with it', () => {
    only({ steps: true });
    expect(experiment('bosses')).toBe(true);
  });
  it('refreshes a raider’s shared look when its day, rank or boss slot changes', () => {
    only({ steps: true });
    const town = { told: ['round:4'] } as Town;
    const beast = new Monster(2, 0, { x: 0, y: 0 });
    beast.raider = true;
    const frost = foeLook(town, beast);
    expect(frost.family).toBe(Family.Frost);
    expect(foeLook(town, beast)).toBe(frost);
    town.told[0] = 'round:7';
    expect(foeLook(town, beast).family).toBe(Family.Fire);
    beast.rank = MonsterRank.Brute;
    expect(foeLook(town, beast).body).toBe(FoeBody.Giant);
    beast.rank = MonsterRank.Guardian;
    beast.level = bossLevel + 4;
    expect(foeLook(town, beast).body).toBe(FoeBody.Captain);
    ++beast.level;
    expect(foeLook(town, beast).body).toBe(FoeBody.Surtr);
  });
  it("makes day 4's horde of the frost: wolves, skeleton soldiers and frost giants, no creepers or flitters", () => {
    only({ steps: true });
    const town = dawnOf(4);
    const sent = raiders(town);
    expect(sent.length).toBeGreaterThan(5);
    for (const m of sent) {
      const look = foeLook(town, m);
      expect(look.family).toBe(Family.Frost);
      expect([FoeBody.Wolf, FoeBody.Soldier, FoeBody.Giant]).toContain(look.body);
    }
    // The first step's days stay Ymir's thought.
    expect(foeLook(dawnOf(1), raiders(dawnOf(1))[0]).family).toBe(Family.Thought);
  });
  it.each([Family.Frost, Family.Fire])('fields only unarmed, club and bow giants in family %s', family => {
    const gear = new Set<FoeArms>();
    for (let id = 0; id < 300; id++) {
      for (const rank of [MonsterRank.Grunt, MonsterRank.Brute, MonsterRank.Swarmer, MonsterRank.Spitter]) {
        const look = lookOf(family, id, rank);
        if (look.body !== FoeBody.Giant && !(family === Family.Fire && look.body === FoeBody.Soldier)) continue;
        expect(look.arms === FoeArms.Bow).toBe(rank === MonsterRank.Spitter);
        gear.add(look.arms);
      }
    }
    expect(gear).toEqual(new Set([FoeArms.None, FoeArms.Club, FoeArms.Bow]));
  });

  it("lands a skeleton archer's arrow on a tree child from range", () => {
    only({ steps: true });
    const town = dawnOf(4), odin = odinOf(town)!;
    town.beasts = [];
    setInvasionDials({ stream: false });
    const child = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable({ x: odin.position.x + 3, y: odin.position.y }), 'worker');
    child.health = 50;
    while (lookOf(Family.Frost, town.nextMonster, MonsterRank.Spitter).body !== FoeBody.Soldier) town.nextMonster++;
    const archer = new Monster(town.nextMonster++, beyond, town.grid.nearestWalkable({ x: child.position.x + 3.2, y: child.position.y }));
    archer.raider = true;
    archer.rank = MonsterRank.Spitter;
    archer.health = archer.vigor = 50;
    archer.strength = 1;
    town.beasts.push(archer);
    expect(shootsArrows(town, archer)).toBe(true);
    for (let i = 0; i < 40; ++i) town.advance(0.1);
    const shot = town.blows.find((h) => h.onPerson && h.person === child.id && h.ranged);
    expect(shot).toBeDefined();
    expect(child.health).toBeLessThan(50);
  });
  it("wins the run when Surtr falls on day 9, and no day comes after", () => {
    only({ steps: true });
    const town = dawnOf(9);
    const surtr = town.beasts.find(isBoss)!;
    expect(foeLook(town, surtr).body).toBe(FoeBody.Surtr);
    expect(sagaState(town)).toBe(Saga.Playing);
    surtr.health = 0;
    town.advance(0.1);
    expect(sagaState(town)).toBe(Saga.Won);
    // The war is over: no group sets out; what is left of the day crumbles in the ending.
    expect(town.peace).toBe(true);
    town.time += 600;
    stepRounds(town, beyond);
    expect(roundOutlook(town)?.round).toBe(9);
  });
  it('changes nothing with the switch off: day 30 is still Ymir\'s thought and its fallen boss wins nothing', () => {
    only({ bosses: true });
    const town = dawnOf(30);
    for (const m of raiders(town)) expect(foeLook(town, m).family).toBe(Family.Thought);
    town.beasts.find(isBoss)!.health = 0;
    town.advance(0.1);
    expect(sagaState(town)).toBe(Saga.Playing);
  });
  // The user, 2026-12-02: "round 2 → mid-boss; round 3 → boss" and "Just have the boss alone come out."
  for (const [day, slot] of [[2, 0], [3, 1]] as const)
    it(`brings boss ${slot} alone on day ${day}, and ends the day when it falls`, () => {
      only({ steps: true });
      const town = dawnOf(day),
        bosses = town.beasts.filter((m) => isBoss(m) && m.health > 0);
      expect(bosses.map((m) => bossNumber(m))).toEqual([slot]);
      const run = (seconds: number) => { for (let t = 0; t < seconds; t += 2) { town.time += 2; stepRounds(town, beyond); } };
      run(50);
      makeRaiders(town);
      bosses[0].health = 0;
      stepRounds(town, beyond);
      expect(raiders(town).length).toBeGreaterThan(2);
      run(6);
      expect(raiders(town).length).toBe(0);
      expect(roundOutlook(town)?.phase).toBe('night');
    });
});
