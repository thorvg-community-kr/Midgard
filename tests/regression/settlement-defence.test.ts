import { describe, expect, it } from 'vitest';
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { point } from '../../packages/engine/src/geometry';
import { Activity, Calling, Monster, type Person } from '../../packages/engine/src/person';
import { isSprout } from '../../packages/engine/src/sprouts';
import { setShare } from '../../packages/engine/src/odin-band';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';
import { decisionOf } from '../../packages/engine/src/settlement-defence';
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
  it('is defended by the fighting kinds there, who stay until it is over, while workers work on', () => {
    // The user, 2026-11-30: "Let the workers just work until they themselves take damage."
    const { town, warriors, workers } = base();
    const seat = town.placed[0];
    // The raid on its way is taken away; one raider is set at the seat's wall, striking it.
    for (const m of town.monsters()) m.health = 0;
    const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(seat.center.x, seat.center.y - seat.footprint().half - 0.3)));
    m.raider = true;
    m.prey = seat.id;
    m.health = m.vigor = 6;
    town.beasts.push(m);
    // Everyone stands eight tiles off: beyond the common range, within the base.
    [...warriors, ...workers].forEach((p, i) => {
      p.position = town.grid.nearestWalkable(point(seat.center.x + 8, seat.center.y + i * 0.6));
      p.path = [];
    });
    const during: string[] = [];
    let workersFought = false;
    run(town, 40, () => {
      if (m.health > 0) for (const p of warriors) if (p.health > 0) during.push(decisionOf(town, p));
      workersFought ||= workers.some((p) => p.activity === Activity.Fighting);
    });
    expect(m.health).toBeLessThanOrEqual(0);
    expect(workersFought).toBe(false);
    // From the first look until the raider fell, nobody went back to work but a few samples at the start.
    expect(during.length).toBeGreaterThan(0);
    expect(during.filter((d) => d === 'work').length).toBeLessThanOrEqual(warriors.length);
  });
  // Five: with nobody following Odin from the first frame (the band is gone) every worker stands at the base, and one
  // is struck in turn by two raiders, going back to work for a moment between them.
  it('steadies every unit: no unit changes its mind more than five times in the minute of a raid', () => {
    const { town } = base(12, { plain: 2, swarm: 3, brute: 1, spitter: 1 });
    const last = new Map<number, string>(),
      flips = new Map<number, number>(),
      struck = new Map<number, number>();
    run(town, 60, () => {
      for (const h of town.hits()) if (h.onPerson && h.person >= 0) struck.set(h.person, Math.max(struck.get(h.person) ?? -1, h.at));
      for (const p of town.folk.filter(isSprout)) {
        const d = decisionOf(town, p);
        // A worker fights back only when struck (`worker-strikes.ts`): that turn is the blow's, not a change of mind.
        const answered = p.calling === Calling.Settler && (d === 'fight' || last.get(p.id) === 'fight') && town.time - (struck.get(p.id) ?? -Infinity) < 5;
        if (last.has(p.id) && last.get(p.id) !== d && !answered) flips.set(p.id, (flips.get(p.id) ?? 0) + 1);
        last.set(p.id, d);
      }
    });
    expect(Math.max(0, ...flips.values())).toBeLessThanOrEqual(5);
  });
});
