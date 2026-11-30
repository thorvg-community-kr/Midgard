// Measures the blows of Odin and the tree children: whether a blow hits nothing, how many enemies it hits, how long
// a fight takes and what a tick costs. The Combat Simulator's presets and 160 tree children against 240 raiders, each
// seeded and on fixed ticks. Runs on any copy of the game.
// Run: npx vitest run --config studies/area-blows/vitest.config.ts
import { it } from 'vitest';
import { performance } from 'node:perf_hooks';
import { combatPresets, createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { swingTally } from '../../packages/engine/src/swing';
import type { Town } from '../../packages/engine/src/town';
import { gateSealed } from '../../packages/engine/src/gate-seals';

const tick = 1 / 60;
function run(name: string, town: Town, limit: number, place = false): string {
  const children = () => town.folk.filter((p) => !isOdin(p) && p.health > 0).length,
    foes = () => town.monsters().filter((m) => m.health > 0 && !m.insideLair).length,
    start = children(),
    slainAtStart = town.chronicle.monstersSlain,
    foesAtStart = foes(),
    ours = new Set(town.folk.map((p) => p.id)),
    blows = new Set<string>();
  let serial = town.hits().length ? town.hits()[town.hits().length - 1].serial + 1n : 0n,
    struck = 0,
    spent = 0,
    ticks = 0,
    cleared = -1,
    busy = 0,
    t = 0;
  for (; t < limit * 60; ++t) {
    const before = performance.now();
    town.advance(tick, tick);
    spent += performance.now() - before;
    if (t === 1199) busy = spent / 1200;
    ++ticks;
    for (const hit of town.hits()) {
      if (hit.serial < serial) continue;
      serial = hit.serial + 1n;
      if (hit.onPerson || hit.attacker === undefined || !ours.has(hit.attacker)) continue;
      blows.add(`${hit.attacker}@${hit.at}`);
      if ((hit.creature ?? -1) >= 0) ++struck;
    }
    if (cleared < 0 && !place && foes() <= Math.floor(foesAtStart * 0.05)) cleared = t / 60;
    if (!children() || (place ? gateSealed(town, 0) : t > 120 && !foes())) break;
  }
  const left = town.monsters().filter((m) => m.health > 0 && !m.insideLair);
  if (left.length && left.length < 4) console.log(name, 'left', left.map((m) => `${m.rank}@${m.position.x.toFixed(1)},${m.position.y.toFixed(1)} raider ${m.raider} angry ${m.angry}`).join('; '));
  const tally = swingTally(town),
    swung = tally.hits + tally.whiffs,
    empty = Math.max(0, swung - blows.size),
    won = !children() ? 'monsters' : (place ? gateSealed(town, 0) : !foes()) ? 'children' : 'undecided';
  return `${name.padEnd(14)} ${won.padEnd(9)} ${(t / 60).toFixed(1).padStart(6)}s  lost ${String(start - children()).padStart(3)}/${start}` +
    `  slain ${String(town.chronicle.monstersSlain - slainAtStart).padStart(3)} left ${String(foes()).padStart(3)}  blows ${String(swung).padStart(5)}  empty ${String(empty).padStart(4)} (${((100 * empty) / Math.max(1, swung)).toFixed(1)}%)` +
    `  whiffs ${String(tally.whiffs).padStart(4)}  95% by ${cleared < 0 ? '-' : cleared.toFixed(1) + 's'}  hit/blow ${(struck / Math.max(1, blows.size)).toFixed(2)}  tick ${(spent / ticks).toFixed(3)} ms  first 20 s ${busy ? busy.toFixed(3) + ' ms' : '-'}`;
}
it('measures area blows', { timeout: 3_600_000 }, () => {
  const rows: string[] = [];
  for (const preset of combatPresets) {
    if (process.env.HORDE && preset.id !== 'crowd') continue;
    const town = createCombatTown(presetSetup(preset.id));
    const place = preset.id === 'nearest-place' || preset.id === 'guardian';
    rows.push(run(preset.id, town, place ? 240 : 120, place));
  }
  const horde = presetSetup('crowd');
  horde.foes = { ...horde.foes, swarm: 170, brute: 30, spitter: 40 };
  rows.push(run('160 v 240', createCombatTown(horde), 120));
  console.log('\n' + rows.join('\n'));
});
