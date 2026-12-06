// The picture of merged tree children's skills (`kind-skills.ts`, the experiment `kindUpgrades`): flat two-tone
// particles of the one system. Each cast is shown twice: when it begins (what its geometry already says: a lance along
// the way of a charge, the flames of a fire runner (rime for an ice mage's), a storm's falling arrows, a bolt), and at its
// contact (what it struck or sent: a slam's ground, a pinning shot's arrow; a mage's thrown spells, seen in flight). What it strikes reads as its blows do
// (`crowd-blows.ts`, from the engine's blows), and is heard as blows. Casts are few (a merged unit's cooldown is four and
// a half seconds or more), so nothing needs rationing beyond each recipe's cap; with reduced motion only the marks that stay
// are drawn (stuck arrows, a scorch), never a flight or a lance.
import { distance, project } from '../../engine/src/geometry';
import { odinOf } from '../../engine/src/odin-identity';
import { runeWarded } from '../../engine/src/aesir-guard';
import { burningPatches, burningUntil } from '../../engine/src/mage-spells';
import { chillPace } from '../../engine/src/masteries';
import { monsterHeight } from './monster-rank-look';
import { leapSnap, throwShot } from './shots-in-flight';
import { smallCloud } from './footfall-dust';
import { dashWake } from './dash-wake';
import { kindCasts, kindSkillRules, type KindCast } from '../../engine/src/kind-skills';
import { varietyBySeed } from '../../engine/src/kind-varieties';
import type { CombatTown } from '../../engine/src/town-monsters';
import type { Town } from '../../engine/src/town';
import { burstAt, burstOver, streamAt } from './particles/particle-emitters';
import { followCreature } from './particles/particle-system';
import { recipes } from './particles/particle-recipes';
import { hash01 } from '../../engine/src/numeric';
import { staffLaunch } from './staff-head';
import type { WorldRendererState } from './world-renderer-state';

/** Pixels above the ground a tree child's hands are: where a bow looses and a lance is held. */
const hands = 7;
/** Pixels a falling arrow of the storm comes down from. */
const high = 96;
const seen = new WeakMap<WorldRendererState, { town: Town; begun: number; landed: Set<number> }>();
const px = (p: { x: number; y: number }) => project(p.x, p.y);

function lance(s: WorldRendererState, town: Town, cast: KindCast, go: number): void {
  const a = px(cast.from), b = px(cast.to), way = Math.atan2(b.y - a.y, b.x - a.x || 1e-6),
    length = Math.hypot(b.x - a.x, b.y - a.y) + 10;
  if (!s.reducedMotion)
    burstAt(s, town, 'skill-lance', {
      foot: { x: cast.from.x - 0.4, y: cast.from.y - 0.4 }, seed: cast.serial * 7, at: cast.contact - go * 0.6, angle: way,
      flight: { x: a.x - Math.cos(way) * 6, y: a.y - hands, vx: Math.cos(way) * length, vy: Math.sin(way) * length, arc: 0 },
    });
  burstAt(s, town, 'land-dust', { foot: cast.from, seed: cast.serial * 7 + 1, at: cast.contact - go });
  // One thin wake of dust along the way it drove, sized by its tier (a child is 16 pixels tall at its first).
  dashWake(s, town, { id: -1, body: cast.person, person: true, from: cast.from, to: cast.to, start: cast.contact - go, end: cast.contact, tall: 16 * (1 + 0.25 * (cast.tier - 1)), seed: cast.serial * 7 + 3 });
  burstAt(s, town, 'land-dust', { foot: cast.to, seed: cast.serial * 7 + 2, at: cast.contact, change: { count: 2 } });
}
function landing(s: WorldRendererState, town: Town, cast: KindCast, heavy: boolean): void {
  const seed = cast.serial * 11, at = cast.contact;
  burstAt(s, town, 'shock-arc', { foot: cast.to, seed, at, change: { size: 14 * cast.radius } });
  burstAt(s, town, 'land-dust', { foot: cast.to, seed: seed + 1, at });
  burstAt(s, town, 'land-dust', { foot: cast.from, seed: seed + 2, at: cast.start + 0.2, change: { count: 2 } });
  if (heavy) {
    burstOver(s, town, 'erupt-under', cast.to, cast.radius * 0.7, 3, { seed: seed + 3, at, change: { size: [3, 5] } });
    burstOver(s, town, 'erupt', cast.to, cast.radius * 0.7, 3, { seed: seed + 3, at, dx: -0.5, dy: -0.6, change: { size: [2.4, 4] } });
    burstOver(s, town, 'clod', cast.to, cast.radius * 0.5, 3, { seed: seed + 4, at });
  }
}
/** A leaping strike (`leap-opener.ts`): dust as it springs, a small cloud and a puff of dust where it lands; at the
 * card's height the heavy landing's arcs and clods round it. */
