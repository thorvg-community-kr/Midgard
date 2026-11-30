// The ways in: where each entry's mouth lies against what the widest views show from inside the play area, how long
// the way from it is, and how the real stream falls on the entries and walks in over twenty minutes.
// Writes ways-in-<ENTRY_TAG>.md and .json under ENTRY_OUT.
// ENTRY_SEEDS=5,11,42 ENTRY_MINUTES=20 ENTRY_TAG=after npx vitest run --config studies/defence/vitest.config.ts studies/defence/entries.test.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout } from '../../packages/engine/src/sprouts';
import { inPlay, playArea, type PlayArea } from '../../packages/engine/src/play-area';
import { distance, point, project, type Point } from '../../packages/engine/src/geometry';
import { groupEntry } from '../../packages/engine/src/gate-progression';
import { raidAim } from '../../packages/engine/src/monster-navigation';
import { thoughtName } from '../../packages/engine/src/thought-names';
import { gameMinutes } from '../../packages/engine/src/raid-progression';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { viewLean } from '../../apps/web/src/native/view-lean';
import type { Monster } from '../../packages/engine/src/person';
import type { Town } from '../../packages/engine/src/town';

const out = process.env.ENTRY_OUT ?? 'artifacts/refactor/codex-incremental/defence/entries';
const seeds = (process.env.ENTRY_SEEDS ?? '5,11,42').split(',').map(Number);
const minutes = Number(process.env.ENTRY_MINUTES ?? 20);
mkdirSync(out, { recursive: true });

// The widest views: desktop 1440x900 and a phone 390x844 (`widestZoom`), as `odin-controls.ts` aims them.
const minZoom = Math.fround(12 / Math.pow(1.12, 14));
const views = [
  { name: 'desktop', w: 1440, h: 900, zoom: minZoom },
  { name: 'phone', w: 390, h: 844, zoom: Math.fround(minZoom * (390 / 900)) },
  // Wider than the views the mouths are kept out of: told, not ruled.
  { name: '1920x1080', w: 1920, h: 1080, zoom: minZoom },
];
/** The screen boxes (world px) the widest views can show with Odin anywhere in play. */
function viewBoxes(area: PlayArea): { name: string; boxes: number[][] }[] {
  return views.map((view) => {
    const half = { w: view.w / 2 / view.zoom, h: view.h / 2 / view.zoom }, boxes: number[][] = [];
    for (let y = area.box.top; y < area.box.bottom; ++y)
      for (let x = area.box.left; x < area.box.right; ++x) {
        if (!area.inside[y * area.width + x]) continue;
        const at = point(x + 0.5, y + 0.5), p = project(at.x, at.y), lean = viewLean(area, at, half),
          cx = p.x + lean.x, cy = p.y - 32 + lean.y;
        boxes.push([cx - half.w, cy - half.h, cx + half.w, cy + half.h]);
      }
    return { name: view.name, boxes };
  });
}
/** True where a figure standing at `at` (24 px wide, 32 tall above its feet) shows in any of the boxes. */
function shows(boxes: number[][], at: Point): boolean {
  const p = project(at.x, at.y);
  return boxes.some(([l, t, r, b]) => p.x + 12 > l && p.x - 12 < r && p.y + 4 > t && p.y - 32 < b);
}

interface Track { born: number; entry: number; group: number; rank: MonsterRank; shore: boolean; rim?: number; at?: number; crossed?: number; where?: Point; outside?: Point; last: Point; still: number; kind: string }

function stepsBetween(town: Town, from: Point, to: Point): number {
  town.afield = true;
  try {
    const path = town.grid.path(from, to, true);
    let length = 0;
    for (let i = 1; i < path.length; ++i) length += distance(path[i - 1], path[i]);
    return path.length ? Math.round(length * 10) / 10 : -1;
  } finally {
    town.afield = false;
  }
}

