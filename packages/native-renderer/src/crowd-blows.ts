// A fight between crowds: every blow of a tree child, and every blow on one, is two to four small flat chips for
// a quarter of a second, by the shape of the weapon, and never a number. The chips are particles (`particles/`):
// the crowd's recipes have their own caps, so they can never starve Odin's marks, and they are sorted with the
// world by the row of ground they fly off.
import { dayFamily, Family, familyOf } from '../../engine/src/campaign-steps';
import type { Recipe } from './particles/particle-recipe';
import { project, type Point } from '../../engine/src/geometry';
import { combatItem } from '../../engine/src/equipment';
import type { Hit, Monster, Person } from '../../engine/src/person';
import { StrikeKind } from '../../engine/src/strike-kind';
import type { Town } from '../../engine/src/town';
import { onView } from './combat-paint';
import { inkOf } from './fight-shapes';
import { monsterHeight } from './monster-rank-look';
import { heavyBlow } from './kill-fling';
import { burstAt, burstOn } from './particles/particle-emitters';
import { flewIn, foeShot, looseLate, shotOf } from './shots-in-flight';
import { isBoss } from '../../engine/src/boss-raids';
import { isOdin } from '../../engine/src/odin-identity';
import { sproutTier } from '../../engine/src/sprout-rules';
import { familyRules } from '../../engine/src/campaign-steps';
import { staffLaunch } from './staff-head';
import { sheetScale, type RecipeName } from './particles/particle-recipes';
import { sharedRecipeChange } from './particles/particle-motion';
import { toneOf } from './particles/particle-tones';
import type { WorldRendererState } from './world-renderer-state';

const wood = toneOf(inkOf('glass.shade')),
  sand = toneOf(inkOf('thatch')),
  rime = toneOf(inkOf('rime'));