function opener(s: WorldRendererState, town: Town, cast: KindCast): void {
  const seed = cast.serial * 19;
  burstAt(s, town, 'land-dust', { foot: cast.from, seed, at: cast.start + 0.08, change: { count: 2 } });
  smallCloud(s, town, cast.to, seed + 1, cast.contact, 3, 1.15);
  if ((cast.level ?? 1) >= 3) landing(s, town, cast, true);
  else burstAt(s, town, 'land-dust', { foot: cast.to, seed: seed + 2, at: cast.contact });
}
function pinShot(s: WorldRendererState, town: Town, cast: KindCast): void {
  const end = cast.touched.at(-1) ?? cast.to, a = px(cast.from), b = px(end),
    way = Math.hypot(b.x - a.x, b.y - a.y + hands), seed = cast.serial * 13,
    flight = Math.max(0.08, Math.hypot(end.x - cast.from.x, end.y - cast.from.y) / kindSkillRules.pin.speed);
  if (!s.reducedMotion)
    burstAt(s, town, 'arrow', {
      foot: end, dx: a.x - b.x, dy: a.y - hands - b.y, angle: Math.atan2(b.y - (a.y - hands), b.x - a.x), seed, at: cast.contact,
      change: { speed: way, life: flight, size: 1.8, least: 18 },
    });
  burstAt(s, town, 'skill-stuck', { foot: end, dx: 3, seed: seed + 1, at: cast.contact + flight, change: { size: 1.5 } });
}
function storm(s: WorldRendererState, town: Town, cast: KindCast): void {
  const seed = cast.serial * 17, side = cast.to.x - cast.to.y >= cast.from.x - cast.from.y ? 1 : -1;
  if (!s.reducedMotion)
    for (let i = 0; i < 3; ++i)
      burstAt(s, town, 'arrow', {
        foot: cast.from, lift: hands, seed: seed + i, at: cast.contact + i * 0.08, angle: -Math.PI / 2 + side * (0.25 + i * 0.08),
        change: { speed: 110, life: 0.3, size: 1.4 },
      });
  cast.falls.forEach((fall, i) => {
    const foot = { x: fall.x, y: fall.y }, tilt = side * 18;
    if (!s.reducedMotion)
      burstAt(s, town, 'arrow', {
        foot, dx: -tilt, dy: -high, angle: Math.atan2(high, tilt), seed: seed + 10 + i, at: fall.at - 0.22,
        change: { speed: Math.hypot(high, tilt), life: 0.22, size: 1.4, least: 14 },
      });
    burstAt(s, town, 'skill-stuck', { foot, seed: seed + 40 + i, at: fall.at, angle: Math.PI / 2 + side * 0.35 });
    burstAt(s, town, 'land-dust', { foot, seed: seed + 70 + i, at: fall.at, change: { count: 1 } });
  });
}
/** Pixels above the ground a runner's head skims, and the tiles between the blazes it leaves (in a crowd view, double). */
export const runnerLook = { skim: 3, every: 0.38, clear: 0.45 };
function runner(s: WorldRendererState, town: Town, cast: KindCast): void {
  // The user, 2026-12-03: "just shoot a projectile with a trail, and as that projectile passes, fire blazes up along its
  // path (ice the same)". The head leaves the staff on the hurl's contact and skims the ground at the engine's pace
  // (`kindSkillRules.runner.speed`, the same pace its blows land at); the ground blazes up behind it as it passes.
  const caster = town.person(cast.person),
    ice = !!caster && varietyBySeed(town.map().seed(), caster) === 'ice',
    length = Math.hypot(cast.to.x - cast.from.x, cast.to.y - cast.from.y),
    speed = kindSkillRules.runner.speed,
    seed = cast.serial * 19,
    every = runnerLook.every * (crowdView(s) ? 2 : 1),
    steps = Math.max(1, Math.floor((length - runnerLook.clear) / every));
  throwShot(s, town, ice ? 'runner-ice' : 'runner-fire', cast.from, staffLaunch(caster, cast.from, cast.to, 'hurl'), cast.to, runnerLook.skim,
    cast.contact, cast.contact + length / speed, seed);
  for (let k = 0; k <= steps; ++k) {
    const along = Math.min(length, runnerLook.clear + k * every), u = along / (length || 1),
      foot = { x: cast.from.x + (cast.to.x - cast.from.x) * u, y: cast.from.y + (cast.to.y - cast.from.y) * u };
    burstAt(s, town, ice ? 'runner-spike' : 'runner-blaze', { foot, seed: seed + 1 + k, at: cast.contact + along / speed - 0.02 });
  }
  if (!ice) spreadAtEnd(s, town, cast, length, cast.contact + length / speed, seed + 200);
}
/** The fire runner's end (the user, 2026-12-03, of the older runner: "the projectile passes and at the end it spreads"):
 * where the head stops, the fire spills out over the ground ring by ring, tall tongues popping up and dying down. */
