// Milliseconds of one engine tick with 160 stand-in units against 100, 200 and 300 monsters at the camp.
// Not a test: it prints what this machine takes. `node studies/scale-raids/run.mjs measure [monsters ...]`
import { performance } from 'node:perf_hooks';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { addRaider, addStandIn, firstPlace, keepStandIns, ring, settlement } from './stand-ins';

const people = 160, ticks = 600, dt = 1 / 30;
function run(monsters: number) {
  const { town, camp } = settlement();
  const gate = firstPlace(town);
  town.map().dungeons()[gate].discovered = true;
  town.open[gate] = 1;
  ring(town, camp.center, people, 5, (at) => addStandIn(town, at));
  ring(town, camp.center, monsters, 9, (at, i) => {
    const beast = addRaider(town, gate, at, camp, i % 12 === 0 ? MonsterRank.Brute : MonsterRank.Swarmer);
    // The fight must last the whole measurement.
    beast.health = beast.vigor = 1e6;
  });
  const parts = { stir: 0, fight: 0, tick: 0 };
  const time = <K extends 'stir' | 'fight'>(name: K) => {
    const inner = (town[name] as (...args: unknown[]) => unknown).bind(town);
    (town as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
      const from = performance.now(), out = inner(...args);
      parts[name] += performance.now() - from;
      return out;
    };
  };
  time('stir');
  time('fight');
  let worst = 0;
  for (let i = 0; i < ticks; ++i) {
    keepStandIns(town);
    for (const p of town.folk) if (p.health < 0.2) p.health = 0.33;
    const from = performance.now();
    town.tick(dt);
    const took = performance.now() - from;
    parts.tick += took;
    if (i > 30) worst = Math.max(worst, took);
  }
  const ms = (value: number) => (value / ticks).toFixed(2).padStart(6);
  console.log(
    `${String(people).padStart(4)} units ${String(monsters).padStart(4)} monsters | tick ${ms(parts.tick)} ms | monsters (stir) ${ms(parts.stir)}` +
      ` | people's fight ${ms(parts.fight)} | rest ${ms(parts.tick - parts.stir - parts.fight)} | worst ${worst.toFixed(1)}` +
      ` | alive ${town.folk.filter((p) => p.health > 0 && p.downedAt < 0).length}/${town.beasts.length}`,
  );
}
const counts = process.argv.slice(3).map(Number).filter((n) => n > 0);
for (const monsters of counts.length ? counts : [100, 200, 300]) run(monsters);