const chips = {
  crushed: sharedRecipeChange({ shapes: ['earthChipA', 'earthChipB'], spread: 2.9, speed: 7, life: 0.23 }),
  bark: sharedRecipeChange({ shapes: ['barkChipA', 'barkChipB'], spread: 1.6 }),
  cold: sharedRecipeChange({ shapes: ['coldChipA', 'coldChipB'], spread: 1.6 }),
  wood: sharedRecipeChange({ shapes: ['woodChipA', 'woodChipB'], spread: 1.6 }),
  child: sharedRecipeChange({ shapes: ['barkChipA', 'woodChipB'], spread: 1.7, size: sheetScale * 0.8 }),
};
/** The two chips a weapon knocks loose, by its shape. */
function chipsOf(visual: string | null | undefined) {
  switch (visual) {
    case 'sword':
    case 'spear':
      return chips.bark;
    case 'bow':
    case 'staff':
      return chips.cold;
    default:
      return chips.wood;
  }
}
/** What a chain's leap is drawn as, by the shot that made it. */
const leapOf = (shot: RecipeName | null): RecipeName => (shot === 'volt-head' ? 'chain-crisp' : shot ?? 'bolt');
const seedOf = (hit: Hit) => Number(hit.serial % 1000000n);
/** A target flashes at most once in this many seconds, so a crowd's blows never strobe (three flashes a second). */
export const flashGap = 0.33;
const flashes = new WeakMap<Town, Map<number, number>>();
/** Whether the target of `hit` may flash now; it is then marked as flashed. */
function mayFlash(town: Town, hit: Hit): boolean {
  let last = flashes.get(town);
  if (!last) flashes.set(town, (last = new Map()));
  const key = hit.onPerson ? -hit.person - 1 : (hit.creature ?? 0),
    at = last.get(key);
  if (at !== undefined && hit.at - at < flashGap && hit.at >= at) return false;
  last.set(key, hit.at);
  if (last.size > 512) for (const [k, t] of last) if (hit.at - t > flashGap) last.delete(k);
  return true;
}
/** The hit itself, seen at any zoom: a pale flash (rationed), a warm burst and a few wedges along the blow. */
function spark(s: WorldRendererState, town: Town, hit: Hit, lift: number, way: number, seed: number): void {
  const burst = { foot: hit.to, lift, seed, at: hit.at },
    // A heavy blow (`kill-fling.ts`) lands with a larger burst and more wedges, and always flashes; the others an area
    // blow caught get a smaller one, so three or four struck at once do not pile into noise.
    heavy = heavyBlow(town, hit) ? sparkRules : undefined,
    rule = heavy ?? (hit.primary === false ? sparkRules.caught : undefined);
  if ((mayFlash(town, hit) || heavy) && !s.reducedMotion) burstAt(s, town, 'hit-flash', heavy ? { ...burst, change: heavy.flash } : burst);
  burstAt(s, town, 'hit-burst', rule ? { ...burst, change: rule.burst } : burst);
  burstAt(s, town, 'hit-wedge', { ...burst, angle: way, ...(rule ? { change: rule.wedge } : {}) });
}
/** What a heavy blow's spark is beside an ordinary one's. */
export const sparkRules = {
  flash: { size: 5.6, least: 12 },
  burst: sharedRecipeChange({ size: 6.2, least: 14 }),
  wedge: sharedRecipeChange({ count: 6, speed: [8, 14], size: [2.8, 4] }),
  /** The others one blow's area caught. */
  caught: { burst: sharedRecipeChange({ size: 3, least: 7 }), wedge: sharedRecipeChange({ count: 2, size: [1.6, 2.4] }) },
};
/** A monster's blow on a building: two chips of its wall and a curl of dust. */
export function wallHit(s: WorldRendererState, town: Town, hit: Hit): void {
  if (!onView(s, hit.to)) return;
  const at = project(hit.to.x, hit.to.y),
    from = project(hit.from.x, hit.from.y),
    seed = seedOf(hit),
    burst = { foot: hit.to, lift: 9, seed, at: hit.at, angle: Math.atan2(at.y - from.y, at.x - from.x || 1e-6) - Math.PI / 2 };
  burstAt(s, town, 'wall-chip', burst);
  burstAt(s, town, 'wall-dust', burst);
}
/** Swing smears: one in this many blows in a crowd view (zoom under `crowdZoom`), every blow closer in; one in
 * `allyShare` of Odin's side's, so its blows read in a crowd as the raiders' do. Odin's and a merged striker's swing
 * grows with them (`grow`). */
export const smearRules = { crowdZoom: 4, crowdShare: 3, allyShare: 2, grow: { odin: 1.6, tier: [1, 1, 1.25, 1.5] } };
const smearOf: Record<string, { recipe: RecipeName; rx: number; ry: number; sweep: number } | undefined> = {
  sword: { recipe: 'smear-sword', rx: 10, ry: 6.5, sweep: 2.98 },
  axe: { recipe: 'smear-axe', rx: 8.5, ry: 5.5, sweep: 2.5 },
  mace: { recipe: 'smear-maul', rx: 9, ry: 7, sweep: 2.36 },
};
/**
 * The striker's swing as one flat smear by its weapon: an arc for a sword, an axe or a maul about its shoulder, a
 * straight sliver for a spear's thrust. It is drawn in the row behind the striker, so its figure stands over it, and
 * grows with the blow's area (`spread`, from `blow-area.ts`): a wider sweep is a wider arc, a longer thrust a longer
 * sliver.
 */
