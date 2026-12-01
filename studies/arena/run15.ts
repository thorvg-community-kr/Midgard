// The scripted player of `studies/play` for fifteen minutes on the arena (`--arena`) or the present shore, the other
// experiments at their defaults: enemies felled, tree children lost, the first tent and campfire, how long a raider
// takes from where it came out to the rim of play, and how many enemies stand in Odin's view.
// `node studies/defence/run.mjs ../arena/run15 5 11 [--arena [--design=brow|bottom]] [--minutes=15]`
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { project } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay, playArea } from '../../packages/engine/src/play-area';
import { isSprout } from '../../packages/engine/src/sprouts';
import { enemyAfield } from '../../packages/engine/src/town-encounters';
import { TownState } from '../../packages/engine/src/town-state';
import { commands, startPlay } from '../play/player';
import { shoreDesign } from '../../packages/engine/src/brow-shape';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 15),
  arena = args.includes('--arena'),
  dt = 0.1;
setExperiments({ ...experimentDefaults(), arena });
// Which shore the experiment lays: `--design=brow` (default) or `bottom`.
const design = flag('design') ?? 'brow';
shoreDesign.mode = design === 'bottom' ? 'bottom' : 'brow';
/** The widest views round Odin's feet, in world pixels of the screen (`playAreaRules.sight` without the lean). */
const views = { desk: { across: 440, up: 307, down: 243 }, phone: { across: 275, up: 627, down: 563 } };
const seen = (odin: { x: number; y: number }, at: { x: number; y: number }, v: { across: number; up: number; down: number }) =>
  Math.abs(at.x - odin.x) < v.across && at.y - odin.y > -v.up && at.y - odin.y < v.down;
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);

function playSeed(seed: number) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), odin = odinOf(town)!, area = playArea(town.world);
  const born = new Map<number, number>(), toRim: number[] = [];
  let samples = 0, inDesk = 0, inPhone = 0, afield = 0, fell = -1;
  const perMinute: { felled: number; kids: number; desk: number }[] = [];
  let minuteDesk = 0, minuteSamples = 0, wasFelled = 0;
  const steps = Math.round((minutes * 60) / dt);
  for (let t = 1; t <= steps; ++t) {
    town.advance(dt);
    app.dispatchWork();
    play.step(dt);
    for (const m of town.beasts) {
      if (!m.raider || m.health <= 0) continue;
      if (!born.has(m.id)) born.set(m.id, town.time);
      const at = born.get(m.id)!;
      if (at >= 0 && inPlay(town.world, m.position)) {
        toRim.push(town.time - at);
        born.set(m.id, -1);
      }
    }
    if (t % 10 === 0) {
      const o = project(odin.position.x, odin.position.y);
      ++samples; ++minuteSamples;
      for (const m of town.beasts) {
        if (!enemyAfield(m)) continue;
        ++afield;
        const p = project(m.position.x, m.position.y);
        if (seen(o, p, views.desk)) { ++inDesk; ++minuteDesk; }
        if (seen(o, p, views.phone)) ++inPhone;
      }
    }
    const over = sagaState(town) === Saga.Fallen;
    if (t % 600 === 0 || over) {
      perMinute.push({ felled: town.chronicle.monstersSlain - wasFelled, kids: town.folk.filter((p) => isSprout(p) && p.health > 0).length, desk: minuteDesk / Math.max(1, minuteSamples) });
      wasFelled = town.chronicle.monstersSlain;
      minuteDesk = minuteSamples = 0;
    }
    if (over) { fell = town.time - TownState.startingTime; break; }
  }
  play.finish();
  return {
    seed, layout: arena ? design : 'present', land: area.land, fell,
    felled: town.chronicle.monstersSlain, lost: play.tally.lost, made: play.tally.made, level: odin.level,
    tent: play.marks.tent, campfire: play.marks.campfire, firstRaider: play.marks['first raider'],
    toRim: { median: median(toRim), count: toRim.length },
    view: { desk: inDesk / Math.max(1, samples), phone: inPhone / Math.max(1, samples), afield: afield / Math.max(1, samples) },
    perMinute,
  };
}
for (const seed of seeds.length ? seeds : [5, 11]) {
  const started = Date.now(), r = playSeed(seed);
  console.log(JSON.stringify({ ...r, seconds: Math.round((Date.now() - started) / 1000) }));
}
