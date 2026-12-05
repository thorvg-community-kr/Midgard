// The skald's instruments heard through the game's own mixer (`SoundBoard`): each cue alone with its numbers, a trio of
// skalds fighting (only their instruments, and the whole fight), and how often each instrument is sent per minute.
//   node studies/horde-sound/run.mjs ../skald-sound/render <out dir>
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Camera, project, type Point } from '../../packages/engine/src/geometry'
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments'
import { varietyOf } from '../../packages/engine/src/kind-varieties'
import { combatItem } from '../../packages/engine/src/equipment'
import { isSprout } from '../../packages/engine/src/sprouts'
import { Calling } from '../../packages/engine/src/person'
import type { Town } from '../../packages/engine/src/town'
import { SoundBoard } from '../../packages/native-audio/src/sound-board'
import { SoundLibrary } from '../../packages/native-audio/src/sound-library'
import { Cue, Sound } from '../../packages/native-audio/src/sound-types'
import { combatSounds, CombatSoundState } from '../../apps/web/src/native/game-combat-sound'
import { sproutSounds } from '../../apps/web/src/native/sprout-sound'
import { ambience, spatial } from '../../apps/web/src/native/game-ambience'
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator'
import type { CombatEvent } from '../../packages/engine/src/combat-events'

const root = process.env.HORDE_SOUND_ROOT ?? process.cwd(),
  out = process.argv[3] ?? 'skald-sound',
  rate = 44100,
  fps = 60,
  frame = rate / fps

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
/** One cue alone, rendered for `seconds`; returns the mono mix. */
function alone(lib: SoundLibrary, sound: Sound, seconds: number): Float32Array {
  const board = new SoundBoard(lib),
    n = Math.round(seconds * rate),
    st = new Float32Array(n * 2)
  board.play(sound)
  const chunk = new Float32Array(frame * 2)
  for (let i = 0; i < n; i += frame) {
    board.render(chunk, frame)
    st.set(chunk.subarray(0, Math.min(frame, n - i) * 2), i * 2)
  }
  return st
}
const mono = (st: Float32Array) =>
  Float32Array.from({ length: st.length / 2 }, (_, i) => (st[2 * i] + st[2 * i + 1]) / 2)
const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity)
/** Magnitude spectrum of the whole signal (zero-padded power-of-two FFT). */
function spectrum(x: Float32Array): Float64Array {
  let n = 1
  while (n < x.length) n <<= 1
  const re = new Float64Array(n),
    im = new Float64Array(n)
  re.set(x)
  for (let i = 1, j = 0; i < n; ++i) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) [re[i], re[j]] = [re[j], re[i]]
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < len / 2; ++k) {
        const wr = Math.cos(a * k),
          wi = Math.sin(a * k),
          u = i + k,
          v = u + len / 2,
          tr = re[v] * wr - im[v] * wi,
          ti = re[v] * wi + im[v] * wr
        re[v] = re[u] - tr
        im[v] = im[u] - ti
        re[u] += tr
        im[u] += ti
      }
  }
  return Float64Array.from({ length: n / 2 }, (_, i) => re[i] * re[i] + im[i] * im[i])
}
function measure(name: string, st: Float32Array) {
  const x = mono(st)
  let peak = 0,
    last = 0,
    sum = 0,
    active = 0
  for (let i = 0; i < x.length; ++i) peak = Math.max(peak, Math.abs(x[i]))
  for (let i = 0; i < x.length; ++i) if (Math.abs(x[i]) > peak * 0.001) last = i
  for (let i = 0; i <= last; ++i) {
    sum += x[i] * x[i]
    ++active
  }
  const p = spectrum(x),
    hz = rate / 2 / p.length
  let total = 0,
    weighted = 0,
    above5k = 0,
    below200 = 0,
    below100 = 0
  for (let i = 0; i < p.length; ++i) {
    total += p[i]
    weighted += p[i] * i * hz
    if (i * hz > 5000) above5k += p[i]
    if (i * hz < 200) below200 += p[i]
    if (i * hz < 100) below100 += p[i]
  }
  // The strongest three peaks, at least 30 Hz apart.
  const peaks: number[] = []
  const order = [...p.keys()].filter((i) => i * hz > 40).sort((a, b) => p[b] - p[a])
  for (const i of order) {
    if (peaks.every((q) => Math.abs(q - i * hz) > 30)) peaks.push(i * hz)
    if (peaks.length === 3) break
  }
  return {
    name,
    seconds: +(last / rate).toFixed(3),
    onsetMs: +((1000 * x.findIndex((v) => Math.abs(v) > peak * 0.1)) / rate).toFixed(1),
    peakDb: +db(peak).toFixed(1),
    rmsDb: +db(Math.sqrt(sum / Math.max(1, active))).toFixed(1),
    centroidHz: Math.round(weighted / total),
    above5kPct: +((100 * above5k) / total).toFixed(2),
    under100Pct: +((100 * below100) / total).toFixed(1),
    from100to200Pct: +((100 * (below200 - below100)) / total).toFixed(1),
    over200Pct: +((100 * (total - below200)) / total).toFixed(1),
    partialsHz: peaks.map(Math.round)
  }
}
/** A 16-bit stereo WAV written by `writeWav`, read back. */
function readWav(path: string): Float32Array {
  const b = readFileSync(path),
    n = (b.length - 44) >> 1,
    x = new Float32Array(n)
  for (let i = 0; i < n; ++i) x[i] = b.readInt16LE(44 + 2 * i) / 32767
  return x
}

