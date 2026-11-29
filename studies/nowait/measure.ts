// Measures how long builders stand at sites with nothing to do, in a tree-born game played by the player script.
// `node studies/nowait/run.mjs [seed ...] [--minutes=N] [--trace=minutes] [--out=dir]`
import { writeFileSync, mkdirSync } from 'node:fs';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { Activity } from '../../packages/engine/src/person';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { commands, startPlay } from '../play/player';
import { siteHasWork, siteSupplied } from '../../packages/engine/src/construction-work';
import { automaticConstructionAllowed } from '../../packages/engine/src/automatic-work';
import { constructionProducts } from '../../packages/engine/src/construction-materials';
import { heldAmount } from '../../packages/engine/src/carried-resources';
import { distance } from '../../packages/engine/src/geometry';
import type { Person } from '../../packages/engine/src/person';
import type { Town } from '../../packages/engine/src/town';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => !a.startsWith('--')).map(Number),
  minutes = Number(flag('minutes') ?? 20),
  trace = Number(flag('trace') ?? 6),
  outDir = flag('out') ?? 'artifacts/refactor/opus-nowait/logs';
const dt = 0.1;
const construction = (task: Activity) => task === Activity.Building || task === Activity.Roadwork;
/** Walking to a site or a road's front with nothing it can be built with: no delivered work left, nothing it lacks in hand. */
function emptyTrip(town: Town, p: Person): boolean {
  if (!construction(p.task) || !p.moving() || ![Activity.Moving, Activity.Building, Activity.Roadwork].includes(p.activity)) return false;
  const road = p.task === Activity.Roadwork ? town.network.road(p.taskSite) : null,
    place = road ? null : town.building(p.taskSite),
    materials = road?.materials ?? place?.materials;
  if (!materials || place?.built()) return false;
  const progress = road ? (road.paving >= 0 ? road.paving : road.built) : place!.progress,
    limit = materials.limit();
  if (limit >= 1 || progress + 0.0001 < limit) return false;
  if (constructionProducts.some((product) => materials.missing(product) > 0 && heldAmount(p, product) > 0)) return false;
  // A tree to clear on the site or the road's way is work to walk to.
  return town.constructionTree(p, p.task, p.taskSite) < 0;
}

