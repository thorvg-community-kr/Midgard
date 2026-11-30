// A run of the defence with the scripted player of `studies/play`, minute by minute: enemies afield, Odin's health,
// the polluted share of the play area, tree children alive and the tick's CPU time; and how the run ended.
// `node studies/defence/run.mjs measure [seed ...] [--minutes=N] [--lazy]`
import { performance } from 'node:perf_hooks';
import { Structure } from '../../packages/engine/src/building-catalog';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay, playArea } from '../../packages/engine/src/play-area';
import { pollutedShare } from '../../packages/engine/src/pollution';
import { isSprout } from '../../packages/engine/src/sprouts';
import { enemyAfield } from '../../packages/engine/src/town-encounters';
import { TownState } from '../../packages/engine/src/town-state';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 20),
  lazy = args.includes('--lazy'),
  dt = 0.1;

interface Minute {
  afield: number; afieldMost: number; inPlay: number; arrived: number; felled: number; kids: number; kidsLost: number;
  odin: number; odinLow: number; polluted: number; pollutedMost: number; tick: number; tickMost: number;
  level: number; wood: number; stone: number; homes: number; towers: number;
}
function playSeed(seed: number) {
  const town = newOdinTown(seed),
    app = commands(town),
    play = startPlay(town, app, lazy),
    odin = odinOf(town)!,
    area = playArea(town.world),
    rows: Minute[] = [];
  const blank = (): Minute => ({ afield: 0, afieldMost: 0, inPlay: 0, arrived: 0, felled: 0, kids: 0, kidsLost: 0, odin: 0, odinLow: 1, polluted: 0, pollutedMost: 0, tick: 0, tickMost: 0, level: 0, wood: 0, stone: 0, homes: 0, towers: 0 });
  let row = blank(), samples = 0, seen = new Set<number>(), wasFelled = 0, wasLost = 0, ticks = 0;
  const steps = Math.round((minutes * 60) / dt);
  let fell = -1;
  for (let t = 1; t <= steps; ++t) {
    const from = performance.now();
    town.advance(dt);
    const took = performance.now() - from;
    app.dispatchWork();
    play.step(dt);
    row.tick += took;
    ++ticks;
    row.tickMost = Math.max(row.tickMost, took);
    row.odinLow = Math.min(row.odinLow, Math.max(0, odin.health));
    for (const m of town.beasts) if (m.raider && !seen.has(m.id)) { seen.add(m.id); ++row.arrived; }
    if (t % 10 === 0) {
      ++samples;
      let afield = 0, inside = 0;
      for (const m of town.beasts) if (enemyAfield(m)) { ++afield; if (inPlay(town.world, m.position)) ++inside; }
      row.afield += afield;
      row.inPlay += inside;
      row.afieldMost = Math.max(row.afieldMost, afield);
      row.pollutedMost = Math.max(row.pollutedMost, pollutedShare(town));
    }
    const over = sagaState(town) === Saga.Fallen;
    if (t % 600 === 0 || over) {
      row.afield /= Math.max(1, samples);
      row.inPlay /= Math.max(1, samples);
      row.tick /= Math.max(1, ticks);
      row.kids = town.folk.filter((p) => isSprout(p) && p.health > 0).length;
      row.kidsLost = play.tally.lost - wasLost;
      row.felled = town.chronicle.monstersSlain - wasFelled;
      [wasFelled, wasLost] = [town.chronicle.monstersSlain, play.tally.lost];
      row.odin = Math.max(0, odin.health);
      row.polluted = pollutedShare(town);
      row.level = odin.level;
      row.wood = Math.round(town.stock().wood);
      row.stone = Math.round(town.stock().stone);
      const own = town.placed.filter((b) => isPlayerBuilding(b) && b.built());
      row.homes = own.filter((b) => [Structure.Tent, Structure.Cottage, Structure.Townhouse, Structure.Manor].includes(b.kind)).length;
      row.towers = own.filter((b) => b.kind === Structure.Watchtower).length;
      rows.push(row);
      row = blank();
      samples = ticks = 0;
    }
    if (over) { fell = town.time - TownState.startingTime; break; }
  }
  play.finish();
  return { rows, fell, held: town.time - TownState.startingTime, felled: town.chronicle.monstersSlain, marks: play.marks, entries: area.entries.length, land: area.land };
}
const pad = (v: number | string, n: number) => String(v).padStart(n);
const pct = (v: number) => `${Math.round(v * 100)}%`;
for (const seed of seeds.length ? seeds : [5, 11, 42]) {
  const started = Date.now(),
    { rows, fell, held, felled, marks, entries, land } = playSeed(seed);
  console.log(`seed ${seed}${lazy ? ' (lazy)' : ''}: ${entries} entries, ${land} tiles of ground; ${fell < 0 ? `Odin stands after ${Math.round(held / 60)} minutes` : `Odin fell at ${Math.floor(fell / 60)}:${String(Math.floor(fell % 60)).padStart(2, '0')}`}, ${felled} felled (${((Date.now() - started) / 1000).toFixed(0)} s to run)`);
  console.log(`  marks: ${Object.entries(marks).map(([k, v]) => `${k} ${v}m`).join(', ')}`);
  console.log('  min | afield avg/most (in play) | came | felled | kids (lost) | Odin now/lowest | polluted now/most | tick ms avg/worst | L  | wood stone homes towers');
  rows.forEach((r, i) =>
    console.log(`  ${pad(i + 1, 3)} | ${pad(r.afield.toFixed(0), 4)}/${pad(r.afieldMost, 3)} (${pad(r.inPlay.toFixed(0), 3)}) | ${pad(r.arrived, 4)} | ${pad(r.felled, 5)} | ${pad(r.kids, 4)} (${pad(r.kidsLost, 3)}) | ${pad(pct(r.odin), 4)}/${pad(pct(r.odinLow), 4)} | ${pad(pct(r.polluted), 4)}/${pad(pct(r.pollutedMost), 4)} | ${pad(r.tick.toFixed(2), 5)}/${pad(r.tickMost.toFixed(1), 5)} | ${pad(r.level, 3)} | ${pad(r.wood, 4)} ${pad(r.stone, 4)} ${pad(r.homes, 3)} ${pad(r.towers, 3)}`));
}
