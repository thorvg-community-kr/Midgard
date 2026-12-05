// The mixer's ambient beds and synthesised effects, and the tone voices people speak with.
import { f32, clamp } from '../../engine/src/numeric';
import { Cue, type Ambience, type Sound } from './sound-types';
import { toneLead, toneSample, type ToneNote, type ToneState, type ToneVoice } from './tone-voice';
import type { Clip } from './sound-library';
import { animalCallWindows, treeFallClipImpactSeconds } from './sound-catalog';
export interface Stereo {
  left: number;
  right: number;
}
export interface Voice {
  sound: Sound;
  age: number;
  token: bigint;
  weatherEpoch: bigint;
  weatherRelease: number;
  left: number;
  right: number;
  clip: Clip;
  rate: number;
  woodLow: number;
  woodSoft: number;
  /** A voiced line or call: who says it, its notes and the running state of the voice. */
  tone?: { state: ToneState; voice: ToneVoice; notes: readonly ToneNote[] };
}
export interface SynthesisState {
  clock: number;
  rainLeft: number;
  rainRight: number;
  windTone: number;
  level: Ambience;
  chirpAt: number;
  birdAt: number;
  birdPitch: number;
  birdPan: number;
  hammerAt: number;
  strikeCount: number;
  strikeFrom: number;
  strikes: number[];
  hammer: Clip;
  fireTone: number;
  waveLow: number;
  waveHigh: number;
  waveSoft: number;
  leafLow: number;
  leafHigh: number;
  leafSoft: number;
  chopAt: number;
  owlAt: number;
  owlPitch: number;
  owlPan: number;
  songAt: number;
  songPan: number;
  song: number[];
  noise(): number;
}
const nativeDouble = <T>(value: T): T => value;
const fmod = (a: number, b: number): number => a % b;
const tau = f32(6.2831853);
export const effectDuration = (cue: Cue): number =>
  cue === Cue.Chop
    ? f32(0.28)
    : cue === Cue.Hammer
      ? f32(0.34)
      : cue === Cue.Mine
        ? f32(0.22)
        : cue === Cue.TreeFall
          ? f32(0.85)
          : cue === Cue.Heartbeat
            ? f32(0.62)
            : cue === Cue.SkaldDrum
              ? f32(1.7)
              : cue === Cue.SkaldHorn
                ? f32(0.42)
                : f32(1.6);
export const clipEnd = (cue: Cue, clip: Clip, rate: number): number =>
  Math.min(f32(f32(clip.duration()) / rate), cue === Cue.Chop ? effectDuration(cue) : f32(1e9));
