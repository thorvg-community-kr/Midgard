// Measures how long the player's input waits on Odin's swing: a monster stands in his reach, he begins a thrust, and the
// player presses a movement key (or clicks a spot) at a share of the swing. Counts the ticks (60 a second) from the
// input to his first step, and whether the blow landed.
//   studies/movement/run.sh swing-cut
import { newOdinTown, odinOf, steerOdin, walkOdin } from '../../packages/engine/src/odin-player';
import { Monster } from '../../packages/engine/src/person';
import { distance, point } from '../../packages/engine/src/geometry';

const dt = 1 / 60;
function trial(share: number, click: boolean): { ticks: number; landed: boolean | null } {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    at = town.grid.nearestWalkable(town.world.camp());
  odin.position = at;
  town.beasts = [];
  const foe = new Monster(town.nextMonster++, -1, town.grid.nearestWalkable(point(at.x + 0.7, at.y)));
  foe.health = foe.vigor = 1e6;
  foe.ready = town.clock() + 1e6;
  town.beasts.push(foe);
  // He strikes on his own once the player has left him be.
  steerOdin(town, point(1, 0));
  town.advance(dt);
  steerOdin(town, point(), false);
  for (let i = 0; i < 600 && !odin.swing; ++i) town.advance(dt);
  const s = odin.swing;
  if (!s) throw Error('No swing');
  while (town.time < s.start + (s.end - s.start) * share - 1e-9) town.advance(dt);
  const from = { ...odin.position };
  if (click) walkOdin(town, town.grid.nearestWalkable(point(from.x - 3, from.y)));
  let ticks = 0;
  for (; ticks < 120 && distance(from, odin.position) < 1e-4; ++ticks) {
    if (!click) steerOdin(town, point(-1, 0));
    town.advance(dt);
  }
  return { ticks, landed: s.landed };
}
for (const click of [false, true])
  for (const share of [0.1, 0.5, 0.9]) {
    const r = trial(share, click);
    console.log(`${click ? 'click-walk' : 'held key  '} at ${share} of the swing: first step after ${r.ticks} ticks; blow ${r.landed === null ? 'undecided' : r.landed ? 'landed' : 'did not land'}`);
  }
