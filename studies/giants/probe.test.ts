// Where the giants' halls of a new game stand, whether they are retired, and the giants that walk there.
import { it } from 'vitest';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea, inPlay } from '../../packages/engine/src/play-area';
import { setExperiments } from '../../packages/engine/src/experiments';
import { writeFileSync, mkdirSync } from 'node:fs';
import { isWater } from '../../packages/engine/src/world-types';
import { Race } from "../../packages/engine/src/person";
import { DungeonKind } from '../../packages/engine/src/world-types';

const out = process.env.GIANTS_OUT ?? 'artifacts/refactor/opus-giants/probe';
it('probes the giants', () => {
  for (const arena of [true, false])
    for (const seed of [5, 11, 42]) {
      setExperiments({ arena });
      const town = newOdinTown(seed), map = town.world, area = playArea(map), camp = map.camp();
      const halls = map.dungeons().flatMap((s, i) => s.kind === DungeonKind.GiantHall ? [{ i, origin: s.origin, retired: !!s.retired, gap: Math.round(Math.hypot(s.origin.x + 1 - camp.x, s.origin.y + 1 - camp.y)), box: area.box }] : []);
      town.editHour(10);
      for (let t = 0; t < 60 * 60; ++t) town.advance(1 / 60);
      const giants = town.beasts.filter((m) => m.race === Race.Giant).map((m) => ({ id: m.id, lair: m.lair, at: [Math.round(m.position.x), Math.round(m.position.y)], inside: m.insideLair, inPlay: inPlay(map, m.position), health: m.health, gap: Math.round(Math.hypot(m.position.x - camp.x, m.position.y - camp.y)) }));
      process.stderr.write("PROBE " + JSON.stringify({ arena, seed, camp, box: area.box, halls, giants }) + "\n");
      mkdirSync(out, { recursive: true });
      writeFileSync(`${out}/${arena ? "brow" : "strand"}-${seed}.json`, JSON.stringify({ arena, seed, w: map.width(), h: map.height(), water: map.tiles.map((t) => +isWater(t.terrain)), inside: [...area.inside], halls, giants }));
    }
});
