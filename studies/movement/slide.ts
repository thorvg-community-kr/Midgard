// How much of the crowd's motion is a push rather than a step, and how much of it is seen without feet (the user,
// 2026-12-02: "the crowd moves too much as if sliding ... In collision → resolving the collision"). Not a test: run by hand.
//   studies/movement/run.sh slide [--json out.json] [--seed 5] [--units 60] [--raiders 120]
// A painted formation of tree children at the neck of the way in walks to its places, then a horde of the stream meets it.
// Every number is per unit-second, in tiles a second unless it says otherwise. A tick is a frame (60 a second).
//   own:   what a unit's own walk moved it (its path, its steering)
//   push:  what the separation of bodies moved it (monsters: `separateBodies`; tree children: the room `separatePeople`
//          asks of a walker, which the walk then takes)
//   feetless: motion while the figure is not drawn walking (a tree child in a swing or a stroke; a monster in its idle or
//          blow, as `monsterFacing` tells it): the slide
//   aside:  for a walker drawn walking, the motion across the way it faces (its path), the sideways glide of a sheet
import { writeFileSync } from 'node:fs';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Activity, Monster, type Person } from '../../packages/engine/src/person';
import { point, tileHalfWidth, tileHalfHeight, type Point } from '../../packages/engine/src/geometry';
import { tickProbe } from '../../packages/engine/src/town-tick';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { navigationProbe, monsterAim, bodyRadius } from '../../packages/engine/src/monster-navigation';
import { roomProbe } from '../../packages/engine/src/child-walking';
import { monsterSize } from '../../packages/engine/src/monster-size';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { playArea } from '../../packages/engine/src/play-area';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { paintCells } from '../../packages/engine/src/formation-paint';
import { callRound } from '../../packages/engine/src/raid-rounds';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { beyond } from '../../packages/engine/src/gate-progression';
import { activeWorkStroke } from '../../packages/engine/src/work-stroke';
import { isSprout } from '../../packages/engine/src/sprouts';
import { monsterFacing, type MonsterFacing } from '../../packages/native-renderer/src/monster-facing';
import type { Town } from '../../packages/engine/src/town';

const args = process.argv.slice(2),
  flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; },
  seed = Number(flag('seed') ?? 5),
  units = Number(flag('units') ?? 60),
  raiders = Number(flag('raiders') ?? 120),
  dt = 1 / 60;
const screenLen = (x: number, y: number) => Math.hypot((x - y) * tileHalfWidth, (x + y) * tileHalfHeight);

setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((k) => [k, false])), rounds: true });
const town = newOdinTown(seed) as Town;
town.advance(dt);
const odin = odinOf(town)!,
  area = playArea(town.world),
  gate = area.entries[area.way]?.gate ?? area.entries[0].gate,
  home = town.world.camp(),
  neck = town.grid.nearestWalkable(point(home.x + (gate.x - home.x) * 0.45, home.y + (gate.y - home.y) * 0.45));
odin.position = town.grid.nearestWalkable(point(neck.x + (home.x - neck.x) * 0.3, neck.y + (home.y - neck.y) * 0.3));
// The units are born in a clump by the home, as a dawn's giving of life leaves them, then the formation is painted.
const kinds = ['warrior', 'warrior', 'breaker', 'archer', 'archer', 'mage'] as const;
for (let i = 0; i < units; ++i) {
  const at = point(home.x + ((i % 8) - 4) * 0.5, home.y + 1.5 + Math.floor(i / 8) * 0.5);
  makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(at), kinds[i % kinds.length]);
}
const along = Math.atan2(gate.y - home.y, gate.x - home.x), width = town.world.width();
(['warrior', 'breaker', 'archer', 'mage'] as const).forEach((kind, k) => {
  const back = k < 2 ? 0 : 1.2, side = k % 2 ? 5 : -5, cells: number[] = [];
  for (let i = 0; i < 10; ++i) {
    const x = neck.x - Math.cos(along) * back + Math.cos(along + Math.PI / 2) * (side + i - 5),
      y = neck.y - Math.sin(along) * back + Math.sin(along + Math.PI / 2) * (side + i - 5);
    cells.push(Math.floor(y) * width + Math.floor(x));
  }
  paintCells(town, kind, cells);
});
callRound(town);
// The horde: groups of the stream's make from the way in, sent at once so that 100+ meet the line together.
const ranks = (n: number, i0: number) => Array.from({ length: n }, (_, i) => ((i + i0) % 7 === 0 ? MonsterRank.Brute : (i + i0) % 3 === 0 ? MonsterRank.Plain : MonsterRank.Swarmer));
for (let sent = 0; sent < raiders; sent += 30) sendRanks(town, beyond, ranks(Math.min(30, raiders - sent), sent));