const woodFilter = 1 - Math.exp((-2 * Math.PI * 1800) / 44100);
function woodImpact(v: Voice, sample: number): number {
  // Two gentle low-pass stages keep the trunk's low resonance while softening
  // the full-scale high-frequency edge in the recorded axe strike.
  v.woodLow += woodFilter * (sample - v.woodLow);
  v.woodSoft += woodFilter * (v.woodLow - v.woodSoft);
  return v.woodSoft;
}
export function decay(age: number, length: number): number {
  return age < 0 ? 0 : f32(Math.exp(f32(-age / length)));
}
export function place(sample: number, pan: number, out: Stereo): void {
  const angle = f32(f32(clamp(pan, -1, 1) + 1) * f32(0.7853982));
  out.left = f32(out.left + f32(sample * f32(Math.cos(angle))));
  out.right = f32(out.right + f32(sample * f32(Math.sin(angle))));
}
export function ambient(this: SynthesisState, out: Stereo): void {
  let t = f32(this.clock);
  // Rain: two uncorrelated hisses, so it surrounds the listener.
  this.rainLeft = f32(this.rainLeft + f32(f32(0.5) * f32(this.noise() - this.rainLeft)));
  this.rainRight = f32(this.rainRight + f32(f32(0.5) * f32(this.noise() - this.rainRight)));
  out.left = f32(out.left + f32(f32(this.rainLeft * f32(0.06)) * this.level.rain));
  out.right = f32(out.right + f32(f32(this.rainRight * f32(0.06)) * this.level.rain));
  // Wind: a dark rumble that swells and fades, drifting across.
  this.windTone = f32(this.windTone + f32(f32(0.015) * f32(this.noise() - this.windTone)));
  place(
    f32(
      f32(f32(f32(this.windTone * 2) * this.level.wind) * f32(0.4)) *
        f32(f32(0.6) + f32(f32(0.4) * f32(Math.sin(f32(t * f32(0.37)))))),
    ),
    f32(f32(Math.sin(f32(t * f32(0.11)))) * f32(0.6)),
    out,
  );
  // Crickets: trains of three short chirps.
  if (this.level.night > f32(0.01)) {
    if (nativeDouble(this.clock > this.chirpAt + 0.9))
      this.chirpAt = nativeDouble(this.clock + this.noise() * 0.2);
    let since = f32(this.clock - this.chirpAt);
    for (let k = 0; k < 3; ++k) {
      let local = f32(since - f32(k * f32(0.07)));
      if (local > 0 && local < f32(0.035))
        place(
          f32(
            f32(
              f32(f32(nativeDouble(Math.sin(6.283185307179586 * 4400 * this.clock))) * f32(0.014)) *
                this.level.night,
            ) * f32(Math.sin(f32(f32(local / f32(0.035)) * f32(3.14159)))),
          ),
          -f32(0.4),
          out,
        );
    }
  }
  // Birds: chirps from here and there.
  if (this.level.birds > f32(0.01)) {
    let since = f32(this.clock - this.birdAt);
    if (since > f32(f32(2.5) + f32(2 * Math.abs(this.noise())))) {
      this.birdAt = this.clock;
      this.birdPitch = f32(2600 + f32(1200 * Math.abs(this.noise())));
      this.birdPan = f32(this.noise() * f32(0.8));
      since = 0;
    }
    for (let k = 0; k < 2; ++k) {
      let local = f32(since - f32(k * f32(0.16)));
      if (local > 0 && local < f32(0.12)) {
        let sweep = f32(
          this.birdPitch *
            f32(1 + f32(f32(0.35) * f32(Math.sin(f32(f32(local / f32(0.12)) * f32(3.14159)))))),
        );
        place(
          f32(
            f32(f32(f32(Math.sin(f32(f32(tau * sweep) * local))) * f32(0.03)) * this.level.birds) *
              f32(Math.sin(f32(f32(local / f32(0.12)) * f32(3.14159)))),
          ),
          this.birdPan,
          out,
        );
      }
    }
  }
  // Hammers knocking on timber, from where the builders are: each knock one strike of the recording, rung out.
  if (this.level.hammering > f32(0.01)) {
    let since = f32(this.clock - this.hammerAt);
    if (since > f32(f32(f32(0.75) - f32(f32(0.35) * this.level.hammering)) + f32(f32(0.1) * this.noise()))) {
      this.hammerAt = this.clock;
      since = 0;
      if (this.strikeCount)
        this.strikeFrom =
          this.strikes[
            Math.trunc(f32(Math.abs(this.noise()) * f32(this.strikeCount))) % Math.trunc(this.strikeCount)
          ];
    }
    let knock = this.strikeCount
      ? f32(
          this.hammer.at(f32(this.strikeFrom + since)) * clamp(f32(f32(f32(0.34) - since) / f32(0.06)), 0, 1),
        )
      : f32(
          f32(f32(f32(Math.sin(f32(f32(tau * 190) * since))) * f32(0.7)) + f32(this.noise() * f32(0.3))) *
            decay(since, f32(0.035)),
        );
    // One builder in earshot is heard plainly, as an axe is; a busy site louder, but not three times so.
    place(f32(f32(knock * f32(0.38)) * f32(Math.sqrt(this.level.hammering))), this.level.hammerPan, out);
  }
  // The campfire: a low, soft murmur only.
  if (this.level.fire > f32(0.01)) {
    this.fireTone = f32(this.fireTone + f32(f32(0.01) * f32(this.noise() - this.fireTone)));
    place(f32(f32(this.fireTone * f32(0.02)) * this.level.fire), this.level.firePan, out);
  }
  // Water: a shore's slow wash, swelling and falling like waves.
  if (this.level.water > f32(0.01)) {
    let n = this.noise();
    this.waveLow = f32(this.waveLow + f32(f32(0.02) * f32(n - this.waveLow)));
    this.waveHigh = f32(this.waveHigh + f32(f32(0.17) * f32(n - this.waveHigh)));
    this.waveSoft = f32(this.waveSoft + f32(f32(0.17) * f32(this.waveHigh - this.waveSoft))); // A second pole keeps the hiss off it.
    let swell = f32(
      f32(0.55) +
        f32(
          f32(0.45) *
            f32(Math.sin(f32(f32(t * f32(0.9)) + f32(f32(0.6) * f32(Math.sin(f32(t * f32(0.23)))))))),
        ),
    );
    place(
      f32(f32(f32(f32(f32(this.waveSoft - this.waveLow) * f32(0.15)) * this.level.water) * swell) * swell),
      this.level.waterPan,
      out,
    );
  }
  // Leaves stirring as the wind gusts through the trees about.
  if (this.level.woods > f32(0.01)) {
    let n = this.noise();
    this.leafLow = f32(this.leafLow + f32(f32(0.08) * f32(n - this.leafLow)));
    this.leafHigh = f32(this.leafHigh + f32(f32(0.35) * f32(n - this.leafHigh)));
    this.leafSoft = f32(this.leafSoft + f32(f32(0.35) * f32(this.leafHigh - this.leafSoft)));
    let gust = Math.max(
      0,
      f32(Math.sin(f32(f32(t * f32(0.53)) + f32(2 * f32(Math.sin(f32(t * f32(0.17)))))))),
    );
    place(
      f32(
        f32(
          f32(
            f32(f32(f32(this.leafSoft - this.leafLow) * f32(0.1)) * this.level.woods) *
              f32(f32(0.3) + this.level.wind),
          ) * gust,
        ) * gust,
      ),
      f32(f32(Math.sin(f32(t * f32(0.07)))) * f32(0.5)),
      out,
    );
  }
  // Axes biting into trunks: slower and duller than the hammers.
  if (this.level.chopping > f32(0.01)) {
    if (nativeDouble(this.clock - this.chopAt > 1.1 - 0.2 * this.level.chopping))
      this.chopAt = nativeDouble(this.clock + 0.15 * Math.abs(this.noise()));
    let since = f32(this.clock - this.chopAt);
    if (since > 0) {
      let thunk = f32(
        f32(
          f32(f32(Math.sin(f32(f32(tau * 150) * since))) * decay(since, f32(0.05))) +
            f32(f32(f32(0.4) * f32(Math.sin(f32(f32(tau * 410) * since)))) * decay(since, f32(0.02))),
        ) + f32(f32(f32(0.5) * this.noise()) * decay(since, f32(0.005))),
      );
      place(f32(f32(thunk * f32(0.09)) * this.level.chopping), this.level.chopPan, out);
    }
  }
  // An owl in the woods at night: hoo... hoo-hoo, each note sagging a little.
  if (this.level.night > f32(0.3) && this.level.woods > f32(0.1)) {
    let since = f32(this.clock - this.owlAt);
    if (since > f32(1.4)) {
      this.owlAt = nativeDouble(this.clock + 12 + f32(10 * Math.abs(this.noise())));
      this.owlPitch = f32(340 + f32(60 * Math.abs(this.noise())));
      this.owlPan = f32(this.noise() * f32(0.7));
    } else if (since > 0) {
      const starts = [0, f32(0.62), f32(0.86)],
        lengths = [f32(0.34), f32(0.16), f32(0.42)];
      for (let k = 0; k < 3; ++k) {
        let local = f32(since - starts[k]);
        if (local <= 0 || local >= lengths[k]) continue;
        let shape = f32(Math.sin(f32(f32(local / lengths[k]) * f32(3.14159))));
        let phase = f32(this.owlPitch * f32(local - f32(f32(f32(f32(0.03) * local) * local) / lengths[k])));
        let hoot = f32(
          f32(Math.sin(f32(tau * phase))) + f32(f32(0.15) * f32(Math.sin(f32(f32(2 * tau) * phase)))),
        );
        place(
          f32(f32(f32(f32(f32(hoot * shape) * shape) * f32(0.022)) * this.level.night) * this.level.woods),
          this.owlPan,
          out,
        );
      }
    }
  }
  // Now and then a songbird's phrase: a run of quick notes, each lifting a little.
  if (this.level.birds > f32(0.01)) {
    let since = f32(this.clock - this.songAt);
    if (since > f32(0.5)) {
      this.songAt = nativeDouble(this.clock + 7 + f32(8 * Math.abs(this.noise())));
      for (let index = 0; index < this.song.length; ++index)
        this.song[index] = f32(2300 + f32(1400 * Math.abs(this.noise())));
      this.songPan = f32(this.noise() * f32(0.8));
    } else if (since > 0) {
      let k = Math.trunc(f32(since / f32(0.095)));
      let local = f32(since - f32(k * f32(0.095)));
      if (k < Math.trunc(this.song.length) && local < f32(0.07)) {
        let shape = f32(Math.sin(f32(f32(local / f32(0.07)) * f32(3.14159))));
        let phase = f32(this.song[Math.trunc(k)] * f32(local + f32(f32(f32(1.2) * local) * local)));
        place(
          f32(f32(f32(f32(Math.sin(f32(tau * phase))) * shape) * f32(0.02)) * this.level.birds),
          this.songPan,
          out,
        );
      }
    }
  }
}
/** How loud a tone voice sits against the clips before its own gain. */
export const toneLevel = 0.55;
/** The two knocks of a heartbeat and their pitch: a low falling thump with an octave over it, so a phone's small
 * speaker still carries it. The dub comes `dub` seconds after the lub, sooner on a quicker heart. */
