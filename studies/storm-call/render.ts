// The storm call's thunder (`boss-storm.ts`) through the game's own mixer (`SoundBoard`): the Rime giant's chain on its
// beat as the game sends it (`game-combat-sound.ts`: a boss's ThunderCrack at each landing, a quiet tick a mark ahead),
// each crack's peak against its landing, and a boss slam beside it for level.
//   node studies/horde-sound/run.mjs ../storm-call/render <out dir>
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hash01 } from '../../packages/engine/src/numeric'
import { stormRules } from '../../packages/engine/src/boss-storm'
import { SoundBoard } from '../../packages/native-audio/src/sound-board'
import { SoundLibrary } from '../../packages/native-audio/src/sound-library'
import { Cue, Sound } from '../../packages/native-audio/src/sound-types'

const root = process.env.HORDE_SOUND_ROOT ?? process.cwd(),
  out = process.argv[3] ?? 'storm-call',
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
function writeWav(path: string, st: Float32Array): void {
  const data = Buffer.alloc(st.length * 2)
  for (let i = 0; i < st.length; ++i) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(st[i] * 32767))), i * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12)
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  writeFileSync(path, Buffer.concat([head, data]))
}
const boss = (cue: Cue, gain: number, pitch: number) => Object.assign(new Sound(cue, gain), { pitch, boss: true })
/** Renders `events` ([seconds, sound]) for `seconds`, sending each on the frame it falls in, as the game does. */
function render(lib: SoundLibrary, events: [number, Sound][], seconds: number): Float32Array {
  const board = new SoundBoard(lib), n = Math.round(seconds * fps), st = new Float32Array(n * frame * 2), chunk = new Float32Array(frame * 2)
  for (let i = 0; i < n; ++i) {
    for (const [t, s] of events) if (Math.round(t * fps) === i) board.play(s)
    board.render(chunk, frame)
    st.set(chunk, i * frame * 2)
  }
  return st
}
const lib = library()
mkdirSync(out, { recursive: true })
const report: string[] = []
for (const [name, n, beat] of [['chain', 5, stormRules.every], ['chain-two', 6, stormRules.everyTwo]] as const) {
  const first = 0.5, lands = Array.from({ length: n }, (_, i) => first + i * beat), events: [number, Sound][] = []
  for (const [i, t] of lands.entries()) {
    events.push([t - beat * stormRules.marks, boss(Cue.Click, 0.35, 0.7)])
    events.push([t, boss(Cue.ThunderCrack, 0.6, 0.94 + 0.12 * hash01(i, 0, 0x57c))])
  }
  const st = render(lib, events, first + n * beat + 1.5), mono = Float32Array.from({ length: st.length / 2 }, (_, i) => (st[2 * i] + st[2 * i + 1]) / 2)
  writeWav(join(out, `${name}.wav`), st)
  const peaks = lands.map((t) => {
    const a = Math.round(t * rate), b = Math.round((t + beat) * rate)
    let at = a, p = 0, on = -1
    for (let k = a; k < b; ++k) if (Math.abs(mono[k]) > p) { p = Math.abs(mono[k]); at = k }
    for (let k = a; k < b; ++k) if (Math.abs(mono[k]) > p * 0.25) { on = k; break }
    return `onset +${((on / rate - t) * 1000).toFixed(1)} ms, peak +${((at / rate - t) * 1000).toFixed(1)} ms ${(20 * Math.log10(p)).toFixed(1)} dBFS`
  })
  report.push(`${name} (${n} bolts, beat ${beat} s):\n  ` + peaks.join('\n  '))
}
const slam = render(lib, [[0.2, boss(Cue.BossSlam, 0.9, 1)]], 2)
let sp = 0
for (const v of slam) sp = Math.max(sp, Math.abs(v))
writeWav(join(out, 'boss-slam.wav'), slam)
report.push(`boss slam (0.9, as the game sends it) peak ${(20 * Math.log10(sp)).toFixed(1)} dBFS`)
console.log(report.join('\n'))
