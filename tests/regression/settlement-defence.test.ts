import { describe, expect, it } from 'vitest';
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { distance, point } from '../../packages/engine/src/geometry';
import { Activity, Calling, Monster, type Person } from '../../packages/engine/src/person';
import { isSprout, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { setShare } from '../../packages/engine/src/odin-band';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';
import { foundingSeat } from '../../packages/engine/src/gate-progression';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { decisionOf } from '../../packages/engine/src/settlement-defence';
import { meleeTarget } from '../../packages/engine/src/monster-engagement';
import type { Town } from '../../packages/engine/src/town';

const run = (town: Town, seconds: number, each?: () => void) => {
  for (let tick = 0; tick < seconds * 60; ++tick) {
    town.advance(1 / 60, 1 / 60);
    if (tick % 6 === 0) each?.();
  }
};
/** A finished seat with three warriors and four workers at the base, Odin across the water, two raiders on their way. */
function base(children = 7, foes = { plain: 2, swarm: 0, brute: 0, spitter: 0 }): { town: Town; warriors: Person[]; workers: Person[] } {
  const town = createCombatTown({ ...presetSetup('group-five'), children, gear: {}, odin: false, foes }),
    kids = town.folk.filter(isSprout);
  setShare(town, 0);
  const warriors = kids.slice(0, 3);
  for (const p of warriors) {
    p.calling = Calling.Warrior;
    giveBirthGear(town, p);
  }
  return { town, warriors, workers: kids.slice(3) };
}

describe('the base under attack', () => {
  it('is defended by the fighting kinds there, who stay until it is over; workers never fight', () => {
    const { town, warriors, workers } = base();
    const seat = foundingSeat(town)!;
    // The raid on its way is taken away; one raider is set at the seat's wall, striking it.
    for (const m of town.monsters()) m.health = 0;
    const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(seat.center.x, seat.center.y - seat.footprint().half - 0.3)));
    m.raider = true;
    m.prey = seat.id;
    m.health = m.vigor = 6;
    town.beasts.push(m);
    // The warriors stand eight tiles off: beyond the common range, within the base.
    warriors.forEach((p, i) => {
      p.position = town.grid.nearestWalkable(point(seat.center.x + 8, seat.center.y + i * 0.6));
      p.path = [];
    });
    const during: string[] = [];
    let over = -1;
    run(town, 40, () => {
      if (m.health > 0) for (const p of warriors) if (p.health > 0) during.push(decisionOf(town, p));
      else if (over < 0) over = town.time;
      for (const p of workers) expect(p.activity).not.toBe(Activity.Fighting);
    });
    expect(m.health).toBeLessThanOrEqual(0);
    // From the first look until the raider fell, no warrior went back to work.
    expect(during.length).toBeGreaterThan(0);
    expect(during.filter((d) => d === 'work').length).toBeLessThanOrEqual(warriors.length);
    expect(warriors.every((p) => p.health > 0 && decisionOf(town, p) === 'work')).toBe(true);
  });
  it('steadies every unit: no unit changes its mind more than four times in the minute of a raid', () => {
    const { town } = base(12, { plain: 2, swarm: 3, brute: 1, spitter: 1 });
    const last = new Map<number, string>(),
      flips = new Map<number, number>();
    run(town, 60, () => {
      for (const p of town.folk.filter(isSprout)) {
        const d = decisionOf(town, p);
        if (last.has(p.id) && last.get(p.id) !== d) flips.set(p.id, (flips.get(p.id) ?? 0) + 1);
        last.set(p.id, d);
      }
    });
    expect(Math.max(0, ...flips.values())).toBeLessThanOrEqual(4);
  });
});

