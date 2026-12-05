// Odin's ravens and wolves heard through the game's own mixer (`SoundBoard`): each companion cue alone beside a blow
// and a boss slam, a fight with both skills owned (the companions only, and the whole fight), when each cue was sent
// over a staged minute, and the dawn and night howls on a staged day.
//   node studies/horde-sound/run.mjs ../companion-sound/render <out dir>
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Camera, project, type Point } from '../../packages/engine/src/geometry'
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments'
import type { Town } from '../../packages/engine/src/town'
import { odinOf } from '../../packages/engine/src/odin-identity'
import { setPhase } from '../../packages/engine/src/battle-state'
import { SoundBoard } from '../../packages/native-audio/src/sound-board'
import { SoundLibrary } from '../../packages/native-audio/src/sound-library'
import { Cue, Sound } from '../../packages/native-audio/src/sound-types'
import { combatSounds, CombatSoundState } from '../../apps/web/src/native/game-combat-sound'
import { companionSounds } from '../../apps/web/src/native/companion-sound'
import { ambience, spatial } from '../../apps/web/src/native/game-ambience'
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator'
import type { CombatEvent } from '../../packages/engine/src/combat-events'

const root = process.env.HORDE_SOUND_ROOT ?? process.cwd(),
  out = process.argv[3] ?? 'companion-sound',
  rate = 44100,
  fps = 60,
  frame = rate / fps
const companion = (c: Cue) =>
  c === Cue.CompanionHowl || c === Cue.CompanionGrowl || c === Cue.CompanionCroak

function library(): SoundLibrary {
  const lib = new SoundLibrary()
  for (const entry of lib.entries) {
    if (entry.name.startsWith('music/')) continue
    const raw = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        join(root, 'public/assets/audio', entry.name + '.ogg'),
        '-f',
        's16le',
        '-ac',
        '1',
        '-ar',
        String(entry.rate),
        '-'
      ],
      { maxBuffer: 1 << 28 }
    )
    const pcm = new Int16Array(entry.frames)
    pcm.set(new Int16Array(raw.buffer, raw.byteOffset, Math.min(entry.frames, raw.byteLength >> 1)))
    lib.setClip(entry.name, pcm, entry.rate)
  }
  return lib
}
function writeWav(path: string, pcm: Float32Array): void {
  const data = Buffer.alloc(pcm.length * 2)
  for (let i = 0; i < pcm.length; ++i)
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), i * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVE', 8)
  head.write('fmt ', 12)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(2, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 4, 28)
  head.writeUInt16LE(4, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  writeFileSync(path, Buffer.concat([head, data]))
}
const mono = (st: Float32Array) =>
  Float32Array.from({ length: st.length / 2 }, (_, i) => (st[2 * i] + st[2 * i + 1]) / 2)
const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity)
/** Peak, and the loudest 400 ms RMS (a momentary loudness without the K weighting), in dB. */
function measure(name: string, st: Float32Array) {
  const x = mono(st),
    w = Math.round(0.4 * rate)
  let peak = 0,
    loud = 0,
    sum = 0
  for (let i = 0; i < x.length; ++i) {
    peak = Math.max(peak, Math.abs(x[i]))
    sum += x[i] * x[i]
    if (i >= w) sum -= x[i - w] * x[i - w]
    if (i >= w - 1) loud = Math.max(loud, sum / w)
  }
  return {
    name,
    peakDb: +db(peak).toFixed(1),
    momentaryDb: +(10 * Math.log10(loud || 1e-12)).toFixed(1)
  }
}
const lib = library()
mkdirSync(out, { recursive: true })
const table: ReturnType<typeof measure>[] = []
function alone(name: string, cue: Cue, gain: number, opts: Partial<Sound> = {}, seconds = 3) {
  const board = new SoundBoard(lib),
    n = Math.round(seconds * rate),
    st = new Float32Array(n * 2),
    chunk = new Float32Array(frame * 2)
  board.play(Object.assign(new Sound(cue, gain), opts))
  for (let i = 0; i < n; i += frame) {
    board.render(chunk, frame)
    st.set(chunk.subarray(0, Math.min(frame, n - i) * 2), i * 2)
  }
  writeWav(join(out, `${name}.wav`), st)
  table.push(measure(name, st))
}
// As sent in the game at the same distance: a blow at 0.6 of its place (combatSoundRules.blowGain), the companions at
// their levels (companionSoundRules).
alone('clash-blow', Cue.Clash, 0.6, {}, 0.8)
alone('boss-slam', Cue.BossSlam, 1, { variant: 0 }, 2)
alone('howl', Cue.CompanionHowl, 0.5)
alone('howl-night', Cue.CompanionHowl, 0.25)
alone('growl', Cue.CompanionGrowl, 0.45, {}, 1.2)
alone('croak', Cue.CompanionCroak, 0.6, {}, 1.2)