export const heartRules = { dub: 0.3, lub: { from: 68, to: 44, decay: 0.085, level: 0.5 }, dubKnock: { from: 80, to: 52, decay: 0.06, level: 0.36 } };
function knock(t: number, k: { from: number; to: number; decay: number; level: number }): number {
  if (t < 0) return 0;
  // The pitch falls over the first tenth of a second; the phase is its integral, so it never clicks.
  const fall = Math.min(t, 0.1),
    phase = k.from * fall - ((k.from - k.to) / 0.2) * fall * fall + k.to * Math.max(0, t - 0.1),
    body = Math.sin(tau * phase) + 0.5 * Math.sin(2 * tau * phase);
  return body * Math.min(1, t / 0.004) * decay(t, k.decay) * k.level;
}
/** The skald's lyre: four plucked strings rising one after another, each a few harmonics that die away. */
const lyreNotes = [293.66, 440, 523.25, 587.33],
  lyreGap = 0.12;
function lyre(a: number, pitch: number): number {
  const key = Number.isFinite(pitch) && pitch > 0 ? pitch : 1;
  let sum = 0;
  for (let i = 0; i < lyreNotes.length; ++i) {
    const t = a - i * lyreGap;
    if (t < 0) break;
    const f = lyreNotes[i] * key,
      body = Math.sin(tau * f * t) + 0.45 * Math.sin(tau * 2 * f * t) * decay(t, 0.2) + 0.2 * Math.sin(tau * 3.01 * f * t) * decay(t, 0.1);
    sum += body * Math.min(1, t / 0.003) * decay(t, i === lyreNotes.length - 1 ? 0.6 : 0.35);
  }
  return f32(sum * 0.11 * clamp((effectDuration(Cue.Lyre) - a) / 0.05, 0, 1));
}
/** The skalds' shared tempo: 126 beats a minute, every pattern counted in sixteenths of it. */
export const skaldBeat = 60 / 126;
const sixteenth = skaldBeat / 4;
/** One stroke of a pattern: its sixteenth, and whether it is the low open thump (strong or light) or the rim's tap. */
type DrumStroke = readonly [at: number, kind: 'DUM' | 'dum' | 'tak'];
/** Three patterns over twelve sixteenths, chosen by the skald, so several skalds make a groove; the fourth is the pulse. */
export const drumPatterns: readonly (readonly DrumStroke[])[] = [
  [[0, 'DUM'], [3, 'dum'], [4, 'dum'], [6, 'tak'], [8, 'DUM'], [10, 'tak'], [11, 'dum']],
  [[0, 'DUM'], [2, 'tak'], [3, 'dum'], [6, 'DUM'], [8, 'tak'], [9, 'dum'], [10, 'DUM']],
  [[0, 'DUM'], [3, 'tak'], [4, 'DUM'], [7, 'dum'], [8, 'tak'], [10, 'dum'], [11, 'tak']],
  [[0, 'dum']],
];
/** A smooth deterministic noise: random values `rate` times a second, joined in straight lines, so its top is soft. */
function softNoise(t: number, rate: number, salt: number): number {
  const x = t * rate,
    i = Math.floor(x),
    at = (k: number) => {
      let h = Math.imul(k ^ salt, 0x2c1b3c6d) ^ 0x297a2d39;
      h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
      return (((h ^ (h >>> 13)) >>> 0) / 4294967295) * 2 - 1;
    };
  return at(i) + (at(i + 1) - at(i)) * (x - i);
}
/** One hand stroke on the frame drum: the skin's pitch drops fast into a dry body, or the rim's short wooden tap. */
function drumStroke(t: number, kind: DrumStroke[1], salt: number): number {
  if (t < 0 || t > 0.4) return 0;
  if (kind === 'tak') {
    const body = Math.sin(tau * 390 * t) * 0.6 + Math.sin(tau * 640 * t) * 0.35;
    return (body * decay(t, 0.028) + softNoise(t, 3200, salt) * decay(t, 0.01) * 0.5) * Math.min(1, t / 0.0015) * 0.55;
  }
  const strong = kind === 'DUM',
    f0 = strong ? 88 : 104,
    // The phase of a pitch falling from 1.7 times the body to it, over about 25 ms.
    phase = f0 * t + f0 * 0.7 * 0.025 * (1 - Math.exp(-t / 0.025)),
    body = Math.sin(tau * phase) + 0.35 * Math.sin(tau * 1.59 * phase) * decay(t, 0.05) + 0.15 * Math.sin(tau * 2.14 * phase) * decay(t, 0.03),
    skin = softNoise(t, 2400, salt) * decay(t, 0.014) * 0.45;
  return (body * decay(t, strong ? 0.085 : 0.06) + skin) * Math.min(1, t / 0.002) * (strong ? 1 : 0.7);
}
function skaldDrum(a: number, variant: number): number {
  const pattern = drumPatterns[variant >= 0 && variant < drumPatterns.length ? variant : 0],
    level = variant === 3 ? 0.18 : 0.3;
  let sum = 0;
  for (const [at, kind] of pattern) sum += drumStroke(a - at * sixteenth, kind, at * 7 + 1);
  return f32(sum * level * clamp((effectDuration(Cue.SkaldDrum) - a) / 0.05, 0, 1));
}
/** The skald's goat horn: a reedy blast that slurs up a fourth, bright at its onset and dry at its end. */
function skaldHorn(a: number, pitch: number): number {
  const key = Number.isFinite(pitch) && pitch > 0 ? pitch : 1,
    end = effectDuration(Cue.SkaldHorn),
    low = 220 * key,
    high = 293.66 * key,
    // The lip slur from the low note to the fourth above, between 50 and 100 ms; the phase is its integral.
    rise = (t: number) => (t <= 0.05 ? 0 : t >= 0.1 ? t - 0.075 : ((t - 0.05) * (t - 0.05)) / 0.1),
    phase = low * a + (high - low) * rise(a),
    swell = Math.min(1, a / 0.018) * clamp((end - a) / 0.07, 0, 1),
    // Brighter for its first tenth of a second (the blat), then the reed settles.
    bright = 0.55 + 0.45 * decay(a, 0.06);
  let sum = 0;
  for (let n = 1; n <= 9; ++n) sum += (Math.sin(tau * n * phase) * Math.pow(bright, n - 1)) / Math.pow(n, 0.8);
  return f32(sum * swell * (1 - 0.25 * Math.min(1, a / end)) * 0.15);
}
function heartbeat(a: number, pitch: number): number {
  const quick = Number.isFinite(pitch) && pitch > 0 ? pitch : 1,
    end = effectDuration(Cue.Heartbeat);
  return f32((knock(a, heartRules.lub) + knock(a - heartRules.dub / quick, heartRules.dubKnock)) * clamp((end - a) / 0.05, 0, 1));
}
/** A tree child's voice is small: its level against a full tone voice. */
export const sproutLevel = 0.7;
export function voice(this: SynthesisState, v: Voice): number {
  let a = v.age;
  if (a < 0) return 0;
  if (v.tone) {
    const length =
      v.sound.cue === Cue.SproutVoice ? v.sound.duration : effectDuration(v.sound.cue);
    if (a >= length) return 0;
    return f32(
      toneSample(v.tone.state, v.tone.voice, v.tone.notes, a - toneLead, 44100) *
        toneLevel *
        (v.sound.cue === Cue.SproutVoice ? sproutLevel : 1) *
        clamp(f32(f32(length - a) / f32(0.02)), 0, 1),
    );
  }
  if (v.clip.frames) {
    // Faded over its last moments, longer where it is cut short, so no clip ends on a click.
    let end = clipEnd(v.sound.cue, v.clip, v.rate),
      fade = end < f32(f32(v.clip.duration()) / v.rate) ? f32(0.025) : f32(0.006);
    if (animalCallWindows[v.sound.cue])
      return f32(v.clip.at(a, v.rate) * clamp(Math.min(a / 0.008, (end - a) / 0.045), 0, 1));
    if (v.sound.cue === Cue.Chop)
      return f32(woodImpact(v, v.clip.at(a, v.rate)) * clamp(Math.min(a / 0.002, (end - a) / 0.035), 0, 1));
    if (
      v.sound.cue === Cue.Hammer ||
      v.sound.cue === Cue.TreeFall ||
      v.sound.cue === Cue.Slam
    )
      return f32(v.clip.at(a, v.rate) * clamp(Math.min(a / 0.002, (end - a) / 0.045), 0, 1));
    return f32(v.clip.at(a, v.rate) * clamp(f32(f32(end - a) / fade), 0, 1));
  }
  switch (v.sound.cue) {
    case Cue.Place:
      return f32(
        f32(
          f32(
            f32(f32(Math.sin(f32(f32(tau * 95) * a))) * f32(0.5)) +
              f32(f32(this.noise() * decay(a, f32(0.02))) * f32(0.4)),
          ) * decay(a, f32(0.18)),
        ) * f32(0.5),
      );
    case Cue.Demolish:
      return f32(
        f32(
          f32(f32(this.noise() * f32(0.6)) * decay(a, f32(0.25))) +
            f32(f32(f32(Math.sin(f32(f32(tau * 58) * a))) * f32(0.5)) * decay(a, f32(0.3))),
        ) * f32(0.45),
      );
    case Cue.Click:
      return f32(f32(f32(Math.sin(f32(f32(tau * 1250) * a))) * decay(a, f32(0.012))) * f32(0.2));
    case Cue.Order:
      return f32(
        f32(f32(Math.sin(f32(f32(tau * f32(620 + f32(200 * a))) * a))) * decay(a, f32(0.05))) * f32(0.18),
      );
    case Cue.Notice:
      return f32(
        f32(
          f32(
            f32(Math.sin(f32(f32(tau * 880) * a))) +
              f32(
                f32(f32(0.6) * f32(Math.sin(f32(f32(tau * 1320) * f32(a - f32(0.09)))))) *
                  Number(a > f32(0.09)),
              ),
          ) * decay(a, f32(0.35)),
        ) * f32(0.1),
      );
    case Cue.Alarm: {
      let vibrato = f32(1 + f32(f32(0.01) * f32(Math.sin(f32(f32(tau * 5) * a)))));
      let saw = f32(f32(2 * fmod(f32(f32(220 * vibrato) * a), 1)) - 1);
      return f32(
        f32(
          f32(saw * Math.min(1, f32(a / f32(0.15)))) *
            (a < f32(0.9) ? 1 : decay(f32(a - f32(0.9)), f32(0.25))),
        ) * f32(0.12),
      );
    }
    case Cue.Clash: // Steel: a few clanging partials over a sharp click.
      return f32(
        f32(
          f32(
            f32(
              f32(
                f32(Math.sin(f32(f32(tau * 1180) * a))) +
                  f32(f32(0.7) * f32(Math.sin(f32(f32(tau * 1730) * a)))),
              ) + f32(f32(0.5) * f32(Math.sin(f32(f32(tau * 2390) * a)))),
            ) * decay(a, f32(0.12)),
          ) * f32(0.12),
        ) + f32(f32(this.noise() * decay(a, f32(0.008))) * f32(0.25)),
      );
    case Cue.Arrow: // A whistle that falls away.
      return f32(
        f32(
          f32(f32(Math.sin(f32(f32(tau * f32(1900 - f32(900 * a))) * a))) * decay(a, f32(0.1))) * f32(0.08),
        ) + f32(f32(this.noise() * decay(a, f32(0.05))) * f32(0.06)),
      );
    case Cue.Heartbeat:
      return heartbeat(a, v.sound.pitch);
    case Cue.Lyre:
      return lyre(a, v.sound.pitch);
    case Cue.SkaldDrum:
      return skaldDrum(a, v.sound.variant);
    case Cue.SkaldHorn:
      return skaldHorn(a, v.sound.pitch);
    case Cue.Chop:
      return f32(
        woodImpact(
          v,
          Math.sin(tau * 130 * a) * decay(a, 0.055) * 0.4 + this.noise() * decay(a, 0.006) * 0.1,
        ) * clamp(Math.min(a / 0.002, (0.28 - a) / 0.035), 0, 1),
      );
    case Cue.Hammer:
      return f32(
        (Math.sin(tau * 190 * a) * 0.45 + this.noise() * 0.12) *
          decay(a, 0.035) *
          clamp(Math.min(a / 0.002, (0.34 - a) / 0.045), 0, 1),
      );
    case Cue.Mine:
      return f32(
        f32(
          f32(
            f32(
              f32(
                f32(Math.sin(f32(f32(tau * 830) * a))) +
                  f32(f32(0.5) * f32(Math.sin(f32(f32(tau * 1470) * a)))),
              ) * decay(a, f32(0.045)),
            ) * f32(0.16),
          ) + f32(f32(this.noise() * decay(a, f32(0.009))) * f32(0.16)),
        ) * clamp(f32(f32(f32(0.22) - a) / f32(0.025)), 0, 1),
      );
    case Cue.TreeFall: {
      let creak = f32(
        f32(f32(Math.sin(f32(f32(tau * f32(160 - f32(65 * a))) * a))) * decay(a, f32(0.25))) * f32(0.055),
      );
      let hit = f32(a - f32(treeFallClipImpactSeconds));
      let thud =
        hit < 0
          ? 0
          : f32(
              f32(f32(f32(Math.sin(f32(f32(tau * 75) * hit))) * f32(0.22)) + f32(this.noise() * f32(0.12))) *
                decay(hit, f32(0.1)),
            );
      return f32(f32(creak + thud) * clamp(f32(f32(f32(0.85) - a) / f32(0.1)), 0, 1));
    }
    case Cue.Complete: {
      // Three rising bell notes.
      let bell = 0;
      const tones = [f32(523.25), f32(659.25), f32(783.99)];
      for (let i = 0; i < 3; ++i) {
        let local = f32(a - f32(i * f32(0.12)));
        if (local > 0)
          bell = f32(bell + f32(f32(Math.sin(f32(f32(tau * tones[i]) * local))) * decay(local, f32(0.5))));
      }
      return f32(bell * f32(0.07));
    }
    case Cue.Refuse:
    case Cue.Open:
    case Cue.Growth:
    case Cue.Coins:
    case Cue.Raven:
    case Cue.ThunderCrack:
    case Cue.ThunderStrike:
    case Cue.ThunderClap:
    case Cue.ThunderRumble:
    case Cue.Discover:
    case Cue.Unseal:
    case Cue.Cow:
    case Cue.Pig:
    case Cue.Chicken:
    case Cue.Wolf:
    case Cue.Dog:
    case Cue.Cat:
    case Cue.Music:
    case Cue.Count:
      return 0; // Clips only.
  }
  return 0;
}
