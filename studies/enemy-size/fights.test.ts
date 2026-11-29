// Plays the Combat Simulator's presets to their end and prints how each went, so a change of the monsters' bodies
// can be compared before and after. Run: SIZE=off|on npx vitest run --config studies/enemy-size/vitest.config.ts fights
import { it } from 'vitest';
import { combatPresets, createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { isOdin } from '../../packages/engine/src/odin-identity';

it('plays the presets', { timeout: 1_200_000 }, () => {
  const rows: string[] = [];
  const runs = combatPresets.flatMap((preset) =>
    preset.id === 'crowd' ? (process.env.CROWD ? [41, 42, 43].map((seed) => ({ preset, seed })) : []) : [{ preset, seed: preset.setup.seed }]);
  for (const { preset, seed } of runs) {
    const town = createCombatTown({ ...presetSetup(preset.id), seed }),
      children = () => town.folk.filter((p) => !isOdin(p) && p.health > 0).length,
      foes = () => town.monsters().filter((m) => m.health > 0 && !m.insideLair).length,
      start = children();
    let t = 0;
    for (; t < 60 * 180; ++t) {
      town.advance(1 / 60, 1 / 60);
      if (t > (preset.id === 'nearest-place' ? 60 * 60 : 120) && (!foes() || !children())) break;
    }
    rows.push(`${(preset.id + ' ' + seed).padEnd(17)} children ${start} -> ${children()}  foes left ${foes()}  seconds ${(t / 60).toFixed(1)}  places ${Object.values(town.sieges).filter(Boolean).length}`);
  }
  console.log(rows.join('\n'));
});
