// Dumps each world's terrain, its places, the volcano and the reachable cold as JSON for draw-maps.py.
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { WorldMap } from '../../packages/engine/src/world-map';
import { reachableLand } from '../../packages/engine/src/dungeon-sites';
import { Layer } from '../../packages/engine/src/world-types';
import { point } from '../../packages/engine/src/geometry';
import { placeOrder } from '../../packages/engine/src/place-order';

const out = process.env.DUNGEON_DUMP ?? 'studies/dungeons/out';
mkdirSync(out, { recursive: true });
it('dumps the worlds', () => {
  for (const seed of [5, 11, 42]) {
    const map = WorldMap.generate(seed, 176, 176, true), reach = reachableLand(map, map.start());
    writeFileSync(`${out}/world-${seed}.json`, JSON.stringify({
      seed, width: map.width(), height: map.height(), camp: map.camp(),
      volcano: map.volcano()?.center() ?? null, giant: map.giant()?.center() ?? null,
      terrain: map.tiles.map((t) => t.terrain),
      cold: map.tiles.map((_, i) => +(map.value(Layer.Heat, point((i % 176) + 0.5, Math.floor(i / 176) + 0.5)) < 0.25 && reach[i] === 1)),
      sites: map.sites.map((s) => ({ name: s.name, kind: s.kind, origin: s.origin })),
      places: placeOrder(map),
    }));
  }
});
