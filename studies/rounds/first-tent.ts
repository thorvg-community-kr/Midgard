// The first minutes of a new game with the scripted player: when the first tent stands, and how many tree children
// there are then. Odin does nothing by himself but strike (the user, 2026-12-01), so the script gives life and stakes.
//   off   every experiment off (the stream)
//   user  the user's set: rounds with bosses, Odin's skills, merge and random births; the first night is the
//         preparation, and the script begins day 1 once the first tent stands (or at `--first=S`, 120 by default)
// `node studies/rounds/run.mjs first-tent [seed ...]`
import { Structure } from '../../packages/engine/src/building-catalog';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { callRound, roundOutlook } from '../../packages/engine/src/raid-rounds';
import { isSprout } from '../../packages/engine/src/sprouts';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  first = Number(args.find((a) => a.startsWith('--first='))?.split('=')[1] ?? 120),
  dt = 0.1;
for (const seed of seeds.length ? seeds : [5, 11, 42])
  for (const mode of ['off', 'user']) {
    const off = Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false]));
    setExperiments(mode === 'user' ? { ...off, rounds: true, bosses: true, odinSkills: true, merge: true, randomBirth: true } : off);
    const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app, false), begun = town.time;
    let tent = -1, day1 = -1, staked = -1;
    for (let t = 0; t < 600 / dt && tent < 0; ++t) {
      town.advance(dt);
      app.dispatchWork();
      play.step(dt);
      const now = town.time - begun, o = roundOutlook(town);
      if (staked < 0 && town.placed.some((b) => isPlayerBuilding(b) && b.kind === Structure.Tent)) staked = now;
      if (town.placed.some((b) => isPlayerBuilding(b) && b.built() && b.kind === Structure.Tent)) tent = now;
      if (o?.phase === 'dawn' && o.round === 0 && (tent >= 0 || now >= first)) {
        callRound(town);
        day1 = now;
      }
    }
    const kids = town.folk.filter((p) => isSprout(p) && p.health > 0).length;
    console.log(`seed ${seed} ${mode}: tent staked ${staked.toFixed(1)} s, standing ${tent.toFixed(1)} s, ${kids} tree children` +
      (mode === 'user' ? `, day 1 begun ${day1 < 0 ? 'not yet' : `${day1.toFixed(1)} s`}` : ''));
  }
