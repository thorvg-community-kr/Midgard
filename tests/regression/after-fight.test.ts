import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { setShare } from '../../packages/engine/src/odin-band';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { Activity, Calling, Monster, type Person } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';
import { Building } from '../../packages/engine/src/town-models';
import { ownHome } from '../../packages/engine/src/own-home';
import type { Town } from '../../packages/engine/src/town';

// The user, 2026-11-30: "After the enemies are killed the units fall into Idle... Let's do it like this: enemy > when
// HP is low, a place to recover (its own home or a campfire) > the work it did before > go to the seat > resources around."
const tick = (town: Town, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 10); ++i) town.advance(0.1);
};
function until(town: Town, done: () => boolean, seconds: number): boolean {
  for (let i = 0; i < seconds * 10; ++i) {
    if (done()) return true;
    town.advance(0.1);
  }
  return done();
}
function built(town: Town, kind: Structure, at: Point): Building {
  expect(town.place(kind, town.grid.nearestWalkable(at), 0)).toBe(true);
  const b = town.placed[town.placed.length - 1];
  b.progress = 1;
  return b;
}
/** A tent standing at `at`, off the seat, as if built (homes open by a choice). */
function tent(town: Town, at: Point): Building {
  const b = new Building(town.nextId++, Structure.Tent, town.grid.nearestWalkable(at), 0, 0);
  b.village = 0;
  b.progress = 1;
  town.placed.push(b);
  return b;
}
/** The founding shore with its seat standing and the workers given, at work by themselves; Odin leads nobody. */
function base(spots: Point[], fire?: Point): { town: Town; seat: Building; units: Person[] } {
  const town = newOdinTown(5);
  // The fire a new game is given (`first-fire.ts`) is set aside: each test lays its own, or none.
  town.placed.length = 0;
  const seat = built(town, Structure.WoodStore, town.world.camp());
  if (fire) built(town, Structure.Campfire, point(seat.center.x + fire.x, seat.center.y + fire.y));
  const units = spots.map((at) => makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(seat.center.x + at.x, seat.center.y + at.y))));
  setShare(town, 0);
  noteOdinInput(town);
  return { town, seat, units };
}
function raider(town: Town, at: Point, prey: Building, health: number): Monster {
  const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(at));
  m.raider = true;
  m.prey = prey.id;
  m.health = m.vigor = health;
  town.beasts.push(m);
  return m;
}
/** A raider set at the seat's wall, striking it. */
const atTheSeat = (town: Town, seat: Building, health: number) =>
  raider(town, point(seat.center.x, seat.center.y - seat.footprint().half - 0.3), seat, health);
/** Lets the worker take up a tree by itself and returns the tree's cell. */
function fellingTree(town: Town, p: Person): number {
  expect(until(town, () => p.activity === Activity.Felling && p.tree >= 0, 30)).toBe(true);
  return p.tree;
}

