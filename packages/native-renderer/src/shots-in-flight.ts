// Arrows, bolts and spit seen from the loose to the hit. A tree child's bow or staff looses its shot on its swing's
// contact and the engine lands it a flight later (`shotsInFlight` in `swing.ts`): the picture looses it then and it
// arrives as it lands. A raider's shot is the engine's too (`foeShotsInFlight` in `foe-strikes.ts`): it flies to where
// its mark stood at the loose and, if nobody is there as it lands, splats on the ground. Every shot casts a shadow on
// its ground line (`shot-shadows.ts`). Nothing is saved.
import { project, type Point } from '../../engine/src/geometry';
import { combatItem } from '../../engine/src/equipment';
import { Race, type Hit, type Monster, type Person } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { shotsInFlight, shotsMissed } from '../../engine/src/swing';
import { towerShotsInFlight, towerShotsMissed } from '../../engine/src/town-defences';
import { healFlights } from '../../engine/src/sprout-healing';
import { isOdin } from '../../engine/src/odin-identity';
import { foeShotsInFlight, foeShotsMissed, type FoeShot } from '../../engine/src/foe-strikes';
import { castShotShadow, drawShotShadows } from './shot-shadows';
import { Family, familyOf, shootsArrows } from '../../engine/src/campaign-steps';
import { varietyBySeed, varietyRules } from '../../engine/src/kind-varieties';
import { hash01 } from '../../engine/src/numeric';
import { monsterHeight } from './monster-rank-look';
import { burstAt } from './particles/particle-emitters';
import type { RecipeName } from './particles/particle-recipes';
import type { Recipe } from './particles/particle-recipe';
import type { WorldRendererState } from './world-renderer-state';
import { staffLaunch } from './staff-head';
import { inkOf } from './fight-shapes';
import { toneOf } from './particles/particle-tones';

/** Where a shot leaves its shooter: pixels above its foot, or a shift from its foot (a staff's head, `staff-head.ts`). */
export type Rise = number | { x: number; y: number };
const lifted = (a: { x: number; y: number }, rise: Rise) =>
  typeof rise === 'number' ? { x: a.x, y: a.y - rise } : { x: a.x + rise.x, y: a.y + rise.y };

export const shotRules = {
  /** Pixels a second an arrow flies, and the shortest and longest flight. */
  arrowSpeed: 340,
  shortest: 0.22,
  longest: 0.7,
  /** How high an arc bows over its way, as a share of the way: an arrow lobs, a bolt and spit fly flatter, a fireball
   * lobs a little, an icicle and lightning fly straight. */
  arrowArc: 0.22,
  boltArc: 0.08,
  spitArc: 0.14,
  fireArc: 0.12,
  /** How fast each shot flies beside an arrow: the engine's own paces (`shotPace` in `kind-varieties.ts`). */
  pace: { fireball: varietyRules.fire.pace, icicle: varietyRules.ice.pace, 'volt-head': varietyRules.lightning.pace } as Partial<Record<RecipeName, number>>,
  /** Seconds a chain's leap is drawn before its hit reads. */
  snap: 1 / 30,
  /** Screen pixels a stretch of a lightning bolt's crackle covers, and the most stretches. */
  crackle: 16,
  crackles: 6,
  /** Embers a fireball sheds behind it on its way, at most. */
  embers: 3,
  /** Pixels above its foot a watchtower looses from (`towerLoose` in `crowd-blows.ts`). */
  towerRise: 34,
  /** Tiles a shooter can reach: a mark farther off is not shot at. */
  reach: 9,
};
interface Flights {
  town: Town;
  /** The engine's shots already loosed in the picture. */
  shots: WeakSet<object>;
  /** The moment each shooter's next shot is loosed for, so it is loosed once. */
  loosed: Map<number, number>;
  /** When each shot arrives, by its shooter, for the impact to know it flew. */
  arrives: Map<number, number>;
  /** When each raider's shot lands, and each watchtower's arrow. */
  foeLands: number[];
  towerLands: number[];
}
const flights = new WeakMap<WorldRendererState, Flights>();
function flightsOf(s: WorldRendererState, town: Town): Flights {
  let f = flights.get(s);
  if (!f || f.town !== town) {
    f = { town, shots: new WeakSet(), loosed: new Map(), arrives: new Map(), foeLands: [], towerLands: [] };
    flights.set(s, f);
  }
  return f;
}
/** What a shooter looses, by what it holds and the variety it was born as (`kind-varieties.ts`). */
const kindOf = (town: Town, person: Person): RecipeName | null => {
  const visual = combatItem(person)?.visual, variety = varietyBySeed(town.map().seed(), person);
  if (visual === 'bow') return variety === 'skald' ? 'note-shot' : 'arrow';
  if (visual !== 'staff') return null;
  return variety === 'fire' ? 'fireball' : variety === 'lightning' ? 'volt-head' : variety === 'ice' ? 'icicle' : variety === 'healer' ? 'bolt-heal' : 'bolt';
};
/** One angular snap of lightning between two screen points, there for two drawings (`chain-crisp`), `width` times as
 * thick as a leap's. */