function smear(s: WorldRendererState, town: Town, hit: Hit, striker: Person, visual: string | null | undefined, seed: number): void {
  if (s.view.zoom < smearRules.crowdZoom && seed % smearRules.allyShare) return;
  const odin = isOdin(striker),
    scale = odin ? smearRules.grow.odin : smearRules.grow.tier[sproutTier(striker)] ?? 1,
    from = project(striker.position.x, striker.position.y),
    to = project(hit.to.x, hit.to.y),
    way = Math.atan2(to.y - from.y, to.x - from.x || 1e-6),
    side = Math.cos(way) >= 0 ? 1 : -1,
    shoulder = { x: from.x, y: from.y - (odin ? 18 : 7 * scale) },
    behind = { x: striker.position.x - 0.5, y: striker.position.y - 0.5 },
    base = project(behind.x, behind.y),
    at = hit.at - 3 / 60,
    size = (hit.spread ?? 1) * scale;
  if (visual === 'spear' || (odin && !visual)) {
    // From the shoulder through the struck body and a little past it, longer with the thrust's area.
    const aim = { x: to.x - shoulder.x, y: to.y - 7 - shoulder.y },
      along = Math.hypot(aim.x, aim.y) || 1,
      reach = along + 8 * (hit.spread ?? 1) + 6,
      cx = aim.x / along, cy = aim.y / along;
    burstAt(s, town, 'smear-thrust', {
      foot: behind, seed, at, angle: Math.atan2(cy, cx), scale,
      flight: { x: shoulder.x - cx * 6, y: shoulder.y - cy * 6, vx: cx * reach, vy: cy * reach, arc: 0 },
    });
    return;
  }
  const kind = smearOf[visual ?? ''];
  if (!kind) return;
  // The arc turns toward the mark and ends a little past it.
  burstAt(s, town, kind.recipe, {
    foot: behind, dx: shoulder.x - base.x, dy: shoulder.y - base.y, seed, at, angle: way - side * kind.sweep * 0.78, scale,
    flight: { x: shoulder.x, y: shoulder.y, vx: kind.rx * size, vy: side * kind.sweep, arc: kind.ry * size },
  });
}
/** An enemy's swing in its family's tones: the thought's void edged in rime, the frost's rime, the fire's embers. */
const foeTrail = {
  [Family.Thought]: { tone: 'void', light: 'rime' },
  [Family.Frost]: { tone: 'rime.shade', light: 'rime' },
  [Family.Fire]: { tone: 'fire.shade', light: 'fire' },
};
/**
 * An enemy's blow that takes an area (`foe-blow-area.ts`) reads as its shape: a blade's, an axe's or a boss's sweep
 * an arc about its shoulder, a spear's a sliver, a brute's round a small ring on the ground where it lands. Rationed
 * in a crowd view as the tree children's smears are; a bite has none.
 */
function foeSmear(s: WorldRendererState, town: Town, hit: Hit, seed: number): void {
  const strike = hit.strike ?? StrikeKind.Single;
  if (strike === StrikeKind.Single || (s.view.zoom < smearRules.crowdZoom && seed % smearRules.crowdShare)) return;
  const family = dayFamily(town), ink = foeTrail[family],
    from = project(hit.from.x, hit.from.y),
    to = project(hit.to.x, hit.to.y),
    way = Math.atan2(to.y - from.y, to.x - from.x || 1e-6),
    side = Math.cos(way) >= 0 ? 1 : -1,
    // A larger body stands farther off and sweeps wider.
    size = Math.min(2.6, Math.max(1, Math.hypot(hit.to.x - hit.from.x, hit.to.y - hit.from.y) / 0.6)),
    shoulder = { x: from.x, y: from.y - 7 * size },
    behind = { x: hit.from.x - 0.5, y: hit.from.y - 0.5 },
    base = project(behind.x, behind.y),
    at = hit.at - 3 / 60;
  if (strike === StrikeKind.Crush) {
    burstAt(s, town, 'shock-arc', { foot: hit.to, seed, at: hit.at, angle: way, change: { tones: [ink.tone], trail: { name: 'shockArc', spine: 'ring', tone: ink.tone } } });
    return;
  }
  if (strike === StrikeKind.Pierce) {
    const reach = (Math.hypot(to.x - from.x, to.y - from.y) + 8) * size;
    burstAt(s, town, 'smear-thrust', {
      foot: behind, seed, at, angle: way, change: { trail: { name: 'spearThrust', spine: 'line', tone: ink.light } },
      flight: { x: shoulder.x - Math.cos(way) * 6, y: shoulder.y - Math.sin(way) * 6, vx: Math.cos(way) * (reach + 6), vy: Math.sin(way) * (reach + 6), arc: 0 },
    });
    return;
  }
  const kind = smearOf.axe!;
  burstAt(s, town, kind.recipe, {
    foot: behind, dx: shoulder.x - base.x, dy: shoulder.y - base.y, seed, at, angle: way - side * kind.sweep * 0.78,
    change: { trail: { name: 'axeArc', spine: 'arc', tone: ink.tone, light: ink.light } },
    flight: { x: shoulder.x, y: shoulder.y, vx: kind.rx * size, vy: side * kind.sweep, arc: kind.ry * size },
  });
}
/**
 * One blow in a crowd. By a tree child on an enemy: its swing's smear, two chips by its weapon and two of rime off
 * the brow, and the hit itself; every shot flies (one whose loose was not read ahead is loosed at the hit and the
 * impact waits for it); a maul's weight goes into the ground as a ring, dust and a clod. On a tree child: two warm
 * chips, after a spitter's rime.
 */