it('measures the ways in', () => {
  const report: string[] = [];
  const all: Record<string, unknown> = {};
  for (const seed of seeds) {
    const town = newOdinTown(seed), odin = odinOf(town)!, camp = town.world.camp(), area = playArea(town.world);
    const boxes = viewBoxes(area);
    report.push(`\n## Seed ${seed}\n`);
    const statics = area.entries.map((entry, i) => {
      const seen = boxes.filter((v) => shows(v.boxes, entry.mouth)).map((v) => v.name);
      return {
        entry: i, width: entry.width, gate: entry.gate, mouth: entry.mouth,
        mouthToGate: stepsBetween(town, entry.mouth, entry.gate),
        gateToShore: area.shore ? stepsBetween(town, entry.gate, area.shore) : -1,
        seen,
      };
    });
    // The rim's stretches as the play area finds them, each named by the entry whose gate lies on it.
    const W = area.width, rim = new Int32Array(W * area.height).fill(-1);
    town.afield = true;
    const open = town.grid;
    town.afield = false;
    const isRim = (x: number, y: number) => !area.inside[y * W + x] && open.cost(x, y) > 0 &&
      [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => area.inside[(y + dy) * W + x + dx] && open.cost(x + dx, y + dy) > 0);
    const q = area.entries.map((entry, k) => {
      const cell = Math.floor(entry.gate.y) * W + Math.floor(entry.gate.x);
      rim[cell] = k;
      return cell;
    });
    for (let i = 0; i < q.length; ++i)
      for (let dy = -1; dy <= 1; ++dy)
        for (let dx = -1; dx <= 1; ++dx) {
          const x = (q[i] % W) + dx, y = Math.floor(q[i] / W) + dy, n = y * W + x;
          if (rim[n] < 0 && isRim(x, y)) { rim[n] = rim[q[i]]; q.push(n); }
        }
    const stretchOf = (p?: Point): number => {
      if (!p) return -1;
      let pick = -1, gap = Infinity;
      for (let dy = -2; dy <= 2; ++dy)
        for (let dx = -2; dx <= 2; ++dx) {
          const x = Math.floor(p.x) + dx, y = Math.floor(p.y) + dy, k = rim[y * W + x];
          if (k >= 0 && Math.hypot(dx, dy) < gap) { gap = Math.hypot(dx, dy); pick = k; }
        }
      return pick;
    };
    for (let i = 0; i < 3; ++i) makeSprout(town, 0, town.grid.nearestWalkable(point(camp.x + 1 + i, camp.y + 1)));
    // Every group the stream sends: its number, its entry, its minute and how many it brought.
    const groups: { group: number; entry: number; minute: number; size: number }[] = [];
    const send = town.sendPack.bind(town);
    town.sendPack = (gate: number, gap?: number, least?: number) => {
      const group = town.raidCount, entry = groupEntry(town, group), minute = Math.floor(gameMinutes(town)),
        before = town.beasts.length, sent = send(gate, gap, least);
      groups.push({ group, entry, minute, size: sent });
      for (const beast of town.beasts.slice(before))
        tracks.set(beast, {
          born: town.time, entry, group, rank: beast.rank, shore: !!raidAim(beast) && 'shore' in raidAim(beast)!,
          last: { ...beast.position }, still: town.time, kind: thoughtName(town.world.dungeons(), beast),
        });
      return sent;
    };
    const tracks = new Map<Monster, Track>(), done: Track[] = [], stuck: (Track & { where: Point })[] = [];
    const ticks = minutes * 600;
    for (let t = 0; t < ticks; ++t) {
      odin.health = 1;
      odin.downedAt = -1;
      town.advance(0.1);
      for (const [beast, track] of tracks) {
        if (beast.health <= 0 || !town.beasts.includes(beast)) {
          tracks.delete(beast);
          done.push(track);
          continue;
        }
        if (!inPlay(town.world, beast.position)) track.outside = { ...beast.position };
        if (distance(beast.position, track.last) > 1) { track.last = { ...beast.position }; track.still = town.time; }
        if (track.rim === undefined && inPlay(town.world, beast.position)) {
          track.rim = town.time - track.born;
          track.crossed = stretchOf(track.outside);
          track.where = { x: Math.round(beast.position.x * 10) / 10, y: Math.round(beast.position.y * 10) / 10 };
        }
        const arrived = track.shore ? !!area.shore && distance(beast.position, area.shore) <= 2.5 : track.rim !== undefined;
        if (arrived) {
          if (track.shore) track.at = town.time - track.born;
          // Measured: out of the way, so the stream is not held back by its cap of raiders afield.
          town.beasts.splice(town.beasts.indexOf(beast), 1);
          tracks.delete(beast);
          done.push(track);
        } else if (!inPlay(town.world, beast.position) && town.time - track.still > 20) {
          stuck.push({ ...track, where: { x: Math.round(beast.position.x * 10) / 10, y: Math.round(beast.position.y * 10) / 10 } });
          town.beasts.splice(town.beasts.indexOf(beast), 1);
          tracks.delete(beast);
        }
      }
    }
    const entries = statics.map((s) => {
      const mine = done.filter((d) => d.entry === s.entry), plain = mine.filter((d) => d.rank === MonsterRank.Grunt);
      const rims = plain.filter((d) => d.rim !== undefined).map((d) => d.rim!), shores = plain.filter((d) => d.at !== undefined).map((d) => d.at!);
      const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);
      const perMinute = Array.from({ length: minutes }, (_, m) => groups.filter((g) => g.entry === s.entry && g.minute === m));
      return {
        ...s,
        kinds: [...new Set(mine.map((d) => d.kind))],
        rimMedian: median(rims), rimSlowest: rims.length ? Math.max(...rims) : NaN,
        shoreMedian: median(shores), shoreSlowest: shores.length ? Math.max(...shores) : NaN,
        groups: perMinute.map((g) => g.length), raiders: perMinute.map((g) => g.reduce((n, x) => n + x.size, 0)),
        stuck: stuck.filter((x) => x.entry === s.entry).length,
        crossings: mine.filter((d) => d.where).slice(0, 40).map((d) => d.where),
        ownGate: mine.filter((d) => d.crossed !== undefined).length ? mine.filter((d) => d.crossed === s.entry).length / mine.filter((d) => d.crossed !== undefined).length : NaN,
      };
    });
    all[seed] = { entries, stuck, groups: groups.length };
    report.push('| entry | width | mouth to gate | gate to shore | mouth seen by | kinds | plain to rim (median / slowest s) | plain to shore (median / slowest s) | stuck | in by its own gate |');
    report.push('|---|---|---|---|---|---|---|---|---|---|');
    for (const e of entries)
      report.push(`| ${e.entry} | ${e.width} | ${e.mouthToGate} | ${e.gateToShore} | ${e.seen.join(', ') || 'none'} | ${e.kinds.join(', ')} | ${e.rimMedian.toFixed(1)} / ${e.rimSlowest.toFixed(1)} | ${e.shoreMedian.toFixed(1)} / ${e.shoreSlowest.toFixed(1)} | ${e.stuck} | ${(e.ownGate * 100).toFixed(0)}% |`);
    report.push('\nGroups (raiders) a minute by entry:\n');
    report.push(`| minute | ${entries.map((e) => `entry ${e.entry}`).join(' | ')} |`);
    report.push(`|---|${entries.map(() => '---').join('|')}|`);
    for (let m = 0; m < minutes; ++m)
      report.push(`| ${m} | ${entries.map((e) => `${e.groups[m]} (${e.raiders[m]})`).join(' | ')} |`);
    // How it reads: the leading entry's share of each minute's raiders, minutes one entry took nearly all of
    // (70% or more), minutes poured evenly (the lead under 1.25 times an even share) and the longest run of minutes one
    // entry led with half or more.
    const leads = Array.from({ length: minutes }, (_, m) => {
      const counts = entries.map((e) => e.raiders[m]), total = counts.reduce((a, b) => a + b, 0) || 1, top = Math.max(...counts);
      return { entry: counts.indexOf(top), share: top / total };
    });
    let run = 0, longest = 0;
    leads.forEach((lead, m) => {
      run = lead.share >= 0.5 && m && leads[m - 1].entry === lead.entry && leads[m - 1].share >= 0.5 ? run + 1 : lead.share >= 0.5 ? 1 : 0;
      longest = Math.max(longest, run);
    });
    const alone = leads.filter((l) => l.share >= 0.7).length, even = leads.filter((l) => l.share < 1.25 / entries.length).length;
    (all[seed] as Record<string, unknown>).reads = { leads, alone, even, longest };
    report.push(`| all | ${entries.map((e) => `${e.groups.reduce((a, b) => a + b, 0)} (${e.raiders.reduce((a, b) => a + b, 0)})`).join(' | ')} |`);
  }
  for (const seed of seeds) {
    const r = (all[seed] as { reads: { leads: { entry: number; share: number }[]; alone: number; even: number; longest: number } }).reads;
    report.push(`\nSeed ${seed}: lead a minute ${r.leads.map((l) => `${l.entry}:${Math.round(l.share * 100)}%`).join(' ')}; ` +
      `minutes one entry took 70% or more: ${r.alone}; minutes poured evenly: ${r.even}; longest run one entry led with half or more: ${r.longest} min`);
  }
  const tag = process.env.ENTRY_TAG ?? 'now';
  writeFileSync(`${out}/ways-in-${tag}.md`, report.join('\n') + '\n');
  writeFileSync(`${out}/ways-in-${tag}.json`, JSON.stringify(all, null, 1));
});
