// Reads the user's autosave and tells where its things stand, for deciding what an old save keeps.
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { decodeTown } from '../../packages/engine/src/save-game';
import { ensureOdin } from '../../packages/engine/src/odin-player';
import { structureSpec } from '../../packages/engine/src/building-catalog';
import { shoreLife } from '../../packages/engine/src/shore-life';

const file = process.env.OLD_SAVE ?? '/home/soon/.cache/midgard-refactor/saves/ff-auto-0606.goldfantasy';
it('tells where an old save stands', () => {
  const town = decodeTown(readFileSync(file, 'utf8'), (map) => new Town(map, map.width()));
  ensureOdin(town);
  const camp = town.world.camp(), rel = (p: { x: number; y: number }) => `(${(p.x - camp.x).toFixed(0)},${(p.y - camp.y).toFixed(0)}) life ${shoreLife(camp, p.x, p.y).toFixed(2)}`;
  console.log('seed', town.world.seed(), 'size', town.world.width(), 'time', town.time.toFixed(0), 'days', town.days, 'told', town.told.join(' '));
  console.log('sites', town.world.sites.map((s, i) => `${i}:${s.name}:${s.kind}${s.retired ? ':retired' : ''} open ${town.open[i]} depth ${town.depth[i] ?? 0}`).join(' | '));
  for (const b of town.placed) console.log('building', structureSpec(b.kind).name, rel(b.center), 'built', b.built(), 'health', b.health.toFixed(2));
  console.log('roads', town.network.list.length, town.network.list.map((r) => rel(r.line[0]) + '->' + rel(r.line.at(-1)!)).join(' '));
  console.log('people', town.folk.length, town.folk.slice(0, 12).map((p) => `${p.name}${rel(p.position)}`).join(' '));
  console.log('beasts', town.beasts.length, town.beasts.slice(0, 12).map((m) => `lair${m.lair}${m.raider ? 'R' : ''}${rel(m.position)}`).join(' '));
  console.log('chronicle', JSON.stringify(town.chronicle), 'stock', JSON.stringify(town.stock()));
});
