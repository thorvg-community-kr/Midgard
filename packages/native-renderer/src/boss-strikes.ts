// What a boss's blows leave in the world, all of it particles (`particles/particle-recipes.ts`, the `slam-` rows): the
// slam's strike, the Rime giant's (and the skeleton king's) summons breaking out of the ground, Surtr's line of fire,
// the struck thrown back, and the chill and burn on those its family's blows struck. The user, 2026-12-01: "Polish the
// bosses' skill effects. Right now they are a little odd: they feel too much like vectors... Is a stroke outline really
// needed on an effect?" So nothing here is a ring, a stroke or an even circle: flat two-tone stains, cracks as filled
// wedges, chunks that hop and lie, a low wave of the ground's own dust, flame tongues and round embers. Every rule and
// time is the engine's (`boss-raids.ts`, `campaign-steps.ts`); this only reads them.
import { bossAfield, bossRules, isBoss } from '../../engine/src/boss-raids';
import { burning, chilled, Family, familyOf, isSurtr, stepsOn } from '../../engine/src/campaign-steps';
import type { CombatEvent } from '../../engine/src/combat-events';
import { distance, project, unproject, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { odinOf } from '../../engine/src/odin-identity';
import type { Town } from '../../engine/src/town';
import { groundRadii } from './combat-paint';
import { monsterHeight } from './monster-rank-look';
import { Footing, footingAt, groundThump } from './footfall-dust';
import { burstAt, streamAt } from './particles/particle-emitters';
import { namedTone } from './particles/particle-tones';
import type { WorldRendererState } from './world-renderer-state';
import { surtrStrike } from './surtr-fx';

/** The tones of what a family's blow breaks: the ground's stain and its lip, the chunks, and the pale impact frame. */
interface StrikeTones {
  scar: string;
  scarLit: string;
  crack: string;
  lip: string;
  chunk: string;
  chunkShade: string;
  flash: string;
}
const strikeTones: Record<Family, StrikeTones> = {
  [Family.Thought]: { scar: 'soil.shade', scarLit: 'soil', crack: 'void.shade', lip: 'bone.shade', chunk: 'soil', chunkShade: 'soil.shade', flash: 'bone' },
  [Family.Frost]: { scar: 'rime.shade', scarLit: 'rime', crack: 'water.shade', lip: 'snow', chunk: 'rime', chunkShade: 'rime.shade', flash: 'snow' },
  [Family.Fire]: { scar: 'ash.shade', scarLit: 'ash', crack: 'ash.shade', lip: 'lava', chunk: 'ash', chunkShade: 'ash.shade', flash: 'glass' },
};

export const strikeRules = {
  /** Cracks a slam runs out (fewer for a small mark), and the share of the radius they reach. */
  cracks: 7,
  crackReach: [0.38, 0.7] as const,
  /** Places across the struck ground chunks are thrown up from. */
  chunks: 6,
  /** The wave of dust starts at this share of the radius. */
  waveAt: 0.72,
  /** Most summoned that each break the ground of their own. */
  summoned: 16,
  /** The struck thrown back land this long after the blow (the shove's own time). */
  landing: 0.14,
  /** A boss felled: its body meets the ground this long after the blow, breaking it over this many tiles. */
  fallLands: 0.22,
  fallRadius: 1.3,
  /** Chill and burn: most of the struck drawn at once, and particles a second on each. */
  afflicted: 14,
  chillRate: 5,
  burnRate: 7,
  charRate: 3,
} as const;

/** What a slam cue is: a boss's own slam, a call out of the ground at its feet, or a mark of Surtr's line. */
export enum StrikeKind {
  Slam,
  Summon,
  Line,
}
export function strikeOf(town: Town, event: CombatEvent): { kind: StrikeKind; family: Family } {
  if (event.creature >= 0) {
    const beast = town.creature?.(event.creature);
    return { kind: StrikeKind.Slam, family: beast ? familyOf(town, beast) : Family.Thought };
  }
  const boss = bossAfield(town);
  if (!boss) return { kind: StrikeKind.Slam, family: Family.Thought };
  if (distance(boss.position, event.position) < 0.05) return { kind: StrikeKind.Summon, family: familyOf(town, boss) };
  return { kind: isSurtr(boss) ? StrikeKind.Line : StrikeKind.Slam, family: familyOf(town, boss) };
}

/** A ground point `r` of the ellipse's way out along screen angle `a` from `c` (pixels), and that way's screen length. */
const outward = (c: { x: number; y: number }, rx: number, ry: number, a: number, r: number) => {
  const x = Math.cos(a) * rx * r,
    y = Math.sin(a) * ry * r;
  return { foot: unproject(c.x + x, c.y + y), angle: Math.atan2(y, x), length: Math.hypot(x, y) };
};
/** The dust of the ground at `at`: its two tones, or none on water. */
export function groundDust(s: WorldRendererState, town: Town, at: Point): readonly [string, string] | null {
  switch (footingAt(s, town, at)) {
    case Footing.Dust:
      return ['bone.shade@190', 'bone@215'];
    case Footing.Road:
      return ['sand.shade@190', 'sand@215'];
    case Footing.Snow:
      return ['snow.shade@200', 'snow@225'];
    case Footing.Ash:
      return ['ash.shade@200', 'ash@215'];
    case Footing.Splash:
      // Wet ground throws clods of earth, not dust.
      return ['soil.shade@210', 'soil@220'];
    default:
      return null;
  }
}
const tones = (...names: string[]) => names.map(namedTone);

/** The ground at `center` struck over `radius` tiles by a blow of `family`: flash, scar, cracks, chunks and a wave. */
export function breakGround(
  s: WorldRendererState, town: Town, center: Point, radius: number, at: number, seed: number, family: Family,
  { cracks = strikeRules.cracks as number, chunks = strikeRules.chunks as number, wave = true, flash = true }: { cracks?: number; chunks?: number; wave?: boolean; flash?: boolean } = {},
): void {
  const { rx, ry } = groundRadii(radius),
    c = project(center.x, center.y),
    t = strikeTones[family];
  // The impact frame: the struck patch whole in the pale tone for two drawings, then what it leaves.
  if (flash) burstAt(s, town, 'slam-flash', { foot: center, seed, at, tones: tones(t.flash), toneB: namedTone(t.flash), change: { size: rx * 0.92 } });
  burstAt(s, town, 'slam-scar', { foot: center, seed: seed + 1, at: at + 1 / 30, tones: tones(t.scar), toneB: namedTone(t.scarLit), change: { size: rx * 0.78 } });
  for (let i = 0; i < cracks; i++) {
    const a = ((i + hash01(seed, i, 0xc7a)) / cracks) * Math.PI * 2,
      reach = strikeRules.crackReach[0] + (strikeRules.crackReach[1] - strikeRules.crackReach[0]) * hash01(seed, i, 0xc7b),
      way = outward(c, rx, ry, a, reach);
    burstAt(s, town, 'slam-crack', {
      foot: center, seed: seed + 10 + i, at: at + 1 / 30, angle: way.angle, tones: tones(t.crack), toneB: namedTone(t.lip),
      change: { size: way.length },
    });
  }
  // Chunks thrown up across the struck ground, each landing near where it rose and lying a moment.
  for (let i = 0; i < chunks; i++) {
    const a = ((i + 0.5 * hash01(seed, i, 0xc8a)) / chunks) * Math.PI * 2,
      way = outward(c, rx, ry, a, 0.25 + 0.55 * hash01(seed, i, 0xc8b));
    burstAt(s, town, 'slam-chunk', {
      foot: way.foot, seed: seed + 40 + i, at: at + 0.02, angle: -Math.PI / 2 + Math.cos(a) * 0.5,
      tones: tones(t.chunk, i % 3 ? t.chunk : t.lip), toneB: namedTone(t.chunkShade),
    });
  }
  const dust = wave ? groundDust(s, town, center) : null;
  if (dust) {
    const scale = Math.max(1, Math.min(1.8, rx / 60));
    burstAt(s, town, 'slam-wave', {
      foot: center, seed: seed + 70, at: at + 0.03, scale, tones: [namedTone(dust[0])], toneB: namedTone(dust[1]),
      change: { ring: (rx * strikeRules.waveAt) / scale },
    });
  }
}

/** A slam cue seen: the ground breaks by the family of what struck, and the struck thrown back hit the ground. */
export function showStrike(s: WorldRendererState, town: Town, event: CombatEvent, radius: number, seed: number): void {
  const { kind, family } = strikeOf(town, event);
  if (kind === StrikeKind.Summon) return showSummons(s, town, event, radius, seed, family);
  if (kind === StrikeKind.Line) return void (surtrStrike(s, town, event, seed) || lineFire(s, town, event.position, radius, event.at, seed));
  breakGround(s, town, event.position, radius, event.at, seed, family);
  if (family === Family.Fire) fireOver(s, town, event.position, radius, event.at, seed, 4);
  if (event.creature >= 0) thrownBack(s, town, event, radius, seed);
}

/** A boss felled crashing down: the ground breaks under it by its family, as its body sinks (`releaseBeast`). */
export function showFall(s: WorldRendererState, town: Town, event: CombatEvent, family: Family, seed: number): void {
  const at = event.at + strikeRules.fallLands;
  breakGround(s, town, event.position, strikeRules.fallRadius, at, seed, family, { cracks: 5, chunks: 4, flash: false });
  if (family === Family.Fire) fireOver(s, town, event.position, strikeRules.fallRadius, at, seed, 3);
  bossBreak(s, town, event, family, seed);
}
/** What a felled boss's body breaks into, by its family: its pieces, the cloud it sinks into and what tumbles out. */
const breakTones: Record<Family, { piece: string; pieceShade: string; cloud: [string, string]; crack: [string, string] }> = {
  [Family.Thought]: { piece: 'rime', pieceShade: 'void', cloud: ['rime', 'rime.shade'], crack: ['void', 'rime'] },
  [Family.Frost]: { piece: 'rime', pieceShade: 'water.shade', cloud: ['snow', 'rime.shade'], crack: ['water.shade', 'snow'] },
  [Family.Fire]: { piece: 'ash', pieceShade: 'ash.shade', cloud: ['ash', 'ash.shade'], crack: ['ash.shade', 'lava'] },
};
/**
 * A boss's own end, larger and slower than any kill (the user, 2026-12-03: "a boss's death must have a proper
 * presentation"): cracks run across its brow, then its body breaks into large faceted pieces that are thrown up and fall
 * slowly to lie a moment, as it sinks into a heavy cloud; the frost's dead spill bones, the fire collapses into embers
 * and ash. Flat two tones, all particles; the world's clock is slowed under it by the app (`boss-fall-moment.ts`).
 */
export function bossBreak(s: WorldRendererState, town: Town, event: CombatEvent, family: Family, seed: number): void {
  const beast = town.creature?.(event.creature),
    tall = Math.max(30, beast ? monsterHeight(town, beast) : 56),
    t = breakTones[family],
    foot = event.position,
    at = event.at;
  for (let i = 0; i < 3; i++)
    burstAt(s, town, 'boss-crack', {
      foot, seed: seed + 500 + i, at: at + 0.02 + i * 0.05, lift: tall * (0.72 + 0.08 * i), dx: (i - 1) * tall * 0.12,
      angle: -Math.PI / 2 + (i - 1) * 0.9 + (hash01(seed, i, 0xb0c) - 0.5) * 0.4, tones: tones(t.crack[0]), toneB: namedTone(t.crack[1]),
      change: { size: tall * 0.28 },
    });
  burstAt(s, town, 'boss-piece', {
    foot, seed: seed + 520, at: at + 0.12, lift: tall * 0.5, tones: tones(t.piece, t.piece, t.pieceShade), toneB: namedTone(t.pieceShade),
    change: { scatter: [tall * 0.28, tall * 0.3] },
  });
  burstAt(s, town, 'boss-cloud', {
    foot, seed: seed + 530, at: at + 0.2, lift: tall * 0.15, tones: tones(...t.cloud), change: { scatter: [tall * 0.3, 4] },
  });
  if (family === Family.Frost)
    burstAt(s, town, 'boss-bone', { foot, seed: seed + 540, at: at + 0.16, lift: tall * 0.45, change: { scatter: [tall * 0.2, tall * 0.2] } });
  if (family === Family.Fire)
    burstAt(s, town, 'boss-ember', { foot, seed: seed + 550, at: at + 0.1, lift: tall * 0.4, change: { scatter: [tall * 0.3, tall * 0.25] } });
  // A low wave of its stuff running out over the ground from where it fell.
  const dust = groundDust(s, town, foot) ?? ['bone.shade@190', 'bone@215'];
  burstAt(s, town, 'slam-wave', {
    foot, seed: seed + 560, at: at + strikeRules.fallLands + 0.04, scale: 1.8, tones: [namedTone(dust[0])], toneB: namedTone(dust[1]),
    change: { ring: 70 },
  });
}

/** Tongues of fire standing up across the struck ground and embers going up off them. */
export function fireOver(s: WorldRendererState, town: Town, center: Point, radius: number, at: number, seed: number, places: number): void {
  const { rx, ry } = groundRadii(radius),
    c = project(center.x, center.y);
  for (let i = 0; i < places; i++) {
    const a = ((i + hash01(seed, i, 0xf1a)) / places) * Math.PI * 2,
      way = outward(c, rx, ry, a, places > 1 ? 0.2 + 0.5 * hash01(seed, i, 0xf1b) : 0);
    burstAt(s, town, 'slam-tongue', { foot: way.foot, seed: seed + 90 + i, at: at + 0.02 + i * 0.03 });
  }
  burstAt(s, town, 'slam-ember', { foot: center, seed: seed + 99, at: at + 0.06, change: { scatter: [rx * 0.4, ry * 0.4] } });
}

/** One mark of Surtr's line bursting into fire: a small break of scorched ground and tongues licking up off it. */
export function lineFire(s: WorldRendererState, town: Town, center: Point, radius: number, at: number, seed: number): void {
  breakGround(s, town, center, radius, at, seed, Family.Fire, { cracks: 3, chunks: 1, wave: false });
  const { rx } = groundRadii(radius);
  burstAt(s, town, 'slam-tongue', { foot: center, seed: seed + 90, at: at + 0.02, change: { scatter: [rx * 0.45, rx * 0.2] } });
  burstAt(s, town, 'slam-ember', { foot: center, seed: seed + 99, at: at + 0.08, change: { count: 2 } });
}

/** The summoned breaking out of the ground round the boss: each its own small break, a wave at the boss's feet. */
function showSummons(s: WorldRendererState, town: Town, event: CombatEvent, radius: number, seed: number, family: Family): void {
  breakGround(s, town, event.position, radius * 0.6, event.at, seed, family, { cracks: 5, chunks: 2, flash: false });
  let n = 0;
  for (const m of town.monsters()) {
    if (n >= strikeRules.summoned) break;
    if (m.health <= 0 || isBoss(m) || Math.abs(m.bornAt - event.at) > 1e-3 || distance(m.position, event.position) > 4) continue;
    const k = seed + 200 + n * 13;
    breakGround(s, town, m.position, 0.45, event.at + 0.02 * (n % 5), k, family, { cracks: 3, chunks: 1, wave: false, flash: false });
    ++n;
  }
}

/** Everyone of Odin's the slam threw back kicks the ground where they land. */
export function thrownBack(s: WorldRendererState, town: Town, event: CombatEvent, radius: number, seed: number): void {
  const reach = radius + bossRules.throw + 0.3;
  let n = 0;
  for (const p of town.folk) {
    if (n >= 6) break;
    if (p.health <= 0 || p.inside || distance(p.position, event.position) > reach) continue;
    groundThump(s, town, p.position, seed + 300 + n, event.at + strikeRules.landing, p === odinOf(town) ? 1.6 : 1.2, 4);
    ++n;
  }
}

/**
 * The chill and the burn a frost or fire blow leaves on the struck (`strikeWithFamily`), for as long as they last: rime
 * flecks clinging and dropping off, or small flames licking up off the body with flecks of char. The nearest to Odin
 * first, a handful at most, so a crowd under the frost does not turn to snow.
 */
export function showAfflictions(s: WorldRendererState, town: Town): void {
  const odin = stepsOn() ? odinOf(town) : undefined;
  if (!odin) return;
  let n = 0;
  for (const p of town.folk) {
    if (n >= strikeRules.afflicted) break;
    if (p.health <= 0 || p.inside || p.downedAt >= 0) continue;
    const cold = chilled(town, p),
      hot = burning(town, p);
    if (!cold && !hot) continue;
    if (distance(p.position, odin.position) > 12) continue;
    ++n;
    const tall = p === odin ? 30 : 10,
      key = `struck-${p.id}`;
    if (cold) streamAt(s, town, key + '-chill', 'chill-fleck', strikeRules.chillRate, { foot: p.position, lift: tall * 0.55, seed: p.id * 31 + 7, follow: p.id });
    if (hot) {
      streamAt(s, town, key + '-burn', 'burn-tongue', strikeRules.burnRate, { foot: p.position, lift: tall * 0.35, seed: p.id * 31 + 11, follow: p.id });
      streamAt(s, town, key + '-char', 'burn-char', strikeRules.charRate, { foot: p.position, lift: tall * 0.6, seed: p.id * 31 + 13, follow: p.id });
    }
  }
}
