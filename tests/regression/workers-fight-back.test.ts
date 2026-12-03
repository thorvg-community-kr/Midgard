import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { distance, point } from '../../packages/engine/src/geometry';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Activity, Monster } from '../../packages/engine/src/person';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';

// The user, 2026-12-04: a card of self-defence for workers. With it a worker strikes a foe that comes near it, and only
// such a foe; without it a worker never takes one up.
describe('Workers fight back', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);
  const fight = (card: boolean, gap: number): boolean => {
    const town = newOdinTown(5);
    if (card) town.told.push('perk:units:workers-fight');
    const odin = odinOf(town)!,
      p = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 3, odin.position.y + 3)), 'worker');
    for (let i = 0; i < 50; ++i) town.advance(0.1);
    // A raider bound for Odin, held where it stands, so it never strikes the worker.
    const foe = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(p.position.x + gap, p.position.y)));
    foe.raider = true;
    foe.health = foe.vigor = 50;
    foe.ready = Infinity;
    town.beasts.push(foe);
    const at = { ...foe.position };
    expect(Math.abs(distance(at, p.position) - gap)).toBeLessThan(0.6);
    let fought = false;
    for (let i = 0; i < 60; ++i) {
      foe.position = { ...at };
      foe.path = [];
      town.advance(0.1);
      fought ||= p.activity === Activity.Fighting || foe.health < 50;
    }
    return fought;
  };
  it('with the card a worker strikes a foe close by and lets a farther one be', () => {
    expect(fight(true, 1)).toBe(true);
    expect(fight(true, 3.5)).toBe(false);
  });
  it('without the card it strikes none', () => {
    expect(fight(false, 1)).toBe(false);
  });
});
