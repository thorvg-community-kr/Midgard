// Measures the jitter of moving units and of monsters that strike, tick by tick. Not a test: run by hand.
//   studies/movement/run.sh jitter [scene]     scenes: follow, base, siege (all by default)
// Every number is per unit-second of the measured span, on the screen at zoom 1 (a tile is 32 px across).
import { Town } from '../../packages/engine/src/town';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { Activity, Calling, Monster, Race, Role, type Person } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { point, tileHalfWidth, tileHalfHeight, type Point } from '../../packages/engine/src/geometry';
import { tickProbe } from '../../packages/engine/src/town-tick';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { hardenRaider, rankMonster } from '../../packages/engine/src/monster-ranks';
import { planRaiderApproach, navigationProbe, monsterAim } from '../../packages/engine/src/monster-navigation';
import { addInventory } from '../../packages/engine/src/equipment';
import { setShare, postBand } from '../../packages/engine/src/odin-band';
import { monsterFacing, turnToward, type MonsterFacing } from '../../packages/native-renderer/src/monster-facing';

const dt = 1 / 60;
const screen = (p: Point) => point((p.x - p.y) * tileHalfWidth, (p.x + p.y) * tileHalfHeight);

function child(town: Town, at: Point, item: string): Person {
  const p = town.makePerson(Role.Resident, Calling.Settler, town.grid.nearestWalkable(at), Race.TreeBorn);
  if (item && addInventory(p, item)) {
    const slot = item.includes('axe') || item.includes('pick') ? 'tool1' : 'weapon';
    p.equipment[slot] = p.inventory.findIndex((stack) => stack?.item === item) + 1;
  }
  p.autoMode = true;
  town.folk.push(p);
  return p;
}
function base(seed = 5): Town {
  const town = newOdinTown(seed),
    camp = town.world.camp();
  town.place(Structure.Camp, camp, 0);
  for (const b of town.placed) b.progress = 1;
  ++town.changes;
  town.stock().wood = 30;
  town.stock().food = 4000;
  town.reveal(camp.x, camp.y, 30);
  return town;
}
function ring(center: Point, i: number, gap = 1.5): Point {
  const r = gap + 0.45 * Math.sqrt(i);
  return point(center.x + Math.cos(i * 2.4) * r, center.y + Math.sin(i * 2.4) * r);
}
function raider(town: Town, at: Point, rank: MonsterRank): Monster {
  const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(at));
  m.raider = true;
  m.home = { ...m.position };
  m.prey = town.camp()?.id ?? -1;
  m.level = 4;
  m.health = m.vigor = 60;
  m.strength = 0.02;
  rankMonster(m, rank, false);
  hardenRaider(m);
  town.beasts.push(m);
  planRaiderApproach(town, m);
  return m;
}

interface Track {
  last?: Point;
  step?: Point;
  moving: boolean;
  stillSince: number;
  facing: number;
  flips: number;
  reversals: number;
  tinyReversals: number;
  stutters: number;
  speedChange: number;
  moved: number;
  seconds: number;
  /** Causes of reversals, by the part of the tick that moved the unit back. */
  causes: Map<string, number>;
  flipCauses: Map<string, number>;
  facingState?: MonsterFacing;
  /** Sum of the second difference of the screen position, px: what a smooth walk does not have. */
  shake: number;
  raw?: Point;
  shakeTicks: number;
  bigShakes: number;
}
const track = (): Track => ({ moving: false, stillSince: -1, facing: 1, flips: 0, reversals: 0, tinyReversals: 0, stutters: 0, speedChange: 0, moved: 0, seconds: 0, shake: 0, shakeTicks: 0, bigShakes: 0, causes: new Map(), flipCauses: new Map() });
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
/** Reversals and flips of people by second of the measured span, for a timeline. */
const timeline = { reversals: [] as number[], flips: [] as number[], start: 0 };

