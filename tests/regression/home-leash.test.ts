import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { setShare } from '../../packages/engine/src/odin-band';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { isSprout, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { Activity, Calling, Monster } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';
import { Building } from '../../packages/engine/src/town-models';
import { greenAt } from '../../packages/engine/src/home-leash';
import { shapingOf } from '../../packages/engine/src/shore-shaping';
import { playArea } from '../../packages/engine/src/play-area';
import type { Town } from '../../packages/engine/src/town';

// The user, 2026-11-30: "Those who do not follow Odin: when they get far from their own home, make them come back
// (exactly when they leave the part that is the green area now). Right now they go in far too deep."
const run = (town: Town, seconds: number, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds * 10); ++i) {
    town.advance(0.1);
    each?.();
  }
};
/** The founding shore with `count` tree children at the base and, when `housed`, a cottage they live in. */
function shore(count: number, housed = true) {
  const town = newOdinTown(5),
    centre = town.grid.nearestWalkable(town.world.camp());
  let home: Building | null = null;
  if (housed) {
    home = new Building(town.nextId++, Structure.Cottage, town.grid.nearestWalkable(point(centre.x - 4, centre.y + 3)), 0, 0);
    home.village = 0;
    home.progress = 1;
    town.placed.push(home);
  }
  const units = Array.from({ length: count }, (_, i) =>
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(centre.x + 2 + (i % 4) * 0.5, centre.y + 2))),
  );
  setShare(town, 0);
  noteOdinInput(town);
  return { town, centre, home, units };
}
/**
 * Going out by the south pass from the middle of the green: the first ground wholly out of the green, in the land
 * beyond the play area, and the last green before it.
 */
function edgeInland(town: Town, from: Point): { out: Point; last: Point } {
  const gate = shapingOf(town.world)!.closed[1].gate,
    open = town.home.open ?? town.grid;
  let last = from;
  for (let step = 1; step < 90; ++step) {
    const t = (step / 60) * 1.2,
      at = point(from.x + (gate.x - from.x) * t, from.y + (gate.y - from.y) * t);
    if (!open.walkable(at)) continue;
    if (greenAt(town, at) <= 0 && distance(at, from) > 6) return { out: at, last };
    if (greenAt(town, at) >= 0.32) last = at;
  }
  throw new Error('no wild ground beyond the pass');
}
function raider(town: Town, at: Point, prey: Building | null, health: number): Monster {
  // A raider stands on the open land, beyond the play area too.
  const m = new Monster(town.nextMonster++, 0, (town.home.open ?? town.grid).nearestWalkable(at));
  m.raider = true;
  m.prey = prey?.id ?? -1;
  m.health = m.vigor = health;
  town.beasts.push(m);
  return m;
}

describe('a tree child at the base keeps to the green round its home', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);

  it('does not chase a raider out into the wild', () => {
    const { town, centre, home, units } = shore(1),
      [p] = units,
      { out, last } = edgeInland(town, centre);
    p.calling = Calling.Warrior;
    giveBirthGear(town, p);
    // It stands at the green's edge; the raider stands just out in the wild, well within sight of it.
    expect(distance(last, out)).toBeLessThan(4);
    town.reveal(out.x, out.y, 8);
    p.position = { ...last };
    p.path = [];
    const foe = raider(town, out, home, 50);
    foe.angry = true;
    let deepest = 1;
    run(town, 20, () => {
      foe.position = { ...out };
      deepest = Math.min(deepest, greenAt(town, p.position));
    });
    // It never went out to it: the raider is untouched and the unit kept to the green.
    expect(foe.health).toBe(50);
    expect(deepest).toBeGreaterThanOrEqual(0.07);
  });

  it('breaks off a fight out in the wild and comes back into the green, with no home yet too', () => {
    const { town, centre, units } = shore(1, false),
      [p] = units,
      { out } = edgeInland(town, centre);
    p.calling = Calling.Warrior;
    giveBirthGear(town, p);
    p.position = { ...out };
    p.path = [];
    const foe = raider(town, point(out.x + 0.6, out.y), null, 50);
    foe.angry = true;
    town.orderAttack([p.id], foe.id);
    run(town, 25);
    expect(greenAt(town, p.position)).toBeGreaterThanOrEqual(0.32);
    expect(p.activity).not.toBe(Activity.Fighting);
  });

  it('through a raid, nobody at the base goes out of the green', () => {
    resetInvasionDials();
    const { town, units } = shore(12);
    for (const p of units.slice(0, 4)) {
      p.calling = Calling.Warrior;
      giveBirthGear(town, p);
    }
    let out = 0;
    run(town, 180, () => {
      for (const p of town.folk) if (isSprout(p) && p.health > 0 && greenAt(town, p.position) <= 0) ++out;
    });
    setInvasionDials({ stream: false });
    expect(out).toBe(0);
  });
});
