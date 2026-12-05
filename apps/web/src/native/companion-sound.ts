// Odin's companions are heard now and then (the user, 2026-12-06: "the ravens and the wolves: if they exist, make a wolf
// sound + a raven sound play now and then"): Huginn and Muninn croak, Geri and Freki howl as a day's battle begins and
// as a fallen wolf comes back, howl now and then while they bite, and howl once far off in a night's rest. Presentation only:
// read from the engine (`odin-skills.ts`, `battle-state.ts`), timed by `hash01` of the seed, never saved.
import { Cue, type Sound } from '../../../../packages/native-audio/src'
import type { Point } from '../../../../packages/engine/src/geometry'
import { hash01 } from '../../../../packages/engine/src/numeric'
import type { Town } from '../../../../packages/engine/src/town'
import type { CombatTown } from '../../../../packages/engine/src/town-monsters'
import { odinOf } from '../../../../packages/engine/src/odin-identity'
import { creaturesNear } from '../../../../packages/engine/src/nearby-units'
import {
  skillCasts,
  skillLevel,
  skillRules,
  wolvesOf
} from '../../../../packages/engine/src/odin-skills'
import { dayPhase, roundReached } from '../../../../packages/engine/src/battle-state'

export const companionSoundRules = {
  /** Seconds between two croaks while the ravens fight, and while they are at peace. */
  croakFight: [14, 30] as const,
  croakPeace: [40, 70] as const,
  /** Seconds between two howls while a wolf bites (the user, 2026-12-06: the wolves' sound is the howl, not a
   * growl; `Cue.CompanionGrowl` is sent by nothing now); a bite this recent counts as biting. */
  growlEvery: [16, 30] as const,
  biting: 2,
  /** The howl comes this long after the dawn's horn. */
  dawnBeat: 1.2,
  /** The night's howl comes this many seconds into the rest, on three nights in four. */
  nightAfter: [12, 50] as const,
  /** No two companion sounds closer than this, whatever they are. */
  gap: 4,
  /** Levels against a blow's place (a tree child's voice is 0.5 to 0.9 of its own); the night's howl is far off. */
  howlLevel: 0.5,
  croakLevel: 0.6,
  nightLevel: 0.25
}
export interface CompanionSoundApp {
  town: Town
  cues: Sound[]
  renderer: { visible(at: Point): boolean }
  spatial(cue: Cue, at: Point): Sound
}
interface Heard {
  town: Town
  last: number
  /** When the ravens last croaked (or were first heard of). */
  croakAt: number
  croaks: number
  growlAt: number
  growls: number
  dawn: number
  dawnHowl: number
  night: number
  nightAt: number
  down: boolean[]
}
const heard = new WeakMap<object, Heard>()
const between = (range: readonly [number, number], seed: number, n: number, salt: number) =>
  range[0] + (range[1] - range[0]) * hash01(seed, n, salt)

function send(
  app: CompanionSoundApp,
  h: Heard,
  cue: Cue,
  at: Point,
  level: number,
  n: number,
  seed: number,
  near = true
): boolean {
  const now = app.town.time
  if (
    now - h.last < companionSoundRules.gap ||
    (near && !app.renderer.visible(at)) ||
    app.cues.length >= 32
  )
    return false
  const s = app.spatial(cue, at)
  // A far howl is heard whether or not the wolf is on screen.
  s.gain = Math.fround(Math.min(1, (near ? s.gain : Math.max(s.gain, 0.5)) * level))
  s.pitch = 1 + 0.06 * (2 * hash01(seed, n, 0xc0a7) - 1)
  if (!(s.gain > 0.02)) return false
  app.cues.push(s)
  h.last = now
  return true
}

export function companionSounds(app: CompanionSoundApp): void {
  const town = app.town,
    combat = town as unknown as CombatTown,
    odin = odinOf(town)
  const ravens = skillLevel(combat, 'ravens'),
    wolves = skillLevel(combat, 'wolves')
  if (!odin || odin.health <= 0 || (!ravens && !wolves)) return
  const now = town.time,
    seed = town.map().seed(),
    r = companionSoundRules
  let h = heard.get(town)
  if (!h || h.town !== town) {
    h = {
      town,
      last: -1e9,
      croakAt: now,
      croaks: 0,
      growlAt: now,
      growls: 0,
      dawn: roundReached(town),
      dawnHowl: -1,
      night: -1,
      nightAt: -1,
      down: []
    }
    heard.set(town, h)
  }
  const phase = dayPhase(town),
    day = roundReached(town)
  if (ravens) {
    const fighting =
      skillCasts(combat).some((c) => c.skill === 'ravens' && now - c.at < 2.5) ||
      creaturesNear(town, odin.position, skillRules.ravens.reach).some(
        (m) => m.health > 0 && m.animal === null && (m.raider || m.angry)
      )
    // The wait from the last croak is the fight's while they fight and the peace's longer one while they are calm.
    const wait = between(fighting ? r.croakFight : r.croakPeace, seed, h.croaks, 0xc402)
    if (
      now >= h.croakAt + wait &&
      send(app, h, Cue.CompanionCroak, odin.position, r.croakLevel, h.croaks, seed)
    ) {
      h.croaks++
      h.croakAt = now
    }
  }
  if (!wolves) return
  const pack = wolvesOf(combat)
  if (phase === 'round' && day !== h.dawn) {
    h.dawn = day
    h.dawnHowl = now + r.dawnBeat
  }
  const standing = pack.find((w) => w.down < 0)
  if (h.dawnHowl >= 0 && now >= h.dawnHowl && standing) {
    h.last = -1e9
    send(app, h, Cue.CompanionHowl, standing.position, r.howlLevel, day, seed)
    h.dawnHowl = -1
  }
  pack.forEach((wolf, i) => {
    const down = wolf.down >= 0
    if (h.down[i] && !down)
      send(app, h, Cue.CompanionHowl, wolf.position, r.howlLevel, h.growls + i, seed)
    h.down[i] = down
  })
  const biter = pack.find((w) => w.down < 0 && w.biteAt >= 0 && now - w.biteAt < r.biting)
  if (
    biter &&
    now >= h.growlAt &&
    send(app, h, Cue.CompanionHowl, biter.position, r.howlLevel, h.growls, seed)
  ) {
    h.growls++
    h.growlAt = now + between(r.growlEvery, seed, h.growls, 0xc403)
  } else if (!biter && now >= h.growlAt)
    h.growlAt = now + r.growlEvery[0] * hash01(seed, h.growls, 0xc404)
  // In the night's rest, once, a single howl far off: heard wherever the wolf stands.
  const resting = phase === 'night' || phase === 'rest'
  if (!resting) h.nightAt = -1
  else if (h.nightAt < 0) h.nightAt = now + between(r.nightAfter, seed, day, 0xc406)
  if (
    resting &&
    h.night !== day &&
    now >= h.nightAt &&
    standing &&
    hash01(seed, day, 0xc405) < 0.75
  ) {
    if (send(app, h, Cue.CompanionHowl, standing.position, r.nightLevel, day + 7, seed, false))
      h.night = day
  }
}
