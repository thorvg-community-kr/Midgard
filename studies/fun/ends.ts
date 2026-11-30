// How a run ends with the scripted player of `studies/play`: when Odin falls, his health over the minutes, and every
// champion of the elite groups: when it set out, how near it came to Odin and when it fell.
//   npx esbuild studies/fun/ends.ts --bundle --platform=node --format=esm --outfile=<tmp>/ends.mjs && node <tmp>/ends.mjs 5 11 42 --minutes=45
import { isChampion } from '../../packages/engine/src/monster-ranks';
import { distance } from '../../packages/engine/src/geometry';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { hardness, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { sproutCount } from '../../packages/engine/src/sprouts';
import type { Monster } from '../../packages/engine/src/person';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(args.find((a) => a.startsWith('--minutes='))?.slice(10) ?? 45),
  harden = args.find((a) => a.startsWith('--harden='))?.slice(9);
// `--harden=0.08` tries another hardening than the game's own.
if (harden !== undefined) setInvasionDials({ harden: Number(harden) });
for (const seed of seeds) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), odin = odinOf(town)!, begun = town.time;
  const champions = new Map<Monster, { from: number; near: number; fell: number; vigor: number }>(), rows: string[] = [];
  let low = 1, end = '';
  const at = () => (town.time - begun) / 60;
  for (let t = 1; t <= (minutes * 60) / 0.1; ++t) {
    town.advance(0.1);
    app.dispatchWork();
    play.step(0.1);
    low = Math.min(low, Math.max(0, odin.health));
    if (t % 5 === 0)
      for (const m of town.beasts)
        if (isChampion(m)) {
          const c = champions.get(m) ?? { from: at(), near: Infinity, fell: -1, vigor: m.vigor };
          champions.set(m, c);
          c.near = Math.min(c.near, distance(m.position, odin.position));
        }
    for (const [m, c] of champions) if (c.fell < 0 && m.health <= 0) c.fell = at();
    if (t % 1800 === 0) {
      rows.push(`${String(Math.round(at())).padStart(3)}m Odin ${Math.round(odin.health * 100)}% (lowest ${Math.round(low * 100)}%) kids ${sproutCount(town)} L${odin.level} hardness x${hardness(at()).toFixed(2)}`);
      low = 1;
    }
    if (sagaState(town) === Saga.Fallen) {
      end = `Odin fell at ${Math.floor(at())}:${String(Math.round((at() % 1) * 60)).padStart(2, '0')}, ${town.chronicle.monstersSlain} felled`;
      break;
    }
  }
  console.log(`seed ${seed}: ${end || `Odin stands at ${minutes} minutes, ${town.chronicle.monstersSlain} felled`}`);
  for (const row of rows) console.log('  ' + row);
  for (const c of champions.values())
    console.log(`  champion set out ${c.from.toFixed(1)}m vigor ${c.vigor.toFixed(0)}, came within ${c.near.toFixed(1)} tiles of Odin, ${c.fell >= 0 ? `fell ${c.fell.toFixed(1)}m` : 'still afield'}`);
}
