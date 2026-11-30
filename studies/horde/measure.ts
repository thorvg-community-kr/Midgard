// The stream as a horde: the scripted player of `studies/play` on seeds, minute by minute: enemies afield and in view,
// arrivals, kills, tree children alive and the tick's CPU time. `node studies/horde/run.mjs measure [seed ...] [--minutes=N]`.
// In view is the widest desktop view (zoom 2.455 over 1920 by 1080) centred on Odin.
import { performance } from 'node:perf_hooks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { isSprout } from '../../packages/engine/src/sprouts';
import { enemyAfield } from '../../packages/engine/src/town-encounters';
import { foundingSeat, seatFallen } from '../../packages/engine/src/gate-progression';
import { sealProgress } from '../../packages/engine/src/gate-seals';
import { tileHalfHeight, tileHalfWidth } from '../../packages/engine/src/geometry';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 20),
  dt = 0.1,
  zoom = 12 / 1.12 ** 14,
  across = 960 / zoom / tileHalfWidth,
  down = 540 / zoom / tileHalfHeight;

interface Minute { afield: number; afieldMost: number; view: number; viewMost: number; arrived: number; killed: number; kids: number; tick: number; tickMost: number; seat: string; level: number; levels: number; learned: number }
function playSeed(seed: number): Minute[] {
  const town = newOdinTown(seed),
    app = commands(town),
    play = startPlay(town, app),
    odin = odinOf(town)!,
    rows: Minute[] = [];
  let seen = new Set<number>(), alive = new Set<number>();
  let row: Minute = blank(), samples = 0, wasLevel = odin.level, wasLearned = 0;
  const learned = () => odin.experienceForLevels(1, odin.level - 1) + odin.experience;
  function blank(): Minute { return { afield: 0, afieldMost: 0, view: 0, viewMost: 0, arrived: 0, killed: 0, kids: 0, tick: 0, tickMost: 0, seat: '', level: 0, levels: 0, learned: 0 }; }
  const steps = Math.round((minutes * 60) / dt);
  for (let t = 1; t <= steps; ++t) {
    const from = performance.now();
    town.advance(dt);
    const took = performance.now() - from;
    app.dispatchWork();
    const going = play.step(dt);
    row.tick += took;
    row.tickMost = Math.max(row.tickMost, took);
    const now = new Set<number>();
    let afield = 0, view = 0;
    for (const m of town.beasts) {
      if (!m.raider || m.health <= 0) continue;
      now.add(m.id);
      if (!seen.has(m.id)) { seen.add(m.id); ++row.arrived; }
      if (!enemyAfield(m)) continue;
      ++afield;
      const dx = m.position.x - odin.position.x, dy = m.position.y - odin.position.y;
      if (Math.abs(dx - dy) <= across && Math.abs(dx + dy) <= down) ++view;
    }
    for (const id of alive) if (!now.has(id)) ++row.killed;
    alive = now;
    if (t % 10 === 0) {
      ++samples;
      row.afield += afield;
      row.view += view;
      row.afieldMost = Math.max(row.afieldMost, afield);
      row.viewMost = Math.max(row.viewMost, view);
    }
    if (t % 600 === 0 || !going) {
      row.afield /= Math.max(1, samples);
      row.view /= Math.max(1, samples);
      row.tick /= 600;
      row.kids = town.folk.filter((p) => isSprout(p) && p.health > 0).length;
      const seat = foundingSeat(town);
      row.seat = seatFallen(town) ? 'fell' : seat ? `${Math.round(seat.health * 100)}%` : '-';
      if (sealProgress(town).sealed) row.seat += ' P';
      row.level = odin.level;
      row.levels = odin.level - wasLevel;
      row.learned = learned() - wasLearned;
      [wasLevel, wasLearned] = [odin.level, learned()];
      rows.push(row);
      row = blank();
      samples = 0;
    }
    if (!going) break;
  }
  return rows;
}
const pad = (v: number | string, n: number) => String(v).padStart(n);
for (const seed of seeds.length ? seeds : [5, 11, 42]) {
  const rows = playSeed(seed);
  console.log(`seed ${seed}: min | afield avg/most | in view avg/most | arrived | killed | kids | tick ms avg/most | seat | Odin level (+gained, exp)`);
  rows.forEach((r, i) =>
    console.log(`  ${pad(i + 1, 3)} | ${pad(r.afield.toFixed(0), 4)}/${pad(r.afieldMost, 3)} | ${pad(r.view.toFixed(0), 4)}/${pad(r.viewMost, 3)} | ${pad(r.arrived, 4)} | ${pad(r.killed, 4)} | ${pad(r.kids, 4)} | ${pad(r.tick.toFixed(2), 6)}/${pad(r.tickMost.toFixed(1), 5)} | ${r.seat.padEnd(6)} | L${r.level} (+${r.levels}, ${r.learned})`));
}
