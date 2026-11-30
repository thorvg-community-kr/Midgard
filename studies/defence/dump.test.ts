// Dumps each world's terrain, trees, rock, living shore and walk grid as JSON for draw-maps.py.
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { shoreLife } from '../../packages/engine/src/shore-life';
import { deposit } from '../../packages/engine/src/mining';
import { worldTreeFoot } from '../../packages/engine/src/world-tree-bough';
import { playArea } from '../../packages/engine/src/play-area';

const out = process.env.DEFENCE_DUMP ?? 'artifacts/refactor/codex-incremental/defence/maps/dump';
mkdirSync(out, { recursive: true });
it('dumps the worlds', () => {
  for (const seed of [5, 11, 42]) {
    const map = WorldMap.generate(seed, 176, 176, true),
      town = new Town(map, 176),
      camp = map.camp(),
      W = map.width(),
      H = map.height(),
      area = playArea(town.world);
    writeFileSync(
      `${out}/world-${seed}.json`,
      JSON.stringify({
        seed, width: W, height: H, camp,
        giant: map.giant()?.center() ?? null,
        mere: map.mere(),
        foot: worldTreeFoot(map),
        volcano: map.volcano()?.center() ?? null,
        terrain: map.tiles.map((t) => t.terrain),
        trees: map.tiles.map((t) => t.trees),
        rock: map.tiles.map((_, i) => +deposit(map, i % W, Math.floor(i / W))),
        life: map.tiles.map((_, i) => Math.round(shoreLife(camp, (i % W) + 0.5, Math.floor(i / W) + 0.5) * 100)),
        walk: map.tiles.map((_, i) => +(town.grid.cost(i % W, Math.floor(i / W)) > 0)),
        inside: [...area.inside], entries: area.entries, shore: area.shore, land: area.land, box: area.box,
        sites: map.sites.map((s) => ({ name: s.name, kind: s.kind, origin: s.origin, retired: !!s.retired })),
      }),
    );
  }
});