function snapPx(s: WorldRendererState, town: Town, foot: Point, sx: number, sy: number, ex: number, ey: number, at: number, seed: number, width = 1): void {
  const b = project(foot.x, foot.y), half = Math.max(4, Math.hypot(ex - sx, ey - sy) / 2),
    // Its width stays the same whatever its length: a few steps of thickness, so the rows it makes stay few.
    aspect = Math.round(Math.max(0.4, Math.min(2.5, (4.5 * width) / (0.11 * half))) * 4) / 4;
  burstAt(s, town, 'chain-crisp', {
    foot, dx: (sx + ex) / 2 - b.x, dy: (sy + ey) / 2 - b.y, seed, at, angle: Math.atan2(ey - sy, ex - sx),
    change: { size: half, aspect },
  });
}
/**
 * A chain's leap: one angular snap from body to body as the engine lands it, and a small pale flash on the body (the
 * snap of Odin's chain lightning, `odin-skill-fx.ts`). Returns the time it takes.
 */
function snap(s: WorldRendererState, town: Town, from: Point, rise: Rise, to: Point, drop: number, at: number, seed: number): number {
  const a = lifted(project(from.x, from.y), rise), b = project(to.x, to.y);
  snapPx(s, town, to, a.x, a.y, b.x, b.y - drop, at, seed);
  burstAt(s, town, 'chain-flash', { foot: to, dy: -drop, seed: seed + 1, at: at + 1 / 60 });
  return shotRules.snap;
}
/**
 * A lightning bolt racing from (sx, sy) to (ex, ey) between `start` and `arrive` (the user, 2026-12-03: "Lightning:
 * chain / speed"): a small pale star at its head, and behind it the bolt crackling forward stretch by stretch, each
 * stretch a jagged snap held two drawings, so a few stand at once; as it arrives the whole way snaps once more and the
 * body it strikes flashes. `width` thickens it for a hurled thunderbolt.
 */
export function crackle(s: WorldRendererState, town: Town, foot: Point, sx: number, sy: number, ex: number, ey: number, start: number, arrive: number, seed: number, width = 1): void {
  const b = project(foot.x, foot.y), way = Math.hypot(ex - sx, ey - sy), flight = Math.max(1 / 60, arrive - start),
    n = Math.max(2, Math.min(shotRules.crackles, Math.round(way / shotRules.crackle))),
    nx = -(ey - sy) / (way || 1), ny = (ex - sx) / (way || 1);
  burstAt(s, town, 'volt-head', { foot, dx: sx - b.x, dy: sy - b.y, angle: Math.atan2(ey - sy, ex - sx), seed, at: start, arc: 0, change: { speed: way, life: flight, size: 3 * width } });
  let px = sx, py = sy;
  for (let k = 1; k <= n; k++) {
    const u = k / n, off = k < n ? (hash01(seed, k, 0x7a17) - 0.5) * 6 * width : 0,
      qx = sx + (ex - sx) * u + nx * off, qy = sy + (ey - sy) * u + ny * off;
    snapPx(s, town, foot, px, py, qx, qy, start + (flight * (k - 1)) / n, seed + k, width);
    px = qx;
    py = qy;
  }
  snapPx(s, town, foot, sx, sy, ex, ey, arrive, seed + 40, width);
  burstAt(s, town, 'chain-flash', { foot, dx: ex - b.x, dy: ey - b.y, seed: seed + 41, at: arrive + 1 / 60, change: width > 1 ? { size: 6 } : undefined });
}
/** A fireball sheds a few embers behind it on its way: each where the ball is when it is born, hanging a moment. */
function shedEmbers(s: WorldRendererState, town: Town, foot: Point, sx: number, sy: number, ex: number, ey: number, arc: number, start: number, flight: number, seed: number, count = shotRules.embers): void {
  const b = project(foot.x, foot.y);
  for (let k = 1; k <= count; k++) {
    const u = k / (count + 1), x = sx + (ex - sx) * u, y = sy + (ey - sy) * u - arc * 4 * u * (1 - u);
    burstAt(s, town, 'fireball-ember', { foot, dx: x - b.x, dy: y - b.y, seed: seed + 50 + k, at: start + flight * u });
  }
}
/**
 * Looses one shot from `from` (lifted `rise` pixels) at `to` (lifted `drop`), to arrive at clock time `arrive`; its
 * flight in seconds. With `start` it is loosed then: it arrives at `arrive` when `exact`, else a flight later.
 */