const lib = library()
mkdirSync(out, { recursive: true })
const table: ReturnType<typeof measure>[] = []
const single = (name: string, cue: Cue, opts: Partial<Sound> = {}, seconds = 2.2) => {
  const s = Object.assign(new Sound(cue, 1), opts),
    st = alone(lib, s, seconds)
  writeWav(join(out, `${name}.wav`), st)
  table.push(measure(name, st))
  return st
}
/** A shipped clip decoded at the mixer's rate, as stereo. */
function clip(path: string): Float32Array {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path.startsWith('../../../../') ? path.slice(12) + '.ogg' : join(root, 'public/assets/audio', path + '.ogg'), '-f', 'f32le', '-ac', '1', '-ar', String(rate), '-'], { maxBuffer: 1 << 26 }),
    x = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength >> 2),
    st = new Float32Array(x.length * 2)
  for (let i = 0; i < x.length; ++i) st[2 * i] = st[2 * i + 1] = x[i]
  return st
}
const shipped = (name: string, path: string) => {
  const st = clip(path)
  writeWav(join(out, `${name}.wav`), st)
  table.push(measure(name, st))
}
for (let v = 1; v <= 5; ++v) shipped(`loach-drum-${v}`, `sfx/skald/drum_0${v}`)
// The Loach lyre is a trial built beside the shipped clips (`skald_audio.py --trial <dir>`).
if (process.env.LYRE_TRIAL)
  for (let v = 1; v <= 3; ++v) {
    const st = clip(`../../../../${process.env.LYRE_TRIAL}/sfx/skald/lyre_0${v}`)
    writeWav(join(out, `loach-lyre-${v}.wav`), st)
    table.push(measure(`loach-lyre-${v}`, st))
  }
