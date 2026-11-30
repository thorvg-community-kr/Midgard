// Measures how the band moves with Odin when the player walks him: a set-out, a turn, a reversal and a stop.
//   studies/movement/run.sh band-move [count ...]       counts: 12 and 40 by default; 80 adds the cost of a large band
// Per follower and leg: how far it walks sideways or backwards against Odin's way before it goes his way, how long that
// takes, and how much farther it walks than Odin does. After the stop: how near him the crowd stands.
import { Town } from '../../packages/engine/src/town';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { Structure } from '../../packages/engine/src/building-catalog';
import { distance, point, unproject, type Point } from '../../packages/engine/src/geometry';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { setShare } from '../../packages/engine/src/odin-band';
import type { UnitType } from '../../packages/engine/src/unit-types';

const dt = 1 / 60;

/** Open ground: every tile within `radius` walkable and clear from the middle. */
function openGround(town: Town, near: Point, radius: number): Point {
  let best: Point | null = null,
    bestGap = Infinity;
  for (let y = 4; y < town.world.height() - 4; ++y)
    for (let x = 4; x < town.world.width() - 4; ++x) {
      const at = point(x + 0.5, y + 0.5),
        gap = distance(at, near);
      if (gap >= bestGap || gap < 6) continue;
      let open = true;
      for (let dy = -radius; dy <= radius && open; ++dy)
        for (let dx = -radius; dx <= radius && open; ++dx) {
          const q = point(at.x + dx, at.y + dy);
          if (!town.grid.walkable(q) || !town.grid.clear(at, q, Infinity, true)) open = false;
        }
      if (open) {
        best = at;
        bestGap = gap;
      }
    }
  if (!best) throw Error('No open ground');
  return best;
}

interface Run {
  legs: { name: string; detour: number[]; aligned: number[]; extra: number[] }[];
  settled: { mean: number; most: number; walking: number };
  searches: number;
  stopSearches: number;
  hash: string;
}

