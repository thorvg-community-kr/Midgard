// The arena experiment's maps (`ARENA=1`), else the present shore. Dumps each world's terrain, trees, rock, living shore and walk grid as JSON for draw-maps.py: a new game's world, so
// the field toward the one way in stands cleared (`clearField`), with the walk from the way's mouth to its gate, and
// what shaping the shore changed (`shore-shaping.ts`): the strand, the crags and rocks of the ways it closed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { shoreLife } from '../../packages/engine/src/shore-life';
import { deposit } from '../../packages/engine/src/mining';
import { worldTreeFoot } from '../../packages/engine/src/world-tree-bough';
import { playArea } from '../../packages/engine/src/play-area';
import { shapingOf } from '../../packages/engine/src/shore-shaping';
import { setExperiments } from '../../packages/engine/src/experiments';
import { shoreDesign } from '../../packages/engine/src/brow-shape';

// ARENA=brow (Ymir's brow) | bottom (the way below); else the present shore.
const design = process.env.ARENA ?? '';
setExperiments({ arena: design.startsWith('brow') || design === 'bottom' });
shoreDesign.mode = design === 'bottom' ? 'bottom' : 'brow';

const out = process.env.DEFENCE_DUMP ?? 'artifacts/refactor/exp-arena/arena/dump';
mkdirSync(out, { recursive: true });
it('dumps the worlds', () => {
  for (const seed of [5, 11, 42]) {
    const town = newOdinTown(seed),
      map = town.world,
      camp = map.camp(),
      W = map.width(),
      H = map.height(),
      area = playArea(town.world),
      one = area.entries[area.way];
    town.afield = true;
    const walkIn = one ? town.grid.path(one.mouth, one.gate, true) : [];
    town.afield = false;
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
        shaping: shapingOf(map), inside: [...area.inside], field: [...area.field], way: area.way, walkIn, kinds: area.lairs.map((l) => map.dungeons()[l].kind), entries: area.entries, shore: area.shore, land: area.land, box: area.box,
        sites: map.sites.map((s) => ({ name: s.name, kind: s.kind, origin: s.origin, retired: !!s.retired })),
      }),
    );
  }
});
