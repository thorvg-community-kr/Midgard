// Arrows, bolts and spit seen from the loose to the hit. A tree child's bow or staff looses its shot on its swing's
// contact and the engine lands it a flight later (`shotsInFlight` in `swing.ts`): the picture looses it then and it
// arrives as it lands. A spitter's spit lands at once, at the moment it is ready again (`Monster.ready`): the picture
// reads that moment ahead and looses the spit so that it arrives then. Nothing is saved; a shot whose mark moves or
// falls meanwhile lands where it was aimed.
import { distance, project, type Point } from '../../engine/src/geometry';
import { combatItem } from '../../engine/src/equipment';
import { MonsterRank } from '../../engine/src/combat-events';
import { rankRules } from '../../engine/src/monster-ranks';
import { Race, type Hit, type Person } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { shotsInFlight } from '../../engine/src/swing';
import { spitMarkOf } from '../../engine/src/town-encounters';
import { shootsArrows } from '../../engine/src/campaign-steps';
import { varietyBySeed } from '../../engine/src/kind-varieties';
import { monsterHeight } from './monster-rank-look';
import { burstAt } from './particles/particle-emitters';
import type { RecipeName } from './particles/particle-recipes';
import type { WorldRendererState } from './world-renderer-state';

export const shotRules = {
  /** Pixels a second an arrow flies, and the shortest and longest flight. */
  arrowSpeed: 340,
  shortest: 0.22,
  longest: 0.7,
  /** How high an arc bows over its way, as a share of the way: an arrow lobs, a bolt and spit fly flatter. */
  arrowArc: 0.22,
  boltArc: 0.08,
  spitArc: 0.14,
  /** Seconds a lightning mage's snap is drawn before its hit reads. */
  snap: 1 / 30,
  /** Tiles a shooter can reach: a mark farther off is not shot at. */
  reach: 9,
};
interface Flights {
  town: Town;
  /** The engine's shots already loosed in the picture. */
  shots: WeakSet<object>;
  /** The moment each shooter's next shot is loosed for, so it is loosed once. */
  loosed: Map<number, number>;
  /** When each shot arrives, by its shooter (a spitter as minus its id less one), for the impact to know it flew. */
  arrives: Map<number, number>;
}
const flights = new WeakMap<WorldRendererState, Flights>();
function flightsOf(s: WorldRendererState, town: Town): Flights {
  let f = flights.get(s);
  if (!f || f.town !== town) {
    f = { town, shots: new WeakSet(), loosed: new Map(), arrives: new Map() };
    flights.set(s, f);
  }
  return f;
}
/** What a shooter looses, by what it holds and the variety it was born as (`kind-varieties.ts`). */
const kindOf = (town: Town, person: Person): RecipeName | null => {
  const visual = combatItem(person)?.visual, variety = varietyBySeed(town.map().seed(), person);
  if (visual === 'bow') return variety === 'skald' ? 'note-shot' : 'arrow';
  if (visual !== 'staff') return null;
  return variety === 'fire' ? 'bolt-fire' : variety === 'lightning' ? 'chain-crisp' : variety === 'ice' ? 'bolt-ice' : variety === 'healer' ? 'bolt-heal' : 'bolt';
};
/**
 * A lightning mage's strike: no flight, one angular snap from the staff's head to the body it strikes, there for two
 * drawings as the engine lands it, and a small pale flash on the body (the snap of Odin's chain lightning,
 * `odin-skill-fx.ts`). A leap of its chain snaps the same way from body to body. Returns the time it takes.
 */
function snap(s: WorldRendererState, town: Town, from: Point, rise: number, to: Point, drop: number, at: number, seed: number): number {
  const a = project(from.x, from.y), b = project(to.x, to.y),
    sx = a.x, sy = a.y - rise, ex = b.x, ey = b.y - drop,
    half = Math.max(4, Math.hypot(ex - sx, ey - sy) / 2);
  burstAt(s, town, 'chain-crisp', {
    foot: to, dx: (sx + ex) / 2 - b.x, dy: (sy + ey) / 2 - b.y, seed, at, angle: Math.atan2(ey - sy, ex - sx),
    change: { size: half, aspect: Math.max(0.4, Math.min(2, 4.5 / (0.11 * half))) },
  });
  burstAt(s, town, 'chain-flash', { foot: to, dy: -drop, seed: seed + 1, at: at + 1 / 60 });
  return shotRules.snap;
}
/**
 * Looses one shot from `from` (lifted `rise` pixels) at `to` (lifted `drop`), to arrive at clock time `arrive`; its
 * flight in seconds. With `start` it is loosed then: it arrives at `arrive` when `exact`, else a flight later.
 */