interface Sum { seconds: number; own: number; push: number; other: number; feetless: number; aside: number; backward: number; walkingMoved: number; pushedTicks: number; hardTicks: number; feetlessTicks: number; ticks: number }
const sum = (): Sum => ({ seconds: 0, own: 0, push: 0, other: 0, feetless: 0, aside: 0, backward: 0, walkingMoved: 0, pushedTicks: 0, hardTicks: 0, feetlessTicks: 0, ticks: 0 });
const phases = { form: { children: sum(), monsters: sum() }, battle: { children: sum(), monsters: sum() } };
const perSecond: { t: number; childPush: number; childOwn: number; childFeetless: number; monPush: number; monOwn: number; monFeetless: number; monAside: number; afield: number; inFight: number }[] = [];

let marks = new Map<string, Map<number, Point>>();
const markBeasts = (part: string) => marks.set(part, new Map(town.beasts.map((m) => [m.id, { ...m.position }])));
const markPeople = (part: string) => marks.set(part, new Map(town.folk.map((p) => [p.id, { ...p.position }])));
tickProbe.lap = (part) => { if (part === 'start') { markBeasts('start'); markPeople('startPeople'); } };
navigationProbe.separating = () => markBeasts('moved');
navigationProbe.separated = () => markBeasts('separated');
const rooms = new Map<number, Point>();
roomProbe.took = (p, x, y) => rooms.set(p.id, point(x, y));
const facings = new Map<number, MonsterFacing>();
const tickCost: number[] = [];
let deepPairs = 0, pairSamples = 0;
// Bodies sunk deep into each other (gap under 60% of the two radii): a pile.
const piles = () => {
  const live = town.beasts.filter((m) => m.health > 0 && m.raider);
  for (let i = 0; i < live.length; ++i) for (let j = i + 1; j < live.length; ++j) {
    const r = (bodyRadius(live[i].rank) * monsterSize(town, live[i]) + bodyRadius(live[j].rank) * monsterSize(town, live[j])) * 0.6;
    if (Math.abs(live[i].position.x - live[j].position.x) < r && Math.hypot(live[i].position.x - live[j].position.x, live[i].position.y - live[j].position.y) < r) ++deepPairs;
  }
  ++pairSamples;
};
const seconds = Number(flag('seconds') ?? 50), formSeconds = 8;
let bucket = { childPush: 0, childOwn: 0, childFeetless: 0, monPush: 0, monOwn: 0, monFeetless: 0, monAside: 0 };
for (let tick = 0; tick < seconds * 60; ++tick) {
  marks = new Map();
  rooms.clear();
  const began = performance.now();
  town.advance(dt);
  tickCost.push(performance.now() - began);
  const phase = tick < formSeconds * 60 ? phases.form : phases.battle;
  const start = marks.get('start')!, startPeople = marks.get('startPeople')!, moved = marks.get('moved'), separated = marks.get('separated');
  for (const p of town.folk) {
    if (!isSprout(p) || p.health <= 0 || p.inside) continue;
    const a = startPeople.get(p.id);
    if (!a) continue;
    const s = phase.children, total = screenLen(p.position.x - a.x, p.position.y - a.y) * 60;
    // The walk took its velocity with the room in it: its share of the step is the room's share of the velocity.
    const room = rooms.get(p.id), roomSpeed = room ? screenLen(room.x, room.y) : 0;
    const share = room && total > 0 ? Math.min(1, roomSpeed / Math.max(roomSpeed, total)) : 0;
    s.seconds += dt; ++s.ticks;
    s.push += total * share * dt; s.own += total * (1 - share) * dt;
    if (share > 0.05 && total > 1) ++s.pushedTicks;
    bucket.childPush += total * share * dt; bucket.childOwn += total * (1 - share) * dt;
    // Moved with no way to walk (a fighter shuffled to its place in a ring, a shove): drawn walking, but no path.
    if (!p.path.length && total > 0.6) { s.other += total * dt; }
    const posed = (p.swing && town.time < p.swing.end) || activeWorkStroke(p, town.time);
    if (posed && total > 0.6) { s.feetless += total * dt; ++s.feetlessTicks; bucket.childFeetless += total * dt; }
  }
  for (const m of town.beasts) {
    if (m.health <= 0 || !m.raider) continue;
    const a = start.get(m.id), b = moved?.get(m.id), c = separated?.get(m.id);
    if (!a) continue;
    const s = phase.monsters, b2 = b ?? a, c2 = c ?? b2;
    const own = screenLen(b2.x - a.x, b2.y - a.y) * 60, push = screenLen(c2.x - b2.x, c2.y - b2.y) * 60,
      other = screenLen(m.position.x - c2.x, m.position.y - c2.y) * 60, total = screenLen(m.position.x - a.x, m.position.y - a.y) * 60;
    s.seconds += dt; ++s.ticks;
    s.own += own * dt; s.push += push * dt; s.other += other * dt;
    if (push > 1) ++s.pushedTicks;
    if (push > 20) ++s.hardTicks;
    bucket.monPush += push * dt; bucket.monOwn += own * dt;
    let f = facings.get(m.id);
    if (!f) facings.set(m.id, (f = { facing: 1, last: { ...a } }));
    const drawn = monsterFacing(f, m, town.time, monsterAim(town, m));
    if (!drawn.walking && total > 0.6) { s.feetless += total * dt; ++s.feetlessTicks; bucket.monFeetless += total * dt; }
    if (drawn.walking && total > 0.6) {
      // The way it faces is its path's; across it is a glide.
      const next = m.path.find((q) => Math.hypot(q.x - m.position.x, q.y - m.position.y) > 0.05);
      if (next) {
        const hx = next.x - a.x, hy = next.y - a.y, hl = Math.hypot(hx, hy) || 1, dx = m.position.x - a.x, dy = m.position.y - a.y;
        const across = Math.abs(dx * -hy / hl + dy * hx / hl), ahead = (dx * hx + dy * hy) / hl;
        // Drawn walking forward while it goes back: a moonwalk.
        if (ahead < 0) s.backward += screenLen((hx / hl) * -ahead, (hy / hl) * -ahead) * 60 * dt;
        const asideSpeed = screenLen(-hy / hl * across, hx / hl * across) * 60;
        s.aside += asideSpeed * dt; bucket.monAside += asideSpeed * dt;
      }
      s.walkingMoved += total * dt;
    }
  }
  if (tick % 10 === 0) piles();
  if ((tick + 1) % 60 === 0) {
    perSecond.push({ t: (tick + 1) / 60, ...bucket, afield: town.beasts.filter((m) => m.health > 0).length,
      inFight: town.folk.filter((p) => isSprout(p) && p.health > 0 && p.activity === Activity.Fighting).length });
    bucket = { childPush: 0, childOwn: 0, childFeetless: 0, monPush: 0, monOwn: 0, monFeetless: 0, monAside: 0 };
  }
}
tickProbe.lap = null;
navigationProbe.separating = navigationProbe.separated = null;
roomProbe.took = null;

