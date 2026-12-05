// Maps 1, 2 and 3 (`sideMap`, `longMap`): what the play area holds, where its way and mouth lie against the widest views,
// and how long a raider takes from setting out to the rim. Writes a grid of each map for `draw.py`.
// node studies/side-map/run.mjs map <1|2|3|4> <seeds...> [--out=DIR]
import { writeFileSync } from 'node:fs';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay, playArea, type PlayArea } from '../../packages/engine/src/play-area';
import { deposit } from '../../packages/engine/src/mining';
import { isWater, Terrain } from '../../packages/engine/src/world-types';
import { distance, point, project, type Point } from '../../packages/engine/src/geometry';
import { startAtDay } from '../../packages/engine/src/day-start';
import { viewLean } from '../../apps/web/src/native/view-lean';
import type { Monster } from '../../packages/engine/src/person';

const args = process.argv.slice(2), which = args[0], seeds = args.slice(1).filter((a) => !a.startsWith('--')).map(Number),
  out = args.find((a) => a.startsWith('--out='))?.slice(6);
setExperiments({ ...experimentDefaults(), sideMap: which === '2', longMap: which === '3', stageMap: which === '4' });
const minZoom = Math.fround(12 / Math.pow(1.12, 14));
const views = [{ name: 'desktop', w: 1440, h: 900, zoom: minZoom }, { name: 'phone', w: 390, h: 844, zoom: Math.fround(minZoom * (390 / 900)) }];
function shown(area: PlayArea, at: Point): string[] {
  const p = project(at.x, at.y);
  return views.filter((view) => {
    const half = { w: view.w / 2 / view.zoom, h: view.h / 2 / view.zoom };
    for (let y = area.box.top; y < area.box.bottom; ++y)
      for (let x = area.box.left; x < area.box.right; ++x) {
        if (!area.inside[y * area.width + x]) continue;
        const o = point(x + 0.5, y + 0.5), c = project(o.x, o.y), lean = viewLean(area, o, half), cx = c.x + lean.x, cy = c.y - 32 + lean.y;
        if (p.x + 12 > cx - half.w && p.x - 12 < cx + half.w && p.y + 4 > cy - half.h && p.y - 32 < cy + half.h) return true;
      }
    return false;
  }).map((v) => v.name);
}
for (const seed of seeds) {
  const town = newOdinTown(seed), map = town.world, area = playArea(map), camp = map.camp();
  let trees = 0, rocks = 0;
  for (let y = area.box.top; y < area.box.bottom; ++y)
    for (let x = area.box.left; x < area.box.right; ++x) {
      if (!area.inside[y * area.width + x]) continue;
      trees += map.at(x, y).trees;
      if (map.at(x, y).terrain === Terrain.Rock && deposit(map, x, y)) ++rocks;
    }
  const way = area.entries[area.way], g = project(way.gate.x, way.gate.y), c = project(camp.x, camp.y);
  console.log(`map ${which} seed ${seed}: ${area.land} walkable, ${trees} trees, ${rocks} rocks; ways ${area.entries.length}; gate screen (${(g.x - c.x).toFixed(0)}, ${(g.y - c.y).toFixed(0)}) px from the start, width ${way.width}; mouth ${distance(way.gate, way.mouth).toFixed(1)} tiles past the gate, seen by: ${shown(area, way.mouth).join(',') || 'none'}; field ${area.field.reduce((a, b) => a + b, 0)}`);
  if (out) {
    const pad = 40, l = Math.max(0, area.box.left - pad), t = Math.max(0, area.box.top - pad),
      r = Math.min(map.width(), area.box.right + pad), b = Math.min(map.height(), area.box.bottom + pad), rows: string[] = [];
    for (let y = t; y < b; ++y) {
      let row = '';
      for (let x = l; x < r; ++x) {
        const tile = map.at(x, y), inn = x >= area.box.left && x < area.box.right && y >= area.box.top && y < area.box.bottom && area.inside[y * area.width + x];
        const k = isWater(tile.terrain) ? 'w' : tile.terrain === Terrain.Rock ? (deposit(map, x, y) ? 'd' : 'r') : tile.terrain === Terrain.Mountain ? 'm' : tile.trees ? 't' : 'g';
        row += inn ? k.toUpperCase() : k;
      }
      rows.push(row);
    }
    const at = (p: Point) => [p.x - l, p.y - t];
    writeFileSync(`${out}/map${which}-${seed}.json`, JSON.stringify({ rows, camp: at(camp), gate: at(way.gate), mouth: at(way.mouth), shore: area.shore ? at(area.shore) : null }));
  }
  // A plain raider's time from setting out to the rim, on the day-2 dawn of the day jump.
  const run = newOdinTown(seed);
  startAtDay(run, 2);
  const born = new Map<Monster, number>(), rims: number[] = [], starts: number[] = [], setOut = new Map<Monster, number>(), campAt = run.world.camp();
  let first = -1;
  for (let k = 0; k < 3600 && rims.length < 60; ++k) {
    const odin = odinOf(run)!;
    odin.health = 1;
    run.advance(0.1);
    for (const m of run.beasts) {
      if (!m.raider || m.health <= 0) continue;
      if (!setOut.has(m)) setOut.set(m, run.time);
      else if (setOut.get(m)! >= 0 && distance(m.position, campAt) < 4) { starts.push(run.time - setOut.get(m)!); setOut.set(m, -1); }
      if (!born.has(m)) born.set(m, run.time);
      else if (born.get(m)! >= 0 && inPlay(run.world, m.position)) { rims.push(run.time - born.get(m)!); born.set(m, -1); if (first < 0) first = run.time; }
    }
  }
  rims.sort((a, b) => a - b);
  const q = (f: number) => rims.length ? rims[Math.min(rims.length - 1, Math.floor(f * rims.length))].toFixed(1) : '-';
  starts.sort((a, b) => a - b);
  console.log(`   to the rim: median ${q(0.5)} s, slowest of the first 60 ${q(0.99)} s (${rims.length} reached); to the start: first ${starts[0]?.toFixed(1) ?? '-'} s, median ${starts.length ? starts[Math.floor(starts.length / 2)].toFixed(1) : '-'} s (${starts.length})`);
}
