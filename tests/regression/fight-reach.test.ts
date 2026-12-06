import { describe, expect, it } from 'vitest';
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { distance, point } from '../../packages/engine/src/geometry';
import { Activity, Calling, type Person } from '../../packages/engine/src/person';
import { isSprout } from '../../packages/engine/src/sprouts';
import { setShare } from '../../packages/engine/src/odin-band';
import { odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import type { Town } from '../../packages/engine/src/town';

/** Eight warriors with flint swords at the base, Odin far off, and one raider that neither dies nor bites. */
function field(): { town: Town; children: Person[]; raider: ReturnType<Town['monsters']>[number] } {
  const town = createCombatTown({ ...presetSetup('first-one'), children: 8, gear: { 'flint-sword': 8 }, odin: false }),
    children = town.folk.filter(isSprout),
    raider = town.monsters()[0];
  for (const p of children) p.calling = Calling.Warrior;
  raider.health = raider.vigor = 1e6;
  raider.ready = town.time + 1e6;
  setShare(town, 0);
  return { town, children, raider };
}
const run = (town: Town, seconds: number, each?: () => void) => {
  for (let tick = 0; tick < seconds * 60; ++tick) {
    town.advance(1 / 60, 1 / 60);
    each?.();
  }
};

describe('a tree child recognises a foe within the common range', () => {
  it('keeps to what it does while a raider stands beyond it, and fights one within it', () => {
    const { town, children, raider } = field();
    const unit = children[0];
    // The common range is 1.25 times the longest bow's reach and a plain foe's body: under five tiles. The raider
    // stands six and a half tiles beyond the nearest of them.
    const east = Math.max(...children.map((p) => p.position.x));
    raider.position = town.grid.nearestWalkable(point(east + 6.5, unit.position.y));
    raider.path = [];
    run(town, 0.2);
    expect(unit.activity).not.toBe(Activity.Fighting);
    raider.position = town.grid.nearestWalkable(point(unit.position.x + 3, unit.position.y));
    raider.path = [];
    run(town, 0.2);
    expect(unit.activity).toBe(Activity.Fighting);
    expect(unit.foe).toBe(raider.id);
  });
});

describe('a raider of the stream', () => {
  it('takes up a tree child within the common range', () => {
    // The user: "The problem is that the enemies try to attack only the seat, too much."
    const { town, children, raider } = field();
    const unit = children[0];
    unit.position = town.grid.nearestWalkable(point(raider.position.x, raider.position.y + 2.5));
    unit.path = [];
    // Held where it stands, the unit goes for nothing; only the raider's own notice is watched.
    unit.holding = true;
    run(town, 2);
    expect(distance(raider.position, unit.position)).toBeLessThan(1);
  });
});

describe('blades round one foe', () => {
  it('each take an own place round it within reach, never on one spot', () => {
    const { town, children, raider } = field();
    const at = point(raider.position.x - 0.5, raider.position.y);
    for (const p of children) {
      p.position = town.grid.nearestWalkable(at);
      p.path = [];
    }
    run(town, 3);
    const fighters = children.filter((p) => p.activity === Activity.Fighting && p.foe === raider.id);
    // Each keeps its flint sword (reach 0.62): the first ring round the foe's body strikes, and whoever finds no
    // place there waits in the next ring, a step farther out.
    const gaps = fighters.map((p) => distance(p.position, raider.position));
    expect(fighters).toHaveLength(8);
    expect(gaps.filter((gap) => gap <= 0.62).length).toBeGreaterThanOrEqual(5);
    for (const gap of gaps) expect(gap).toBeLessThanOrEqual(0.62 + 0.1);
    for (const p of fighters) for (const q of fighters) if (q !== p) expect(distance(p.position, q.position)).toBeGreaterThan(0.3);
  });
});

describe('a band in a fight', () => {
  it('breaks off and comes with Odin at once when the player walks him away, and not for a step', () => {
    const town = createCombatTown({ ...presetSetup('first-one'), children: 6, gear: { 'flint-sword': 6 } }),
      odin = odinOf(town)!,
      band = town.folk.filter(isSprout),
      raider = town.monsters()[0];
    raider.health = raider.vigor = 1e6;
    raider.ready = town.time + 1e6;
    raider.position = town.grid.nearestWalkable(point(odin.position.x + 1.5, odin.position.y));
    raider.path = [];
    const played = (seconds: number) => {
      for (let tick = 0; tick < seconds * 60; ++tick) {
        noteOdinInput(town);
        town.advance(1 / 60, 1 / 60);
      }
    };
    run(town, 3);
    expect(band.filter((p) => p.activity === Activity.Fighting).length).toBeGreaterThanOrEqual(4);
    // A step of half a tile: they fight on.
    walkOdin(town, town.grid.nearestWalkable(point(odin.position.x - 0.5, odin.position.y)));
    played(0.5);
    expect(band.filter((p) => p.activity === Activity.Fighting).length).toBeGreaterThanOrEqual(4);
    // A walk away: within a second of his passing the first tile nobody fights and all come.
    const to = town.grid.nearestWalkable(point(odin.position.x - 8, odin.position.y));
    walkOdin(town, to);
    played(1.5);
    for (const p of band) expect(p.activity).not.toBe(Activity.Fighting);
    played(5);
    // Eight tiles from the fight they left, they stand round him; the raider that follows him is fought there.
    for (const p of band) expect(distance(p.position, odin.position)).toBeLessThan(4.5);
  });
});

describe('a tree child at work', () => {
  it('fights a lone raider that comes within the common range with the tool it holds, beside the others', () => {
    // The user: "Workers: don't just step aside; make them fight, by the same rule."
    const town = createCombatTown({ ...presetSetup('first-one'), children: 4, gear: {}, odin: false }),
      raider = town.monsters()[0],
      workers = town.folk.filter(isSprout);
    setShare(town, 0);
    const at = workers[0].position;
    raider.position = town.grid.nearestWalkable(point(at.x + 3, at.y));
    raider.path = [];
    let fought = false;
    run(town, 40, () => {
      fought ||= workers.some((p) => p.activity === Activity.Fighting);
    });
    expect(fought).toBe(true);
    // A raider is worth about one warrior (2026-12-06): four workers with their tools hurt it before it fells them.
    expect(raider.health).toBeLessThan(raider.vigor * 0.8);
  });
});
