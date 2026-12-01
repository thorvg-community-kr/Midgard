import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { point } from '../../packages/engine/src/geometry';
import { Structure } from '../../packages/engine/src/building-catalog';
import { gateOrder, updateGateOpenings } from '../../packages/engine/src/gate-progression';
import { aimGroup, raidAim } from '../../packages/engine/src/monster-navigation';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { rankMonster } from '../../packages/engine/src/monster-ranks';
import { Monster } from '../../packages/engine/src/person';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';

describe('the stream of raids', () => {
  it('sends its groups for different things of Odin\'s, not always the seat', () => {
    // The user: "The problem is that the enemies try to attack only the seat, too much."
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      camp = town.world.camp();
    expect(town.place(Structure.Tent, camp, 0)).toBe(true);
    const seat = town.placed.at(-1)!;
    seat.progress = 1;
    for (const [dx, dy] of [[5, 0], [-5, 1], [1, 5]])
      if (town.place(Structure.Campfire, town.grid.nearestWalkable(point(camp.x + dx, camp.y + dy)), 0)) {
        const b = town.placed.at(-1)!;
        b.progress = 1;
        b.village = 0;
      }
    ++town.changes;
    for (let i = 0; i < 6; ++i) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 1 + i * 0.5, odin.position.y)), 'worker');
    updateGateOpenings(town);
    const gate = gateOrder(town)[0],
      aims = new Set<string>();
    for (let group = 0; group < 8; ++group) {
      const before = town.beasts.length;
      expect(town.sendPack(gate)).toBeGreaterThan(0);
      const sent = town.beasts.slice(before);
      // One group, one aim.
      expect(new Set(sent.map((m) => JSON.stringify(raidAim(m)))).size).toBe(1);
      aims.add(JSON.stringify(raidAim(sent[0])));
    }
    expect(aims.size).toBeGreaterThan(1);
    expect([...aims].some((aim) => aim !== JSON.stringify({ building: seat.id }))).toBe(true);
  });
});

describe('raiders and buildings', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);

  it('sends a share of the groups for buildings though tree children far outnumber them', () => {
    // The user: "And the enemies don't wreck the buildings. It's odd."
    const town = newOdinTown(11),
      odin = odinOf(town)!,
      camp = town.world.camp();
    for (const [dx, dy] of [[0, 0], [4, 3]])
      if (town.place(Structure.Tent, town.grid.nearestWalkable(point(camp.x + dx, camp.y + dy)), 0)) town.placed.at(-1)!.progress = 1;
    ++town.changes;
    for (let i = 0; i < 40; ++i) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x - 3 + (i % 8), odin.position.y - 2 + Math.floor(i / 8))), 'worker');
    updateGateOpenings(town);
    const gate = gateOrder(town)[0],
      kinds = { building: 0, person: 0, shore: 0 };
    for (let group = 0; group < 24; ++group) {
      const before = town.beasts.length;
      expect(town.sendPack(gate)).toBeGreaterThan(0);
      const aim = raidAim(town.beasts[before])!;
      ++kinds['building' in aim ? 'building' : 'person' in aim ? 'person' : 'shore'];
      // Fallen before the next sets out, so the cap (`mostRaiders`) never holds a group back.
      for (const m of town.beasts.slice(before)) m.health = 0;
    }
    expect(kinds).toEqual({ building: 9, person: 8, shore: 7 });
  });

  it('a raider bound for a building tears at it, though a tree child stands within its sight', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      camp = town.world.camp();
    expect(town.place(Structure.Tent, camp, 0)).toBe(true);
    const tent = town.placed.at(-1)!;
    tent.progress = 1;
    ++town.changes;
    odin.position = town.grid.nearestWalkable(point(camp.x - 12, camp.y));
    const wall = tent.footprint().closestPoint(point(camp.x + 8, camp.y)),
      foe = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(wall.x + 0.5, wall.y)));
    foe.raider = true;
    foe.home = { ...foe.position };
    foe.health = foe.vigor = 500;
    foe.strength = 0.0625;
    town.beasts.push(rankMonster(foe, MonsterRank.Grunt));
    // A worker held in place within the common range of sight, out of the raider's bite.
    const child = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(foe.position.x + 3.5, foe.position.y)), 'worker')!,
      spot = { ...child.position };
    for (let group = 0; group < 24 && !('building' in (raidAim(foe) ?? {})); ++group)
      aimGroup(town, [foe], foe.position, group);
    expect(raidAim(foe)).toEqual({ building: tent.id });
    for (let i = 0; i < 200; ++i) {
      town.advance(0.1);
      [child.position, child.path] = [{ ...spot }, []];
    }
    expect(child.health).toBe(1);
    expect(tent.health).toBeLessThan(0.98);
  });
});
