import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { setShare } from '../../packages/engine/src/odin-band';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { distance, point } from '../../packages/engine/src/geometry';
import { Activity, Monster } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Building } from '../../packages/engine/src/town-models';

// The user, 2026-11-30: "Let the workers just work until they themselves take damage. Going out to attack so much does
// not seem good."
describe('a worker at the base', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);

  it('works on beside a raider tearing at a building, and strikes back at it once struck', () => {
    const town = newOdinTown(5),
      centre = town.grid.nearestWalkable(town.world.camp()),
      tent = new Building(town.nextId++, Structure.Tent, town.grid.nearestWalkable(point(centre.x - 3, centre.y + 2)), 0, 0);
    tent.village = 0;
    tent.progress = 1;
    town.placed.push(tent);
    const p = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(centre.x + 1, centre.y + 2)));
    setShare(town, 0);
    // Odin stands across the play area, so that the worker is the one of his people the raider finds.
    const odin = town.folk[0];
    odin.position = town.grid.nearestWalkable(point(centre.x + 6, centre.y - 6));
    noteOdinInput(town);
    for (let i = 0; i < 300 && p.activity !== Activity.Felling; ++i) town.advance(0.1);
    expect(p.activity).toBe(Activity.Felling);
    // A raider at the tent's wall, well within the worker's sight but out of its bite.
    const at = town.grid.nearestWalkable(point(p.position.x + 3, p.position.y));
    const foe = new Monster(town.nextMonster++, 0, at);
    foe.raider = true;
    foe.prey = tent.id;
    foe.health = foe.vigor = 50;
    town.beasts.push(foe);
    expect(distance(foe.position, p.position)).toBeLessThan(4);
    let fought = false;
    for (let i = 0; i < 100; ++i) {
      foe.position = { ...at };
      foe.path = [];
      town.advance(0.1);
      fought ||= p.activity === Activity.Fighting;
    }
    expect(fought).toBe(false);
    expect(foe.health).toBe(50);
    // Let go, the raider comes for it and strikes: the worker strikes back at that raider.
    let struckBack = false;
    for (let i = 0; i < 300 && !struckBack; ++i) {
      town.advance(0.1);
      struckBack = town.blows.some((b) => !b.onPerson && b.attacker === p.id && b.creature === foe.id);
    }
    expect(struckBack).toBe(true);
  });
});