export const runnerSpread = { rings: [0, 0.45, 0.9], counts: [1, 5, 7], sizes: [1, 0.9, 0.72], gap: 0.07, fan: 1.6 };
function spreadAtEnd(s: WorldRendererState, town: Town, cast: KindCast, length: number, at: number, seed: number): void {
  const r = runnerSpread, crowd = crowdView(s),
    dx = (cast.to.x - cast.from.x) / (length || 1), dy = (cast.to.y - cast.from.y) / (length || 1), ahead = Math.atan2(dy, dx);
  burstAt(s, town, 'skill-scorch', { foot: cast.to, seed, at, change: { size: 2.6, life: 1.6 } });
  r.rings.forEach((radius, ring) => {
    if (crowd && ring === 2) return;
    const count = crowd ? Math.ceil(r.counts[ring] / 2) : r.counts[ring];
    for (let k = 0; k < count; ++k) {
      // Rings fan out forward and to the sides, the way the head was going, never back over the path it blazed.
      const a = ahead + (count > 1 ? (k / (count - 1) - 0.5) * r.fan * 2 : 0),
        jitter = (hash01(seed, ring, k) - 0.5) * 0.2,
        foot = { x: cast.to.x + Math.cos(a + jitter) * radius, y: cast.to.y + Math.sin(a + jitter) * radius },
        base = recipes['runner-spread'].size;
      burstAt(s, town, 'runner-spread', {
        foot, seed: seed + 1 + ring * 16 + k, at: at + ring * r.gap + hash01(seed, ring, k, 2) * 0.03,
        change: { size: [base[0] * r.sizes[ring], base[1] * r.sizes[ring]] },
      });
    }
  });
}
function hammer(s: WorldRendererState, town: Town, cast: KindCast): void {
  const seed = cast.serial * 23, at = cast.contact;
  if (!s.reducedMotion) burstAt(s, town, 'skill-bolt', { foot: cast.to, seed, at: at - 2 / 60 });
  burstAt(s, town, 'skill-scorch', { foot: cast.to, seed: seed + 1, at });
  burstAt(s, town, 'shock-arc', { foot: cast.to, seed: seed + 2, at, change: { size: 14 * cast.radius } });
  burstOver(s, town, 'erupt-under', cast.to, cast.radius * 0.8, 7, { seed: seed + 3, at });
  burstOver(s, town, 'erupt', cast.to, cast.radius * 0.8, 7, { seed: seed + 3, at, dx: -0.5, dy: -0.6 });
  burstOver(s, town, 'clod', cast.to, cast.radius * 0.6, 4, { seed: seed + 4, at });
}
const crowdView = (s: WorldRendererState) => s.sprouts.size + s.beasts.size > 120 && s.view.zoom < 4;
/** Where a mage's thrown skill leaves its staff's head, at the hurl's contact (`staff-head.ts`). */
const launch = (town: Town, cast: KindCast) => staffLaunch(town.person(cast.person), cast.from, cast.to, 'hurl');
// ---- A mage's thrown skills and common spells (the user, 2026-12-03: "I'd like them to be thrown/flown rather than
// falling from above"): each is sent from the staff's head at the contact and seen in flight to what it strikes. ----
/** Pixels above its foot a spell strikes an enemy. */
const body = 7;
/** A mage's element, by the variety it was born as: the tones its missiles take. */
function elementOf(town: Town, cast: KindCast): 'fire' | 'ice' | 'lightning' | 'healer' {
  const caster = town.person(cast.person), variety = caster ? varietyBySeed(town.map().seed(), caster) : null;
  return variety === 'fire' || variety === 'ice' || variety === 'lightning' ? variety : 'healer';
}
const moteTones = {
  fire: { tones: ['lava'], trail: 'fire' },
  ice: { tones: ['rime'], trail: 'rimeCrest' },
  lightning: { tones: ['gilt'], trail: 'limewash' },
  healer: { tones: ['folkGreen'], trail: 'folkGreen' },
} as const;
function orb(s: WorldRendererState, town: Town, cast: KindCast): void {
  // Ball lightning rolls slowly along its line and snaps at what it passes; it bursts where it ends.
  const r = kindSkillRules.orb, seed = cast.serial * 41, a = px(cast.from), b = px(cast.to), head = launch(town, cast),
    lasts = Math.hypot(cast.to.x - cast.from.x, cast.to.y - cast.from.y) / r.speed;
  if (!s.reducedMotion)
    burstAt(s, town, 'ball-lightning', {
      foot: cast.to, visibleFrom: cast.from, dx: a.x + head.x - b.x, dy: a.y + head.y - b.y, seed, at: cast.contact, arc: 0, angle: Math.atan2(b.y - a.y, b.x - a.x),
      change: { speed: Math.hypot(b.x - a.x, b.y - a.y), life: lasts },
    });
  cast.falls.forEach((fall, i) => {
    const u = Math.min(1, (fall.at - cast.contact) / lasts),
      at = { x: cast.from.x + (cast.to.x - cast.from.x) * u, y: cast.from.y + (cast.to.y - cast.from.y) * u };
    leapSnap(s, town, at, { x: head.x, y: head.y - 9 }, { x: fall.x, y: fall.y }, body, fall.at, seed + 10 + i * 3);
  });
  burstAt(s, town, 'chain-flash', { foot: cast.to, seed: seed + 1, at: cast.contact + lasts, change: { size: 7 } });
  burstAt(s, town, 'land-dust', { foot: cast.to, seed: seed + 2, at: cast.contact + lasts });
}
function fan(s: WorldRendererState, town: Town, cast: KindCast): void {
  // Icicles thrown in a fan, each along its own ray to the first it meets.
  const seed = cast.serial * 43;
  cast.falls.forEach((fall, i) =>
    throwShot(s, town, 'icicle', cast.from, launch(town, cast), { x: fall.x, y: fall.y }, body, cast.contact + i * 0.012, fall.at, seed + i * 5, { size: 6 }));
}
function greatFireball(s: WorldRendererState, town: Town, cast: KindCast): void {
  // A big fireball lobbed at the thickest of them: it bursts into a pillar of fire and molten chunks and leaves a scorch.
  const fall = cast.falls[0], seed = cast.serial * 53;
  if (!fall) return;
  const at = fall.at;
  throwShot(s, town, 'fireball', cast.from, launch(town, cast), cast.to, 4, cast.contact, at, seed, { size: 4.4, least: 14 });
  burstAt(s, town, 'skill-scorch', { foot: cast.to, seed: seed + 1, at, change: { size: 2.4 * cast.radius } });
  burstOver(s, town, 'fire-pillar', cast.to, cast.radius * 0.45, crowdView(s) ? 2 : 3, { seed: seed + 2, at });
  burstAt(s, town, 'molten-chunk', { foot: cast.to, seed: seed + 3, at, change: { count: crowdView(s) ? 3 : 5 } });
  burstAt(s, town, 'land-dust', { foot: cast.to, seed: seed + 4, at });
}
function missiles(s: WorldRendererState, town: Town, cast: KindCast): void {
  // Small motes of the mage's element, each to its own enemy, a little apart.
  const seed = cast.serial * 59, tint = moteTones[elementOf(town, cast)],
    extra = { tones: tint.tones, trail: { name: 'arrowStreak' as const, spine: 'flight' as const, tone: tint.trail, span: [0.3, 0.03] as const } };
  cast.falls.forEach((fall, i) =>
    throwShot(s, town, 'arcane-mote', cast.from, launch(town, cast), { x: fall.x, y: fall.y }, body, cast.contact + i * 0.05, fall.at + i * 0.05, seed + i * 3, extra));
}
function ward(s: WorldRendererState, town: Town, cast: KindCast): void {
  const fall = cast.falls[0];
  if (fall) throwShot(s, town, 'ward-rune', cast.from, launch(town, cast), { x: fall.x, y: fall.y }, 9, cast.contact, fall.at, cast.serial * 61);
}
/** What burns and what is chilled, near Odin: small flames licking up, rime flecks clinging; a ward's gilt glint. */
export const spellMarkRules = { reach: 12, most: 14, crowdMost: 8, burnRate: 6, charRate: 2, chillRate: 5, glintRate: 2.5 };
function showSpellMarks(s: WorldRendererState, town: Town): void {
  const odin = odinOf(town);
  if (!odin || s.reducedMotion) return;
  const r = spellMarkRules, now = town.clock(), combat = town as unknown as CombatTown, most = crowdView(s) ? r.crowdMost : r.most;
  let n = 0;
  for (const m of town.monsters()) {
    if (n >= most) break;
    if (m.health <= 0 || distance(m.position, odin.position) > r.reach) continue;
    const hot = burningUntil(combat, m) > now, cold = chillPace(combat, m) < 1;
    if (!hot && !cold) continue;
    ++n;
    const tall = monsterHeight(town, m, s), follow = followCreature(m.id), key = `spell-${m.id}`;
    if (hot) {
      streamAt(s, town, key + '-burn', 'burn-tongue', r.burnRate, { foot: m.position, lift: tall * 0.4, seed: m.id * 29 + 3, follow });
      streamAt(s, town, key + '-char', 'burn-char', r.charRate, { foot: m.position, lift: tall * 0.7, seed: m.id * 29 + 5, follow });
    }
    if (cold) streamAt(s, town, key + '-chill', 'chill-fleck', r.chillRate, { foot: m.position, lift: tall * 0.55, seed: m.id * 29 + 7, follow });
  }
  let w = 0;
  for (const p of town.folk) {
    if (w >= most) break;
    if (p.health <= 0 || p.inside || !runeWarded(p, now) || distance(p.position, odin.position) > r.reach) continue;
    ++w;
    streamAt(s, town, `ward-${p.id}`, 'ward-glint', r.glintRate, { foot: p.position, lift: p === odin ? 26 : 10, seed: p.id * 31 + 9, follow: p.id });
  }
  // A great fireball's burning ground: tongues here and there over it while it lasts.
  for (const patch of burningPatches(combat)) {
    if (patch.until <= now) continue;
    streamAt(s, town, `patch-${patch.from}-${patch.at.x}`, 'patch-flame', crowdView(s) ? 4 : 8, { foot: patch.at, seed: Math.round(patch.from * 60), scale: patch.radius / 1.1 });
  }
}
function rhythm(s: WorldRendererState, town: Town, cast: KindCast): void {
  const seed = cast.serial * 29;
  burstAt(s, town, 'level-leaf', { foot: cast.from, lift: 10, seed, at: cast.start, change: { count: 3, size: 2.6 } });
  cast.touched.slice(0, 6).forEach((at, i) =>
    burstAt(s, town, 'level-leaf', { foot: at, lift: 8, seed: seed + i + 1, at: cast.start + 0.03 * i, change: { count: 1, size: 2.2 } }));
}
function begun(s: WorldRendererState, town: Town, cast: KindCast): void {
  switch (cast.skill) {
    case 'charge': return lance(s, town, cast, kindSkillRules.charge.go);
    case 'glide': return lance(s, town, cast, kindSkillRules.glide.go);
    case 'leap': return landing(s, town, cast, false);
    case 'slam': return landing(s, town, cast, true);
    case 'opener': return opener(s, town, cast);
    case 'storm': return storm(s, town, cast);
    case 'runner': return runner(s, town, cast);
    case 'hammer': return hammer(s, town, cast);
    case 'timber':
    case 'builder': return rhythm(s, town, cast);
    default:
  }
}
function landed(s: WorldRendererState, town: Town, cast: KindCast): void {
  const seed = cast.serial * 31;
  if (cast.skill === 'pin') pinShot(s, town, cast);
  else if (cast.skill === 'orb') orb(s, town, cast);
  else if (cast.skill === 'fan') fan(s, town, cast);
  else if (cast.skill === 'fireball') greatFireball(s, town, cast);
  else if (cast.skill === 'missiles') missiles(s, town, cast);
  else if (cast.skill === 'ward') ward(s, town, cast);
  else if (cast.skill === 'lift') {
    burstOver(s, town, 'erupt', cast.to, 0.5, 3, { seed, at: cast.contact, dx: -0.5, dy: -0.6 });
    cast.touched.forEach((at, i) => burstAt(s, town, 'land-dust', { foot: at, seed: seed + i, at: cast.contact + kindSkillRules.lift.fall, change: { count: 2 } }));
  } else if (cast.skill === 'riposte') {
    const a = px(cast.from), b = px(cast.to), way = Math.atan2(b.y - a.y, b.x - a.x || 1e-6), length = Math.hypot(b.x - a.x, b.y - a.y) + 8;
    burstAt(s, town, 'hit-flash', { foot: cast.from, lift: 9, seed, at: cast.contact, change: { size: 4.4 } });
    if (!s.reducedMotion)
      burstAt(s, town, 'skill-lance', {
        foot: { x: cast.from.x - 0.4, y: cast.from.y - 0.4 }, seed: seed + 1, at: cast.contact, angle: way,
        flight: { x: a.x, y: a.y - hands, vx: Math.cos(way) * length, vy: Math.sin(way) * length, arc: 0 },
      });
  }
}
/** Each frame: casts not yet shown are shown as they begin, and again at their contact. */
export function updateKindSkillFx(s: WorldRendererState, town: Town): void {
  let state = seen.get(s);
  if (!state || state.town !== town) seen.set(s, (state = { town, begun: -1, landed: new Set() }));
  const now = town.clock();
  for (const cast of kindCasts(town as unknown as CombatTown)) {
    if (cast.serial > state.begun) {
      state.begun = cast.serial;
      if (now - cast.start < 0.5) begun(s, town, cast);
    }
    if (now >= cast.contact && !state.landed.has(cast.serial)) {
      state.landed.add(cast.serial);
      if (now - cast.contact < 0.5) landed(s, town, cast);
    }
  }
  showSpellMarks(s, town);
  if (state.landed.size > 256) for (const serial of [...state.landed].slice(0, 128)) state.landed.delete(serial);
}
