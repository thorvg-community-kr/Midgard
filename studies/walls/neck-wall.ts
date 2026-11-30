// Where a player walls the field's neck: across the way in, the shortest stroke a few tiles inside it that parts the
// way in from the camp on the creatures' own ground (no way round it), with a gap of `gap` tiles in its middle.
import { add, distance, normalized, point, rotated, scale, sub, type Point } from '../../packages/engine/src/geometry';
import { inPlay, playArea } from '../../packages/engine/src/play-area';
import type { Town } from '../../packages/engine/src/town';
import { wallTiles } from '../../packages/engine/src/wall-stroke';

export interface NeckPlan { tiles: Point[]; gap: Point[]; middle: Point; inward: Point; sealed: boolean }
export function neckWall(town: Town, gap = 2, from = 6, to = 6, span = 12): NeckPlan {
  const area = playArea(town.world), way = area.entries[area.way], map = town.world, open = town.home.open ?? town.home;
  const w = map.width(), h = map.height(), camp = map.camp();
  const toward = normalized(sub(camp, way.gate));
  const walk = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && open.walkable(point(x + 0.5, y + 0.5));
  /** True when the creatures could walk from the gate to the camp round the tiles `shut`. */
  const parted = (shut: Set<number>): boolean => {
    const seen = new Uint8Array(w * h), queue = [Math.floor(way.gate.y) * w + Math.floor(way.gate.x)], goal = Math.floor(camp.y) * w + Math.floor(camp.x);
    seen[queue[0]] = 1;
    while (queue.length) {
      const cell = queue.pop()!, x = cell % w, y = (cell - x) / w;
      if (cell === goal) return false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, next = ny * w + nx;
        if (!walk(nx, ny) || seen[next] || shut.has(next) || distance(point(nx, ny), way.gate) > 60) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    return true;
  };
  let best: NeckPlan | null = null;
  for (let turn = 0; turn <= 0; turn += 10)
    for (let inset = from; inset <= to; inset += 1) {
      const inward = rotated(toward, (turn * Math.PI) / 180), across = point(-inward.y, inward.x),
        middle = add(way.gate, scale(toward, inset));
      if (!inPlay(map, middle)) continue;
      const ground = (at: Point) => inPlay(map, at) && open.walkable(at);
      // Across the field from rim to rim: as far each way as the play area's ground reaches within `span` tiles.
      const end = (side: number): Point => {
        let last = 0;
        for (let t = 0; t <= span; t += 0.5) if (ground(add(middle, scale(across, side * t)))) last = t;
        return add(middle, scale(across, side * last));
      };
      const tiles = wallTiles([end(-1), end(1)], 80).filter((t) => ground(point(t.x + 0.5, t.y + 0.5)));
      // A line that parts the way in from the camp first; else the shortest across the play area.
      const sealed = tiles.length <= 40 && parted(new Set(tiles.map((t) => t.y * w + t.x)));
      if (tiles.length < 3 || (best && (best.sealed && !sealed || (best.sealed === sealed && tiles.length >= best.tiles.length)))) continue;
      best = { tiles, gap: [], middle, inward: toward, sealed };
    }
  const plan = best ?? { tiles: [], gap: [], middle: way.gate, inward: toward, sealed: false };
  if (gap > 0 && plan.tiles.length) {
    const order = [...plan.tiles].sort((p, q) => distance(point(p.x + 0.5, p.y + 0.5), plan.middle) - distance(point(q.x + 0.5, q.y + 0.5), plan.middle));
    plan.gap = order.slice(0, gap);
    plan.tiles = plan.tiles.filter((t) => !plan.gap.includes(t));
  }
  return plan;
}