function fight(seconds: number, keepOnly: ((c: Cue) => boolean) | null, staged = false) {
  setExperiments({ ...experimentDefaults(), odinSkills: true })
  const town: Town = createCombatTown({
    ...presetSetup('crowd'),
    seed: 51,
    setting: 'lines',
    children: 12,
    odin: true,
    gear: { sword: 6, longbow: 6 },
    foes: { plain: 30, swarm: 40 }
  })
  town.told.push('perk:odinskill:ravens', 'perk:odinskill:wolves', 'perk:odinskill:wolves')
  const board = new SoundBoard(lib),
    camera = new Camera(0, 0, 2.455),
    width = 1440,
    height = 900,
    app = {
      town,
      cues: [] as Sound[],
      camera,
      viewWidth: width,
      viewHeight: height,
      renderer: { visible: () => true },
      combatHud: { sound: new CombatSoundState() },
      toScreen: (at: Point) => camera.toScreen(project(at.x, at.y), width, height),
      spatial: (cue: Cue, at: Point) => spatial.call(app as never, cue, at)
    },
    frames = Math.round(seconds * fps),
    mix = new Float32Array(frames * frame * 2),
    chunk = new Float32Array(frame * 2),
    starts: Record<string, number[]> = {}
  let heard = 0n
  for (const e of town.combatEvents()) if (e.serial >= heard) heard = e.serial + 1n
  for (let f = 0; f < frames; ++f) {
    const t = f / fps,
      odin = odinOf(town)!
    const at = project(odin.position.x, odin.position.y)
    camera.x = at.x
    camera.y = at.y
    app.cues = []
    if (staged) {
      // Held every frame over whatever the engine's own days would make of the simulator's field.
      if (f === 2 * fps) {
        ;(town as { combatField: unknown }).combatField = false
        town.told.push('round:1')
      }
    }
    town.advance(1 / fps)
    // Two staged days: day 1's battle from 2 s and its night from 30 s, day 2's battle from 100 s and its night from 130 s.
    if (staged && f === 100 * fps) town.told.splice(town.told.indexOf('round:1'), 1, 'round:2')
    if (staged && f >= 2 * fps)
      setPhase(town, f < 30 * fps || (f >= 100 * fps && f < 130 * fps) ? 'round' : 'night')
    const events: CombatEvent[] = []
    for (const e of town.combatEvents())
      if (e.serial >= heard) {
        heard = e.serial + 1n
        events.push(e)
      }
    if (staged) companionSounds(app as never)
    else combatSounds(app as never, events, t)
    const mood = ambience.call(app as never)
    board.setAmbience(
      Object.assign(Object.create(Object.getPrototypeOf(mood)), mood, {
        music: 0,
        rain: 0,
        wind: 0,
        night: 0,
        birds: 0,
        fire: 0,
        water: 0,
        woods: 0,
        chopping: 0,
        hammering: 0,
        swarm: 0
      })
    )
    for (const s of app.cues) {
      if (companion(s.cue)) {
        ;(starts[Cue[s.cue]] ??= []).push(+t.toFixed(2))
      }
      if (!keepOnly || keepOnly(s.cue)) {
        board.play(s)
      }
    }
    board.render(chunk, frame)
    mix.set(chunk, f * frame * 2)
  }
  return { mix, starts }
}
const a = fight(60, companion),
  b = fight(60, null),
  day = fight(200, null, true)
writeWav(join(out, 'fight-companions.wav'), a.mix)
writeWav(join(out, 'fight-whole.wav'), b.mix)
table.push(measure('fight-companions (60 s)', a.mix), measure('fight-whole (60 s)', b.mix))
const report = { table, minute: a.starts, stagedDay: day.starts }
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