function loose(s: WorldRendererState, town: Town, kind: RecipeName, from: Point, rise: Rise, to: Point, drop: number, arrive: number, seed: number, start?: number, exact = false, extra?: Partial<Recipe>): number {
  // A chain's leap does not fly: it snaps as it lands, or now and is read a snap later.
  if (kind === 'chain-crisp') return snap(s, town, from, rise, to, drop, exact || start === undefined ? arrive : start, seed);
  const a = lifted(project(from.x, from.y), rise),
    b = project(to.x, to.y),
    sx = a.x,
    sy = a.y,
    ex = b.x,
    ey = b.y - drop,
    way = Math.hypot(ex - sx, ey - sy),
    pace = shotRules.pace[kind] ?? 1,
    flight = start !== undefined && exact ? Math.max(1e-3, arrive - start)
      : Math.min(shotRules.longest / pace, Math.max(shotRules.shortest / pace, way / (shotRules.arrowSpeed * pace))),
    arc = way * (kind === 'arrow' || kind === 'note-shot' || kind === 'bone-arrow' || kind === 'fire-arrow' ? shotRules.arrowArc : kind === 'spit' ? shotRules.spitArc : kind === 'fireball' ? shotRules.fireArc : kind === 'icicle' || kind === 'volt-head' || kind === 'runner-fire' || kind === 'runner-ice' ? 0 : shotRules.boltArc),
    shot = { foot: to, dx: sx - b.x, dy: sy - b.y, angle: Math.atan2(ey - sy, ex - sx), seed, at: start ?? arrive - flight, arc };
  if (start !== undefined && !exact) arrive = start + flight;
  castShotShadow(s, kind, from, typeof rise === 'number' ? rise : -rise.y, to, drop, arc, shot.at, arrive);
  if (kind === 'volt-head') crackle(s, town, to, sx, sy, ex, ey, shot.at, arrive, seed);
  else if (kind !== 'spit') {
    burstAt(s, town, kind, { ...shot, change: { ...extra, speed: way, life: flight } });
    if (kind === 'fireball') shedEmbers(s, town, to, sx, sy, ex, ey, arc, shot.at, flight, seed);
  }
  // Spit is a liquid: three droplets one after another, the first the largest.
  else
    for (let k = 0; k < 3; k++)
      burstAt(s, town, 'spit', {
        ...shot, seed: seed + k, at: shot.at + k * 0.035,
        // The first, largest glob draws a short pale streak behind it.
        change: { speed: way, life: flight, size: [2.4, 1.5, 1][k], ...(k === 0 ? { trail: { name: 'iceStreak', spine: 'flight', tone: 'rime', span: [0.3, 0.05] } } : {}) },
      });
  return flight;
}
/** A spell's shot thrown from `from` (lifted `rise`) at `to` (lifted `drop`), loosed at `start` and arriving at `arrive`
 * (`kind-skill-fx.ts`); `extra` changes the recipe (a larger icicle, an element's tones). */
export const throwShot = (s: WorldRendererState, town: Town, kind: RecipeName, from: Point, rise: Rise, to: Point, drop: number, start: number, arrive: number, seed: number, extra?: Partial<Recipe>): number =>
  s.reducedMotion ? 0 : loose(s, town, kind, from, rise, to, drop, arrive, seed, start, true, extra);
/** A chain's leap from body to body at `at` (`kind-skill-fx.ts`). */
export const leapSnap = (s: WorldRendererState, town: Town, from: Point, rise: Rise, to: Point, drop: number, at: number, seed: number): void => {
  if (!s.reducedMotion) snap(s, town, from, rise, to, drop, at, seed);
};
/**
 * A shot whose loose could not be read ahead (the first at a new mark): it is loosed now, at the hit, and arrives a
 * flight later; the impact waits for it. Returns the flight in seconds.
 */
