import { foeSkillSwitch } from '../../packages/engine/src/foe-skills';
// The user, 2026-12-01: "And right now the workers aren't working...." In the day's battle raiders hunt workers, and a
// worker ran from every raider within reach, so it never worked. It works on until it is struck.
import { afterEach, expect, it } from 'vitest';
import { Structure } from '../../packages/engine/src/building-catalog';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Activity, Monster } from '../../packages/engine/src/person';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { callRound, stepRounds } from '../../packages/engine/src/raid-rounds';
import { beyond } from '../../packages/engine/src/gate-progression';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';

afterEach(() => resetInvasionDials());
it('in the battle a worker with a raider at its side keeps building until it is struck', () => {
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true });
  const town = newOdinTown(5), odin = odinOf(town)!;
  const worker = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y + 1)), 'worker');
  // A second child stands with Odin, so that the battle never finds him alone.
  makeSprout(town, TreeSpecies.GreenFir, odin.position, 'warrior');
  town.stock().wood = 40;
  const camp = town.world.camp();
  let placed = false;
  for (let r = 2; r < 12 && !placed; ++r)
    for (let a = 0; a < 12 && !placed; ++a) {
      const { spot, check } = town.buildingSite(Structure.Tent, point(camp.x + Math.cos(a) * r, camp.y + Math.sin(a) * r), 0);
      if (check.ok) placed = town.place(Structure.Tent, spot.center, spot.angle);
    }
  expect(placed).toBe(true);
  // This raider only shadows: it uses no trait either (`foe-skills.ts`).
  foeSkillSwitch.on = false;
  setInvasionDials({ size: 0.0001 });
  stepRounds(town, beyond);
  callRound(town);
  // A raider that never bites shadows the worker.
  const raider = new Monster(town.nextMonster++, 0, worker.position);
  raider.raider = true;
  raider.health = raider.vigor = 400;
  town.beasts.push(raider);
  const site = town.placed.find((b) => b.kind === Structure.Tent)!;
  let built = 0;
  for (let i = 0; i < 600 && !site.built(); ++i) {
    raider.position = town.grid.nearestWalkable(point(worker.position.x + 1, worker.position.y));
    raider.path = [];
    raider.ready = town.clock() + 1000;
    town.advance(0.1);
    if (worker.task === Activity.Building) ++built;
  }
  expect(built).toBeGreaterThan(100);
  // Half of a tent's work done in that minute (a tent asks more since 2026-12-03; clearing its trees is slower since 12-05).
  expect(site.progress).toBeGreaterThan(0.5);
  foeSkillSwitch.on = true;
});