/** The drawn facing of a resident or tree child as the renderer had it (world-people.ts), from engine state alone. */
function personAhead(town: Town, p: Person, last: Point | undefined): { ahead: Point; threshold: number } {
  let ahead = p.moving() ? point(p.path[0].x - p.position.x, p.path[0].y - p.position.y) : last ? point(p.position.x - last.x, p.position.y - last.y) : point();
  let threshold = 0.0001;
  if (p.activity === Activity.Fighting && !p.moving()) {
    const foe = p.foe >= 0 ? town.creatureTarget(p.foe) : null;
    if (foe) ahead = point(foe.position.x - p.position.x, foe.position.y - p.position.y);
    threshold = 2 / tileHalfWidth;
  }
  return { ahead, threshold };
}
/** The monsters' drawn facing as it was before this owner's change (world-people.ts). */
function oldMonsterFacing(town: Town, m: Monster, last: Point | undefined, facing: number): number {
  const moved = last ? point(m.position.x - last.x, m.position.y - last.y) : point();
  let ahead = m.path.length ? point(m.path[0].x - m.position.x, m.path[0].y - m.position.y) : moved,
    threshold = 0.0001;
  const period = m.swingAt >= 0 ? Math.max(0.2, m.ready - m.swingAt) : 1;
  if (m.swingAt >= 0 && town.time - m.swingAt < period && m.swingHeading) {
    ahead = m.swingHeading;
    threshold = 2 / tileHalfWidth;
  }
  return Math.abs(ahead.x - ahead.y) > threshold ? (ahead.x - ahead.y < 0 ? -1 : 1) : facing;
}

