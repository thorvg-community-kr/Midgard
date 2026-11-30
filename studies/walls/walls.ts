// The walls experiment played: the scripted player of `studies/play`, and once Defences is chosen it walls the field's
// neck (`neck-wall.ts`) and posts the band at the gap. Modes: none (the player as it is), gap (one gap of two tiles,
// the band posted inside it), closed (no gap), open (the wall with its gap, the band not posted).
// `node studies/walls/run.mjs walls 5 11 --minutes=12 --mode=gap`
import { performance } from 'node:perf_hooks';
import { Structure } from '../../packages/engine/src/building-catalog';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { inPlay, playArea } from '../../packages/engine/src/play-area';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { isSprout } from '../../packages/engine/src/sprouts';
import { enemyAfield } from '../../packages/engine/src/town-encounters';
import { TownState } from '../../packages/engine/src/town-state';
import { setExperiments } from '../../packages/engine/src/experiments';
import { searchStats } from '../../packages/engine/src/walk-paths';
import { commands, startPlay } from '../play/player';
import { wallPlayer } from './wall-player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 12),
  mode = flag('mode') ?? 'gap',
  dt = 0.1;
setExperiments({ walls: mode !== 'none' && mode !== 'post' });

interface Minute { wallHit: number; inside: number; sites: number; felled: number; lost: number; kids: number; damage: number; wallLost: number; walls: number; odin: number; afield: number; tickMost: number; searches: number; wood: number }
function playSeed(seed: number) {
  const town = newOdinTown(seed),
    app = commands(town),
    odin = odinOf(town)!,
    rows: Minute[] = [];
  const walled = wallPlayer(town, app, mode), standingWalls = walled.walls;
  /** Raiders on the camp's side of the wall: not reached from the gate round the standing wall tiles. */
  const raidersInside = (): number => {
    const w = town.world.width(), shut = new Set(standingWalls().filter((b) => b.built()).map((b) => Math.floor(b.center.y) * w + Math.floor(b.center.x)));
    if (!shut.size) return -1;
    const open = town.home.open!, gate = playArea(town.world).entries[playArea(town.world).way].gate, seen = new Uint8Array(w * town.world.height());
    const queue = [Math.floor(gate.y) * w + Math.floor(gate.x)];
    seen[queue[0]] = 1;
    while (queue.length) {
      const cell = queue.pop()!, x = cell % w, y = (cell - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next = (y + dy) * w + x + dx;
        if (seen[next] || shut.has(next) || !open.walkable({ x: x + dx + 0.5, y: y + dy + 0.5 }) || Math.abs(x + dx - gate.x) > 60 || Math.abs(y + dy - gate.y) > 60) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    return town.beasts.filter((m) => m.raider && m.health > 0 && inPlay(town.world, m.position) && !seen[Math.floor(m.position.y) * w + Math.floor(m.position.x)]).length;
  };
  const play = startPlay(town, app, false, walled.extra), plan = walled.plan, staked = () => walled.state.staked;
  let row: Minute, felled = 0, lost = 0, fell = -1;
  const blank = (): Minute => ({ wallHit: 0, inside: 0, sites: 0, felled: 0, lost: 0, kids: 0, damage: 0, wallLost: 0, walls: 0, odin: 0, afield: 0, tickMost: 0, searches: 0, wood: 0 });
  row = blank();
  const health = new Map<number, number>();
  let wallsBefore = new Set<number>(), searches = searchStats.searches;
  const steps = Math.round((minutes * 60) / dt);
  for (let t = 1; t <= steps; ++t) {
    const from = performance.now();
    town.advance(dt);
    row.tickMost = Math.max(row.tickMost, performance.now() - from);
    app.dispatchWork();
    play.step(dt);
    for (const b of town.placed) {
      if (!isPlayerBuilding(b) || !b.built()) continue;
      const was = health.get(b.id);
      if (was !== undefined && b.kind !== Structure.Wall && b.health < was) row.damage += was - b.health;
      if (was !== undefined && b.kind === Structure.Wall && b.health < was) row.wallHit += was - b.health;
      health.set(b.id, b.health);
    }
    const walls = new Set(standingWalls().filter((b) => b.built()).map((b) => b.id));
    for (const id of wallsBefore) if (!walls.has(id) && !town.building(id)) ++row.wallLost;
    wallsBefore = walls;
    if (t % 10 === 0) row.afield = Math.max(row.afield, town.beasts.filter(enemyAfield).length);
    const over = sagaState(town) === Saga.Fallen;
    if (t % 600 === 0 || over) {
      row.felled = town.chronicle.monstersSlain - felled;
      row.lost = play.tally.lost - lost;
      [felled, lost] = [town.chronicle.monstersSlain, play.tally.lost];
      row.kids = town.folk.filter((p) => isSprout(p) && p.health > 0).length;
      row.walls = walls.size;
      row.sites = standingWalls().filter((b) => !b.built()).length;
      row.inside = raidersInside();
      row.odin = Math.round(Math.max(0, odin.health) * 100);
      row.wood = Math.round(town.stock().wood);
      row.searches = searchStats.searches - searches;
      searches = searchStats.searches;
      rows.push(row);
      row = blank();
    }
    if (over) { fell = (town.time - TownState.startingTime) / 60; break; }
  }
  play.finish();
  return { rows, fell, felled: town.chronicle.monstersSlain, lost: play.tally.lost, plan: plan.tiles.length, sealed: plan.sealed, staked: staked() < 0 ? -1 : (staked() - TownState.startingTime) / 60, marks: play.marks };
}
for (const seed of seeds) {
  const r = playSeed(seed);
  console.log(`seed ${seed} mode ${mode}: wall ${r.plan} tiles (sealed ${r.sealed}), staked at ${r.staked.toFixed(1)}m, felled ${r.felled}, lost ${r.lost}, ${r.fell >= 0 ? `Odin fell at ${r.fell.toFixed(1)}m` : 'Odin stands'}`);
  console.log(`  marks: ${Object.entries(r.marks).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log('  min felled lost kids damage wallsUp sites wallsLost wallHit inside odin% afieldMost tickMost(ms) searches wood');
  r.rows.forEach((m, i) => console.log(`  ${String(i + 1).padStart(3)} ${String(m.felled).padStart(6)} ${String(m.lost).padStart(4)} ${String(m.kids).padStart(4)} ${m.damage.toFixed(2).padStart(6)} ${String(m.walls).padStart(7)} ${String(m.sites).padStart(5)} ${String(m.wallLost).padStart(9)} ${m.wallHit.toFixed(2).padStart(7)} ${String(m.inside).padStart(6)} ${String(m.odin).padStart(5)} ${String(m.afield).padStart(10)} ${m.tickMost.toFixed(1).padStart(12)} ${String(m.searches).padStart(8)} ${String(m.wood).padStart(5)}`));
}
