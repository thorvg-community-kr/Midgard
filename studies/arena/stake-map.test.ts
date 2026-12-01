// Where a tent can be staked on Ymir's brow, seed 5, tile by tile over the play area: allowed, or the reason it is
// refused (`buildingSite`'s own problem); and where the old reach of seven tiles round Odin at the start would have
// refused it. Writes JSON for `draw-stakes.py`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { setExperiments } from '../../packages/engine/src/experiments';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { point } from '../../packages/engine/src/geometry';

const out = process.env.STAKE_DUMP ?? 'artifacts/refactor/brow-fixes';
it('maps where a tent can be staked', () => {
  setExperiments({ arena: true });
  mkdirSync(out, { recursive: true });
  const town = newOdinTown(5), map = town.world, area = playArea(map), W = map.width(), odin = odinOf(town)!,
    size = structureSpec(Structure.Tent).size, cells: { x: number; y: number; ok: boolean; problem: string; far: boolean }[] = [];
  for (let cell = 0; cell < area.inside.length; ++cell) {
    if (!area.inside[cell]) continue;
    const x = cell % W, y = Math.floor(cell / W), at = point(x + 0.5, y + 0.5), { check } = town.buildingSite(Structure.Tent, at, 0);
    cells.push({ x, y, ok: check.ok, problem: check.ok ? '' : check.reason, far: Math.hypot(at.x - odin.position.x, at.y - odin.position.y) - size / 2 > 7 });
  }
  writeFileSync(`${out}/stakes-5.json`, JSON.stringify({ width: W, camp: map.camp(), cells, inside: [...area.inside], terrain: map.tiles.map((t) => t.terrain) }));
});
