// The picture of merged tree children's skills (`kind-skills.ts`, the experiment `kindUpgrades`): flat two-tone
// particles of the one system. Each cast is shown twice: when it begins (what its geometry already says: a lance along
// the way of a charge, the flames of a fire runner (rime for an ice mage's), a storm's falling arrows, a bolt), and at its contact (what it
// struck: a slam's ground, a pinning shot's arrow to the last it struck). What it strikes reads as its blows do
// (`crowd-blows.ts`, from the engine's blows), and is heard as blows. Casts are few (a merged unit's cooldown is four and
// a half seconds or more), so nothing needs rationing beyond each recipe's cap; with reduced motion only the marks that stay
// are drawn (stuck arrows, a scorch), never a flight or a lance.
import { project } from '../../engine/src/geometry';
import { kindCasts, kindSkillRules, type KindCast } from '../../engine/src/kind-skills';
import { varietyBySeed } from '../../engine/src/kind-varieties';
import type { CombatTown } from '../../engine/src/town-monsters';
import type { Town } from '../../engine/src/town';
import { burstAt, burstOver } from './particles/particle-emitters';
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
function runner(s: WorldRendererState, town: Town, cast: KindCast): void {
  // Fewer, larger tongues; in a crowd view fewer still, so a few casts never fill the screen with fire.
  const crowd = s.sprouts.size + s.beasts.size > 120 && s.view.zoom < 4,
    length = Math.hypot(cast.to.x - cast.from.x, cast.to.y - cast.from.y), steps = Math.max(1, Math.round(length / (crowd ? 1.5 : 0.85))),
    seed = cast.serial * 19,
    // An ice mage's runner is rime (`kind-varieties.ts`).
    caster = town.person(cast.person),
    tongue = caster && varietyBySeed(town.map().seed(), caster) === 'ice' ? 'skill-frost' : 'skill-flame';
  burstAt(s, town, 'land-dust', { foot: cast.from, seed, at: cast.contact });
  for (let k = 1; k <= steps; ++k) {
    const u = k / steps, foot = { x: cast.from.x + (cast.to.x - cast.from.x) * u, y: cast.from.y + (cast.to.y - cast.from.y) * u };
    burstAt(s, town, tongue, { foot, seed: seed + k, at: cast.contact + (u * length) / kindSkillRules.runner.speed });
  }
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
  if (state.landed.size > 256) for (const serial of [...state.landed].slice(0, 128)) state.landed.delete(serial);
}