export function looseLate(s: WorldRendererState, town: Town, hit: Hit, kind: RecipeName, rise: Rise, drop: number): number {
  if (s.reducedMotion) return 0;
  return loose(s, town, kind, hit.from, rise, hit.to, drop, hit.at, Number(hit.serial % 1000000n) * 7, hit.at);
}
/** What a shooter looses, by what it holds. */
export const shotOf = (town: Town, person: Person | null | undefined): RecipeName | null => (person ? kindOf(town, person) : null);
/** Reads who is about to shoot and looses their shots; call once a frame before the particles are drawn. */
export function updateShotsInFlight(s: WorldRendererState, town: Town): void {
  if (s.reducedMotion) return;
  const f = flightsOf(s, town),
    now = town.clock();
  for (const shot of shotsInFlight(town)) {
    if (f.shots.has(shot) || shot.lands <= now) continue;
    f.shots.add(shot);
    const kind = kindOf(town, shot.shooter),
      foe = town.creature(shot.foe);
    if (!kind) continue;
    f.arrives.set(shot.shooter.id, shot.lands);
    const small = shot.shooter.race === Race.TreeBorn,
      // A tree child's staff throws from its head as the cast's contact holds it.
      rise = small && combatItem(shot.shooter)?.visual === 'staff' ? staffLaunch(shot.shooter, shot.from, shot.to) : small ? 9 : 14;
    // It flies to where the engine lands it (`ledShot`), at its mark's body height.
    loose(s, town, kind, shot.from, rise, shot.to, foe ? monsterHeight(town, foe, s) * 0.62 : 6, shot.lands, shot.shooter.id * 131 + Math.round(shot.lands * 60), shot.loosed, true);
    // A glint at the loose in the shot's own tone, as a raider's shooter has.
    const a = lifted(project(shot.from.x, shot.from.y), rise), b = project(shot.from.x, shot.from.y);
    burstAt(s, town, 'foe-loose', { foot: shot.from, dx: a.x - b.x, dy: a.y - b.y, seed: shot.shooter.id, at: shot.loosed, tones: [looseTone[kind] ?? looseTone.arrow!] });
  }
  // Our shot that found nobody where it landed: an arrow sticks in the ground, a bolt bursts on it.
  for (const { shot, at } of shotsMissed(town)) {
    if (f.shots.has(missOf(shot))) continue;
    f.shots.add(missOf(shot));
    const kind = kindOf(town, shot.shooter);
    if (kind === 'arrow' || kind === 'note-shot') burstAt(s, town, 'skill-stuck', { foot: shot.to, seed: shot.shooter.id * 17 + 5, at, angle: Math.PI / 2 });
    else burstAt(s, town, 'land-dust', { foot: shot.to, seed: shot.shooter.id * 17 + 5, at, change: { count: 1 } });
  }
  // A watchtower's arrows fly from its top to where it lands them (`town-defences.ts`).
  for (const shot of towerShotsInFlight(town)) {
    if (f.shots.has(shot) || shot.lands <= now) continue;
    f.shots.add(shot);
    f.towerLands.push(shot.lands);
    const foe = town.creature(shot.mark);
    loose(s, town, 'arrow', shot.from, shotRules.towerRise, shot.to, foe ? monsterHeight(town, foe, s) * 0.62 : 6, shot.lands, shot.mark * 31 + Math.round(shot.lands * 60), shot.loosed, true);
  }
  for (const { shot, at } of towerShotsMissed(town)) {
    if (f.shots.has(missOf(shot))) continue;
    f.shots.add(missOf(shot));
    burstAt(s, town, 'skill-stuck', { foot: shot.to, seed: shot.mark * 17 + 7, at, angle: Math.PI / 2 });
  }
  if (f.towerLands.length > 100) f.towerLands = f.towerLands.filter((t) => t > now - 2);
  // A healer's mend flies to the one it mends (`sprout-healing.ts`).
  for (const mend of healFlights(town)) {
    if (f.shots.has(mend) || mend.lands <= now) continue;
    f.shots.add(mend);
    const tall = isOdin(mend.ally) ? 24 : 8;
    loose(s, town, 'heal-mote', mend.from, staffLaunch(town.person(mend.healer), mend.from, mend.ally.position), mend.ally.position, tall, mend.lands, mend.healer * 173 + mend.ally.id * 7 + Math.round(mend.lands * 60), mend.loosed, true);
  }
  // A raider's shot flies from its loose to where its mark stood (`foe-strikes.ts`).
  for (const shot of foeShotsInFlight(town)) {
    if (f.shots.has(shot) || shot.lands <= now) continue;
    f.shots.add(shot);
    f.foeLands.push(shot.lands);
    const mark = shot.mark >= 0 ? town.person(shot.mark) : undefined,
      rise = monsterHeight(town, shot.shooter, s) * 0.6;
    loose(s, town, foeShotKind(town, shot), shot.from, rise, shot.to, mark && !isOdin(mark) ? 9 : mark ? 14 : 0, shot.lands,
      shot.shooter.id * 977 + Math.round(shot.lands * 60), shot.loosed, true, shot.kind === 'fire' ? { size: 1.5 } : shot.kind === 'ice' ? { size: 5 } : undefined);
    // A glint at the loose, so a volley is seen being loosed.
    burstAt(s, town, 'foe-loose', { foot: shot.from, lift: rise, seed: shot.shooter.id, at: shot.loosed, tones: [foeLooseTone[shot.family]] });
  }
  // A shot that found nobody where it landed breaks on the ground.
  for (const { shot, at } of foeShotsMissed(town)) {
    if (f.shots.has(missOf(shot))) continue;
    f.shots.add(missOf(shot));
    burstAt(s, town, shot.kind === 'ice' ? 'icicle-shatter' : groundSplat[shot.family], { foot: shot.to, lift: 1, seed: shot.shooter.id * 13 + 3, at });
  }
  if (f.foeLands.length > 200) f.foeLands = f.foeLands.filter((at) => at > now - 2);
  drawShotShadows(s, now);
  if (f.loosed.size > 600) {
    for (const [key, at] of f.loosed) if (at < now - 2) f.loosed.delete(key);
    for (const [key, at] of f.arrives) if (at < now - 2) f.arrives.delete(key);
  }
}
/** What an enemy shooter looses: the thought's rime spit, the frost's bone arrow, the fire's burning arrow. */
export const foeShot = (town: Town, beast: Monster): RecipeName =>
  !shootsArrows(town, beast) ? 'spit' : familyOf(town, beast) === Family.Fire ? 'fire-arrow' : 'bone-arrow';
