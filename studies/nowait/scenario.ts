// A watchtower (wood and stone) staked by the camp with empty stores and `count` free tree children; Odin stands
// still. Logs, second by second, what every unit does, and the unit-seconds spent waiting or standing at the site.
// `node studies/nowait/run.mjs --entry=scenario [seed ...] [--count=N] [--minutes=N]`
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { Activity } from '../../packages/engine/src/person';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { setShare } from '../../packages/engine/src/odin-band';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { distance, point } from '../../packages/engine/src/geometry';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { commands } from '../play/player';
import { siteHasWork, siteSupplied } from '../../packages/engine/src/construction-work';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => !a.startsWith('--')).map(Number),
  count = Number(flag('count') ?? 8),
  minutes = Number(flag('minutes') ?? 6);

function run(seed: number) {
  setInvasionDials({ stream: false });
  const town = newOdinTown(seed),
    app = commands(town),
    odin = odinOf(town)!;
  town.place(Structure.Camp, town.world.camp(), 0);
  const camp = town.placed.at(-1)!;
  camp.progress = 1;
  ++town.changes;
  const stock = town.stock(camp.village);
  stock.wood = stock.stone = 0;
  for (let i = 0; i < count; ++i)
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 1 + (i % 3) * 0.5, odin.position.y + Math.floor(i / 3) * 0.5)));
  setShare(town, 0);
  let staked = false;
  for (let ring = 4; ring < 9 && !staked; ++ring)
    for (let k = 0; k < 12 && !staked; ++k) {
      const at = town.grid.nearestWalkable(point(camp.center.x + ring * Math.cos(k / 2), camp.center.y + ring * Math.sin(k / 2)));
      staked = town.place(Structure.Watchtower, at, 0);
    }
  if (!staked) throw new Error(`no room for the tower: ${JSON.stringify(town.canPlace(Structure.Watchtower, camp.center, 0))}`);
  const tower = town.placed.at(-1)!;
  app.queueWork(Activity.Building, tower.id);
  if (flag('why')) {
    const orderBuild = town.orderBuild.bind(town);
    town.orderBuild = (ids: number[], site: number) => {
      const q = town.person(ids[0])!,
        why = `supplied ${siteSupplied(town, Activity.Building, site, q)} work ${siteHasWork(town, Activity.Building, site)} stack ${new Error().stack!.split('\n').slice(2, 4).map((l) => l.trim().split(' ')[1]).join('<')}`;
      const r = orderBuild(ids, site),
        p = q;
      if (town.time - 88 < 100) console.log('orderBuild', (town.time).toFixed(1), ids[0], r, Activity[p.task], Activity[p.activity], p.ordered, p.moving(), why, "carry", p.carrying, Product[p.carriedProduct], "tool", JSON.stringify(p.equipment), p.position.x.toFixed(1), p.position.y.toFixed(1));
      return r;
    };
  }
  let waiting = 0,
    standing = 0,
    finished = -1;
  const lines: string[] = [];
  for (let t = 0; t < minutes * 600; ++t) {
    noteOdinInput(town);
    town.advance(0.1);
    app.dispatchWork();
    for (const p of town.folk) {
      if (isOdin(p) || p.health <= 0) continue;
      if (p.activity === Activity.WaitingMaterials) waiting += 0.1;
      else if (p.task === Activity.Building && !p.moving() && [Activity.Idle, Activity.Holding].includes(p.activity) && distance(p.position, tower.door()) < 4) standing += 0.1;
    }
    if (finished < 0 && tower.built()) finished = t / 10;
    if (t % 10 === 0 && t / 10 <= Number(flag("upto") ?? 180))
      lines.push(`${t / 10}s m${tower.materials.delivered.wood}/${tower.materials.delivered.stone} p${tower.progress.toFixed(2)} ` +
        town.folk.filter((p) => !isOdin(p)).map((p) => `${p.id}:${Activity[p.activity]}${p.moving() ? '>' : ''}${p.task === Activity.Building ? '@b' : ''}${p.carrying ? '+' + p.carrying : ''}`).join(' '));
  }
  console.log(`seed ${seed}, ${count} units: waiting ${waiting.toFixed(0)} unit-s, standing at the site ${standing.toFixed(0)} unit-s, tower built at ${finished < 0 ? 'never' : finished + ' s'}`);
  if (flag('lines')) console.log(lines.join('\n'));
}
for (const seed of seeds.length ? seeds : [5, 11]) run(seed);