describe('after a fight at the base', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);

  it('a hurt worker recovers at a standing campfire, then takes up its work again', () => {
    // Among the trees, away from the stone a closed way holds (`shore-shaping.ts`).
    const { town, units } = base([{ x: -3, y: -6 }], { x: -3, y: 2 }),
      [p] = units,
      fire = town.placed.find((b) => b.kind === Structure.Campfire)!;
    fellingTree(town, p);
    const foe = raider(town, point(p.position.x + 0.8, p.position.y), town.placed[0], 0.2);
    expect(until(town, () => foe.health <= 0, 20)).toBe(true);
    p.health = 0.3;
    // It walks to the fire and mends only there.
    expect(until(town, () => distance(p.position, fire.center) <= 2, 20)).toBe(true);
    const there = p.health;
    tick(town, 8);
    expect(distance(p.position, fire.center)).toBeLessThanOrEqual(2);
    expect(p.health).toBeGreaterThan(there + 0.25);
    expect(until(town, () => p.health >= 1, 20)).toBe(true);
    // Whole again: back to felling.
    expect(until(town, () => p.task === Activity.Felling, 10)).toBe(true);
  });

  it('an unhurt warrior goes straight back to the tree it was felling', () => {
    // The tree is far from the seat, on the side of the trees; the raider strikes the seat and the warrior goes to
    // defend it (workers do not).
    const { town, seat, units } = base([{ x: -11, y: -2 }]),
      [p] = units;
    p.calling = Calling.Warrior;
    giveBirthGear(town, p);
    const tree = fellingTree(town, p);
    expect(distance(p.position, seat.center)).toBeGreaterThan(7);
    const foe = atTheSeat(town, seat, 0.6);
    foe.strength = 0.05; // An opening stream grunt. The warrior survives to resume its job.
    expect(until(town, () => p.task === Activity.Fighting, 10)).toBe(true);
    // It fights the raider off at the seat, far from its tree.
    expect(until(town, () => foe.health <= 0, 30)).toBe(true);
    expect(distance(p.position, seat.center)).toBeLessThan(5);
    p.health = 1;
    expect(until(town, () => p.task === Activity.Felling && p.taskSite === tree, 4)).toBe(true);
  });

  // A homeless one need not go to the fire (the user, 2026-12-02: "They don't have to be near the campfire."): it takes
  // up work where it stands, or looks farther for it (`unit-leisure.ts`).
  it.each([false, true])('with nothing to go back to, walks to its own home (with none, works where it is) and takes up work there (home: %s)', (housed) => {
    const { town, seat, units } = base([{ x: 12, y: 3 }], { x: -4, y: 2 }),
      [p] = units,
      home = housed ? tent(town, point(seat.center.x - 7, seat.center.y + 4)) : null,
      back = (home ?? town.placed[1]).door();
    expect(ownHome(town, p)).toBe(home);
    if (housed) fellingTree(town, p);
    else expect(until(town, () => (p.activity === Activity.Felling || p.activity === Activity.Mining) && p.tree >= 0, 30)).toBe(true);
    // On its side toward the shore: its stand lies at the play area's rim, with nothing walkable beyond it.
    const foe = raider(town, point(p.position.x - 0.8, p.position.y), seat, 0.2);
    expect(until(town, () => p.activity === Activity.Fighting, 10)).toBe(true);
    // Its whole stand is gone while it fights.
    const width = town.world.width(),
      cx = Math.floor(p.position.x),
      cy = Math.floor(p.position.y);
    for (let y = cy - 8; y <= cy + 8; ++y)
      for (let x = cx - 8; x <= cx + 8; ++x) if (town.world.inside(x, y) && town.world.at(x, y).trees > 0) {
        town.world.at(x, y).trees = 0;
        town.sceneryChanged(y * width + x);
      }
    expect(until(town, () => foe.health <= 0, 20)).toBe(true);
    p.health = 1;
    // Back about its home, at work there; without one, at work.
    expect(until(town, () => (!housed || distance(p.position, back) <= 8) && p.activity !== Activity.Idle && p.activity !== Activity.Holding && p.activity !== Activity.Moving, 35)).toBe(true);
  });

  it('gives each tree child its own home: the room of the homes filled in the order of ids', () => {
    const { town, seat, units } = base(Array.from({ length: 6 }, (_, i) => ({ x: 2 + i * 0.5, y: 2 }))),
      first = tent(town, point(seat.center.x - 6, seat.center.y + 3));
    expect(units.map((p) => ownHome(town, p))).toEqual([first, first, first, first, first, null]);
    const second = tent(town, point(seat.center.x - 6, seat.center.y + 6));
    town.advance(0.1);
    expect(units.map((p) => ownHome(town, p))).toEqual([first, first, first, first, first, second]);
  });

  it('leaves no base tree child idle a few seconds after the last raider falls', () => {
    const spots = Array.from({ length: 10 }, (_, i) => ({ x: 2 + (i % 3) * 0.5, y: 2 + Math.floor(i / 3) * 0.5 })),
      { town, seat, units } = base(spots);
    for (const p of units.slice(0, 3)) {
      p.calling = Calling.Warrior;
      giveBirthGear(town, p);
    }
    tick(town, 20);
    const foes = [0, 1, 2].map((i) => raider(town, point(seat.center.x - 6 + i * 0.4, seat.center.y + 4), seat, 1.5));
    expect(until(town, () => foes.every((m) => m.health <= 0), 60)).toBe(true);
    const idleFor = new Map<number, number>();
    let longest = 0;
    for (let s = 0; s < 30; ++s) {
      tick(town, 1);
      for (const p of units) {
        if (p.health <= 0) continue;
        const idle = (p.activity === Activity.Idle || p.activity === Activity.Holding) && !p.moving();
        const n = idle ? (idleFor.get(p.id) ?? 0) + 1 : 0;
        idleFor.set(p.id, n);
        longest = Math.max(longest, n);
      }
    }
    expect(units.filter((p) => p.health > 0).length).toBeGreaterThan(3);
    expect(longest).toBeLessThan(6);
  });
});
