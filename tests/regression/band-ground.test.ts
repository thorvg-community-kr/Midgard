import { describe, expect, it } from 'vitest';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { Activity, Monster } from '../../packages/engine/src/person';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { bandLeash, setShare } from '../../packages/engine/src/odin-band';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { Structure } from '../../packages/engine/src/building-catalog';
import { setInvasionDials, resetInvasionDials } from '../../packages/engine/src/raid-progression';
import type { Town } from '../../packages/engine/src/town';
import { afterAll, beforeAll } from 'vitest';

const run = (town: Town, seconds: number, each?: () => void) => {
  for (let tick = 0; tick < seconds * 20; ++tick) {
    town.advance(0.05);
    each?.();
  }
};
/** Eight warriors following Odin on the founding shore, settled and at work round their ground, Odin left be. */
function settled(): Town {
  const town = newOdinTown(5),
    odin = odinOf(town)!;
  expect(town.place(Structure.Camp, town.world.camp(), 0)).toBe(true);
  for (let i = 0; i < 8; ++i)
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 1 + (i % 4) * 0.5, odin.position.y + Math.floor(i / 4) * 0.5)), 'warrior');
  setShare(town, 1);
  noteOdinInput(town);
  run(town, 4);
  expect(town.band.formedAt).toBeTruthy();
  expect(town.behaviour.foraging).toBe(true);
  return town;
}
/** Sets Odin down `tiles` from where the band settled, as if the player had left him there. */
function leave(town: Town, tiles: number): Point {
  const odin = odinOf(town)!,
    ground = town.band.formedAt!,
    at = town.grid.nearestWalkable(point(ground.x + tiles, ground.y));
  odin.position = { ...at };
  odin.path = [];
  town.behaviour.leftAt = { ...at };
  return at;
}
const members = (town: Town) => town.band.members.map((id) => town.person(id)!).filter((p) => p && p.health > 0);

describe('the band and Odin on his own', () => {
  // The raid stream would bring foes of its own.
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);

  it('stays at its ground while he strikes a raider at his side, beyond its range', () => {
    const town = settled(),
      ground = { ...town.band.formedAt! },
      at = leave(town, 7),
      m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(at.x + 0.5, at.y)));
    m.raider = true;
    m.health = m.vigor = 1e6;
    m.ready = town.time + 1e6;
    town.beasts.push(m);
    run(town, 5);
    expect(m.health).toBeLessThan(1e6);
    expect(town.band.formedAt).toEqual(ground);
    for (const p of members(town)) {
      expect(p.activity).not.toBe(Activity.Fighting);
      expect(distance(p.position, ground)).toBeLessThan(bandLeash(8));
    }
  });
  it('stays at its ground while he stands eleven tiles off', () => {
    const town = settled(),
      ground = { ...town.band.formedAt! };
    leave(town, 11);
    run(town, 6);
    expect(town.band.formedAt).toEqual(ground);
    expect(town.behaviour.foraging).toBe(true);
  });
  it('comes to him when he is farther off than his own acts can take him', () => {
    const town = settled(),
      odin = odinOf(town)!;
    leave(town, 16);
    // Within fifteen seconds the band has settled round him and works round him there.
    run(town, 15);
    expect(distance(town.band.formedAt!, odin.position)).toBeLessThan(1);
    for (const p of members(town)) expect(distance(p.position, odin.position)).toBeLessThan(bandLeash(8) + 1);
  });
});