interface Watch {
  people: Person[];
  monsters: Monster[];
}
function measure(name: string, town: Town, watch: () => Watch, script: (tick: number) => void, warm: number, ticks: number, newFacing: boolean): void {
  const tracks = new Map<string, Track>();
  // Where each unit stood after each part of the tick: what moved it back is the cause.
  let marks = new Map<string, Map<string, Point>>();
  const mark = (part: string) => {
    const at = new Map<string, Point>();
    for (const p of town.folk) at.set(`p${p.id}`, { ...p.position });
    for (const m of town.beasts) at.set(`m${m.id}`, { ...m.position });
    marks.set(part, at);
  };
  const parts = ['start', 'monsters moved', 'monsters separated', 'band', 'people', 'separate people'];
  tickProbe.lap = (part) => {
    if (part === 'start' || part === 'band' || part === 'people' || part === 'separate people') mark(part);
  };
  navigationProbe.separating = () => mark('monsters moved');
  navigationProbe.separated = () => mark('monsters separated');
  let places = new Map<number, Point>(),
    placeMoves = 0,
    goals = new Map<number, Point>(),
    goalMoves = 0,
    foeChanges = 0;
  const foes = new Map<number, number>();
  const cause = (key: string, back: Point): string => {
    // The part that moved the unit most against the way it went before.
    let best = 'other',
      most = 0;
    for (let i = 1; i < parts.length; ++i) {
      const a = marks.get(parts[i - 1])?.get(key),
        b = marks.get(parts[i])?.get(key);
      if (!a || !b) continue;
      const s = screen(point(b.x - a.x, b.y - a.y)),
        against = -(s.x * back.x + s.y * back.y);
      if (against > most) {
        most = against;
        best = parts[i];
      }
    }
    return best;
  };
  for (let i = 0; i < warm + ticks; ++i) {
    script(i);
    marks = new Map();
    town.advance(dt);
    if (i < warm) continue;
    if (i === warm) { timeline.start = town.time; timeline.reversals = []; timeline.flips = []; }
    const { people, monsters } = watch();
    const units: [string, Point, boolean, number | null, string][] = [];
    for (const p of people) {
      if (p.health <= 0 || p.inside) continue;
      const key = `p${p.id}`,
        t = tracks.get(key);
      const { ahead, threshold } = personAhead(town, p, t?.last);
      // The rule recommended to the figures' owner: a walker turns only for a clear turn across the screen, and a
      // shove of a stander is no turn.
      const aimed = threshold > 0.001;
      const f = newFacing
        ? aimed
          ? Math.abs(ahead.x - ahead.y) > threshold ? (ahead.x - ahead.y < 0 ? -1 : 1) : null
          : p.moving() ? turnToward(t?.facing ?? 1, ahead) : null
        : Math.abs(ahead.x - ahead.y) > threshold ? (ahead.x - ahead.y < 0 ? -1 : 1) : null;
      units.push([key, p.position, p.moving(), f, p.activity === Activity.Fighting ? 'fighting' : p.moving() ? 'walking' : 'standing']);
    }
    for (const m of monsters) {
      if (m.health <= 0 || m.insideLair) continue;
      const key = `m${m.id}`;
      let t = tracks.get(key);
      if (!t) tracks.set(key, (t = track()));
      let f: number;
      if (newFacing) {
        t.facingState ??= { facing: 1, last: null };
        f = monsterFacing(t.facingState, m, town.time, monsterAim(town, m)).facing;
      } else f = oldMonsterFacing(town, m, t.last, t.facing);
      const striking = m.swingAt >= 0 && town.time - m.swingAt < 1.5;
      units.push([key, m.position, m.path.length > 0, f, striking ? 'striking' : m.path.length ? 'walking' : 'standing']);
    }
    for (const [key, at, , f, doing] of units) {
      let t = tracks.get(key);
      if (!t) tracks.set(key, (t = track()));
      t.seconds += dt;
      if (f !== null && f !== t.facing) {
        if (t.last) {
          ++t.flips;
          if (key[0] === 'p') { const k = Math.floor(town.time - timeline.start); timeline.flips[k] = (timeline.flips[k] ?? 0) + 1; }
          bump(t.flipCauses, doing);
        }
        t.facing = f;
      }
      if (t.last) {
        const s = screen(point(at.x - t.last.x, at.y - t.last.y)),
          len = Math.hypot(s.x, s.y);
        t.moved += len;
        const going = len > 0.02;
        if (t.raw) {
          const jerk = Math.hypot(s.x - t.raw.x, s.y - t.raw.y);
          t.shake += jerk;
          ++t.shakeTicks;
          if (jerk > 0.25) ++t.bigShakes;
        }
        t.raw = s;
        if (going && t.step) {
          const prev = Math.hypot(t.step.x, t.step.y);
          if (prev > 0.02 && s.x * t.step.x + s.y * t.step.y < 0) {
            ++t.reversals;
            if (key[0] === 'p') { const k = Math.floor(town.time - timeline.start); timeline.reversals[k] = (timeline.reversals[k] ?? 0) + 1; }
            if (Math.max(len, prev) < 1) ++t.tinyReversals;
            bump(t.causes, `${cause(key, point(t.step.x / prev, t.step.y / prev))} (${doing})`);
          }
          if (prev > 0.02) t.speedChange += Math.abs(len - prev);
        }
        // A stop of less than half a second between two walks is a stutter.
        if (going && !t.moving && t.stillSince >= 0 && town.time - t.stillSince < 0.5) ++t.stutters;
        if (!going && t.moving) t.stillSince = town.time;
        t.moving = going;
        if (going) t.step = s;
      }
      t.last = { ...at };
    }
    // The band's places and goals: how often they move under a follower.
    for (const [id, place] of town.band.places) {
      const was = places.get(id);
      if (was && Math.hypot(was.x - place.x, was.y - place.y) > 0.001) ++placeMoves;
    }
    places = new Map([...town.band.places].map(([id, p]) => [id, { ...p }]));
    for (const p of people) {
      const was = goals.get(p.id);
      if (was && p.moving() && Math.hypot(was.x - p.goal.x, was.y - p.goal.y) > 0.001) ++goalMoves;
      if (p.moving()) goals.set(p.id, { ...p.goal });
    }
    for (const p of people) {
      if (foes.has(p.id) && foes.get(p.id) !== p.foe && p.foe >= 0) ++foeChanges;
      foes.set(p.id, p.foe);
    }
  }
  tickProbe.lap = null;
  navigationProbe.separating = navigationProbe.separated = null;
  const sum = (kind: string, f: (t: Track) => number) => [...tracks].filter(([k]) => k[0] === kind).reduce((s, [, t]) => s + f(t), 0);
  for (const kind of ['p', 'm']) {
    const seconds = sum(kind, (t) => t.seconds);
    if (!seconds) continue;
    const causes = new Map<string, number>(),
      flipCauses = new Map<string, number>();
    for (const [k, t] of tracks)
      if (k[0] === kind) {
        for (const [c, n] of t.causes) causes.set(c, (causes.get(c) ?? 0) + n);
        for (const [c, n] of t.flipCauses) flipCauses.set(c, (flipCauses.get(c) ?? 0) + n);
      }
    const per = (v: number) => (v / seconds).toFixed(3);
    const moved = sum(kind, (t) => t.moved);
    console.log(
      `${name.padEnd(8)} ${kind === 'p' ? 'people  ' : 'monsters'} n=${String([...tracks.keys()].filter((k) => k[0] === kind).length).padStart(3)}` +
        `  reversals/s ${per(sum(kind, (t) => t.reversals))} (under 1px ${per(sum(kind, (t) => t.tinyReversals))})` +
        `  stutters/s ${per(sum(kind, (t) => t.stutters))}  facing flips/s ${per(sum(kind, (t) => t.flips))}` +
        `  speed change ${(sum(kind, (t) => t.speedChange) / Math.max(1e-9, moved)).toFixed(3)} of distance  moved ${(moved / seconds).toFixed(1)} px/s`,
    );
    console.log(`           shake ${(sum(kind, (t) => t.shake) / Math.max(1, sum(kind, (t) => t.shakeTicks))).toFixed(4)} px a tick, jolts over a quarter pixel ${per(sum(kind, (t) => t.bigShakes))}/s`);
    console.log(`           reversal causes: ${[...causes].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(', ') || 'none'}`);
    console.log(`           flips while: ${[...flipCauses].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(', ') || 'none'}`);
  }
  if (process.argv.includes('--timeline')) console.log(`           by second: reversals ${[...timeline.reversals].map((n) => n ?? 0).join(' ')}\n           by second: flips     ${[...timeline.flips].map((n) => n ?? 0).join(' ')}`);
  if (name === 'siege') console.log(`           people's foes changed ${(foeChanges / (ticks * dt)).toFixed(1)}/s`);
  if (name === 'follow') console.log(`           band places moved ${(placeMoves / (ticks * dt)).toFixed(1)}/s, followers' goals moved ${(goalMoves / (ticks * dt)).toFixed(1)}/s`);
}

