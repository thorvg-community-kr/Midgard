// An enemy's blow is an area too (the user, 2026-12-03: "enemy units seem to hit only one of ours, while ours hit an
// area", then "by 'area' I mean whatever the attack actually reaches; a boss has a big body so its blow naturally
// covers a lot ... make it hard"). Its shape is what the creature is and holds, its size the creature's own body: a
// blade's arc, an axe's wider one, a spear's line, a club's or a giant's round, a boss's sweep as wide as it stands;
// a bite, a swarm creature's nip and a wolf's snap take only the one. Every one of Odin's people inside takes the
// whole blow. Who stands where is asked of the buckets round the striker only. Nothing here is saved.
import { foeLook, FoeArms, FoeBody, Family } from './campaign-steps'
import { MonsterRank } from './combat-events'
import { belongsToFaction } from './faction'
import { distance, type Point } from './geometry'
import { inArea, type BlowArea } from './blow-area'
import { isBoss } from './boss-raids'
import { bodyRadius } from './monster-navigation'
import { monsterSize } from './monster-size'
import { peopleNear } from './nearby-units'
import type { Monster, Person } from './person'
import { StrikeKind } from './strike-kind'
import { lairKind } from './town-monsters'
import type { TownState } from './town-state'
import { DungeonKind } from './world-types'

const deg = Math.PI / 180
/** Each blow's shape; reaches are tiles past the struck one (an arc's or a line's) or about it (a round's), each grown
 * by the creature's own body radius times `body`. `most` only bounds the cost: a knot rarely fills it. */
export const foeAreaRules = {
  blade: { half: 55 * deg, past: 0.3, body: 1, most: 4 },
  axe: { half: 70 * deg, past: 0.35, body: 1, most: 5 },
  /** Bare fists or a club swung across. */
  fists: { half: 45 * deg, past: 0.2, body: 1, most: 3 },
  club: { half: 70 * deg, past: 0.35, body: 1, most: 5 },
  spear: { half: 0.25, past: 0.5, body: 1, most: 4 },
  /** A brute or a giant brings its weight down round where it lands and throws the struck back `push` tiles. */
  brute: { radius: 0.4, body: 1.6, most: 7, push: 0.35 },
  /** A boss sweeps an arc as wide as its body. */
  boss: { half: 80 * deg, past: 0.3, body: 1.2, most: 10 },
  /** A spit or an arrow takes what stands where it lands. */
  shot: { radius: 0.45, body: 0, most: 3 }
}
/** The creature's body radius in tiles, as it stands among tree children. */
const bodyOf = (town: TownState, beast: Monster): number =>
  bodyRadius(beast.rank) * monsterSize(town, beast)
const arc = (
  gap: number,
  body: number,
  r: { half: number; past: number; body: number; most: number },
  kind: StrikeKind
): BlowArea => ({
  shape: 'arc',
  kind,
  reach: gap + r.past + body * r.body,
  half: r.half,
  most: r.most,
  spread: 1
})

/** The area of `beast`'s blow on `prey`, or null for a blow that takes only the one. */
export function foeBlowArea(
  town: TownState,
  beast: Monster,
  prey: Person,
  ranged: boolean
): BlowArea | null {
  if (!beast.raider || beast.animal !== null) return null
  const body = bodyOf(town, beast),
    gap = distance(beast.position, prey.position)
  if (ranged) {
    const { radius, most } = foeAreaRules.shot
    return { shape: 'landing', kind: StrikeKind.Single, reach: radius, half: 0, most, spread: 1 }
  }
  if (isBoss(beast)) return arc(gap, body, foeAreaRules.boss, StrikeKind.Cleave)
  if (beast.rank === MonsterRank.Guardian || beast.rank === MonsterRank.Den) return null
  if (beast.rank === MonsterRank.Brute) {
    const { radius, body: by, most } = foeAreaRules.brute
    return {
      shape: 'round',
      kind: StrikeKind.Crush,
      reach: radius + body * by,
      half: 0,
      most,
      spread: 1
    }
  }
  // A swarm creature's nip and a stalker's snap take the one.
  if (beast.rank === MonsterRank.Swarmer || beast.rank === MonsterRank.Stalker) return null
  const look = foeLook(town, beast)
  if (look.family === Family.Thought) {
    // Of the thought only the rime dead carries a blade; hounds, creepers and flitters bite.
    return lairKind(town.world, beast) === DungeonKind.Crypt
      ? arc(gap, body, foeAreaRules.blade, StrikeKind.Cleave)
      : null
  }
  if (look.body === FoeBody.Wolf) return null
  switch (look.arms) {
    case FoeArms.Sword:
      return arc(gap, body, foeAreaRules.blade, StrikeKind.Cleave)
    case FoeArms.Axe:
      return arc(gap, body, foeAreaRules.axe, StrikeKind.Cleave)
    case FoeArms.Club:
      return arc(gap, body, foeAreaRules.club, StrikeKind.Cleave)
    case FoeArms.Spear: {
      const { half, past, body: by, most } = foeAreaRules.spear
      return {
        shape: 'line',
        kind: StrikeKind.Pierce,
        reach: gap + past + body * by,
        half,
        most,
        spread: 1
      }
    }
    default:
      return arc(gap, body, foeAreaRules.fists, StrikeKind.Cleave)
  }
}
/** Whether a brute's round throws the struck back. */
export const throwsBack = (area: BlowArea): boolean => area.shape === 'round'

/**
 * Every other one of Odin's people `beast`'s blow on `first` takes: inside `area` struck from `from`, the nearest to
 * `first` first, up to the area's most. A blade, a haft or a club does not reach through a wall; a landing does.
 */
export function foeAreaVictims(
  town: TownState & { grid: { clear(a: Point, b: Point, reach: number, walk: boolean): boolean } },
  beast: Monster,
  area: BlowArea,
  first: Person
): Person[] {
  if (area.most <= 1) return []
  const from = beast.position,
    at = first.position,
    around = area.shape === 'arc' || area.shape === 'line' ? from : at,
    out: { p: Person; gap: number }[] = []
  const prey = (p: Person): boolean =>
    p !== first && !p.inside && p.health > 0 && p.downedAt < 0 && belongsToFaction(p)
  for (const p of peopleNear(town, around, area.reach, prey)) {
    if (!inArea(area, from, at, p.position)) continue
    if (area.shape !== 'landing' && !town.grid.clear(around, p.position, Infinity, true)) continue
    out.push({ p, gap: distance(p.position, at) })
  }
  return out
    .sort((a, b) => a.gap - b.gap || a.p.id - b.p.id)
    .slice(0, area.most - 1)
    .map((entry) => entry.p)
}
