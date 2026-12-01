// A quiet settlement of 30 tree children (12 workers, 18 of the fighting kinds) round six tents and a campfire, played
// through the days of battle: at each quiet night (the field clear) how many stand within 3 tiles of a fire, how many
// are inside a home, how many workers are at work; then a group of raiders sent at the settlement in the quiet, and how
// soon the fighting kinds take it up. `node studies/idle-home/run.mjs quiet [seed ...]`
import { Structure } from '../../packages/engine/src/building-catalog';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { distance, type Point } from '../../packages/engine/src/geometry';
import { playArea } from '../../packages/engine/src/play-area';
import { ensureOdin, newOdinTown } from '../../packages/engine/src/odin-player';
import { roundOutlook } from '../../packages/engine/src/raid-rounds';
import { Activity } from '../../packages/engine/src/person';
import { isSprout, makeSprout } from '../../packages/engine/src/sprouts';
import { sitsIdle } from '../../packages/engine/src/unit-leisure';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { isFighterType, type UnitType } from '../../packages/engine/src/unit-types';

const seeds = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
for (const seed of seeds.length ? seeds : [5, 11]) {
  const t = newOdinTown(seed);
  ensureOdin(t);
  const odin = t.folk[0], S = Structure;
  const camp = t.grid.nearestWalkable(t.world.camp());
  const list = [S.Tent, S.Tent, S.Campfire, S.Tent, S.Tent, S.Tent, S.Tent];
  for (let i = 0, placed = 0; i < 1500 && placed < list.length; ++i) {
    const r = 3 + 7 * Math.sqrt(i / 1500);
    if (t.place(list[placed], { x: camp.x + Math.cos(i * 2.39996) * r, y: camp.y + Math.sin(i * 2.39996) * r }, 0)) placed++;
  }
  for (const b of t.placed) b.progress = 1;
  for (const id of ['homes', 'type:warrior', 'type:archer', 'type:mage', 'type:breaker'])
    t.told.push(`perk:${id.includes(':') ? id : `set:${id}`}`);
  const kinds: UnitType[] = ['worker', 'warrior', 'archer', 'worker', 'breaker', 'mage', 'warrior', 'worker', 'archer', 'warrior'];
  for (let i = 0; i < 30; ++i) {
    const spread = 2 + 0.45 * Math.sqrt(i);
    makeSprout(t, i % 2, t.grid.nearestWalkable({ x: camp.x + Math.cos(i * 2.4) * spread, y: camp.y + Math.sin(i * 2.4) * spread }), kinds[i % kinds.length]);
  }
  ++t.changes;
  const fires = t.placed.filter((b) => b.kind === S.Campfire).map((b) => b.center);
  const kids = () => t.folk.filter((p) => isSprout(p) && p.health > 0);
  const near = (at: Point) => fires.some((f) => distance(f, at) <= 3);
  const quiet = { ground: 0, walking: 0, n: 0, fire: 0, inside: 0, sat: 0, workers: 0, working: 0, fighters: 0, alive: 0 };
  let tested = false;
  const response: string[] = [];
  const dt = 0.1;
  for (let i = 0; i < 9000; ++i) {
    t.advance(dt);
    if (odin.health < 0.6) odin.health = 1;
    const o = roundOutlook(t);
    if (i % 10 || o?.phase !== 'night' || o.left > 0 || o.since < 8) continue;
    const all = kids();
    ++quiet.n;
    quiet.alive += all.length;
    quiet.fire += all.filter((p) => !p.inside && near(p.position)).length;
    quiet.inside += all.filter((p) => p.inside).length;
    quiet.sat += all.filter((p) => p.campfireRest >= 0).length;
    quiet.ground += all.filter((p) => sitsIdle(t, p)).length;
    quiet.walking += all.filter((p) => !p.inside && p.moving()).length;
    const workers = all.filter((p) => !isFighterType(p));
    quiet.workers += workers.length;
    quiet.working += workers.filter((p) => p.task !== Activity.Idle).length;
    quiet.fighters += all.length - workers.length;
    if (!tested && o.since > 20 && (o.wait ?? 0) > 25) {
      tested = true;
      // A group sent at the settlement from 12 tiles toward the way in.
      const area = playArea(t.world), gate = area.entries[area.way].gate;
      const group = sendRanks(t, area.way, [MonsterRank.Grunt, MonsterRank.Grunt, MonsterRank.Grunt, MonsterRank.Grunt, MonsterRank.Grunt, MonsterRank.Grunt]);
      const dir = { x: gate.x - camp.x, y: gate.y - camp.y }, len = Math.hypot(dir.x, dir.y);
      group.forEach((m, k) => { m.position = t.grid.nearestWalkable({ x: camp.x + (dir.x / len) * (10 + k * 0.3), y: camp.y + (dir.y / len) * (10 + k * 0.3) }); m.path = []; });
      const start = t.time;
      let first = -1, arrived = -1, seen = -1;
      for (let k = 0; k < 400; ++k) {
        t.advance(dt);
        const homes = t.placed.filter((b) => b.kind === S.Tent).map((b) => b.center);
        if (arrived < 0 && group.some((m) => m.health > 0 && homes.some((h) => distance(h, m.position) < 6))) arrived = t.time;
        if (seen < 0 && group.some((m) => m.health > 0 && kids().some((p) => !p.inside && distance(p.position, m.position) < 5))) seen = t.time;
        const engaged = kids().filter((p) => isFighterType(p) && (p.activity === Activity.Fighting || p.swing)).length;
        if (first < 0 && engaged) first = t.time;
        if (k === 50 || k === 100) response.push(`${(t.time - start).toFixed(0)} s: ${engaged} fighting, ${kids().filter((p) => p.inside).length} inside`);
        if (group.every((m) => m.health <= 0)) { response.push(`all felled at ${(t.time - start).toFixed(1)} s`); break; }
      }
      response.unshift(`raiders within 5 tiles of a child at ${(seen - start).toFixed(1)} s, near a home at ${(arrived - start).toFixed(1)} s, first fighter engaged at ${(first - start).toFixed(1)} s`);
      const after = t.time;
      for (let k = 0; k < 150; ++k) t.advance(dt);
      const w = kids().filter((p) => !isFighterType(p));
      response.push(`15 s after: ${w.filter((p) => p.task !== Activity.Idle).length}/${w.length} workers at work (${(t.time - after).toFixed(0)} s)`);
    }
  }
  const avg = (v: number) => (quiet.n ? (v / quiet.n).toFixed(1) : '-');
  console.log(`seed ${seed}: ${quiet.n} quiet samples, alive ${avg(quiet.alive)}: within 3 tiles of a fire ${avg(quiet.fire)}, sitting at a fire ${avg(quiet.sat)}, sitting on the ground ${avg(quiet.ground)}, walking ${avg(quiet.walking)}, inside ${avg(quiet.inside)}, workers at work ${avg(quiet.working)}/${avg(quiet.workers)}`);
  for (const line of response) console.log('  ' + line);
}
