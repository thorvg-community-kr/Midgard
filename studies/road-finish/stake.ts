// Tries the road tool's checks in a fresh game: from the first fire, from a placed tent, from a road, and free.
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Structure } from '../../packages/engine/src/building-catalog';
import { add, point, type Point } from '../../packages/engine/src/geometry';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { draftRoad } from '../../apps/web/src/native/road-stroke';
import { project } from '../../packages/engine/src/geometry';
const town = newOdinTown(5), odin = odinOf(town)!;
town.told.push('perk:set:roads');
console.log('buildings', town.buildings().map((b) => `${Structure[b.kind]}@${b.center.x.toFixed(1)},${b.center.y.toFixed(1)} built ${b.built()}`).join('; '));
const fire = town.buildings()[0];
const spot = town.buildingSite(Structure.Tent, add(odin.position, point(4, 0)), 0);
console.log('tent site', spot.check.ok, spot.check.reason, town.place(Structure.Tent, spot.spot.center, spot.spot.angle));
const tent = town.buildings().at(-1)!;
const draft = (stroke: Point[]) => draftRoad({ town, stroke, cursor: stroke.at(-1)!, mouse: point(0, 0), zoom: 4,
  toScreen: (w) => { const p = project(w.x, w.y); return point(p.x * 4, p.y * 4); } });
const line = (from: Point, dx: number, dy: number, n = 8) => Array.from({ length: n * 4 + 1 }, (_, i) => add(from, point((dx * i) / 4, (dy * i) / 4)));
const tryIt = (name: string, stroke: Point[]) => {
  const path = draft(stroke), check = path.length >= 2 ? town.canBuildRoad(path) : null;
  console.log(name, 'path', path.length, check ? (check.ok ? 'ok' : check.reason) : 'no path');
  return check?.ok ? town.buildRoad(path) : false;
};
for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) tryIt(`from fire ${dx},${dy}`, line(fire.center, dx, dy));
for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) tryIt(`from tent ${dx},${dy}`, line(tent.center, dx, dy));
for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) tryIt(`free ${dx},${dy}`, line(add(odin.position, point(dx * 6, dy * 6)), dx, dy, 5));
const r0 = town.roads().roads()[0];
console.log('road0', r0.line[0], r0.line.at(-1), 'built', r0.built);
const e = r0.line.at(-1)!, m = r0.along(0.5);
tryIt('from road end', line(e, 0.7, 0.7, 4));
tryIt('from road middle', line(m, 0, 1, 5));
tryIt('to tent', line(add(tent.center, point(-5, -3)), 5 / 8, 3 / 8).concat([tent.center]));
tryIt('to fire', line(add(fire.center, point(3, 3)), -3 / 8, -3 / 8).concat([fire.center]));
console.log('direct sharp from tent', town.canBuildRoad([sharpAnchor(tent.door()), sharpAnchor(add(tent.door(), point(0, 6)))]).reason);
