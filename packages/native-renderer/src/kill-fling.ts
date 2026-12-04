// The weight of a blow, for the picture only. A heavy blow (a maul's crush, a crit, Odin's own thrust, any blow of a
// merged tree child and its skills) lands with a larger spark, and an enemy it fells is thrown: it holds its struck pose
// a moment, flies in a short arc away from the striker turning about its middle, and breaks into its rime pieces where
// it lands. The engine's position and death are unchanged: the body only seems to fly. Everything is `hash01` of the
// world's seed and the kill, and kept only for the frames that draw it.
import { CombatCue, MonsterRank, type CombatEvent } from '../../engine/src/combat-events';
import { project, unproject, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { isOdin } from '../../engine/src/odin-identity';
import type { Hit } from '../../engine/src/person';
import { sproutTier } from '../../engine/src/sprout-rules';
import { isSprout } from '../../engine/src/sprouts';
import { StrikeKind } from '../../engine/src/strike-kind';
import type { Town } from '../../engine/src/town';

export const flingRules = {
  /** Seconds the felled body holds its struck pose before it flies (the blow's stop). */
  hold: 0.06,
  /** Seconds in the air. */
  flight: 0.36,
  /** Seconds it takes to vanish into its pieces once landed. */
  vanish: 0.08,
  /** How far it is thrown and how high it rises, in pixels at zoom 1, before its size counts. */
  reach: [16, 28] as const,
  height: [9, 15] as const,
  /** Turns it makes in the air, at least and at most. */
  turns: [0.45, 0.8] as const,
  /** Throw by rank: the swarm flies farthest, a brute hardly leaves the ground. */
  rank: { [MonsterRank.Swarmer]: 1.3, [MonsterRank.Brute]: 0.55, [MonsterRank.Spitter]: 1.1 } as Partial<Record<MonsterRank, number>>,
};

/** Whether a blow on an enemy is heavy: a crush, a crit, Odin's own, a merged tree child's. */
export function heavyBlow(town: Town, hit: Hit): boolean {
  if (hit.onPerson || hit.blocked) return false;
  if (hit.crit || hit.heavy || hit.strike === StrikeKind.Crush) return true;
  const by = town.person(hit.attacker ?? hit.person);
  return !!by && (isOdin(by) || (isSprout(by) && sproutTier(by) >= 2));
}

export interface Fling {
  /** Where it lands from where it fell, in screen pixels at zoom 1. */
  dx: number;
  dy: number;
  height: number;
  /** Radians turned over the flight; its sign is the way it was thrown. */
  spin: number;
  /** When it begins to fly and lands, on the town's clock. */
  from: number;
  lands: number;
  /** The ground point it lands on. */
  landing: Point;
}
interface Known {
  fling: Fling | null;
  at: number;
}
const known = new WeakMap<Town, Map<number, Known>>();

/** The killing blow of `kill`: the heaviest blow on its creature at the kill's moment. */
export function killingBlow(town: Town, kill: CombatEvent): Hit | undefined {
  let best: Hit | undefined;
  const hits = town.hits();
  for (let i = hits.length - 1; i >= 0; --i) {
    const h = hits[i];
    if (kill.at - h.at > 0.05) break;
    if (h.creature !== kill.creature || h.onPerson || Math.abs(h.at - kill.at) > 0.02) continue;
    if (!best || h.damage > best.damage) best = h;
  }
  return best;
}

/** How the body of the enemy `kill` felled is thrown, or null when its killing blow was not heavy. */
export function killFling(town: Town, kill: CombatEvent, rank?: MonsterRank): Fling | null {
  let map = known.get(town);
  if (!map) known.set(town, (map = new Map()));
  const had = map.get(kill.creature);
  if (had && had.at === kill.at) return had.fling;
  if (map.size > 256) for (const [id, k] of map) if (town.clock() - k.at > 2) map.delete(id);
  const fling = makeFling(town, kill, rank);
  map.set(kill.creature, { fling, at: kill.at });
  return fling;
}

function makeFling(town: Town, kill: CombatEvent, rank?: MonsterRank): Fling | null {
  if (kill.cue !== CombatCue.Kill || rank === MonsterRank.Guardian || rank === MonsterRank.Den) return null;
  const hit = killingBlow(town, kill);
  if (!hit || hit.ranged || !heavyBlow(town, hit)) return null;
  const r = flingRules,
    world = town.map().seed(),
    seed = kill.creature,
    a = project(hit.from.x, hit.from.y),
    b = project(kill.position.x, kill.position.y),
    len = Math.hypot(b.x - a.x, b.y - a.y) || 1,
    // Away from the striker, a little off the line of the blow.
    turn = (hash01(world, seed, 0x51f1) - 0.5) * 0.6,
    ux = (b.x - a.x) / len,
    uy = (b.y - a.y) / len,
    wx = ux * Math.cos(turn) - uy * Math.sin(turn),
    wy = ux * Math.sin(turn) + uy * Math.cos(turn),
    weight = (rank !== undefined ? r.rank[rank] : undefined) ?? 1,
    reach = (r.reach[0] + (r.reach[1] - r.reach[0]) * hash01(world, seed, 0x51f2)) * weight * (hit.crit ? 1.25 : 1),
    dx = wx * reach,
    // The ground is seen at a slant: a throw up or down the screen covers half the ground it seems to.
    dy = wy * reach * 0.6,
    side = Math.abs(dx) > 1 ? Math.sign(dx) : hash01(world, seed, 0x51f3) < 0.5 ? -1 : 1,
    turns = r.turns[0] + (r.turns[1] - r.turns[0]) * hash01(world, seed, 0x51f4),
    from = kill.at + r.hold;
  return {
    dx,
    dy,
    height: (r.height[0] + (r.height[1] - r.height[0]) * hash01(world, seed, 0x51f5)) * Math.sqrt(weight),
    spin: side * turns * Math.PI * 2,
    from,
    lands: from + r.flight,
    landing: unproject(b.x + dx, b.y + dy),
  };
}

/** Where a thrown body is drawn `age` seconds after it was felled: its shift from where it fell, and its turn. */
export function flungAt(f: Fling, now: number): { x: number; y: number; angle: number; t: number } {
  const span = f.lands - f.from,
    t = Math.max(0, Math.min(1, (now - f.from) / span)),
    // Quick off the blow, slowing as it comes down.
    run = 1 - (1 - t) * (1 - t) * 0.35 - 0.65 * (1 - t);
  return { x: f.dx * run, y: f.dy * run - 4 * f.height * t * (1 - t), angle: f.spin * t, t };
}
