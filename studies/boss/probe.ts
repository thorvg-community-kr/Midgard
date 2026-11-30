// A boss's first minutes, every few seconds: its health, how far Odin is, how many tree children stand by it.
//   node studies/defence/run.mjs ../boss/probe 5 [--minutes=8]
import { bossAfield } from '../../packages/engine/src/boss-raids';
import { setExperiments } from '../../packages/engine/src/experiments';
import { distance } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay } from '../../packages/engine/src/play-area';
import { isSprout } from '../../packages/engine/src/sprouts';
import { commands, startPlay } from '../play/player';
const args = process.argv.slice(2), seed = Number(args.find((a) => /^\d+$/.test(a)) ?? 5),
  minutes = Number(args.find((a) => a.startsWith('--minutes='))?.slice(10) ?? 8);
setExperiments({ bosses: true, odinSkills: true });
const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), odin = odinOf(town)!, begun = town.time;
for (let t = 1; t <= (minutes * 60) / 0.1; ++t) {
  town.advance(0.1); app.dispatchWork(); play.step(0.1);
  const boss = bossAfield(town);
  if (boss && t % 30 === 0) {
    const near = town.folk.filter((p) => isSprout(p) && p.health > 0 && distance(p.position, boss.position) < 2.5);
    console.log(`${((town.time - begun) / 60).toFixed(2)}m hp ${boss.health.toFixed(1)}/${boss.vigor.toFixed(0)} odin ${distance(odin.position, boss.position).toFixed(1)} in ${inPlay(town.world, boss.position)} kids-near ${near.length} fighting ${near.filter((p) => p.foe === boss.id).length} wind ${boss.windupUntil >= 0} odinhp ${odin.health.toFixed(2)}`);
  }
}
play.finish();
