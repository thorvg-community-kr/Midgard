// Every slow step of the world with the scripted player of `studies/play`: each `town.advance` of a tenth of a second
// above `--over` ms (16), the second it fell in and what it spent its time on (the tick's laps, path searches with
// who asked for them, ground rebuilds, the new day). Not a test: it prints what this machine takes.
// `node studies/defence/run.mjs spikes [seed ...] [--minutes=N] [--over=MS] [--callers] [--trace]`
// With `--trace` it prints a digest of where everyone stands each minute, to compare two runs (`--tree=...`).
import { performance } from 'node:perf_hooks';
import { Town } from '../../packages/engine/src/town';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { tickProbe } from '../../packages/engine/src/town-tick';
import { searchStats, WalkGrid } from '../../packages/engine/src/walk-paths';
import { RoadGraph } from '../../packages/engine/src/road-graph';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 41),
  over = Number(flag('over') ?? 16),
  callers = args.includes('--callers'),
  trace = args.includes('--trace'),
  dt = 0.1;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

interface Step { capped?: number; parts: Map<string, number>; searches: number; failed: number; cells: number; askers: Map<string, { n: number; ms: number; failed: number }> }
const blank = (): Step => ({ parts: new Map(), searches: 0, failed: 0, cells: 0, askers: new Map() });
let step = blank();
const add = (label: string, ms: number) => step.parts.set(label, (step.parts.get(label) ?? 0) + ms);
// Who asked for a search: the first frames of the stack outside the walk grid.
const asker = (): string => {
  const lines = (new Error().stack ?? '').split('\n').slice(3);
  const frames = lines.map((l) => /at (?:Object\.|WalkGrid\.|TownState\.|Town\.)?([\w$.<>]+)/.exec(l)?.[1] ?? '?').filter((n) => !/^(path|wrapped|timed|WalkGrid)/.test(n));
  return frames.slice(0, 4).join(' < ');
};
function wrap(owner: Record<string, (...a: unknown[]) => unknown>, method: string, label: string, onResult?: (out: unknown, ms: number, a: unknown[]) => void) {
  const inner = owner[method];
  let depth = 0;
  owner[method] = function (this: unknown, ...a: unknown[]) {
    if (depth) return inner.apply(this, a);
    ++depth;
    const from = performance.now();
    let out: unknown;
    try {
      out = inner.apply(this, a);
      return out;
    } finally {
      --depth;
      const ms = performance.now() - from;
      add(label, ms);
      onResult?.(out, ms, a);
    }
  };
}
const grids = WalkGrid.prototype as unknown as Record<string, (...a: unknown[]) => unknown>,
  proto = Town.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
let cellsBefore = 0, cappedBefore = 0;
const pathOf = grids.path;
grids.path = function (this: unknown, ...a: unknown[]) {
  cellsBefore = searchStats.expanded;
  cappedBefore = searchStats.capped;
  return pathOf.apply(this, a);
};
wrap(grids, 'path', 'in: path searches', (out, ms) => {
  ++step.searches;
  step.cells += searchStats.expanded - cellsBefore;
  if (searchStats.capped > cappedBefore) step.capped = (step.capped ?? 0) + 1;
  const failed = !(out as unknown[]).length;
  if (failed) ++step.failed;
  if (callers || ms > 0.5) {
    const who = asker(), seen = step.askers.get(who) ?? { n: 0, ms: 0, failed: 0 };
    ++seen.n;
    seen.ms += ms;
    if (failed) ++seen.failed;
    step.askers.set(who, seen);
  }
});
wrap(grids, 'rebuild', 'in: ground rebuilds');
if (args.includes('--ground')) {
  // The parts of a rebuild, of either grid: what it compares, what it patches, the road graphs and the line checks.
  const each = (owner: Record<string, (...a: unknown[]) => unknown>, method: string, label: string) => {
    const inner = owner[method];
    owner[method] = function (this: unknown, ...a: unknown[]) {
      const from = performance.now();
      try {
        return inner.apply(this, a);
      } finally {
        add(label, performance.now() - from);
      }
    };
  };
  each(grids, 'unchanged', 'ground: compare');
  each(grids, 'patchTiles', 'ground: patch');
  each(RoadGraph as unknown as Record<string, (...a: unknown[]) => unknown>, 'build', 'ground: road graph');
  const shapeOf = grids.rebuild;
  grids.rebuild = function (this: WalkGrid, ...a: unknown[]) {
    const before = this.shape;
    try {
      return shapeOf.apply(this, a);
    } finally {
      if (this.shape !== before) add('ground: full rebuilds (count)', 1);
    }
  };
}
wrap(proto, 'newDay', 'in: new day');
wrap(proto, 'stir', 'in: stir (monsters)');
let lapName = '', lapAt = 0;
tickProbe.lap = (part) => {
  const now = performance.now();
  if (lapName) add(lapName, now - lapAt);
  lapAt = now;
  lapName = part === 'start' ? 'lap: monsters and upkeep' : part === 'monsters and upkeep' ? 'lap: band' : part === 'band' ? 'lap: people' : part === 'people' ? 'lap: separate people' : part === 'separate people' ? 'lap: pack' : 'lap: end';
};

for (const seed of seeds.length ? seeds : [5, 11, 42]) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), t0 = town.time;
  const slow: { at: number; ms: number; s: Step }[] = [];
  let worst = 0, worstAt = 0, steps = 0, total = 0;
  const digests: string[] = [];
  for (let t = 1; t <= Math.round((minutes * 60) / dt); ++t) {
    step = blank();
    lapName = '';
    const began = performance.now();
    town.advance(dt);
    const took = performance.now() - began;
    if (lapName) add(lapName, performance.now() - lapAt);
    ++steps;
    total += took;
    const at = town.time - t0;
    if (took > worst) [worst, worstAt] = [took, at];
    if (took > over) slow.push({ at, ms: took, s: step });
    app.dispatchWork();
    play.step(dt);
    if (trace && t % 600 === 0) {
      // A digest of where everyone stands, so that two runs can be compared minute by minute.
      let h = 2166136261;
      const mix = (v: number) => (h = Math.imul(h ^ (Math.round(v * 1000) | 0), 16777619));
      for (const p of town.folk) { mix(p.id); mix(p.position.x); mix(p.position.y); mix(p.health); }
      for (const m of town.beasts) { mix(m.id); mix(m.position.x); mix(m.position.y); mix(m.health); }
      mix(town.chronicle.monstersSlain);
      digests.push((h >>> 0).toString(16).padStart(8, '0'));
    }
    if (sagaState(town) === Saga.Fallen) break;
  }
  play.finish();
  console.log(`seed ${seed}: ${steps} steps, mean ${(total / steps).toFixed(2)} ms, worst ${worst.toFixed(1)} ms at ${clock(worstAt)}, ${slow.length} steps above ${over} ms${sagaState(town) === Saga.Fallen ? `, Odin fell at ${clock(town.time - t0)}` : ''}`);
  if (trace) console.log(`  digests by minute: ${digests.join(' ')}`);
  for (const { at, ms, s } of slow) {
    const parts = [...s.parts].filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ');
    console.log(`  ${clock(at)} ${ms.toFixed(1)} ms | ${s.searches} searches (${s.failed} failed, ${s.capped ?? 0} capped, ${s.cells} cells) | ${parts}`);
    for (const [who, q] of [...s.askers].sort((a, b) => b[1].ms - a[1].ms).slice(0, 4)) console.log(`      ${q.ms.toFixed(1)} ms ${q.n} searches (${q.failed} failed) by ${who}`);
  }
}
