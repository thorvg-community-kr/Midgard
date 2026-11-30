// What the play area holds on a seed: its size, its ground, its trees and rocks (on the field and on the tree side, and
// the trees by species), and its ways in, the one the horde comes by marked.
import { deposit } from '../../packages/engine/src/mining';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { DungeonKind, isWater, Terrain } from '../../packages/engine/src/world-types';
import { distance } from '../../packages/engine/src/geometry';
import { TreeSpecies, treeSpecies } from '../../packages/engine/src/sprouts';

for (const seed of process.argv.slice(2).map(Number)) {
  const town = newOdinTown(seed), map = town.world, area = playArea(map), camp = map.camp();
  let tiles = 0, land = 0, trees = 0, rocks = 0, fieldTrees = 0, fieldRocks = 0;
  const species = new Map<string, number>();
  for (let y = area.box.top; y < area.box.bottom; ++y)
    for (let x = area.box.left; x < area.box.right; ++x) {
      if (!area.inside[y * area.width + x]) continue;
      ++tiles;
      const tile = map.at(x, y);
      if (!isWater(tile.terrain)) ++land;
      trees += tile.trees;
      const field = !!area.field[y * area.width + x];
      if (field) fieldTrees += tile.trees;
      else for (let i = 0; i < tile.trees; ++i) { const name = TreeSpecies[treeSpecies(map, x, y, i)]; species.set(name, (species.get(name) ?? 0) + 1); }
      if (tile.terrain === Terrain.Rock && deposit(map, x, y)) { ++rocks; if (field) ++fieldRocks; }
    }
  console.log(`seed ${seed}: box ${area.box.right - area.box.left}x${area.box.bottom - area.box.top}, ${tiles} tiles, ${land} of land, ${area.land} walkable, ${trees} trees, ${rocks} rocks; World Tree's shore ${distance(area.shore, camp).toFixed(1)} tiles from the start`);
  console.log(`   field (way in's half): ${fieldTrees} trees, ${fieldRocks} rocks; tree side: ${trees - fieldTrees} trees (${[...species].map(([k, n]) => `${k} ${n}`).join(', ')}), ${rocks - fieldRocks} rocks; kinds in turn: ${area.lairs.map((l) => DungeonKind[map.dungeons()[l].kind]).join(', ')}`);
  area.entries.forEach((e, i) =>
    console.log(`   way in ${i}${i === area.way ? ' (the one)' : ''}: gate (${(e.gate.x - camp.x).toFixed(0)},${(e.gate.y - camp.y).toFixed(0)}) from the start, width ${e.width}, mouth ${distance(e.gate, e.mouth).toFixed(1)} tiles out, kind ${e.lair < 0 ? '-' : DungeonKind[map.dungeons()[e.lair].kind]}`));
}
