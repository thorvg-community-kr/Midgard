// What do the tree children at the base do while a site waits? Every half minute: each one's state.
import { Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Activity } from '../../packages/engine/src/person';
import { defending } from '../../packages/engine/src/settlement-defence';
import { isSprout } from '../../packages/engine/src/sprouts';
import { comingBack } from '../../packages/engine/src/home-leash';
import { commands, startPlay } from '../play/player';

const town = newOdinTown(Number(process.argv[2] ?? 11)), app = commands(town), play = startPlay(town, app), odin = odinOf(town)!, camp = town.world.camp();
const rel = (p: { x: number; y: number }) => `(${(p.x - camp.x).toFixed(0)},${(p.y - camp.y).toFixed(0)})`;
const tally = new Map<string, number>();
let samples = 0;
for (let t = 1; t <= 12 * 600; ++t) {
  town.advance(0.1);
  app.dispatchWork();
  play.step(0.1);
  if (t > 1800 && t % 10 === 0) {
    for (const p of town.folk) {
      if (!isSprout(p) || town.band.has(p.id)) continue;
      const key = `${Activity[p.activity]}/${Activity[p.task]}${defending(town, p) ? ' defending' : ''}${comingBack(town, p) ? ' back' : ''}`;
      tally.set(key, (tally.get(key) ?? 0) + 1);
      ++samples;
    }
  }
  if (t % 1800 === 0) {
    const sites = town.placed.filter((b) => isPlayerBuilding(b) && !b.built());
    console.log(`${(t / 600).toFixed(0)}m odin ${rel(odin.position)} | sites ${sites.map((b) => `${structureSpec(b.kind).name}${rel(b.center)} w${b.materials.delivered.wood}/${b.materials.required.wood} s${b.materials.delivered.stone}/${b.materials.required.stone} p${b.progress.toFixed(2)}`).join('; ') || '-'}`);
    console.log('   base kids: ' + town.folk.filter((p) => isSprout(p) && !town.band.has(p.id)).map((p) => `${Activity[p.activity]}/${Activity[p.task]}${p.taskSite >= 0 ? '#' + p.taskSite : ''}@${rel(p.position)}${defending(town, p) ? 'D' : ''} hp${p.health.toFixed(1)}`).join(' '));
  }
}
console.log('share of base children\'s time from minute 3 to 12:');
for (const [k, n] of [...tally].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`   ${(100 * n / samples).toFixed(1)}%  ${k}`);