function loose(s: WorldRendererState, town: Town, kind: RecipeName, from: Point, rise: number, to: Point, drop: number, arrive: number, seed: number, start?: number, exact = false): number {
  // Lightning does not fly: it snaps as it lands, or now and is read a snap later.
  if (kind === 'chain-crisp') return snap(s, town, from, rise, to, drop, exact || start === undefined ? arrive : start, seed);
  const a = project(from.x, from.y),
    b = project(to.x, to.y),
    sx = a.x,
    sy = a.y - rise,
    ex = b.x,
    ey = b.y - drop,
    way = Math.hypot(ex - sx, ey - sy),
    flight = start !== undefined && exact ? Math.max(1e-3, arrive - start) : Math.min(shotRules.longest, Math.max(shotRules.shortest, way / shotRules.arrowSpeed)),
    arc = way * (kind === 'arrow' || kind === 'note-shot' ? shotRules.arrowArc : kind === 'spit' ? shotRules.spitArc : shotRules.boltArc),
    shot = { foot: to, dx: sx - b.x, dy: sy - b.y, angle: Math.atan2(ey - sy, ex - sx), seed, at: start ?? arrive - flight, arc };
  if (start !== undefined && !exact) arrive = start + flight;
  if (kind !== 'spit') burstAt(s, town, kind, { ...shot, change: { speed: way, life: flight } });
  // Spit is a liquid: three droplets one after another, the first the largest.
  else
    for (let k = 0; k < 3; k++)
      burstAt(s, town, 'spit', { ...shot, seed: seed + k, at: shot.at + k * 0.035, change: { speed: way, life: flight, size: [1.8, 1.2, 0.8][k] } });
  return flight;
}
/**
 * A shot whose loose could not be read ahead (the first at a new mark): it is loosed now, at the hit, and arrives a
 * flight later; the impact waits for it. Returns the flight in seconds.
 */
export function looseLate(s: WorldRendererState, town: Town, hit: Hit, kind: RecipeName, rise: number, drop: number): number {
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
      foe = kind ? town.creature(shot.foe) : undefined;
    if (!kind || !foe) continue;
    f.arrives.set(shot.shooter.id, shot.lands);
    const small = shot.shooter.race === Race.TreeBorn;
    loose(s, town, kind, shot.from, small ? 9 : 14, foe.position, monsterHeight(town, foe, s) * 0.62, shot.lands, shot.shooter.id * 131 + Math.round(shot.lands * 60), shot.loosed, true);
  }
  for (const beast of town.monsters()) {
    if (beast.rank !== MonsterRank.Spitter || beast.health <= 0) continue;
    const mark = spitMarkOf(beast),
      arrive = beast.ready,
      ahead = arrive - now,
      key = -beast.id - 1;
    if (!mark || mark.health <= 0 || ahead <= 0 || ahead > shotRules.longest || f.loosed.get(key) === arrive) continue;
    if (distance(beast.position, mark.position) > rankRules.spitReach) continue;
    f.loosed.set(key, arrive);
    f.arrives.set(-mark.id - 1, arrive);
    // An archer of the campaign's new families looses an arrow where the rime spitter spits (`campaign-steps.ts`).
    loose(s, town, shootsArrows(town, beast) ? 'arrow' : 'spit', beast.position, monsterHeight(town, beast, s) * 0.6, mark.position, mark.race === Race.TreeBorn ? 9 : 14, arrive, beast.id * 977 + Math.round(arrive * 60));
  }
  if (f.loosed.size > 600) {
    for (const [key, at] of f.loosed) if (at < now - 2) f.loosed.delete(key);
    for (const [key, at] of f.arrives) if (at < now - 2) f.arrives.delete(key);
  }
}
/**
 * Whether the shot behind a ranged hit was seen in flight: by its shooter's id for a shot at a creature, by the
 * struck person for spit.
 */
export function flewIn(s: WorldRendererState, town: Town, hit: { at: number; onPerson: boolean; person: number; attacker?: number }): boolean {
  const f = flights.get(s);
  if (!f || f.town !== town) return false;
  const at = hit.onPerson ? f.arrives.get(-hit.person - 1) : hit.attacker !== undefined ? f.arrives.get(hit.attacker) : undefined;
  return at !== undefined && Math.abs(at - hit.at) < 0.05;
}
