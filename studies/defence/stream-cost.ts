// Twenty minutes of the real stream on a seed with the scripted player of `studies/play`, at the game's own tick
// (a sixtieth of a second): minute by minute the tick's median and worst, the path searches (and how many the
// creatures made), the ground rebuilds, enemies afield and tree children alive. Not a test: it prints what this
// machine takes.
//   node studies/defence/run.mjs stream-cost --no-march [seed ...] [--minutes=N]
//   node studies/defence/run.mjs stream-cost --no-march --tree=/home/soon/.cache/midgard-refactor/int   (the game before)
// `--no-march` keeps the player at home building and giving life: the place it used to march on is gone.
import { performance } from 'node:perf_hooks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { isSprout } from '../../packages/engine/src/sprouts';
import { enemyAfield } from '../../packages/engine/src/town-encounters';
import { searchStats, WalkGrid } from '../../packages/engine/src/walk-paths';
import { Town } from '../../packages/engine/src/town';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 20),
  dt = 1 / 60,
  perMinute = Math.round(60 / dt);

interface Minute { ticks: number[]; searches: number; creatureSearches: number; cells: number; rebuilds: number; rebuildMs: number; afield: number; afieldMost: number; kids: number; odin: string }
function playSeed(seed: number): Minute[] {
  const town = newOdinTown(seed),
    app = commands(town),
    play = startPlay(town, app),
    odin = odinOf(town)!,
    rows: Minute[] = [],
    proto = Town.prototype as unknown as Record<string, (...a: unknown[]) => unknown>,
    grids = WalkGrid.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  const blank = (): Minute => ({ ticks: [], searches: 0, creatureSearches: 0, cells: 0, rebuilds: 0, rebuildMs: 0, afield: 0, afieldMost: 0, kids: 0, odin: '' });
  let row = blank(), creatures = 0, rebuilding = 0;
  const stir = proto.stir, path = grids.path, rebuild = grids.rebuild;
  proto.stir = function (this: unknown, ...a: unknown[]) {
    ++creatures;
    try {
      return stir.apply(this, a);
    } finally {
      --creatures;
    }
  };
  // Searches are the A* runs (`searchStats`): a way found straight or remembered costs none.
  grids.path = function (this: unknown, ...a: unknown[]) {
    const searched = searchStats.searches;
    try {
      return path.apply(this, a);
    } finally {
      row.searches += searchStats.searches - searched;
      if (creatures) row.creatureSearches += searchStats.searches - searched;
    }
  };
  // A rebuild of a fenced ground rebuilds its open twin inside it: counted once.
  grids.rebuild = function (this: unknown, ...a: unknown[]) {
    if (rebuilding) return rebuild.apply(this, a);
    ++rebuilding;
    const from = performance.now();
    try {
      return rebuild.apply(this, a);
    } finally {
      --rebuilding;
      ++row.rebuilds;
      row.rebuildMs += performance.now() - from;
    }
  };
  let cells = searchStats.expanded, samples = 0;
  const steps = minutes * perMinute;
  for (let t = 1; t <= steps; ++t) {
    const from = performance.now();
    town.advance(dt);
    row.ticks.push(performance.now() - from);
    app.dispatchWork();
    const going = play.step(dt);
    if (t % 6 === 0) {
      const afield = town.beasts.reduce((n, m) => n + Number(m.raider && enemyAfield(m)), 0);
      ++samples;
      row.afield += afield;
      row.afieldMost = Math.max(row.afieldMost, afield);
    }
    if (t % perMinute === 0 || !going) {
      row.afield /= Math.max(1, samples);
      row.cells = searchStats.expanded - cells;
      cells = searchStats.expanded;
      row.kids = town.folk.filter((p) => isSprout(p) && p.health > 0).length;
      row.odin = `L${odin.level}${odin.health <= 0 || odin.downedAt >= 0 ? ' down' : ''}`;
      rows.push(row);
      row = blank();
      samples = 0;
    }
    if (!going) break;
  }
  proto.stir = stir;
  grids.path = path;
  grids.rebuild = rebuild;
  return rows;
}
const pad = (v: number | string, n: number) => String(v).padStart(n);
for (const seed of seeds.length ? seeds : [5]) {
  const rows = playSeed(seed),
    all = rows.flatMap((r) => r.ticks).sort((a, b) => a - b);
  console.log(`seed ${seed}, ${rows.length} minutes: tick median ${all[Math.floor(all.length / 2)].toFixed(2)} ms, p99 ${all[Math.floor(all.length * 0.99)].toFixed(2)}, worst ${all[all.length - 1].toFixed(2)}`);
  console.log('  min | tick ms median/p99/worst | searches (creatures) cells/search | rebuilds ms each | afield avg/most | kids | Odin');
  rows.forEach((r, i) => {
    const t = [...r.ticks].sort((a, b) => a - b);
    console.log(
      `  ${pad(i + 1, 3)} | ${pad(t[Math.floor(t.length / 2)].toFixed(2), 5)}/${pad(t[Math.floor(t.length * 0.99)].toFixed(2), 5)}/${pad(t[t.length - 1].toFixed(1), 5)}` +
        ` | ${pad(r.searches, 5)} (${pad(r.creatureSearches, 5)}) ${pad((r.cells / Math.max(1, r.searches)).toFixed(0), 4)}` +
        ` | ${pad(r.rebuilds, 3)} ${pad((r.rebuildMs / Math.max(1, r.rebuilds)).toFixed(2), 5)} | ${pad(r.afield.toFixed(0), 4)}/${pad(r.afieldMost, 3)} | ${pad(r.kids, 4)} | ${r.odin}`,
    );
  });
}
