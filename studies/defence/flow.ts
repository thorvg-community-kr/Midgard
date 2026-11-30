// The flow of the defence with the scripted player of `studies/play`: minute by minute the enemies in view and in the
// play area, kills, levels, tree children made and buildings finished, Odin's lowest health; and every stretch longer
// than `--stall` seconds (20) in which nothing grows (no level, no unit made, no building finished) with what held
// growth back in it. Also how long a site waited for a material the stores held.
// `node studies/defence/run.mjs flow [seed ...] [--minutes=N] [--stall=S] [--marks] [--log]`
//
// Level gaps by window: the median and longest gap between levels for the levels that fall within a minute either side
// of minutes 1, 5, 10, 20 and 40 (minute 1: from 0:00 to 2:00). Mana waits: seconds in which a tree could be given life
// and there was room, but not the mana. The slowest step of the world's tick (one `town.advance` of a tenth of a
// second) and the minute it fell in.
//
// In view: raiders alive within a desktop window of 1440x900 at the play zoom round Odin. A new game asks for zoom 1.4
// and the view clamps it to its widest, 12 / 1.12^14 = 2.455 (`GameAppState.minZoom`), so the window is 720 / 2.455 =
// 293 world pixels either side of him and 183 above and below a point 32 pixels over his feet (the follow's aim),
// without the lean toward the rim.
import { Structure } from '../../packages/engine/src/building-catalog';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { project } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { enoughMana } from '../../packages/engine/src/odin-mana';
import { inPlay, playArea } from '../../packages/engine/src/play-area';
import { canGiveLife, isSprout, sproutRoomLeft } from '../../packages/engine/src/sprouts';
import { TownState } from '../../packages/engine/src/town-state';
import { dangerNear } from '../../packages/engine/src/town-tick';
import { Mode } from '../../packages/engine/src/behaviour-state';
import { Activity, TreeWorkKind } from '../../packages/engine/src/person';
import { Product } from '../../packages/engine/src/building-catalog';
import { distance } from '../../packages/engine/src/geometry';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 10),
  stallAt = Number(flag('stall') ?? 20),
  who = args.includes('--who'),
  dt = 0.1,
  zoom = 12 / 1.12 ** 14,
  half = { x: 720 / zoom, y: 450 / zoom };

interface Minute { view: number; viewMost: number; best: number; levelGap: number; inPlay: number; kills: number; levels: number; made: number; built: number; odinLow: number; level: number; kids: number }
type Cause = 'no mana' | 'no room' | 'no tree' | 'no wood/stone' | 'no site' | 'few kills' | 'Odin hurt';

