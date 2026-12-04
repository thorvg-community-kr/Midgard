// Finds tree children (and monsters) that jiggle in place: from the debug day jump's dawn, over the night and the battle,
// a unit whose screen step turns back on itself again and again while it gets nowhere. Not a test: run by hand.
//   studies/movement/run.sh jiggle [day ...] [--seeds=5,11] [--seconds=200]
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { startAtDay } from '../../packages/engine/src/day-start';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { Activity, activityName, type Person } from '../../packages/engine/src/person';
import { isSprout } from '../../packages/engine/src/sprouts';
import { unitTypeOf } from '../../packages/engine/src/unit-types';
import { modeOf } from '../../packages/engine/src/unit-behaviour';
import { roundOutlook } from '../../packages/engine/src/raid-rounds';
import { paintCells } from '../../packages/engine/src/formation-paint';
import { playArea } from '../../packages/engine/src/play-area';
import { workerVarietyOf } from '../../packages/engine/src/kind-varieties';
import { point, tileHalfWidth, tileHalfHeight, type Point } from '../../packages/engine/src/geometry';
import { commands, startPlay } from '../play/player';
import { nightRules } from '../../packages/engine/src/night-roles';
import { tickProbe } from '../../packages/engine/src/town-tick';
import { roomProbe } from '../../packages/engine/src/child-walking';
import type { Town } from '../../packages/engine/src/town';

const args = process.argv.slice(2),
  flag = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1],
  days = args.filter((a) => /^\d+$/.test(a)).map(Number),
  seeds = (flag('seeds') ?? '5,11').split(',').map(Number),
  seconds = Number(flag('seconds') ?? 200),
  verbose = args.includes('--verbose'),
  dt = 1 / 60;
// `--rejoin=Infinity` turns the guard's call-back off, to compare.
if (flag('rejoin')) nightRules.rejoin = Number(flag('rejoin'));
const screen = (p: Point) => point((p.x - p.y) * tileHalfWidth, (p.x + p.y) * tileHalfHeight);

interface Track { act?: number; actAt?: number; last?: Point; step?: Point; rev: number[]; why: Map<string, number>; at: Point[]; log: string[] }

function line(town: Town): void {
  const area = playArea(town.world), gate = area.entries[area.way]?.gate, camp = town.world.camp();
  if (!gate) return;
  const at = point(camp.x + (gate.x - camp.x) * 0.5, camp.y + (gate.y - camp.y) * 0.5),
    along = Math.atan2(gate.y - camp.y, gate.x - camp.x), width = town.world.width();
  ([['warrior', 0, 0, 12], ['archer', 1.2, -3, 6], ['mage', 1.2, 3, 6]] as const).forEach(([kind, back, side, span]) => {
    const cells: number[] = [];
    for (let i = 0; i < span; ++i)
      cells.push(Math.floor(at.y - Math.sin(along) * back + Math.sin(along + Math.PI / 2) * (side + i - span / 2)) * width +
        Math.floor(at.x - Math.cos(along) * back + Math.cos(along + Math.PI / 2) * (side + i - span / 2)));
    paintCells(town, kind, cells);
  });
}

const describe = (town: Town, p: Person) => {
  const kind = unitTypeOf(p);
  return `${kind}${kind === 'worker' ? `/${workerVarietyOf(p)}` : ''} ${modeOf(town, p) ?? '-'} ${activityName(p.activity)}${p.task !== p.activity ? `(${activityName(p.task)})` : ''}${p.moving() ? ' walking' : ''}${p.swing ? ' swing' : ''}${p.foe >= 0 ? ' foe' : ''}`;
};

