// The user, 2026-12-01: "Make it so Odin can build buildings again." With the rounds on, Odin builds a site when the
// player sends him, by Act or by presses; left be he never touches it ("The only thing done automatically is attacking").
import { afterEach, expect, it } from 'vitest';
import { Structure } from '../../packages/engine/src/building-catalog';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { point } from '../../packages/engine/src/geometry';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import type { Town } from '../../packages/engine/src/town';

afterEach(() => resetInvasionDials());
function tentBy(town: Town) {
  const odin = odinOf(town)!;
  for (let r = 2; r < 8; ++r)
    for (let a = 0; a < 12; ++a) {
      const { spot, check } = town.buildingSite(Structure.Tent, point(odin.position.x + Math.cos(a) * r, odin.position.y + Math.sin(a) * r), 0);
      if (check.ok && town.place(Structure.Tent, spot.center, spot.angle)) return town.placed.at(-1)!;
    }
  throw new Error('no ground for a tent');
}
for (const mashing of [false, true])
  it(`builds a site the player sends him to with the rounds on (mashing ${mashing ? 'on' : 'off'}), and never by himself`, () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true, mashing });
    setInvasionDials({ stream: false });
    const town = newOdinTown(5);
    town.stock().wood = 40;
    const site = tentBy(town);
    noteOdinInput(town);
    for (let i = 0; i < 50; ++i) town.advance(0.1);
    expect(site.progress).toBe(0);
    const act = actOn(town, 'building', site.id)!;
    expect(act?.kind).toBe('build');
    for (let i = 0; i < 300 && !site.built(); ++i) {
      if (mashing ? i % 3 === 0 : i === 0) performAct(town, actOn(town, 'building', site.id) ?? act);
      town.advance(0.1);
    }
    expect(site.progress).toBeGreaterThan(0);
  });
