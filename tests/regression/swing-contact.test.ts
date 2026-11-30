import { describe, expect, it } from 'vitest';
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { distance, point } from '../../packages/engine/src/geometry';
import { Calling, type Monster, type Person } from '../../packages/engine/src/person';
import { isSprout } from '../../packages/engine/src/sprouts';
import { rallyBand, setShare } from '../../packages/engine/src/odin-band';
import { odinOf, steerOdin, walkOdin } from '../../packages/engine/src/odin-player';
import type { Town } from '../../packages/engine/src/town';

// The user, 2026-11-29: "make the damage come when a certain point of the actual attack animation comes (and only
// if the enemy is within striking range at that moment). And make every attack animation play to the end."
const step = (town: Town) => town.advance(1 / 60, 1 / 60);
/** One raider that neither dies nor bites, beside `who`. */
function beside(town: Town, who: Person, gap = 0.3): Monster {
  const raider = town.monsters()[0];
  raider.health = raider.vigor = 1e6;
  raider.ready = town.time + 1e6;
  raider.position = point(who.position.x + gap, who.position.y);
  raider.path = [];
  return raider;
}
/** Odin alone with the raider; nobody else fights. */
function odinField(): { town: Town; odin: Person; raider: Monster } {
  const town = createCombatTown({ ...presetSetup('first-one'), children: 1, gear: {} }),
    odin = odinOf(town)!;
  for (const p of town.folk.filter(isSprout)) p.position = town.grid.nearestWalkable(point(odin.position.x - 12, odin.position.y));
  setShare(town, 0);
  return { town, odin, raider: beside(town, odin) };
}
function untilSwing(town: Town, p: Person): void {
  for (let i = 0; i < 600 && !p.swing; ++i) step(town);
  expect(p.swing).not.toBeNull();
}

describe("Odin's blow", () => {
  it('lands on its contact, a quarter second into the swing, and not before', () => {
    const { town, odin, raider } = odinField();
    untilSwing(town, odin);
    const swing = odin.swing!,
      full = raider.health;
    expect(swing.contact - swing.start).toBeCloseTo(0.25, 6);
    while (town.time < swing.contact - 1e-6) {
      expect(raider.health).toBe(full);
      step(town);
    }
    expect(raider.health).toBeLessThan(full);
    expect(town.hits().at(-1)!.at).toBeCloseTo(swing.contact, 6);
  });

  it('misses when its target has left his reach by the contact', () => {
    const { town, odin, raider } = odinField();
    untilSwing(town, odin);
    const full = raider.health,
      swing = odin.swing!;
    raider.position = town.grid.nearestWalkable(point(odin.position.x + 3, odin.position.y));
    while (town.time < swing.end) step(town);
    expect(raider.health).toBe(full);
    expect(swing.landed).toBe(false);
  });

  // The user, 2026-11-30: "an animation plays to its end before moving, but the player's input is an exception (for Odin only)."
  it.each(['click', 'key'] as const)('is cut by a %s walk of the player: he steps on the next tick and the blow does not land', (by) => {
    const { town, odin, raider } = odinField();
    untilSwing(town, odin);
    const swing = odin.swing!,
      full = raider.health,
      at = { ...odin.position };
    step(town);
    if (by === 'click') walkOdin(town, town.grid.nearestWalkable(point(at.x - 4, at.y)));
    else steerOdin(town, point(-1, 0));
    step(town);
    expect(distance(odin.position, at)).toBeGreaterThan(0.01);
    expect(swing.landed).toBe(false);
    for (let i = 0; i < 30; ++i) step(town);
    expect(raider.health).toBe(full);
  });
});

describe("a tree child's blow", () => {
  it('holds it where it stands from the swing to its end, though the band is called away', () => {
    const town = createCombatTown({ ...presetSetup('first-one'), children: 1, gear: { 'flint-sword': 1 }, odin: true }),
      unit = town.folk.find(isSprout)!,
      odin = odinOf(town)!;
    unit.calling = Calling.Warrior;
    setShare(town, 1);
    beside(town, unit);
    untilSwing(town, unit);
    const swing = unit.swing!,
      at = { ...unit.position };
    odin.position = town.grid.nearestWalkable(point(at.x - 6, at.y));
    rallyBand(town);
    while (town.time < swing.end - 1e-6) {
      expect(unit.position).toEqual(at);
      step(town);
    }
  });
});
