// Measures how fast Odin and his band go on the screen in the eight screen directions. Not a test: run by hand.
//   studies/movement/run.sh screen-speed
// Numbers are px a second at zoom 1 (one tile is 64 px across and 32 px high); times 2.46 for the usual zoom.
import { Town } from '../../packages/engine/src/town';
import { newOdinTown, odinOf, steerOdin, walkOdin } from '../../packages/engine/src/odin-player';
import { Calling, Race, Role, type Person } from '../../packages/engine/src/person';
import { Terrain } from '../../packages/engine/src/world-types';
import { normalized, point, project, unproject, type Point } from '../../packages/engine/src/geometry';
import { setShare } from '../../packages/engine/src/odin-band';

const dt = 1 / 60;
const screen = (p: Point) => project(p.x, p.y);
const gap = (a: Point, b: Point) => {
  const s = screen(a), t = screen(b);
  return Math.hypot(s.x - t.x, s.y - t.y);
};
const directions: [string, number, number][] = [
  ['right', 1, 0], ['down-right', 1, 1], ['down', 0, 1], ['down-left', -1, 1],
  ['left', -1, 0], ['up-left', -1, -1], ['up', 0, -1], ['up-right', 1, -1],
];

/** A town on a field of open grass, 60 tiles a side around the founding spot, so the ground never changes the pace. */
function town(seed = 5): Town {
  const t = newOdinTown(seed),
    at = t.world.camp();
  for (let y = Math.floor(at.y) - 30; y < at.y + 30; ++y)
    for (let x = Math.floor(at.x) - 30; x < at.x + 30; ++x)
      if (t.world.inside(x, y)) Object.assign(t.world.at(x, y), { terrain: Terrain.Grass, trees: 0, dungeon: -1, revealed: true });
  t.beasts.length = 0;
  ++t.changes;
  t.advance(dt);
  return t;
}
const openSpot = (t: Town) => point(Math.floor(t.world.camp().x) + 0.5, Math.floor(t.world.camp().y) + 0.5);
/** Screen px a second over the span from `from` to `to` seconds of walking. */
function odinSpeeds(how: 'keys' | 'click'): string {
  const row: string[] = [];
  for (const [name, kx, ky] of directions) {
    const t = town(), odin = odinOf(t)!;
    odin.position = openSpot(t);
    for (let i = 0; i < 30; ++i) t.advance(dt);
    const way = unproject(kx, ky);
    if (how === 'keys') steerOdin(t, way);
    else {
      const d = normalized(way);
      walkOdin(t, point(odin.position.x + d.x * 8, odin.position.y + d.y * 8));
    }
    for (let i = 0; i < 30; ++i) t.advance(dt);
    const start = { ...odin.position };
    for (let i = 0; i < 60; ++i) t.advance(dt);
    row.push(`${name} ${gap(start, odin.position).toFixed(1)}`);
    steerOdin(t, point());
  }
  return row.join(', ');
}
function child(t: Town, at: Point): Person {
  const p = t.makePerson(Role.Resident, Calling.Settler, t.grid.nearestWalkable(at), Race.TreeBorn);
  p.autoMode = true;
  t.folk.push(p);
  return p;
}
/** A band of twenty follows Odin for eight seconds one way; its spread and lag at the end, and its pace. */
function band(): string[] {
  const rows: string[] = [];
  for (const [name, kx, ky] of directions.filter((_, i) => i % 2 === 0)) {
    const t = town(), odin = odinOf(t)!;
    const way = normalized(unproject(kx, ky));
    // Room behind and ahead: start well back from an open spot along the way.
    const middle = openSpot(t);
    odin.position = t.grid.nearestWalkable(point(middle.x - way.x * 10, middle.y - way.y * 10));
    for (let i = 0; i < 20; ++i) child(t, point(odin.position.x + Math.cos(i * 2.4) * (1 + 0.4 * Math.sqrt(i)), odin.position.y + Math.sin(i * 2.4) * (1 + 0.4 * Math.sqrt(i))));
    setShare(t, 1);
    for (let i = 0; i < 180; ++i) t.advance(dt);
    steerOdin(t, unproject(kx, ky));
    const crowd = () => t.folk.filter((p) => t.band.has(p.id));
    let lagMost = 0, spreadMost = 0, starts: Point[] = [], odinStart = point();
    for (let i = 0; i < 8 * 60; ++i) {
      t.advance(dt);
      if (i === 4 * 60) (starts = crowd().map((p) => ({ ...p.position }))), (odinStart = { ...odin.position });
      if (i < 2 * 60) continue;
      const s = screen(odin.position), heading = { x: 0, y: 0 };
      const h = screen(point(odin.position.x + way.x, odin.position.y + way.y));
      const hl = Math.hypot(h.x - s.x, h.y - s.y);
      heading.x = (h.x - s.x) / hl, heading.y = (h.y - s.y) / hl;
      for (const p of crowd()) {
        const q = screen(p.position), behind = (s.x - q.x) * heading.x + (s.y - q.y) * heading.y;
        lagMost = Math.max(lagMost, behind);
        spreadMost = Math.max(spreadMost, Math.hypot(s.x - q.x, s.y - q.y));
      }
    }
    steerOdin(t, point());
    const people = crowd(),
      pace = people.reduce((sum, p, i) => sum + gap(starts[i] ?? p.position, p.position), 0) / Math.max(1, people.length) / 4;
    rows.push(
      `${name.padEnd(6)} Odin ${(gap(odinStart, odin.position) / 4).toFixed(1)} px/s, followers ${pace.toFixed(1)} px/s, ` +
        `farthest behind ${lagMost.toFixed(0)} px, farthest from Odin ${spreadMost.toFixed(0)} px (n=${people.length})`,
    );
  }
  return rows;
}

console.log(`Odin by keys   (px/s): ${odinSpeeds('keys')}`);
console.log(`Odin by click  (px/s): ${odinSpeeds('click')}`);
console.log('A band of twenty, eight seconds one way (px at zoom 1):');
for (const row of band()) console.log('  ' + row);