describe('a worker', () => {
  /** Four workers at the base felling; one raider that neither dies nor bites is held at `off` tiles from the first. */
  function felling(off: number) {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    expect(town.place(Structure.Camp, town.world.camp(), 0)).toBe(true);
    const workers = Array.from({ length: 4 }, (_, i) =>
      makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 1 + i * 0.5, odin.position.y)), 'worker'));
    setShare(town, 0);
    let unit: Person | undefined;
    for (let i = 0; i < 60 * 60 && !unit; ++i) {
      town.advance(1 / 60, 1 / 60);
      unit = workers.find((p) => p.activity === Activity.Felling);
    }
    expect(unit).toBeTruthy();
    const spot = town.grid.nearestWalkable(point(unit!.position.x + off, unit!.position.y)),
      m = new Monster(town.nextMonster++, 0, spot);
    m.health = m.vigor = 1e6;
    town.beasts.push(m);
    const pinned = (seconds: number, each: () => void) => {
      for (let tick = 0; tick < seconds * 60; ++tick) {
        m.position = { ...spot };
        m.path = [];
        m.raider = true;
        m.ready = town.time + 10;
        town.advance(1 / 60, 1 / 60);
        if (tick % 6 === 0) each();
      }
    };
    return { town, unit: unit!, pinned, m };
  }
  it('works on while a raider stands beside it without coming at it', () => {
    // The user: "the units that do not follow Odin do not work; they move around clumped together".
    const { unit, pinned } = felling(1.2);
    let samples = 0,
      worked = 0;
    pinned(20, () => {
      ++samples;
      if (unit.activity === Activity.Felling || unit.activity === Activity.Collecting || unit.moving()) ++worked;
    });
    expect(worked / samples).toBeGreaterThan(0.8);
  });
  it('steps aside from a raider that comes at it, and is back at work once it has turned elsewhere', () => {
    // The user: "There are still cases where the units idle; they stop." Only a raider coming at it moves a worker.
    const { town, m } = felling(0.6);
    m.raider = true;
    m.ready = town.time + 1e6;
    const workers = town.folk.filter(isSprout);
    let chased: Person | undefined;
    for (let tick = 0; tick < 60 * 6 && !chased; ++tick) {
      town.advance(1 / 60, 1 / 60);
      // It steps aside, or runs if the raider is on it at once.
      chased = workers.find((p) => meleeTarget(m) === p && ['shelter', 'flee'].includes(decisionOf(town, p)));
    }
    expect(chased).toBeTruthy();
    // The others go on with their work beside it.
    expect(workers.some((p) => p !== chased && decisionOf(town, p) === 'work')).toBe(true);
    // It turns away for good: off to another part of the land.
    m.position = town.grid.nearestWalkable(point(m.position.x + 25, m.position.y + 25));
    m.path = [];
    let back = false;
    for (let tick = 0; tick < 60 * 8 && !back; ++tick) {
      town.advance(1 / 60, 1 / 60);
      back = decisionOf(town, chased!) === 'work';
    }
    expect(back).toBe(true);
  });
});

describe('a worker bringing in its one', () => {
  it('takes it to Odin while raiders stand at its store, and to the store once they are gone', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      camp = town.world.camp();
    expect(town.place(Structure.Camp, camp, 0)).toBe(true);
    const seat = town.placed[town.placed.length - 1];
    seat.progress = 1;
    seat.village = 0;
    town.foundSettlement(seat.id);
    ++town.changes;
    const door = seat.door(),
      worker = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(door.x + 2.5, door.y + 1)), 'worker');
    odin.position = town.grid.nearestWalkable(point(door.x + 7, door.y + 7));
    worker.carrying = 1;
    worker.carriedProduct = Product.Wood;
    const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(door.x + 0.6, door.y)));
    m.raider = true;
    m.health = m.vigor = 1e6;
    town.beasts.push(m);
    town.advance(0.05);
    // Raiders at the store: the one goes to Odin, who stands clear of them.
    expect(town.haulCargo(worker)).toBe(true);
    expect(worker.target).toBe(-1);
    expect(distance(worker.path[worker.path.length - 1], odin.position)).toBeLessThan(1);
    // Raiders gone: the store, which is nearer.
    m.health = 0;
    town.beasts = town.beasts.filter((b) => b !== m);
    worker.path = [];
    town.advance(0.05);
    expect(town.haulCargo(worker)).toBe(true);
    expect(worker.target).toBe(seat.id);
  });
});
