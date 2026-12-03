// Wood against stone: what the tree children gather into the stores over the first minutes of a new game with the
// scripted player, and the worker-seconds spent felling and mining (the user, 2026-12-04: wood and stone were not
// gathered evenly, so workers were split into woodcutters and miners, `workerVarietyOf`).
// `node studies/worker-split/run.mjs [seed ...] [--minutes=N]`
import { Product } from '../../packages/engine/src/building-catalog';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Activity } from '../../packages/engine/src/person';
import { workerVarietyOf } from '../../packages/engine/src/kind-varieties';
import { isSprout } from '../../packages/engine/src/sprouts';
import { unitTypeOf } from '../../packages/engine/src/unit-types';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(args.find((a) => a.startsWith('--minutes='))?.split('=')[1] ?? 6),
  dt = 0.1;
for (const seed of seeds.length ? seeds : [5, 11]) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app, false);
  const spent = new Map<string, number>();
  let seen = town.behaviour.nextPoolMove, wood = 0, stone = 0, felling = 0, mining = 0, ownFelling = 0, ownMining = 0;
  for (let t = 0; t < (minutes * 60) / dt; ++t) {
    town.advance(dt);
    app.dispatchWork();
    play.step(dt);
    for (const move of town.behaviour.poolMoves)
      if (move.serial >= seen && move.kind === 'into') {
        if (move.product === Product.Wood) wood += move.count;
        else if (move.product === Product.Stone) stone += move.count;
      }
    seen = town.behaviour.nextPoolMove;
    for (const p of town.folk)
      if (isSprout(p) && p.health > 0 && unitTypeOf(p) === 'worker') {
        if (args.includes('--who')) {
          const key = `${workerVarietyOf(p)} ${Activity[p.activity]}`;
          spent.set(key, (spent.get(key) ?? 0) + dt);
        }
        if (p.activity === Activity.Felling) felling += dt;
        else if (p.activity === Activity.Mining) mining += dt;
        // Of itself, not for a site.
        if (p.activity === Activity.Felling && p.task === Activity.Felling) ownFelling += dt;
        else if (p.activity === Activity.Mining && p.task === Activity.Mining) ownMining += dt;
      }
  }
  if (args.includes('--who')) {
    const tally = new Map<string, number>();
    for (const p of town.folk)
      if (isSprout(p) && p.health > 0 && unitTypeOf(p) === 'worker') {
        const key = `${workerVarietyOf(p)} ${Activity[p.activity]} ${Activity[p.task]}`;
        tally.set(key, (tally.get(key) ?? 0) + 1);
      }
    console.log([...spent].sort().map(([k, n]) => `  ${k}: ${n.toFixed(0)} s`).join('\n'));
    console.log([...tally].sort().map(([k, n]) => `  ${k}: ${n}`).join('\n'));
  }
  const workers = town.folk.filter((p) => isSprout(p) && p.health > 0 && unitTypeOf(p) === 'worker').length;
  console.log(`seed ${seed}, ${minutes} min: into the stores wood ${wood}, stone ${stone}; worker-seconds felling ${felling.toFixed(0)}, ` +
    `mining ${mining.toFixed(0)} (of itself ${ownFelling.toFixed(0)} and ${ownMining.toFixed(0)}); ${workers} workers`);
}