function measure(seed: number) {
  const town = newOdinTown(seed),
    app = commands(town),
    play = startPlay(town, app),
    begun = town.time,
    lines: string[] = [];
  let waiting = 0,
    standing = 0,
    odinWaiting = 0,
    gathered = 0,
    loads = 0,
    building = 0,
    supplying = 0;
  const states = new Map<string, number>();
  const perUnit = new Map<number, number>(),
    built: string[] = [],
    seen = new Set<number>(),
    before = new Map<number, { activity: Activity; carrying: number; task: Activity; site: number }>();
  let joins = 0,
    leaves = 0,
    emptyTrips = 0,
    emptySeconds = 0,
    emptyTiles = 0,
    odinEmptyTrips = 0,
    odinEmptyTiles = 0;
  const tripKinds = new Map<string, number>();
  const wasEmpty = new Set<number>(),
    lastAt = new Map<number, { x: number; y: number }>();
  const ticks = Math.round((minutes * 60) / dt);
  for (let t = 0; t < ticks; ++t) {
    town.advance(dt);
    app.dispatchWork();
    if (!play.step(dt)) break;
    const now = town.time - begun;
    if (flag('probe') && Math.abs(now - Number(flag('probe')) * 60) < dt / 2) {
      for (const r of town.network.roads())
        console.log('road', r.id, 'built', r.built.toFixed(2), 'len', r.length().toFixed(1), 'from', r.line[0].x.toFixed(1), r.line[0].y.toFixed(1), 'to', r.line.at(-1)!.x.toFixed(1), r.line.at(-1)!.y.toFixed(1), 'req wood', r.materials.required.wood);
      for (const b of town.placed) console.log('placed', Structure[b.kind], b.center.x.toFixed(1), b.center.y.toFixed(1), b.progress.toFixed(2));
      for (const b of town.placed.filter((b) => isPlayerBuilding(b) && !b.built()))
        console.log('site', b.id, Structure[b.kind], 'missing', b.materials.missing(Product.Wood), b.materials.missing(Product.Stone), 'progress', b.progress, 'work', siteHasWork(town, Activity.Building, b.id), 'supplied', siteSupplied(town, Activity.Building, b.id));
      for (const p of town.folk.filter((q) => !isOdin(q) && !town.band.has(q.id)))
        console.log(p.id, Activity[p.activity], Activity[p.task], p.taskSite, 'carry', p.carrying, 'auto', p.autoMode, 'ordered', p.ordered, town.placed.filter((b) => isPlayerBuilding(b) && !b.built()).map((b) => automaticConstructionAllowed(town, p, Activity.Building, b.id)).join(','));
    }
    for (const p of town.folk) {
      if (p.health <= 0) continue;
      const was = before.get(p.id);
      if (p.activity === Activity.Collecting && was && was.activity !== Activity.Collecting && p.carrying > was.carrying) {
        ++loads;
        gathered += p.carrying - was.carrying;
      }
      if (was && !isOdin(p)) {
        const site = was.task === Activity.Building ? town.building(was.site) : null;
        if (construction(p.task) && (p.task !== was.task || p.taskSite !== was.site)) ++joins;
        if (site && !site.built() && (p.task !== was.task || p.taskSite !== was.site)) ++leaves;
      }
      before.set(p.id, { activity: p.activity, carrying: p.carrying, task: p.task, site: p.taskSite });
      const empty = emptyTrip(town, p),
        moved = distance(lastAt.get(p.id) ?? p.position, p.position);
      lastAt.set(p.id, { ...p.position });
      if (empty) {
        if (!wasEmpty.has(p.id)) {
          isOdin(p) ? ++odinEmptyTrips : ++emptyTrips;
          const k = `${isOdin(p) ? 'Odin ' : ''}${Activity[p.activity]}@${p.task === Activity.Roadwork ? 'road' : 'site'}${p.ordered ? ' ordered' : ''}${p.approachingOrder ? ' approach' : ''}`;
          tripKinds.set(k, (tripKinds.get(k) ?? 0) + 1);
          if (flag('why')) {
            const b = town.building(p.taskSite);
            console.log('trip', now.toFixed(1), p.id, k, 'site', p.taskSite, b && `prog ${b.progress.toFixed(3)} limit ${b.materials.limit().toFixed(3)} miss w${b.materials.missing(Product.Wood)} s${b.materials.missing(Product.Stone)}`, 'carry', p.carrying, Product[p.carriedProduct], 'pos', p.position.x.toFixed(1), p.position.y.toFixed(1), 'dest', p.path.at(-1)?.x.toFixed(1), p.path.at(-1)?.y.toFixed(1), 'band', town.band.has(p.id), 'fight', p.foe);
          }
        }
        if (isOdin(p)) odinEmptyTiles += moved;
        else {
          emptySeconds += dt;
          emptyTiles += moved;
        }
        wasEmpty.add(p.id);
      } else {
        if (flag('why') && wasEmpty.has(p.id)) console.log('  end', now.toFixed(1), p.id, Activity[p.activity], Activity[p.task], p.taskSite, p.moving());
        wasEmpty.delete(p.id);
      }
      const atSite = construction(p.task),
        wait = p.activity === Activity.WaitingMaterials,
        stand = atSite && !wait && !p.moving() && (p.activity === Activity.Idle || p.activity === Activity.Holding);
      if (isOdin(p)) {
        if (wait || stand) odinWaiting += dt;
        continue;
      }
      if (atSite || wait) {
        const k = `${Activity[p.activity]}${p.moving() ? '>' : ''}@${p.task === Activity.Roadwork ? 'road' : 'site'}`;
        states.set(k, (states.get(k) ?? 0) + dt);
      }
      if (wait) {
        waiting += dt;
        perUnit.set(p.id, (perUnit.get(p.id) ?? 0) + dt);
      }
      if (stand) standing += dt;
      if (p.activity === Activity.Building || p.activity === Activity.Roadwork) building += dt;
      if (atSite && [Activity.Felling, Activity.Mining, Activity.Collecting, Activity.FetchingMaterials, Activity.DeliveringMaterials].includes(p.activity))
        supplying += dt;
    }
    for (const b of town.placed)
      if (isPlayerBuilding(b) && b.built() && !seen.has(b.id)) {
        seen.add(b.id);
        built.push(`${Structure[b.kind]} ${(now / 60).toFixed(1)}m`);
      }
    if (now <= trace * 60 && t % 10 === 0)
      lines.push(
        `${now.toFixed(0)}s ` +
          town.folk
            .filter((p) => !isOdin(p) && p.health > 0 && construction(p.task))
            .map((p) => `${p.id}:${Activity[p.activity]}${p.moving() ? '>' : ''}@${p.task === Activity.Roadwork ? 'r' : 'b'}${p.taskSite}${p.carrying ? `+${p.carrying}${Product[p.carriedProduct][0]}` : ''}`)
            .join(' '),
      );
  }
  play.finish();
  const worst = [...perUnit.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, s]) => `${id}:${s.toFixed(0)}s`);
  const summary = `seed ${seed} ${((town.time - begun) / 60).toFixed(1)}m: empty-handed trips to a site ${emptyTrips} (${emptySeconds.toFixed(0)} unit-s, ${emptyTiles.toFixed(0)} tiles walked), Odin ${odinEmptyTrips} (${odinEmptyTiles.toFixed(0)} tiles); waiting ${waiting.toFixed(0)} unit-s (worst ${worst.join(' ')}), standing idle at a site ${standing.toFixed(0)} unit-s, Odin waiting ${odinWaiting.toFixed(0)} s, building ${building.toFixed(0)} unit-s, supplying ${supplying.toFixed(0)} unit-s, gathered ${gathered} in ${loads} loads; first five built: ${built.slice(0, 5).join(', ')}; built ${built.length} (${built.slice(5).join(', ')}); joins ${joins}, left unbuilt sites ${leaves}; marks ${JSON.stringify(play.marks)}`;
  const breakdown = [...states.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ');
  writeFileSync(`${outDir}/seed-${seed}.trace`, [summary, breakdown, ...lines].join('\n') + '\n');
  return summary + '\n  trips: ' + [...tripKinds.entries()].map(([k, n]) => `${k} ${n}`).join(', ');
}
mkdirSync(outDir, { recursive: true });
for (const seed of seeds.length ? seeds : [5, 11]) console.log(measure(seed));