/** Who was meant to bring a waiting site its material: its crew, Odin, and what the free tree children are about. */
function whoLine(town: TownState, b: TownState['placed'][number], now: number, waited: number): string {
  const odin = odinOf(town)!, door = b.door(), act = (p: { activity: number }) => Activity[p.activity];
  const crew = town.folk.filter((p) => p.health > 0 && ((p.task === Activity.Building && p.taskSite === b.id) || (p.supplyTarget === b.id && !p.supplyRoad)));
  const kids = town.folk.filter((p) => isSprout(p) && p.health > 0), free = kids.filter((p) => !town.band.has(p.id));
  const near = free.filter((p) => distance(p.position, door) <= 20);
  const tally = new Map<string, number>();
  for (const p of near) tally.set(`${act(p)}/${Activity[p.task]}`, (tally.get(`${act(p)}/${Activity[p.task]}`) ?? 0) + 1);
  return `  ${clock(now)} ${Structure[b.kind]}#${b.id} waited ${waited.toFixed(0)}s lacks w${b.materials.missing(Product.Wood)} s${b.materials.missing(Product.Stone)} progress ${b.progress.toFixed(2)} odin ${distance(odin.position, door).toFixed(1)} tiles; ` +
    `crew ${crew.map((p) => `${p.id}:${act(p)}/${Activity[p.task]} c${p.carrying} ${distance(p.position, door).toFixed(1)}t`).join(' ') || 'none'}; ` +
    `kids ${kids.length} band ${kids.length - free.length}; free within 20: ${[...tally].map(([k, n]) => `${k} ${n}`).join(', ')}`;
}
const pad = (v: number | string, n: number) => String(v).padStart(n);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function playSeed(seed: number) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), odin = odinOf(town)!, area = playArea(town.world);
  const rows: Minute[] = [], stalls: { from: number; to: number; causes: string }[] = [];
  const blank = (): Minute => ({ view: 0, viewMost: 0, best: 0, levelGap: 0, inPlay: 0, kills: 0, levels: 0, made: 0, built: 0, odinLow: 1, level: 0, kids: 0 });
  let row = blank(), samples = 0, level = odin.level, slain = 0, grewAt = 0, levelAt = 0;
  const gaps: number[] = [], levelTimes: { at: number; gap: number }[] = [];
  let manaWaits = 0, manaWaitsEarly = 0, slowest = 0, slowestAt = 0;
  let living = new Set<number>(), finished = new Set<number>();
  // Causes counted each second since the last growth.
  let causes = new Map<Cause, number>(), seconds = 0;
  // Sites lacking a material the stores hold: since when, by site.
  const whoLog: string[] = [];
  // Loads on the ground: when each was first seen, whether Odin stood within his draw reach of it then, and how long it lay.
  const lying = new Map<number, { since: number; near: boolean; stump: boolean; amount: number }>(), lay: { took: number; near: boolean; stump: boolean; amount: number; rotted: boolean }[] = [];
  let groundMost = 0, groundSum = 0, odinFelled = 0, lastSerial = -1n;
  const waiting = new Map<number, { since: number; what: string }>(), waits: { took: number; what: string }[] = [];
  const trees: number[] = [];
  for (let cell = 0; cell < area.inside.length; ++cell) if (area.inside[cell]) trees.push(cell);
  const t0 = town.time, steps = Math.round((minutes * 60) / dt);
  for (let t = 1; t <= steps; ++t) {
    const began = performance.now();
    town.advance(dt);
    const took = performance.now() - began;
    if (took > slowest) { slowest = took; slowestAt = town.time - t0; }
    app.dispatchWork();
    play.step(dt);
    const now = town.time - t0;
    for (const e of town.timberEvents)
      if (e.serial > lastSerial) { lastSerial = e.serial; if (e.person === odin.id && (e.kind === TreeWorkKind.Fall || e.kind === TreeWorkKind.Shatter)) ++odinFelled; }
    let grew = false;
    if (odin.level > level) { row.levels += odin.level - level; level = odin.level; grew = true; row.levelGap = Math.max(row.levelGap, now - levelAt); gaps.push(now - levelAt); levelTimes.push({ at: now, gap: now - levelAt }); levelAt = now; }
    const kids = new Set<number>();
    for (const p of town.folk) if (isSprout(p) && p.health > 0) kids.add(p.id);
    for (const id of kids) if (!living.has(id)) { ++row.made; grew = true; }
    living = kids;
    for (const b of town.placed)
      if (isPlayerBuilding(b) && b.built() && !finished.has(b.id)) { finished.add(b.id); if (t > 1) { ++row.built; grew = true; } }
    row.odinLow = Math.min(row.odinLow, Math.max(0, odin.health));
    if (t % 10 === 0) {
      ++samples;
      const eye = project(odin.position.x, odin.position.y);
      let seen = 0, inside = 0;
      for (const m of town.beasts) {
        if (!m.raider || m.health <= 0) continue;
        const at = project(m.position.x, m.position.y);
        if (Math.abs(at.x - eye.x) <= half.x && Math.abs(at.y - (eye.y - 32)) <= half.y) ++seen;
        if (inPlay(town.world, m.position)) ++inside;
      }
      // The busiest a desktop view could be: centred on the raider in play with the most others round it.
      const shown = town.beasts.filter((m) => m.raider && m.health > 0 && inPlay(town.world, m.position)).map((m) => project(m.position.x, m.position.y));
      let best = 0;
      for (const c of shown) {
        let n = 0;
        for (const o of shown) if (Math.abs(o.x - c.x) <= half.x && Math.abs(o.y - c.y) <= half.y) ++n;
        best = Math.max(best, n);
      }
      row.best += best;
      row.view += seen;
      row.viewMost = Math.max(row.viewMost, seen);
      row.inPlay += inside;
      // What holds growth back this second.
      ++seconds;
      const hold = (c: Cause) => causes.set(c, (causes.get(c) ?? 0) + 1);
      if (!enoughMana(town)) hold('no mana');
      if (sproutRoomLeft(town) <= 0) hold('no room');
      else if (enoughMana(town) && !trees.some((cell) => canGiveLife(town, cell))) hold('no tree');
      if (!enoughMana(town) && sproutRoomLeft(town) > 0 && trees.some((cell) => canGiveLife(town, cell))) { ++manaWaits; if (now <= 600) ++manaWaitsEarly; }
      const sites = town.placed.filter((b) => isPlayerBuilding(b) && !b.built());
      if (!sites.length) hold('no site');
      const stock = town.stock();
      let short = false;
      for (const b of sites) {
        const lacks = (['wood', 'stone'] as const).filter((k) => b.materials.delivered[k] < b.materials.required[k]);
        if (lacks.some((k) => stock[k] < 1)) short = true;
        const held = lacks.filter((k) => stock[k] >= 1);
        if (held.length) {
          if (!waiting.has(b.id)) waiting.set(b.id, { since: now, what: `${Structure[b.kind]} ${held.join('+')} at ${clock(now)}` });
          const w = waiting.get(b.id)!;
          if (who && now - w.since >= 30 && t % 150 === 0) whoLog.push(whoLine(town, b, now, now - w.since));
        }
        else if (waiting.has(b.id)) { const w = waiting.get(b.id)!; waits.push({ took: now - w.since, what: w.what }); waiting.delete(b.id); }
      }
      // A site that was finished or taken down while it waited ends its wait there.
      for (const [id, w] of waiting)
        if (!sites.some((b) => b.id === id)) { waits.push({ took: now - w.since, what: `${w.what} (${town.placed.some((b) => b.id === id) ? 'built' : 'gone'})` }); waiting.delete(id); }
      if (short) hold('no wood/stone');
      let ground = 0;
      for (const load of town.behaviour.loads) {
        ground += load.amount;
        if (who && !lying.has(load.id) && town.timberEvents.some((e) => e.person === odin.id && (e.kind === TreeWorkKind.Fall || e.kind === TreeWorkKind.Shatter) && distance(e.worker, load.at) < 3)) {
          const tally = new Map<string, number>();
          for (const p of town.folk) if (isSprout(p) && p.health > 0 && distance(p.position, load.at) <= 12) { const k = `${Mode[town.behaviour.modes.get(p.id) ?? 0]}:${Activity[p.activity]}/${Activity[p.task]}${p.carrying ? ' c' : ''}${town.band.has(p.id) ? ' band' : ''}`; tally.set(k, (tally.get(k) ?? 0) + 1); }
          whoLog.push(`  ${clock(now)} Odin's load#${load.id} x${load.amount} ${distance(odin.position, load.at).toFixed(1)}t from him, claimed ${town.behaviour.claims.has(load.id)}; within 12: ${[...tally].map(([k, n]) => `${k} ${n}`).join(', ') || 'nobody'}`);
        }
        if (!lying.has(load.id)) lying.set(load.id, { since: now, near: town.timberEvents.some((e) => e.person === odin.id && (e.kind === TreeWorkKind.Fall || e.kind === TreeWorkKind.Shatter) && distance(e.worker, load.at) < 3), stump: town.timberEvents.some((e) => e.person !== odin.id && (e.kind === TreeWorkKind.Fall || e.kind === TreeWorkKind.Shatter) && distance(e.worker, load.at) < 3), amount: load.amount });
        else lying.get(load.id)!.amount = Math.max(lying.get(load.id)!.amount, load.amount);
      }
      groundMost = Math.max(groundMost, ground);
      if (who && t % 300 === 0)
        for (const load of town.behaviour.loads) {
          const l = lying.get(load.id)!;
          if (now - l.since < 30) continue;
          const by = town.folk.filter((p) => isSprout(p) && p.health > 0 && distance(p.position, load.at) <= 6);
          const tally = new Map<string, number>();
          for (const p of by) { const k = `${Mode[town.behaviour.modes.get(p.id) ?? 0]}:${Activity[p.activity]}/${Activity[p.task]}${p.carrying ? ' c' : ''}${dangerNear(town, p) ? ' danger' : ''}`; tally.set(k, (tally.get(k) ?? 0) + 1); }
          whoLog.push(`  ${clock(now)} load#${load.id} ${Product[load.product]}x${load.amount} lying ${(now - l.since).toFixed(0)}s claimed ${town.behaviour.claims.has(load.id)} odin ${distance(odin.position, load.at).toFixed(1)}t; within 6: ${[...tally].map(([k, n]) => `${k} ${n}`).join(', ') || 'nobody'}`);
        }
      groundSum += ground;
      for (const [id, l] of lying)
        if (!town.behaviour.loads.some((load) => load.id === id)) { lay.push({ took: now - l.since, near: l.near, stump: l.stump, amount: l.amount, rotted: now - l.since >= 599 }); lying.delete(id); }
      if (odin.health < 0.5) hold('Odin hurt');
    }
    if (grew) {
      if (now - grewAt > stallAt) {
        const killed = town.chronicle.monstersSlain - slain;
        if (killed < 3 * (now - grewAt) / 60 * 10) causes.set('few kills', killed);
        stalls.push({ from: grewAt, to: now, causes: [...causes].map(([c, n]) => `${c} ${c === 'few kills' ? `(${n} felled)` : `${n}s`}`).join(', ') });
      }
      grewAt = now;
      slain = town.chronicle.monstersSlain;
      causes = new Map();
      seconds = 0;
    }
    if (t % 600 === 0) {
      row.view /= Math.max(1, samples);
      row.inPlay /= Math.max(1, samples);
      row.best /= Math.max(1, samples);
      row.kills = town.chronicle.monstersSlain - rows.reduce((s, r) => s + r.kills, 0);
      row.level = odin.level;
      row.kids = kids.size;
      rows.push(row);
      row = blank();
      samples = 0;
    }
    if (sagaState(town) === Saga.Fallen) break;
  }
  const end = town.time - t0;
  if (end - grewAt > stallAt) stalls.push({ from: grewAt, to: end, causes: 'to the end' });
  for (const w of waiting.values()) waits.push({ took: end - w.since, what: w.what + ' (unfinished)' });
  play.finish();
  return { rows, stalls, waits, fell: sagaState(town) === Saga.Fallen ? end : -1, marks: play.marks, seconds, gaps, levelTimes, manaWaits, manaWaitsEarly, slowest, slowestAt, trapped: play.tally.trapped, log: play.log, whoLog, lay: [...lay, ...[...lying.values()].map((l) => ({ took: end - l.since, near: l.near, stump: l.stump, amount: l.amount, rotted: false }))], groundMost, odinFelled, groundAvg: groundSum / Math.max(1, seconds + rows.length * 60) };
}
for (const seed of seeds.length ? seeds : [5, 11, 42]) {
  const { rows, stalls, waits, fell, marks, trapped, gaps, levelTimes, manaWaits, manaWaitsEarly, slowest, slowestAt, log, whoLog, lay, groundMost, odinFelled, groundAvg } = playSeed(seed);
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const windows = [1, 5, 10, 20, 40].filter((m) => m <= minutes).map((m) => {
    const from = Math.max(0, m - 1) * 60, to = (m === 1 ? 2 : m + 1) * 60;
    const inside = levelTimes.filter((l) => l.at > from && l.at <= to).map((l) => l.gap).sort((a, b) => a - b);
    return `${m}m ${inside.length ? `${inside[(inside.length - 1) >> 1].toFixed(1)}/${inside.at(-1)!.toFixed(1)} s (${inside.length})` : '-'}`;
  });
  console.log(`seed ${seed}: Odin freed from a building ${trapped} times; ${fell < 0 ? `Odin stands at ${minutes} minutes` : `Odin fell at ${clock(fell)}`}`);
  if (args.includes('--log')) console.log(log.join('\n'));
  if (args.includes('--marks')) console.log(`  marks ${Object.entries(marks).map(([k, v]) => `${k} ${v}m`).join(', ')}`);
  console.log(`  level gaps: median ${(sortedGaps[sortedGaps.length >> 1] ?? 0).toFixed(1)} s, shortest ${(sortedGaps[0] ?? 0).toFixed(1)} s, longest ${(sortedGaps.at(-1) ?? 0).toFixed(1)} s`);
  console.log(`  level gaps by window, median/longest (levels): ${windows.join(', ')}`);
  console.log(`  Give life waiting on mana: ${manaWaits} s (${manaWaitsEarly} s in the first ten minutes); slowest tick step ${slowest.toFixed(1)} ms at ${clock(slowestAt)}`);
  console.log('  min | view avg/most | busiest view | in play | kills | levels (L) longest gap | made (kids) | built | Odin low');
  rows.forEach((r, i) =>
    console.log(`  ${pad(i + 1, 3)} | ${pad(r.view.toFixed(0), 4)}/${pad(r.viewMost, 3)} | ${pad(r.best.toFixed(0), 12)} | ${pad(r.inPlay.toFixed(0), 7)} | ${pad(r.kills, 5)} | ${pad(r.levels, 3)} (${pad(r.level, 3)}) ${pad(r.levelGap.toFixed(0), 3)} s | ${pad(r.made, 4)} (${pad(r.kids, 3)}) | ${pad(r.built, 5)} | ${pad(Math.round(r.odinLow * 100), 3)}%`));
  console.log(`  stalls over ${stallAt} s: ${stalls.length ? stalls.map((s) => `${clock(s.from)}-${clock(s.to)} [${s.causes}]`).join('; ') : 'none'}`);
  const sorted = [...waits].sort((a, b) => b.took - a.took);
  if (who) console.log(whoLog.join('\n'));
  const layTimes = lay.map((l) => l.took).sort((a, b) => a - b), q = (f: number) => (layTimes[Math.min(layTimes.length - 1, Math.floor(f * layTimes.length))] ?? 0).toFixed(0);
  console.log(`  Odin felled or broke ${odinFelled} trees and rocks himself`);
  console.log(`  loads on the ground: ${lay.length} (${lay.reduce((s, l) => s + l.amount, 0)} units, ${lay.filter((l) => l.near).length} Odin's fellings, ${lay.filter((l) => l.stump).length} left at a stump of ${lay.filter((l) => l.stump).reduce((s, l) => s + l.amount, 0)} units lying ${(() => { const o = lay.filter((l) => l.stump).map((l) => l.took).sort((a, b) => a - b); return `${(o[o.length >> 1] ?? 0).toFixed(0)}/${(o.at(-1) ?? 0).toFixed(0)} s`; })()}), Odin's lay median ${(() => { const o = lay.filter((l) => l.near).map((l) => l.took).sort((a, b) => a - b); return `${(o[o.length >> 1] ?? 0).toFixed(0)}/${(o.at(-1) ?? 0).toFixed(0)} s`; })()}, all lay median ${q(0.5)} s, 90% ${q(0.9)} s, longest ${q(1)} s; over 30 s ${lay.filter((l) => l.took > 30).length}; units lying avg ${groundAvg.toFixed(1)}, most ${groundMost}`);
  console.log(`  sites waiting on a material the stores held: ${waits.length}, longest ${sorted.slice(0, args.includes("--who") ? 12 : 4).map((w) => `${w.took.toFixed(0)}s ${w.what}`).join('; ') || '-'}`);
}
