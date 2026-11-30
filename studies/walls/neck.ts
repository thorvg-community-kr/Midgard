// Prints the play area round its way in: '.' in play, ',' walkable beyond, '#' closed, 'G' the gate, 'C' the camp,
// 'W' where `neckWall` would stake the wall and 'o' its gap.
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { neckWall } from './neck-wall';

for (const seed of process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number)) {
  const town = newOdinTown(seed), area = playArea(town.world), map = town.world, w = map.width();
  const way = area.entries[area.way], plan = neckWall(town);
  console.log(`seed ${seed}: entries ${area.entries.length} way ${area.way} gate ${way.gate.x},${way.gate.y} width ${way.width} camp ${map.camp().x},${map.camp().y}`);
  const marks = new Map<number, string>();
  for (const t of plan.tiles) marks.set(Math.floor(t.y) * w + Math.floor(t.x), 'W');
  for (const t of plan.gap) marks.set(Math.floor(t.y) * w + Math.floor(t.x), 'o');
  marks.set(Math.floor(way.gate.y) * w + Math.floor(way.gate.x), 'G');
  marks.set(Math.floor(map.camp().y) * w + Math.floor(map.camp().x), 'C');
  const { left, top, right, bottom } = area.box;
  for (let y = top - 4; y < bottom + 4; ++y) {
    let row = '';
    for (let x = left - 6; x < right + 10; ++x) {
      const cell = y * w + x;
      row += marks.get(cell) ?? (area.inside[cell] && town.home.walkable({ x: x + 0.5, y: y + 0.5 }) ? (area.field[cell] ? ':' : '.') : town.home.open?.walkable({ x: x + 0.5, y: y + 0.5 }) ? ',' : '#');
    }
    console.log(row);
  }
}
