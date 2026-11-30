// A run with the scripted player of `studies/play` and the mashing hand of `masher.ts`, minute by minute, with the
// experiments switched as asked: tree children by kind and tier, merges, buildings, Odin's level and the felled.
// `node studies/merge/run.mjs measure 5 11 --minutes=10 [--off=merge,randomBirth,mashing] [--hand=5]`
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { mashPresses } from '../../packages/engine/src/odin-mash';
import { recentMerges, sproutTier } from '../../packages/engine/src/sprout-merge';
import { isSprout, sproutRoom } from '../../packages/engine/src/sprouts';
import { unitTypeOf } from '../../packages/engine/src/unit-types';
import { commands, startPlay } from '../play/player';
import { startHand } from './masher';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 10),
  off = (flag('off') ?? '').split(',').filter(Boolean),
  rate = Number(flag('hand') ?? 5),
  dt = 0.1;
const switches = experimentDefaults();
for (const key of off) switches[key] = false;
setExperiments(switches);
console.log('experiments', JSON.stringify(switches), 'hand', rate);
for (const seed of seeds) {
  const town = newOdinTown(seed),
    app = commands(town),
    play = startPlay(town, app),
    hand = startHand(town, switches.mashing ? rate : 0),
    odin = odinOf(town)!;
  let merges = 0;
  const seen = new Set<number>();
  for (let t = 1; t <= Math.round((minutes * 60) / dt); ++t) {
    town.advance(dt);
    app.dispatchWork();
    play.step(dt);
    hand.step(dt);
    for (const m of recentMerges(town)) if (!seen.has(m.at * 1e4 + m.keeper)) { seen.add(m.at * 1e4 + m.keeper); ++merges; }
    const over = sagaState(town) === Saga.Fallen;
    if (t % 600 === 0 || over) {
      const kids = town.folk.filter((p) => isSprout(p) && p.health > 0),
        kinds: Record<string, number> = {}, tiers = [0, 0, 0, 0];
      let worth = 0;
      for (const p of kids) {
        kinds[unitTypeOf(p)] = (kinds[unitTypeOf(p)] ?? 0) + 1;
        ++tiers[sproutTier(p)];
        worth += 4 ** (sproutTier(p) - 1);
      }
      console.log(
        `s${seed} ${String(Math.round(t * dt / 60)).padStart(2)}m kids ${kids.length}/${sproutRoom(town)} worth ${worth} tiers ${tiers.slice(1).join('/')} ` +
        `kinds ${Object.entries(kinds).map(([k, n]) => `${k.slice(0, 2)}${n}`).join(' ')} merges ${merges} | L${odin.level} hp ${odin.health.toFixed(2)} ` +
        `built ${town.placed.filter((b) => isPlayerBuilding(b) && b.built()).length} felled ${town.chronicle.monstersSlain} presses ${mashPresses(town)} ` +
        `wood ${Math.round(town.stock().wood)} stone ${Math.round(town.stock().stone)}`,
      );
    }
    if (over) { console.log(`s${seed} Odin fell at ${(t * dt / 60).toFixed(1)}m`); break; }
  }
  play.finish();
  console.log(`s${seed} marks ${JSON.stringify(play.marks)}`);
}
