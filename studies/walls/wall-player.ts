// What the scripted player of `studies/play` does with walls once Defences is chosen: it walls the field's neck
// (`neck-wall.ts`), stakes again what was torn down every twenty seconds, and in `gap` and `closed` posts the band just
// inside the wall. `post` posts the band there with no wall (the control), `none` is the player as it is. Odin walks to each stroke as the player would (a stroke begins within his reach).
import { Structure } from '../../packages/engine/src/building-catalog';
import { defences, setOpen } from '../../packages/engine/src/building-sets';
import { add, distance, scale, type Point } from '../../packages/engine/src/geometry';
import { inStakeReach, postBand } from '../../packages/engine/src/odin-band';
import { odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { Activity } from '../../packages/engine/src/person';
import type { Town } from '../../packages/engine/src/town';
import { stakeWall, tileCentre } from '../../packages/engine/src/wall-stroke';
import type { PlayExtra } from '../play/player';
import { neckWall } from './neck-wall';

export function wallPlayer(town: Town, app: { queueWork(kind: Activity, id: number): void }, mode: string) {
  const odin = odinOf(town)!, plan = neckWall(town, mode === 'closed' ? 0 : 2), state = { staked: -1 };
  let restakeAt = 0;
  const walls = () => town.placed.filter((b) => b.kind === Structure.Wall);
  function* walk(at: Point, near: number): Generator<void> {
    const until = town.time + 60;
    if (!walkOdin(town, town.grid.nearestWalkable(at))) return;
    while (town.time < until && distance(odin.position, at) > near) {
      if (!odin.moving() && !odin.ordered && !walkOdin(town, town.grid.nearestWalkable(at))) return;
      yield;
    }
  }
  /** Each run of touching tiles not standing or staked is a stroke of its own. */
  function* stakeMissing(): Generator<void> {
    const have = new Set(walls().map((b) => `${Math.floor(b.center.x)},${Math.floor(b.center.y)}`));
    const runs: Point[][] = [];
    for (const t of plan.tiles.filter((t) => !have.has(`${t.x},${t.y}`))) {
      const run = runs.at(-1), last = run?.at(-1);
      if (run && last && Math.abs(last.x - t.x) + Math.abs(last.y - t.y) === 1) run.push(t);
      else runs.push([t]);
    }
    for (const part of runs) {
      const first = tileCentre(part[0]);
      if (!inStakeReach(town, first)) yield* walk(first, 4);
      // The stroke runs through the middles of its tiles.
      for (const id of stakeWall(town, part.map(tileCentre))) app.queueWork(Activity.Building, id);
    }
  }
  function* defence(): Generator<void> {
    if (mode === 'none' || !setOpen(town, defences)) return;
    if (mode !== 'post' && (state.staked < 0 || town.time >= restakeAt)) {
      if (state.staked < 0) state.staked = town.time;
      restakeAt = town.time + 20;
      yield* stakeMissing();
    }
    if ((mode === 'gap' || mode === 'closed' || mode === 'post') && !town.band.posted) {
      yield* walk(add(plan.middle, scale(plan.inward, 2)), 1);
      postBand(town);
    }
  }
  const extra: PlayExtra = { prefer: mode === 'none' ? [] : ['set:defence'], defence };
  return { extra, plan, state, walls };
}
