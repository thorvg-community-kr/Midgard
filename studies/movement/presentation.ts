// Measures how evenly a walking unit moves across the screen from frame to frame, with the game's fixed 60 Hz
// ticks shown as they are and drawn between ticks (presented-motion.ts). Not a test: run by hand.
//   studies/movement/run.sh presentation
// The frame loop is game-render.ts's advanceSettlement, driven by frame clocks of a few kinds of screen.
import { Town } from '../../packages/engine/src/town';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { Calling, Race, Role } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { point, tileHalfWidth, tileHalfHeight, type Point } from '../../packages/engine/src/geometry';
import { setShare } from '../../packages/engine/src/odin-band';
import { beforeTick, presentBetweenTicks } from '../../apps/web/src/native/presented-motion';

const screen = (p: Point) => point((p.x - p.y) * tileHalfWidth, (p.x + p.y) * tileHalfHeight);

function scene(): Town {
  const town = newOdinTown(5),
    camp = town.world.camp();
  town.place(Structure.Camp, camp, 0);
  for (const b of town.placed) b.progress = 1;
  ++town.changes;
  town.stock().food = 4000;
  for (let i = 0; i < 12; ++i) {
    const p = town.makePerson(Role.Resident, Calling.Settler, town.grid.nearestWalkable(point(camp.x + 2 + Math.cos(i) * 1.5, camp.y + 4 + Math.sin(i) * 1.5)), Race.TreeBorn);
    p.autoMode = true;
    town.folk.push(p);
  }
  setShare(town, 1);
  odinOf(town)!.position = town.grid.nearestWalkable(point(camp.x + 2, camp.y + 4));
  return town;
}
/** Frame timestamps, seconds, of a kind of screen; a fixed hash stands in for the noise. */
function clock(kind: string, frames: number): number[] {
  const out: number[] = [];
  let t = 0;
  const noise = (i: number) => {
    let x = Math.imul(i + 1, 0x9e3779b1);
    x ^= x >>> 15;
    x = Math.imul(x, 0x85ebca6b);
    return ((x >>> 0) / 4294967296) * 2 - 1;
  };
  for (let i = 0; i < frames; ++i) {
    out.push(t);
    t +=
      kind === '60 Hz' ? 1 / 60 + noise(i) * 0.0004
      : kind === '144 Hz' ? 1 / 144
      : kind === '75 Hz' ? 1 / 75
      : kind === 'siege 40 fps' ? 0.025 + noise(i) * 0.006
      : 1 / 30;
  }
  return out;
}
function run(kind: string, between: boolean): string {
  const town = scene(),
    times = clock(kind, kind === '144 Hz' ? 1000 : kind === '75 Hz' ? 520 : kind === '60 Hz' ? 420 : 280),
    odin = odinOf(town)!,
    follower = town.folk.find((p) => p !== odin && town.band.has(p.id))!;
  let pending = 0,
    last = -1;
  const drawn: { at: Point; follower: Point; dt: number }[] = [];
  for (const seconds of times) {
    if (seconds > 1) steerOdin(town, point(1, 0.15));
    const elapsed = last < 0 ? 0 : seconds - last;
    last = seconds;
    // advanceSettlement, as in game-render.ts.
    const ticks = pending + elapsed * 60,
      steps = Math.floor(ticks + 1e-8);
    pending = Math.max(0, ticks - steps);
    for (let i = 0; i < steps; ++i) {
      if (i === steps - 1) beforeTick(town);
      town.advance(1 / 60, 1 / 60);
    }
    const back = between ? presentBetweenTicks(town, pending) : null;
    drawn.push({ at: screen(odin.position), follower: screen(follower.position), dt: elapsed });
    back?.();
  }
  // Walking straight, the fourth to the seventh second: the speed on screen frame by frame, against its mean.
  const speeds = (pick: (d: (typeof drawn)[0]) => Point) => {
    const out: number[] = [];
    for (let i = 1; i < drawn.length; ++i) {
      if (times[i] < 3 || times[i] > 6.5 || drawn[i].dt <= 0) continue;
      const a = pick(drawn[i - 1]),
        b = pick(drawn[i]);
      out.push(Math.hypot(b.x - a.x, b.y - a.y) / drawn[i].dt);
    }
    const mean = out.reduce((s, v) => s + v, 0) / out.length,
      spread = Math.sqrt(out.reduce((s, v) => s + (v - mean) ** 2, 0) / out.length) / mean,
      worst = Math.max(...out.map((v) => Math.abs(v - mean) / mean)),
      still = out.filter((v) => v < mean * 0.05).length / out.length;
    return `speed ${mean.toFixed(0)} px/s, spread ${(spread * 100).toFixed(1)}%, worst ${(worst * 100).toFixed(0)}%, frames that stand ${(still * 100).toFixed(0)}%`;
  };
  return `${kind.padEnd(13)} ${between ? 'between ticks' : 'ticks as they are'}\n    Odin      ${speeds((d) => d.at)}\n    follower  ${speeds((d) => d.follower)}`;
}
for (const kind of ['60 Hz', '75 Hz', '144 Hz', 'siege 40 fps']) for (const between of [false, true]) console.log(run(kind, between));