const per = (s: Sum) => ({
  'unit-seconds': +s.seconds.toFixed(1),
  'own px/s': +(s.own / s.seconds).toFixed(2),
  'push px/s': +(s.push / s.seconds).toFixed(2),
  'push share': +(s.push / Math.max(1e-9, s.own + s.push + s.other)).toFixed(3),
  'other px/s': +(s.other / s.seconds).toFixed(2),
  'feetless px/s': +(s.feetless / s.seconds).toFixed(3),
  'feetless ticks %': +((100 * s.feetlessTicks) / Math.max(1, s.ticks)).toFixed(2),
  'pushed ticks %': +((100 * s.pushedTicks) / Math.max(1, s.ticks)).toFixed(2),
  'hard push ticks % (>20 px/s)': +((100 * s.hardTicks) / Math.max(1, s.ticks)).toFixed(2),
  'aside share of walking': +(s.aside / Math.max(1e-9, s.walkingMoved)).toFixed(3),
  'backward share of walking': +(s.backward / Math.max(1e-9, s.walkingMoved)).toFixed(3),
});
const sorted = [...tickCost].sort((a, b) => a - b), q = (k: number) => sorted[Math.floor(k * (sorted.length - 1))];
const result = {
  seed, units, raiders, seconds,
  form: { children: per(phases.form.children), monsters: per(phases.form.monsters) },
  battle: { children: per(phases.battle.children), monsters: per(phases.battle.monsters) },
  tick: { median: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), worst: +q(1).toFixed(2) },
  'deep monster pairs per sample': +(deepPairs / Math.max(1, pairSamples)).toFixed(2),
  felled: town.chronicle.monstersSlain,
  lost: units - town.folk.filter((p) => isSprout(p) && p.health > 0).length,
  perSecond,
};
console.log(JSON.stringify({ ...result, perSecond: undefined }, null, 1));
const out = flag('json');
if (out) writeFileSync(out, JSON.stringify(result, null, 1));
void Monster;
void ({} as Person);