/** (a) Twenty tree children follow Odin as he walks, stops and turns. */
function follow(newFacing: boolean): void {
  const town = base(),
    camp = town.world.camp(),
    odin = odinOf(town)!;
  const items = ['wooden-sword', 'wooden-sword', 'short-bow', 'wooden-spear', ''];
  for (let i = 0; i < 20; ++i) child(town, ring(camp, i, 3), items[i % items.length]);
  setShare(town, 1);
  odin.position = town.grid.nearestWalkable(point(camp.x + 2, camp.y + 4));
  // East, a stop, north, back west, a stop, a diagonal, a stop.
  const legs: [number, Point][] = [[0, point(0, 0)], [60, point(1, 0)], [300, point(0, 0)], [420, point(0, -1)], [600, point(-1, 0)], [840, point(0, 0)], [960, point(1, 1)], [1140, point(0, 0)]];
  const watch = () => ({ people: town.folk.filter((p) => town.band.has(p.id)), monsters: [] });
  measure('follow', town, watch, (i) => {
    const leg = legs.filter(([at]) => at <= i).at(-1)!;
    steerOdin(town, leg[1]);
  }, 0, 1320, newFacing);
}
/** (b) A crowd works and walks at the base. */
function busy(newFacing: boolean): void {
  const town = base(),
    camp = town.world.camp();
  const items = ['wooden-axe', 'wooden-pickaxe', '', 'wooden-axe'];
  for (let i = 0; i < 40; ++i) child(town, ring(camp, i), items[i % items.length]);
  setShare(town, 0);
  for (const [kind, dx, dy] of [[Structure.Tent, 5, 3], [Structure.Tent, -5, 4]] as const)
    for (let r = 0; r < 6 && !town.place(kind, point(camp.x + dx + r, camp.y + dy), 0); ++r);
  const watch = () => ({ people: town.folk.filter((p) => p.race === Race.TreeBorn), monsters: [] });
  measure('base', town, watch, (i) => {
    if (i % 60 === 0) town.stock().wood = town.stock().stone = 0;
  }, 600, 1800, newFacing);
}
/** (c) Monsters strike a posted line of tree children and the seat, in melee and from range. */
function siege(newFacing: boolean): void {
  const town = base(),
    camp = town.world.camp(),
    odin = odinOf(town)!;
  const items = ['wooden-sword', 'wooden-sword', 'short-bow', 'wooden-spear'];
  for (let i = 0; i < 24; ++i) child(town, ring(point(camp.x + 4, camp.y - 2), i, 0.6), items[i % items.length]);
  setShare(town, 1);
  odin.position = town.grid.nearestWalkable(point(camp.x + 4, camp.y - 2));
  for (let i = 0; i < 60; ++i) town.advance(dt);
  postBand(town);
  for (let i = 0; i < 70; ++i)
    raider(town, point(camp.x + 10 + (i % 10) * 0.5, camp.y - 7 + Math.floor(i / 10) * 0.6), i % 7 === 3 ? MonsterRank.Spitter : i % 9 === 4 ? MonsterRank.Brute : MonsterRank.Swarmer);
  // Nobody of Odin's side falls: the study is of how they stand, not who wins.
  const watch = () => ({ people: town.folk.filter((p) => p.race === Race.TreeBorn), monsters: town.beasts });
  measure('siege', town, watch, () => {
    for (const p of town.folk) if (p.health > 0) { p.health = 1; p.downedAt = -1; }
    const seat = town.camp();
    if (seat) seat.health = 1;
  }, 300, 1800, newFacing);
}

const which = process.argv[2] ?? 'all',
  newFacing = process.argv.includes('--new-facing');
if (which === 'all' || which === 'follow') follow(newFacing);
if (which === 'all' || which === 'base') busy(newFacing);
if (which === 'all' || which === 'siege') siege(newFacing);
