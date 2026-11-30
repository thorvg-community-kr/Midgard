// How long the player's input waits on Odin's own work: he stands by a stand of trees and fells one on his own, and the
// player presses a movement key (or clicks a spot) at a share of a work stroke. Counts the ticks (60 a second) from
// the input to his first step. Also tells how far from his feet the thing he works on his own lies.
//   studies/movement/run.sh work-cut
import { newOdinTown, odinOf, steerOdin, walkOdin } from '../../packages/engine/src/odin-player';
import { distance, point } from '../../packages/engine/src/geometry';
import { wildTrees, treePosition } from '../../packages/engine/src/world-map';
import { activeWorkStroke } from '../../packages/engine/src/work-stroke';
import { Activity } from '../../packages/engine/src/person';

const dt = 1 / 60;
function trial(share: number, click: boolean, wake = false): { ticks: number; kind: string; gap: number } {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    camp = town.world.camp();
  town.beasts = [];
  // A walkable tile beside a tree, near the camp.
  let best = camp,
    nearest = Infinity;
  for (let y = Math.floor(camp.y) - 20; y <= camp.y + 20; ++y)
    for (let x = Math.floor(camp.x) - 20; x <= camp.x + 20; ++x) {
      const at = point(x + 0.5, y + 0.5);
      if (!town.grid.walkable(at) || wildTrees(town.world, x, y) > 0 || wildTrees(town.world, x + 1, y) <= 0) continue;
      const gap = distance(at, camp);
      if (gap < nearest) (nearest = gap), (best = at);
    }
  odin.position = best;
  town.reveal(best.x, best.y, 10);
  // The mana is spent, so a tree is felled rather than given life; the player has left him be.
  odin.purse = wake ? 0 : 1e6;
  steerOdin(town, point(1, 0));
  town.advance(dt);
  odin.position = best;
  steerOdin(town, point(), false);
  let kind = 'Give life',
    gap = 0;
  if (wake) {
    const giving = () => (town as unknown as { giving?: { since: number } | null }).giving;
    for (let i = 0; i < 1200 && !(giving()?.since !== undefined && giving()!.since >= 0); ++i) town.advance(dt);
    if (!giving()) throw Error('No Give life');
    // Give life holds about a second: the input comes at that share of it.
    const since = giving()!.since;
    while (town.time < since + share - 1e-9) town.advance(dt);
  } else {
    let stroke = null;
    for (let i = 0; i < 1200 && !(stroke = activeWorkStroke(odin, town.time)); ++i) town.advance(dt);
    if (!stroke) throw Error('No work stroke');
    kind = Activity[stroke.activity];
    gap = distance(stroke.aim, odin.position);
    while (town.time < stroke.start + (stroke.end - stroke.start) * share - 1e-9) town.advance(dt);
  }
  const from = { ...odin.position };
  if (click) walkOdin(town, town.grid.nearestWalkable(point(from.x - 3, from.y)));
  let ticks = 0;
  for (; ticks < 180 && distance(from, odin.position) < 1e-4; ++ticks) {
    if (!click) steerOdin(town, point(-1, 0));
    town.advance(dt);
  }
  return { ticks, kind, gap };
}
void treePosition;
for (const wake of [false, true])
for (const click of [false, true])
  for (const share of [0.1, 0.5, 0.9]) {
    const r = trial(share, click, wake);
    console.log(`${click ? 'click-walk' : 'held key  '} at ${share} of ${r.kind === 'Give life' ? 'Give life' : `a ${r.kind} stroke (${r.gap.toFixed(2)} tiles from his feet)`}: first step after ${r.ticks} ticks`);
  }
