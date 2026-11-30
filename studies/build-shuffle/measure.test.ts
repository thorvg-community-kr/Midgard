// Eight tree children building one site with materials in the stores, Odin near and far: per builder per tick, where
// it stands, what it does, its place round the site and what it carries; then how often it leaves its place and comes
// back, how often it turns round on screen and how far it walks for each stroke of work.
// Run: npx vitest run --config studies/build-shuffle/vitest.config.ts
import { it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { setShare } from '../../packages/engine/src/odin-band';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { choosePerk } from '../../packages/engine/src/odin-perks';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { Activity, activityName, type Person } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { siteRingSpot } from '../../packages/engine/src/site-ring';
import { packTotal } from '../../packages/engine/src/carried-resources';
import type { Town } from '../../packages/engine/src/town';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';

const dt = 1 / 60;
interface Tally {
  left: number;
  returned: number;
  placeChanged: number;
  turns: number;
  flips: number;
  walked: number;
  strokes: number;
  dropped: number;
  by: Record<string, number>;
}
/** `ordered`: as the step-dust capture, everything delivered and the crew sent by an order instead of taking it up itself. */
function scene(kind: Structure, odinNear: boolean, seconds: number, ordered = false) {
  // No raids: only the building is watched.
  setInvasionDials({ stream: false });
  const town = newOdinTown(5) as Town,
    odin = odinOf(town)!;
  town.beasts.length = 0;
  if (!town.place(Structure.Tent, town.world.camp(), 0)) throw Error('no camp');
  town.placed[0].progress = 1;
  choosePerk(town, 'set:homes');
  choosePerk(town, 'set:stores');
  town.stock().wood = 200;
  town.stock().stone = 200;
  const camp = town.world.camp();
  let site = null;
  for (let r = 6; r < 14 && !site; ++r)
    for (let a = 0; a < 16 && !site; ++a) {
      const at = town.grid.nearestWalkable(point(camp.x + Math.cos(a / 2.5) * r, camp.y + Math.sin(a / 2.5) * r));
      if (town.place(kind, at, 0)) site = town.placed.at(-1)!;
    }
  if (!site) throw Error('no site');
  const units = Array.from({ length: 8 }, (_, i) =>
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(site.center.x - 3 + (i % 4) * 0.5, site.center.y + 3 + Math.floor(i / 4) * 0.5)), 'worker'),
  );
  setShare(town, 0);
  if (ordered) {
    Object.assign(site.materials.delivered, { wood: 99, stone: 99 });
    town.orderBuild(units.map((p) => p.id), site.id);
  }
  // Far: ten tiles off on open ground in a straight line from the site, so that a trip to him is a long one but no detour.
  let far = site.center;
  for (let a = 0; a < 32 && far === site.center; ++a) {
    const at = town.grid.nearestWalkable(point(site.center.x + Math.cos(a / 5) * 10, site.center.y + Math.sin(a / 5) * 10));
    if (distance(at, site.center) > 9 && town.grid.clear(site.door(), at, Infinity, true)) far = at;
  }
  odin.position = odinNear ? town.grid.nearestWalkable(point(site.center.x - 3, site.center.y + 1)) : far;
  const tallies = new Map<number, Tally>(units.map((p) => [p.id, { left: 0, returned: 0, placeChanged: 0, turns: 0, flips: 0, walked: 0, strokes: 0, dropped: 0, by: {} }]));
  const last = new Map<number, { at: Point; spot: Point | null; atPlace: boolean; away: boolean; dir: Point | null; sx: number; crew: boolean; stroke: unknown }>();
  const log: unknown[] = [];
  const startProgress = site.progress;
  let builtAt = -1;
  const t0 = town.time;
  for (let tick = 0; tick < seconds * 60; ++tick) {
    noteOdinInput(town);
    town.advance(dt);
    if (builtAt < 0 && site.built()) builtAt = town.time - t0;
    // Only the building is measured: what the crew does once it stands is other work.
    if (builtAt >= 0) break;
    for (const p of units) {
      const t = tallies.get(p.id)!,
        was = last.get(p.id),
        crew = p.task === Activity.Building && p.taskSite === site.id,
        spot = crew ? siteRingSpot(town, p, site) : null,
        atPlace = !!spot && distance(p.position, spot) < 0.05;
      if (was) {
        const d = point(p.position.x - was.at.x, p.position.y - was.at.y),
          step = Math.hypot(d.x, d.y);
        if (step > 1e-4) {
          t.walked += step;
          const why = activityName(p.activity);
          t.by[why] = (t.by[why] ?? 0) + step;
          if (was.dir && was.dir.x * d.x + was.dir.y * d.y < 0) ++t.turns;
          // Screen x runs along x - y on the slanted view.
          const sx = Math.sign(d.x - d.y);
          if (sx && was.sx && sx !== was.sx) ++t.flips;
          last.set(p.id, { ...was, dir: d, sx: sx || was.sx });
        }
        const now = last.get(p.id)!;
        if (was.crew && !crew) ++t.dropped;
        if (spot && was.spot && distance(spot, was.spot) > 0.01) ++t.placeChanged;
        // Left: was at its place, now 0.3 off it. Returned: came back to a place after leaving.
        let away = now.away;
        if (was.atPlace && spot && distance(p.position, spot) > 0.3) {
          ++t.left;
          away = true;
        }
        if (away && atPlace) {
          ++t.returned;
          away = false;
        }
        if (p.workStroke && p.workStroke !== was.stroke && p.workStroke.construction) ++t.strokes;
        last.set(p.id, { at: { ...p.position }, spot, atPlace, away, dir: now.dir, sx: now.sx, crew, stroke: p.workStroke });
      } else last.set(p.id, { at: { ...p.position }, spot, atPlace, away: false, dir: null, sx: 0, crew, stroke: p.workStroke });
      if (tick % 6 === 0)
        log.push({
          t: +(town.time - t0).toFixed(2),
          id: p.id,
          x: +p.position.x.toFixed(3),
          y: +p.position.y.toFixed(3),
          activity: activityName(p.activity),
          task: activityName(p.task),
          spot: spot && [+spot.x.toFixed(2), +spot.y.toFixed(2)],
          carrying: p.carrying,
          pack: packTotal(p),
          product: p.carriedProduct,
          target: p.target,
          giver: p.giver,
        });
    }
  }
  const sum = (k: keyof Omit<Tally, 'by'>) => [...tallies.values()].reduce((a, t) => a + t[k], 0);
  const by: Record<string, number> = {};
  for (const t of tallies.values()) for (const [k, v] of Object.entries(t.by)) by[k] = +((by[k] ?? 0) + v).toFixed(1);
  const strokes = sum('strokes');
  return {
    summary: {
      progress: +(site.progress - startProgress).toFixed(3),
      builtAt: builtAt < 0 ? null : +builtAt.toFixed(1),
      left: sum('left'),
      returned: sum('returned'),
      placeChanged: sum('placeChanged'),
      dropped: sum('dropped'),
      turns: sum('turns'),
      screenFlips: sum('flips'),
      walked: +sum('walked').toFixed(1),
      strokes,
      walkedPerStroke: +(sum('walked') / Math.max(1, strokes)).toFixed(3),
      byActivity: by,
    },
    perBuilder: [...tallies.entries()].map(([id, t]) => ({ id, ...t, walked: +t.walked.toFixed(1), by: undefined })),
    log,
  };
}