export function crowdBlow(s: WorldRendererState, town: Town, hit: Hit, monsters: readonly Monster[]): void {
  if (hit.blocked || !onView(s, hit.to)) return;
  if (hit.onPerson && hit.person < 0) return wallHit(s, town, hit);
  const seed = seedOf(hit),
    foe = hit.onPerson || hit.creature === undefined ? undefined : monsters.find((m) => m.id === hit.creature),
    at = project(hit.to.x, hit.to.y),
    from = project(hit.from.x, hit.from.y),
    way = Math.atan2(at.y - from.y, at.x - from.x || 1e-6),
    height = hit.onPerson ? 9 : foe ? monsterHeight(town, foe, s) * 0.62 : 8;
  if (hit.onPerson) return foeBlow(s, town, hit, monsters, seed, way, height);
  const striker = town.person(hit.attacker ?? hit.person),
    item = striker ? combatItem(striker) : null,
    crush = hit.strike === StrikeKind.Crush,
    // A watchtower's volley has no shooter of flesh: its arrow is loosed from the top of the tower.
    tower = hit.ranged && !striker && hit.person < 0 && hit.attacker === undefined,
    shot = hit.ranged ? (tower ? 'arrow' : shotOf(town, striker)) : null,
    late = hit.strike === StrikeKind.Chain && hit.primary === false
      // A lightning bolt's leap snaps from body to body; any other bolt's flies.
      ? looseLate(s, town, hit, leapOf(shotOf(town, striker)), height, height)
      : shot && hit.primary !== false && !flewIn(s, town, hit) ? looseLate(s, town, hit, shot, tower ? towerLoose : striker && item?.visual === 'staff' ? staffLaunch(striker, hit.from, hit.to) : 9, height) : 0,
    struck = { ...hit, at: hit.at + late };
  if (striker && !hit.ranged && hit.primary !== false) smear(s, town, hit, striker, crush ? 'mace' : item?.visual, seed);
  spark(s, town, struck, crush ? 4 : height, way, seed);
  if (crush) {
    // A maul's weight is on the ground: a scoop and a ring under the figures, dust standing up, a clod thrown.
    burstAt(s, town, 'crowd-scoop', { foot: hit.to, dy: 1, seed, at: hit.at });
    burstAt(s, town, 'shock-arc', { foot: hit.to, seed, at: hit.at + 1 / 30, angle: way });
    burstAt(s, town, 'land-dust', { foot: hit.to, seed, at: hit.at + 0.05 });
    burstAt(s, town, 'clod', { foot: hit.to, lift: 2, seed, at: hit.at + 0.033, angle: way - Math.PI / 2 });
    burstAt(s, town, 'crowd-chip', {
      foot: hit.to, lift: 2, angle: way, seed, at: hit.at, change: chips.crushed,
    });
    return;
  }
  burstAt(s, town, 'crowd-chip', {
    foot: hit.to, lift: height, angle: way, seed, at: struck.at + (hit.ranged ? 0.05 : 0), change: chipsOf(item?.visual),
  });
  // The cold chips of an arrow are the brow's own; any other weapon also shears two off the rime.
  if (!hit.ranged) burstAt(s, town, 'crowd-rime', { foot: hit.to, lift: height + 2, angle: way, seed, at: hit.at });
}
/** A raider's blow on Odin's side, by family: the impact's star, its wedges and its claw's crescent. */
const foeInk = {
  [Family.Thought]: { burst: sharedRecipeChange({ tones: ['rime'] }), odin: sharedRecipeChange({ tones: ['rime'], size: 6.4, least: 15 }), wedge: sharedRecipeChange({ tones: ['void', 'rime'] }), claw: sharedRecipeChange({ trail: { name: 'clawArc', spine: 'arc', tone: 'void', light: 'rime' } }) },
  [Family.Frost]: { burst: sharedRecipeChange({ tones: ['limewash'] }), odin: sharedRecipeChange({ tones: ['limewash'], size: 6.4, least: 15 }), wedge: sharedRecipeChange({ tones: ['rimeCrest', 'rime'] }), claw: sharedRecipeChange({ trail: { name: 'clawArc', spine: 'arc', tone: 'rimeCrest.shade', light: 'limewash' } }) },
  [Family.Fire]: { burst: sharedRecipeChange({ tones: ['fire'] }), odin: sharedRecipeChange({ tones: ['fire'], size: 6.4, least: 15 }), wedge: sharedRecipeChange({ tones: ['lava', 'fire'] }), claw: sharedRecipeChange({ trail: { name: 'clawArc', spine: 'arc', tone: 'fire.shade', light: 'lava' } }) },
};
const splat = {
  [Family.Thought]: 'spit-splat',
  [Family.Frost]: 'death-fleck',
  [Family.Fire]: 'fire-pop',
} as const satisfies Record<Family, RecipeName>;
/** The raider whose blow `hit` is: the one standing where it was struck from. */
function strikerOf(hit: Hit, monsters: readonly Monster[]): Monster | undefined {
  let best: Monster | undefined, near = 0.36;
  for (const m of monsters) {
    const d = Math.abs(m.position.x - hit.from.x) + Math.abs(m.position.y - hit.from.y);
    if (d < near) (near = d), (best = m);
  }
  return best;
}
/**
 * A raider's blow on a tree child or Odin: its swing (a claw's crescent raked across the struck, a weapon's smear or a
 * smash's ring and crack), then the hit in its family's tone, a star and wedges flung on along the blow, two warm chips
 * off the struck, and while a frost blow chills or a fire blow burns, rime crackling or flame licking on the struck.
 * A shot breaks where it lands: the thought's rime into shards, the frost's arrow into bone flecks, the fire's into
 * tongues. Odin's hits are drawn larger and always flash. A boss's own patterns are its own (`boss-strikes.ts`).
 */