single('synth-lyre', Cue.Lyre, { pitch: 1 })
for (const name of (process.env.SYNTH_DRUMS ?? '').split(',').filter(Boolean)) table.push(measure(name.replace(/.*\//, '').replace('.wav', ''), readWav(name)))
single('boss-slam', Cue.BossSlam, { variant: 0 }, 2.5)
single('clash', Cue.Clash, { variant: -1 }, 0.8)

/** A fight of the Combat Simulator with three skalds among the archers. */
function trio(seconds: number, keepOnly: ((c: Cue) => boolean) | null, skalds = 3) {
  setExperiments(experimentDefaults())
  const town: Town = createCombatTown({
    ...presetSetup('crowd'),
    seed: 51,
    setting: 'lines',
    children: 24,
    posted: true,
    gear: { sword: 8, spear: 4, longbow: 12, 'iron-shield': 10 },
    foes: { plain: 16, swarm: 30, brute: 2, spitter: 2 }
  })
  // Make exactly `skalds` archers skalds (by id) and the other bowmen plain archers.
  let kept = 0
  for (const p of town.people())
    if (isSprout(p) && combatItem(p)?.visual === 'bow') {
      p.calling = Calling.Ranger
      const skald = varietyOf(town, p) === 'skald'
      if (skald && kept < skalds) ++kept
      else if (skald) p.calling = Calling.Warrior
    }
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
    sent = new Map<string, number>(),
    starts: Record<string, number[]> = {}
  let heard = 0n,
    most = 0
  const voiced = new Map<string, number>()
  for (const e of town.combatEvents()) if (e.serial >= heard) heard = e.serial + 1n
  const people = town.people().filter(isSprout)
  const mid = people.reduce(
    (a, p) => ({ x: a.x + p.position.x / people.length, y: a.y + p.position.y / people.length }),
    { x: 0, y: 0 }
  )
  for (let f = 0; f < frames; ++f) {
    const t = f / fps,
      at = project(mid.x + 3, mid.y)
    camera.x = at.x
    camera.y = at.y
    app.cues = []
    town.advance(1 / fps)
    const events: CombatEvent[] = []
    for (const e of town.combatEvents())
      if (e.serial >= heard) {
        heard = e.serial + 1n
        events.push(e)
      }
    sproutSounds(app as never, t)
    combatSounds(app as never, events, t)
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
      const name = Cue[s.cue]
      if (s.cue === Cue.Lyre || s.cue === Cue.SkaldDrum) {
        sent.set(name, (sent.get(name) ?? 0) + 1)
        ;(starts[name] ??= []).push(+t.toFixed(3))
      }
      const before = board.effectStatistics().accepted
      if (!keepOnly || keepOnly(s.cue)) board.play(s)
      if (board.effectStatistics().accepted > before) voiced.set(Cue[s.cue], (voiced.get(Cue[s.cue]) ?? 0) + 1)
    }
    board.render(chunk, frame)
    mix.set(chunk, f * frame * 2)
    most = Math.max(most, board.effectStatistics().effects)
  }
  const alive = town
    .people()
    .filter((p) => isSprout(p) && p.health > 0 && varietyOf(town, p) === 'skald').length
  return {
    mix,
    sent: Object.fromEntries(sent),
    perMinute: Object.fromEntries([...sent].map(([k, v]) => [k, +((v * 60) / seconds).toFixed(1)])),
    starts,
    voiced: Object.fromEntries([...voiced].filter(([k]) => k === 'Lyre' || k === 'SkaldDrum')),
    most,
    skalds: kept,
    alive
  }
}
const skaldOnly = (c: Cue) => c === Cue.Lyre || c === Cue.SkaldDrum
const a = trio(12, skaldOnly),
  b = trio(12, null),
  c = trio(60, skaldOnly),
  none = trio(30, null, 0)
writeWav(join(out, 'trio-instruments.wav'), a.mix)
writeWav(join(out, 'trio-fight.wav'), b.mix)
table.push(measure('trio-instruments (12 s)', a.mix), measure('trio-fight (12 s)', b.mix))
// The least time between two drum hits voiced, and how many were sent.
const drums = a.starts.SkaldDrum ?? [],
  leastGap = Math.min(...drums.slice(1).map((t, i) => t - drums[i]))
const report = {
  table,
  trio12: { sent: a.sent, skalds: a.skalds, leastGapSent: leastGap, voices: a.voiced },
  minute: { sent: c.sent, voiced: c.voiced, perMinute: c.perMinute, skalds: c.skalds, aliveAtEnd: c.alive },
  noSkalds: { sent: none.sent, skalds: none.skalds }
}
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1))
console.log(JSON.stringify(report, null, 1))