const looseTone: Partial<Record<RecipeName, number>> = {
  arrow: toneOf(inkOf('limewash')), bolt: toneOf(inkOf('crystal')), fireball: toneOf(inkOf('lava')), icicle: toneOf(inkOf('rime')), 'volt-head': toneOf(inkOf('gilt')),
};
/** The recipe a raider's shot flies as: a fire or ice arrow by its skill, else its family's (`foeShot`). */
const foeShotKind = (town: Town, shot: FoeShot): RecipeName =>
  shot.kind === 'fire' ? 'fire-arrow' : shot.kind === 'ice' ? 'icicle' : foeShot(town, shot.shooter);
const missKeys = new WeakMap<object, object>();
const missOf = (shot: object): object => {
  let k = missKeys.get(shot);
  if (!k) missKeys.set(shot, (k = {}));
  return k;
};
const groundSplat = { [Family.Thought]: 'spit-splat', [Family.Frost]: 'death-fleck', [Family.Fire]: 'fire-pop' } as const satisfies Record<Family, RecipeName>;
const foeLooseTone = { [Family.Thought]: toneOf(inkOf('rime')), [Family.Frost]: toneOf(inkOf('limewash')), [Family.Fire]: toneOf(inkOf('lava')) };
/**
 * Whether the shot behind a ranged hit was seen in flight: by its shooter's id for a shot at a creature, by the
 * struck person for spit.
 */
export function flewIn(s: WorldRendererState, town: Town, hit: { at: number; onPerson: boolean; person: number; attacker?: number }): boolean {
  const f = flights.get(s);
  if (!f || f.town !== town) return false;
  if (hit.onPerson) return f.foeLands.some((at) => Math.abs(at - hit.at) < 0.02);
  if (hit.attacker === undefined && hit.person < 0) return f.towerLands.some((at) => Math.abs(at - hit.at) < 0.02);
  const at = hit.attacker !== undefined ? f.arrives.get(hit.attacker) : undefined;
  return at !== undefined && Math.abs(at - hit.at) < 0.05;
}