function foeBlow(s: WorldRendererState, town: Town, hit: Hit, monsters: readonly Monster[], seed: number, way: number, height: number): void {
  const beast = strikerOf(hit, monsters);
  if (beast && isBoss(beast)) return;
  const family = beast ? familyOf(town, beast) : dayFamily(town), ink = foeInk[family],
    odin = isOdin(town.person(hit.person)), lift = odin ? 24 : height,
    late = hit.ranged && !flewIn(s, town, hit) ? looseLate(s, town, hit, beast ? foeShot(town, beast) : family === Family.Thought ? 'spit' : family === Family.Fire ? 'fire-arrow' : 'bone-arrow', 8, lift) : 0,
    at = hit.at + late, burst = { foot: hit.to, lift, seed, at }, primary = hit.primary !== false;
  if (hit.ranged) burstAt(s, town, splat[family], { ...burst, angle: way });
  else if (primary) {
    if ((hit.strike ?? StrikeKind.Single) === StrikeKind.Single) claw(s, town, hit, ink.claw, seed, lift);
    else foeSmear(s, town, hit, seed);
    if (hit.strike === StrikeKind.Crush) {
      burstAt(s, town, 'foe-crack', { foot: hit.to, seed, at: hit.at, angle: way });
      burstAt(s, town, 'land-dust', { foot: hit.to, seed, at: hit.at + 0.03 });
      burstAt(s, town, 'clod', { foot: hit.to, lift: 2, seed, at: hit.at + 0.03, angle: way - Math.PI / 2 });
    }
  }
  if ((mayFlash(town, hit) || odin) && !s.reducedMotion) burstAt(s, town, 'hit-flash', odin ? { ...burst, change: sparkRules.flash } : burst);
  burstAt(s, town, 'foe-hit-burst', { ...burst, change: odin ? ink.odin : ink.burst });
  burstAt(s, town, 'foe-hit-wedge', { ...burst, angle: way, change: ink.wedge });
  burstAt(s, town, 'crowd-chip', { ...burst, angle: way, tones: [sand, wood], change: chips.child });
  // The engine's chill or burn on the struck lasts this long (`familyRules`); a few marks ride on it meanwhile.
  const rule = familyRules[family], lasts = family === Family.Frost ? rule.chillSeconds : family === Family.Fire ? rule.burnSeconds : 0;
  if (!lasts || !primary || hit.person < 0) return;
  for (let t = 0; t < lasts; t += 0.4) {
    const mark = { foot: hit.to, lift: lift * 0.7, seed: seed + Math.round(t * 10), at: at + t };
    if (family === Family.Frost) burstOn(s, town, 'chill-fleck', hit.person, mark);
    else burstOn(s, town, t % 0.8 < 0.4 ? 'burn-tongue' : 'burn-char', hit.person, mark);
  }
}
/** Swing smears and claws in a crowd view are one in `smearRules.crowdShare`. */
const rationed = (s: WorldRendererState, seed: number) => s.view.zoom < smearRules.crowdZoom && seed % smearRules.crowdShare !== 0;
/** A claw or bite: two thin crescents raked down across the struck, just in front of it, in the family's tones. */
function claw(s: WorldRendererState, town: Town, hit: Hit, change: Readonly<Partial<Recipe>>, seed: number, lift: number): void {
  if (rationed(s, seed)) return;
  const to = project(hit.to.x, hit.to.y), from = project(hit.from.x, hit.from.y),
    side = to.x >= from.x ? 1 : -1, front = { x: hit.to.x + 0.25, y: hit.to.y + 0.25 }, base = project(front.x, front.y),
    big = lift > 12 ? 1.6 : 1;
  for (let k = 0; k < 2; k++) {
    const cx = to.x - side * 1.5 * big + k * 3 * side * big, cy = to.y - lift * 0.55 + k * 1.5;
    burstAt(s, town, 'foe-claw', {
      foot: front, dx: cx - base.x, dy: cy - base.y, seed: seed + k, at: hit.at - 2 / 60 + k / 60,
      angle: side > 0 ? -2.4 : -0.74, change,
      flight: { x: cx, y: cy, vx: 6 * big, vy: side * 1.9, arc: 5 * big },
    });
  }
}
/** Pixels above its foot a watchtower looses its arrows from: the platform under its roof. */
export const towerLoose = 34;
/** The two particle recipes emitted where a visible tree child was lost. */
export function sproutGone(s: WorldRendererState, town: Town, at: Point, seed: number, time = town.clock()): void {
  burstAt(s, town, 'sprout-gone', { foot: at, lift: 6, seed, at: time });
  burstAt(s, town, 'sprout-gone-speck', { foot: at, lift: 6, seed, at: time });
}
