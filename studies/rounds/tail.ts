// The course of each round: raiders afield every five seconds, and where the last ones are.
// `node studies/rounds/run.mjs tail [seed] [--minutes=N]`
import { setExperiments } from '../../packages/engine/src/experiments';
import { distance } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay } from '../../packages/engine/src/play-area';
import { roundOutlook } from '../../packages/engine/src/raid-rounds';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2), seed = Number(args.find((a) => /^\d+$/.test(a)) ?? 5),
  minutes = Number(args.find((a) => a.startsWith('--minutes='))?.slice(10) ?? 5);
setExperiments({ merge: false, randomBirth: false, mashing: false, rounds: true });
const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), odin = odinOf(town)!, begun = town.time;
let line = '';
for (let t = 1; t <= minutes * 600; ++t) {
  town.advance(0.1); app.dispatchWork(); play.step(0.1);
  const o = roundOutlook(town);
  if (t % 50 === 0 && o) {
    const alive = town.beasts.filter((m) => m.raider && m.health > 0), inside = alive.filter((m) => inPlay(town.world, m.position)).length;
    const far = alive.length && alive.length < 9 ? ' far ' + alive.map((m) => `${distance(m.position, odin.position).toFixed(0)}${m.path.length ? 'p' : ''}${inPlay(town.world, m.position) ? '' : 'X'}@${m.position.x.toFixed(0)},${m.position.y.toFixed(0)}`).join(',') + ` odin@${odin.position.x.toFixed(0)},${odin.position.y.toFixed(0)}` : '';
    line += ` ${Math.round(town.time - begun)}:${o.phase[0]}${o.round} ${alive.length}(${inside})${far} |`;
    if (line.length > 150) { console.log(line); line = ''; }
  }
}
console.log(line);