function run(count: number): Run {
  const town = newOdinTown(5),
    camp = town.world.camp();
  town.place(Structure.Camp, camp, 0);
  for (const b of town.placed) b.progress = 1;
  ++town.changes;
  town.reveal(camp.x, camp.y, 40);
  const odin = odinOf(town)!,
    middle = openGround(town, camp, 8);
  odin.position = middle;
  const kinds: UnitType[] = ['warrior', 'warrior', 'archer', 'mage', 'breaker', 'worker'];
  for (let i = 0; i < count; ++i) {
    const angle = i * 2.399963,
      r = 0.8 + 0.4 * Math.sqrt(i);
    makeSprout(
      town,
      TreeSpecies.GreenFir,
      town.grid.nearestWalkable(
        point(middle.x + Math.cos(angle) * r, middle.y + Math.sin(angle) * r * 0.8),
      ),
      kinds[i % kinds.length],
    );
  }
  setShare(town, 1);
  // The band bunches round Odin before the walk.
  for (let i = 0; i < 240; ++i) town.advance(dt);
  let searches = 0;
  const path = town.grid.path.bind(town.grid);
  town.grid.path = (...args: Parameters<typeof path>) => (++searches, path(...args));
  // Screen ways: right, then up (a turn), then down (a reversal), then a stop.
  const legs: { name: string; way: Point; ticks: number }[] = [
    { name: 'set out', way: point(1, 0), ticks: 180 },
    { name: 'turn', way: point(0, -1), ticks: 180 },
    { name: 'reversal', way: point(0, 1), ticks: 180 },
  ];
  const members = () => town.folk.filter((p) => town.band.has(p.id));
  const result: Run = {
    legs: [],
    settled: { mean: 0, most: 0, walking: 0 },
    searches: 0,
    hash: '',
  };
  for (const leg of legs) {
    const ws = unproject(leg.way.x, leg.way.y),
      span = Math.hypot(ws.x, ws.y),
      way = point(ws.x / span, ws.y / span);
    const band = members(),
      detour = new Map<number, number>(),
      aligned = new Map<number, number>(),
      walked = new Map<number, number>(),
      streak = new Map<number, number>();
    for (let i = 0; i < leg.ticks; ++i) {
      steerOdin(town, leg.way);
      const o0 = { ...odin.position },
        before = new Map(band.map((p) => [p.id, { ...p.position }]));
      town.advance(dt);
      const odinStep = distance(o0, odin.position);
      if (process.env.TRACE && i % 30 === 0) {
        const gaps = band.map((p) => distance(p.position, odin.position));
        const acts = new Map<string, number>();
        for (const p of band)
          acts.set(
            `${p.activity}/${p.task}/${p.ordered ? 'o' : '-'}/${p.path.length}`,
            (acts.get(`${p.activity}/${p.task}/${p.ordered ? 'o' : '-'}/${p.path.length}`) ?? 0) +
              1,
          );
        console.log(
          leg.name,
          i,
          `odin ${f2(odinStep / dt)} t/s`,
          `gap mean ${f2(mean(gaps))} max ${f2(Math.max(...gaps))}`,
          town.band.streaming,
          [...acts].join(' '),
        );
      }
      for (const p of band) {
        const a = before.get(p.id)!,
          sx = p.position.x - a.x,
          sy = p.position.y - a.y,
          len = Math.hypot(sx, sy);
        // Motion relative to Odin: nothing for one who simply moves with him.
        walked.set(
          p.id,
          (walked.get(p.id) ?? 0) +
            Math.hypot(sx - (odin.position.x - o0.x), sy - (odin.position.y - o0.y)),
        );
        if (aligned.has(p.id)) continue;
        // His way is the way he actually went this tick.
        const d =
            odinStep > 0
              ? point((odin.position.x - o0.x) / odinStep, (odin.position.y - o0.y) / odinStep)
              : way,
          along = sx * d.x + sy * d.y,
          aside = Math.abs(sx * d.y - sy * d.x);
        detour.set(p.id, (detour.get(p.id) ?? 0) + aside + Math.max(0, -along));
        // Going his way: most of its step along his, at a fair share of his pace, for a tenth of a second.
        const going = along >= 0.8 * len && len >= 0.3 * odinStep && odinStep > 0;
        const s = going ? (streak.get(p.id) ?? 0) + 1 : 0;
        streak.set(p.id, s);
        if (s >= 6) aligned.set(p.id, (i - 5) * dt);
      }
    }
    result.legs.push({
      name: leg.name,
      detour: band.map((p) => detour.get(p.id) ?? 0),
      aligned: band.map((p) => aligned.get(p.id) ?? leg.ticks * dt),
      extra: band.map((p) => walked.get(p.id) ?? 0),
    });
  }
  const walkSearches = searches;
  steerOdin(town, point(), false);
  // The stop: how long until everyone stands, and how near Odin.
  // A second and a half after the stop: how many still walk, and how near Odin the crowd stands.
  let gaps: number[] = [],
    walking = 0;
  for (let i = 0; i < 90; ++i) town.advance(dt);
  gaps = members().map((p) => distance(p.position, odin.position));
  walking = members().filter((p) => p.moving()).length;
  result.settled = {
    mean: gaps.reduce((a, b) => a + b, 0) / gaps.length,
    most: Math.max(...gaps),
    walking,
  };
  result.searches = walkSearches;
  result.stopSearches = searches - walkSearches;
  result.hash = members()
    .map((p) => `${p.position.x.toFixed(4)},${p.position.y.toFixed(4)}`)
    .join(';');
  return result;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const f2 = (x: number) => x.toFixed(2);
const counts = process.argv
  .slice(2)
  .map(Number)
  .filter((n) => n > 0);
for (const count of counts.length ? counts : [12, 40]) {
  const r = run(count),
    again = run(count);
  console.log(
    `band of ${count}${r.hash === again.hash ? ' (deterministic)' : ' (NOT deterministic)'}`,
  );
  for (const leg of r.legs)
    console.log(
      `  ${leg.name.padEnd(9)} sideways/back before going his way: mean ${f2(mean(leg.detour))} max ${f2(Math.max(...leg.detour))} tiles; ` +
        `goes his way after mean ${f2(mean(leg.aligned))} max ${f2(Math.max(...leg.aligned))} s; ` +
        `walked relative to Odin mean ${f2(mean(leg.extra))} max ${f2(Math.max(...leg.extra))} tiles`,
    );
  console.log(
    `  stop      1.5 s after it ${r.settled.walking} of ${count} still walk; mean gap to Odin ${f2(r.settled.mean)} max ${f2(r.settled.most)} tiles`,
  );
  console.log(`  path searches while he walks ${r.searches}, after the stop ${r.stopSearches}`);
}