it('measures a crew of eight', () => {
  const label = process.env.LABEL ?? 'now',
    out = `artifacts/refactor/opus-buildshuffle/measure-${label}`;
  mkdirSync(out, { recursive: true });
  const all: Record<string, unknown> = {};
  for (const [name, kind] of [['tent', Structure.Tent], ['storehouse', Structure.Storehouse]] as const)
    for (const near of [true, false]) {
      const key = `${name}-odin-${near ? 'near' : 'far'}`,
        r = scene(kind, near, 120);
      all[key] = r.summary;
      writeFileSync(`${out}/${key}.json`, JSON.stringify({ summary: r.summary, perBuilder: r.perBuilder, log: r.log }));
      console.log(key, JSON.stringify(r.summary));
    }
  for (const [name, kind] of [['tent', Structure.Tent], ['storehouse', Structure.Storehouse]] as const) {
    const key = `${name}-delivered-ordered`,
      r = scene(kind, true, 120, true);
    all[key] = r.summary;
    writeFileSync(`${out}/${key}.json`, JSON.stringify({ summary: r.summary, perBuilder: r.perBuilder, log: r.log }));
    console.log(key, JSON.stringify(r.summary));
  }
  writeFileSync(`${out}/summary.json`, JSON.stringify(all, null, 1));
}, 300000);