for (const seed of seeds)
  for (const day of days.length ? days : [1, 3, 5]) {
    setExperiments(experimentDefaults());
    const town = newOdinTown(seed), app = commands(town);
    startAtDay(town, day);
    const begun = town.time;
    // `--play`: the scripted player of `studies/play` gives life, builds and holds the shore, so the children live.
    if (flag('trace')) {
      const [id, from, to] = flag('trace')!.split(':').map(Number), walkTo = town.walkTo.bind(town);
      let tick = 0;
      tickProbe.lap = null;
      (town as unknown as { walkTo: typeof walkTo }).walkTo = (q, at, ...rest) => {
        tick = Math.round((town.time - begun) * 60);
        if (q.id === id && tick >= from && tick <= to) console.log(`walkTo t${tick} -> ${at.x.toFixed(2)},${at.y.toFixed(2)}\n${new Error().stack!.split('\n').slice(2, 7).join('\n')}`);
        return walkTo(q, at, ...rest);
      };
    }
    const play = args.includes('--play') ? startPlay(town, app, false, {}) : null;
    odinOf(town);
    const tracks = new Map<number, Track>(), rooms = new Map<number, string>();
    roomProbe.took = (p, x, y) => rooms.set(p.id, `${x.toFixed(3)},${y.toFixed(3)}`);
    let flips = 0;
    let painted = false, phase = '', dumps = Number(flag('dumps') ?? 0);
    const byPhase = new Map<string, number>();
    const offenders = new Map<number, { n: number; why: Map<string, number> }>();
    const ticks = Math.round(seconds / dt);
    const parts = ['start', 'monsters and upkeep', 'band', 'people', 'separate people'];
    let laps = new Map<string, Map<number, Point>>();
    tickProbe.lap = (part) => {
      if (!parts.includes(part)) return;
      const m = new Map<number, Point>();
      for (const p of town.folk) m.set(p.id, screen(p.position));
      laps.set(part, m);
    };
    const cause = (id: number, back: Point): string => {
      let best = 'between ticks', most = 0;
      for (let i = 1; i < parts.length; ++i) {
        const a = laps.get(parts[i - 1])?.get(id), b = laps.get(parts[i])?.get(id);
        if (!a || !b) continue;
        const against = -((b.x - a.x) * back.x + (b.y - a.y) * back.y);
        if (against > most) [most, best] = [against, parts[i]];
      }
      return best;
    };
    for (let t = 0; t < ticks; ++t) {
      laps = new Map();
      rooms.clear();
      town.advance(dt);
      app.dispatchWork();
      play?.step(dt);
      const o = roundOutlook(town);
      phase = o?.phase ?? '-';
      if (!painted && o && o.phase === 'round') { line(town); painted = true; }
      for (const p of town.folk) {
        if (!isSprout(p) || p.health <= 0 || p.inside) { tracks.delete(p.id); continue; }
        let k = tracks.get(p.id);
        if (!k) tracks.set(p.id, (k = { rev: [], why: new Map(), at: [], log: [] }));
        const s = screen(p.position);
        if (k.last) {
          const step = point(s.x - k.last.x, s.y - k.last.y), len = Math.hypot(step.x, step.y);
          if (len > Number(flag('min') ?? 0.05)) {
            if (k.step && step.x * k.step.x + step.y * k.step.y < -0.5 * len * Math.hypot(k.step.x, k.step.y)) {
              k.rev.push(t);
              const why = `${phase}: [${cause(p.id, k.step)}] ${describe(town, p)}`;
              k.why.set(why, (k.why.get(why) ?? 0) + 1);
            }
            k.step = step;
          }
        }
        k.last = s;
        // A fight taken up and broken off again within two ticks, back and forth (the guard's leash).
        if (k.act !== undefined && k.act !== p.activity) {
          if (t - (k.actAt ?? -99) <= 2 && (k.act === Activity.Fighting) !== (p.activity === Activity.Fighting)) ++flips;
          k.actAt = t;
        }
        k.act = p.activity;
        if (dumps > 0) {
          const sw = p.swing, foe = p.foe >= 0 ? town.creatureTarget(p.foe) : null;
          k.log.push(`t${t} ${s.x.toFixed(2)},${s.y.toFixed(2)} [${p.position.x.toFixed(3)},${p.position.y.toFixed(3)}] ${describe(town, p)} path${p.path.length}${p.path.length ? `[0]${p.path[0].x.toFixed(3)},${p.path[0].y.toFixed(3)}->${p.path.at(-1)!.x.toFixed(2)},${p.path.at(-1)!.y.toFixed(2)} walk${town.grid.walkable(p.path[0]) ? 1 : 0}clear${town.grid.clear(p.position, p.path[0], Infinity) ? 1 : 0}` : ''} room${rooms.get(p.id) ?? '-'} ${sw ? `sw[${(town.time - sw.start).toFixed(2)}/${(sw.end - sw.start).toFixed(2)}]` : ''} ${foe ? `foe${p.foe}@${foe.position.x.toFixed(2)},${foe.position.y.toFixed(2)}` : ''} tgt${p.target} tree${p.tree}`);
          if (k.log.length > 150) k.log.shift();
        }
        k.at.push(s);
        if (k.at.length > 120) k.at.shift();
        while (k.rev.length && k.rev[0] < t - 120) k.rev.shift();
        // Jiggling: five or more reversals in two seconds while the unit is no more than a tile from where it was.
        if (k.rev.length >= Number(flag('rev') ?? 5) && k.at.length === 120) {
          const a = k.at[0], net = Math.hypot(s.x - a.x, s.y - a.y);
          if (net < Number(flag('net') ?? 32)) {
            const off = offenders.get(p.id) ?? { n: 0, why: new Map() };
            ++off.n;
            for (const [w, c] of k.why) off.why.set(w, (off.why.get(w) ?? 0) + c);
            k.why.clear();
            offenders.set(p.id, off);
            if (dumps > 0 && (!flag('dumpwhy') || describe(town, p).includes(flag('dumpwhy')!.replace(/_/g, ' ')))) { --dumps; console.log(`--- child ${p.id}`); console.log(k.log.slice(-90).join('\n')); }
            byPhase.set(phase, (byPhase.get(phase) ?? 0) + 1);
            k.rev = [];
          }
        }
      }
    }
    console.log(`  phase at end ${phase}, reversals ${[...tracks.values()].length} tracked, beasts ${town.beasts.length}, time ${town.time.toFixed(0)}`);
    const total = [...offenders.values()].reduce((s, o) => s + o.n, 0);
    console.log(`seed ${seed} day ${day}: ${flips} fights taken up and dropped within two ticks, ${total} jiggles by ${offenders.size} of ${town.folk.filter(isSprout).length} children; by phase ${JSON.stringify(Object.fromEntries(byPhase))}`);
    const why = new Map<string, number>();
    for (const o of offenders.values()) for (const [w, c] of o.why) why.set(w, (why.get(w) ?? 0) + c);
    for (const [w, c] of [...why].sort((a, b) => b[1] - a[1]).slice(0, verbose ? 30 : 8)) console.log(`   ${c}  ${w}`);
  }
