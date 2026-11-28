// Voices without words. A person's voice is built from their own seed; each kind of line is a short contour of a
// few warm notes that begin on a breath. The same code renders a line in the mixer, offline and for the saga.
import { hash01 } from '../../engine/src/numeric';
import { VoiceLine, isSproutLine } from './sound-types';

/** What makes one person's voice theirs. */
export interface ToneVoice {
  /** Resting pitch in Hz. */
  pitch: number;
  /** The two formant centres of the open mouth, in Hz. */
  f1: number;
  f2: number;
  /** Share of breath in the tone, 0 to 1. */
  breath: number;
  /** Depth of the waver as a share of the pitch, and its speed in Hz. */
  vibrato: number;
  vibratoRate: number;
  /** How long this person takes over a note: above 1 is slower. */
  pace: number;
  /** How round the tone is: 1 is a resident's voice, less takes the edge off toward a small, soft peep. */
  edge?: number;
}
/** One note of a phrase. Pitches are semitones from the resting pitch. */
export interface ToneNote {
  at: number;
  length: number;
  from: number;
  to: number;
  /** Semitones added at the middle of the note: an arch (yawn) or a dip. */
  arch?: number;
  /** Loudness, 0 to 1. */
  level: number;
  /** How open the mouth is: 0 a hum, 1 a full vowel. */
  open: number;
  /** Extra breath on this note, 0 to 1. */
  air?: number;
  /** A shiver in the loudness, in Hz. */
  shiver?: number;
  /** Pressed from the chest: a harder, brighter tone. */
  press?: boolean;
  /** Gentle swells along a held note, one a syllable, so a hummed line keeps the rhythm of its words. */
  swells?: number;
  /** Seconds the note takes to come in and to die away, for a slow sung line. */
  ease?: number;
}
type Shape = Omit<ToneNote, 'at'> & { gap?: number };
const note = (length: number, from: number, to: number, open: number, more: Partial<Shape> = {}): Shape => ({
  length,
  from,
  to,
  open,
  level: 0.8,
  ...more,
});
/** The contour of every kind of line: few notes, each long enough to be a voice and not a bleep. */
const contours: Record<number, Shape[]> = {
  [VoiceLine.Hmm]: [note(0.44, 0, -1, 0.08, { level: 0.6 })],
  // Glad, said low: one warm note that lifts a little. Nothing in the game cheers by itself.
  [VoiceLine.Ahh]: [note(0.4, 0, 3, 0.6, { level: 0.65 })],
  [VoiceLine.Attack]: [note(0.24, 5, 2, 0.9, { level: 1, press: true })],
  [VoiceLine.Hut]: [note(0.18, 6, 0, 0.6, { level: 0.95, press: true })],
  [VoiceLine.Phew]: [note(0.6, 3, -4, 0.5, { air: 0.7, level: 0.6 })],
  [VoiceLine.Murmur]: [note(0.26, 0, -1, 0.2, { level: 0.55 }), note(0.32, -2, -3, 0.15, { level: 0.5, gap: 0.06 })],
  [VoiceLine.Mumble]: [note(0.26, 0, -1, 0.2, { level: 0.55 }), note(0.32, -2, -3, 0.15, { level: 0.5, gap: 0.06 })],
  // A select rises.
  [VoiceLine.Select]: [note(0.34, 0, 5, 0.6)],
  // An acknowledgement is two falling notes.
  [VoiceLine.Ack]: [note(0.2, 4, 3, 0.6), note(0.3, 0, -1, 0.5, { gap: 0.04 })],
  [VoiceLine.Work]: [note(0.16, -1, -3, 0.4, { level: 0.6, press: true })],
  // A yawn is a slow arch.
  [VoiceLine.Yawn]: [note(1.1, 0, -4, 0.95, { arch: 7, air: 0.4, level: 0.6 })],
  [VoiceLine.Sleep]: [note(0.85, -5, -6, 0.1, { air: 0.5, level: 0.4 })],
  [VoiceLine.Complain]: [note(0.3, 1, -2, 0.5, { level: 0.7 }), note(0.4, -2, -5, 0.4, { level: 0.65, gap: 0.05 })],
  // Raised from the ground: one long breath that lifts.
  [VoiceLine.Thanks]: [note(0.56, -2, 5, 0.65, { air: 0.5, level: 0.7 })],
  // An alarm is a fast high triple.
  [VoiceLine.Alarm]: [
    note(0.13, 9, 9, 0.85, { level: 1, press: true }),
    note(0.13, 9, 9, 0.85, { level: 1, press: true, gap: 0.05 }),
    note(0.26, 12, 11, 0.9, { level: 1, press: true, gap: 0.05 }),
  ],
  // A death is a long fall.
  [VoiceLine.Death]: [note(0.95, 2, -10, 0.55, { air: 0.5, level: 0.75 })],
  [VoiceLine.Rain]: [note(0.55, 2, -3, 0.3, { arch: -1, level: 0.6 })],
  [VoiceLine.Snow]: [note(0.55, 4, 5, 0.35, { shiver: 9, level: 0.65 })],
  [VoiceLine.Thunder]: [note(0.14, 10, 9, 0.8, { level: 0.95, press: true }), note(0.42, 5, 3, 0.4, { shiver: 8, gap: 0.08 })],
  // Struck down: a pressed drop that carries.
  [VoiceLine.Fall]: [note(0.42, 9, -2, 0.95, { level: 1, press: true })],
  // A tree child's lines: short and round, each a breath long.
  [VoiceLine.SproutMade]: [note(0.11, 0, 4, 0.7, { level: 0.7 }), note(0.17, 5, 9, 0.85, { level: 0.75, gap: 0.03 })],
  [VoiceLine.SproutAnswer]: [note(0.16, 3, 7, 0.85, { level: 0.8 })],
  [VoiceLine.SproutWork]: [note(0.13, 2, 0, 0.45, { level: 0.5 })],
  [VoiceLine.SproutAlarm]: [
    note(0.1, 7, 7, 0.8, { level: 0.8 }),
    note(0.14, 7, 8, 0.85, { level: 0.8, gap: 0.05 }),
  ],
  // Its end: one tiny falling peep, sad for half a second, never a scream.
  [VoiceLine.SproutGone]: [note(0.36, 6, -4, 0.5, { level: 0.55, air: 0.35 })],
  // Heartened by the Allfather's call: a quick glad lift, a little higher than its answer to a rally.
  [VoiceLine.SproutCheer]: [note(0.08, 4, 5, 0.75, { level: 0.7 }), note(0.2, 7, 12, 0.9, { level: 0.8, gap: 0.02 })],
};
/** Each line has this many takes; a take bends the contour a little so one person does not repeat exactly. */
export const toneTakes = 3;
const unit = (seed: number, salt: number): number => hash01(seed | 0, salt, 0, 0x70be);

export function toneVoice(seed: number): ToneVoice {
  const height = unit(seed, 1),
    // A higher voice has a smaller mouth; the two are tied, with a little freedom of their own.
    size = 0.86 + 0.34 * (0.7 * height + 0.3 * unit(seed, 2));
  return {
    pitch: 88 * 2 ** (1.3 * height),
    f1: (520 + 190 * unit(seed, 3)) * size,
    f2: (1050 + 520 * unit(seed, 4)) * size,
    breath: 0.1 + 0.3 * unit(seed, 5),
    vibrato: 0.004 + 0.012 * unit(seed, 6),
    vibratoRate: 4.6 + 1.6 * unit(seed, 7),
    pace: 0.9 + 0.3 * unit(seed, 8),
  };
}
/** What a tree child does well, as its voice tells it; the numbers are the engine's `SproutKind`. */
export const sproutVoiceKinds = 4;
/** A tree child's seed carries its kind in its two lowest bits, so the mixer needs nothing else to voice it. */
export const sproutSeed = (seed: number, kind: number): number => (((seed >>> 0) & ~3) | (kind & 3)) >>> 0;
/**
 * A tree child's voice: far higher and quicker than a resident's, small in the mouth, round, never shrill. The four
 * kinds sit a little apart, so a crowd is a small chorus: the worker bright, the guard a little lower and firmer,
 * the thrower thin and airy, the breaker the lowest and slow.
 */
export function sproutVoice(seed: number): ToneVoice {
  const kind = seed & 3,
    own = unit(seed >>> 2, 11),
    // Resting pitch in Hz, with about three semitones of each one's own.
    base = [470, 395, 530, 310][kind] * 2 ** ((own - 0.5) * 0.26),
    mouth = [1.0, 0.94, 1.08, 0.86][kind] * (0.96 + 0.08 * unit(seed >>> 2, 12));
  return {
    pitch: base,
    f1: 880 * mouth,
    f2: 1750 * mouth,
    breath: [0.14, 0.1, 0.42, 0.2][kind] + 0.08 * unit(seed >>> 2, 13),
    vibrato: 0.004 + 0.006 * unit(seed >>> 2, 14),
    vibratoRate: 5.5 + 1.5 * unit(seed >>> 2, 15),
    pace: [0.8, 0.88, 0.74, 1.12][kind] * (0.94 + 0.12 * unit(seed >>> 2, 16)),
    edge: [0.6, 0.72, 0.45, 0.8][kind],
  };
}
/** The voice a line is said in: a tree child's lines in a tree child's voice. */
export const voiceOfLine = (line: VoiceLine, seed: number): ToneVoice => (isSproutLine(line) ? sproutVoice(seed) : toneVoice(seed));
/** The notes of a line for one speaker, timed from the start of the phrase. */
export function tonePhrase(line: VoiceLine, seed: number, take = 0): ToneNote[] {
  const shapes = contours[line];
  if (!shapes) return [];
  const pace = voiceOfLine(line, seed).pace,
    bend = (k: number) => (take % toneTakes === 0 ? 0 : (unit(seed, 100 + line * 16 + (take % toneTakes) * 4 + k) - 0.5) * 2),
    stretch = pace * (1 + 0.06 * bend(3));
  let at = 0;
  return shapes.map((shape, k) => {
    at += (shape.gap ?? 0) * stretch;
    const made: ToneNote = { ...shape, at, length: shape.length * stretch, from: shape.from + bend(k), to: shape.to + bend(k) };
    at += made.length;
    return made;
  });
}
export function phraseDuration(notes: readonly ToneNote[]): number {
  const last = notes.at(-1);
  return last ? last.at + last.length : 0;
}
export const toneDuration = (line: VoiceLine, seed: number, take = 0): number =>
  phraseDuration(tonePhrase(line, seed, take));

/** The running state of one voice: its phase, its filters and its own noise. */
export class ToneState {
  phase = 0;
  tilt = 0;
  warm = 0;
  low1 = 0;
  band1 = 0;
  low2 = 0;
  band2 = 0;
  air = 0;
  hush = 0;
  noise: number;
  constructor(seed = 1) {
    this.noise = (seed * 2654435761) >>> 0 || 1;
  }
}
const breathLead = 0.045;
/** The breath that opens a phrase begins this long before its first note. */
export const toneLead = breathLead;
/** One sample of `notes` at `t` seconds, for a mixer running at `rate`. */
export function toneSample(state: ToneState, voice: ToneVoice, notes: readonly ToneNote[], t: number, rate: number): number {
  let current: ToneNote | undefined;
  for (const candidate of notes) if (t >= candidate.at - breathLead && t < candidate.at + candidate.length) current = candidate;
  state.noise = (Math.imul(state.noise, 1664525) + 1013904223) >>> 0;
  const hiss = (state.noise >>> 8) / 8388608 - 1;
  let voiced = 0,
    breath = 0,
    open = 0.3,
    press = false,
    semitones = 0,
    shiver = 1;
  if (current) {
    const local = t - current.at,
      x = Math.min(1, Math.max(0, local / current.length)),
      attack = current.ease ?? (current.press ? 0.012 : 0.035),
      release = Math.min(current.length * 0.45, current.ease ?? (current.press ? 0.07 : 0.11)),
      rise = Math.min(1, Math.max(0, local / attack)),
      fall = Math.min(1, Math.max(0, (current.length - local) / release)),
      // Each note opens on breath: air first, the tone growing through it.
      onset = local < 0 ? 1 + local / breathLead : Math.max(0, 1 - local / 0.06);
    voiced = local < 0 ? 0 : rise * rise * (3 - 2 * rise) * fall * fall * (3 - 2 * fall) * current.level;
    breath = current.level * (0.5 * onset + (voice.breath + (current.air ?? 0)) * 0.5 * (local < 0 ? 0 : fall));
    open = current.open;
    press = !!current.press;
    semitones = current.from + (current.to - current.from) * x + (current.arch ?? 0) * Math.sin(Math.PI * x);
    if (current.shiver) shiver = 0.72 + 0.28 * Math.sin(2 * Math.PI * current.shiver * t);
    if (current.swells) shiver *= 0.84 - 0.16 * Math.cos(2 * Math.PI * current.swells * x);
  }
  const waver = 1 + voice.vibrato * Math.sin(2 * Math.PI * voice.vibratoRate * t) * Math.min(1, t / 0.25),
    frequency = voice.pitch * 2 ** (semitones / 12) * waver;
  state.phase += frequency / rate;
  state.phase -= Math.floor(state.phase);
  // A soft pulse: a ramp with its edge rounded off, brighter when pressed.
  const ramp = 2 * state.phase - 1,
    edge = (press ? 0.34 : 0.16) * (voice.edge ?? 1);
  state.tilt += edge * (ramp - state.tilt);
  state.air += 0.35 * (hiss - state.air);
  // Breath is heard twice: through the mouth with the tone, and as plain air beside it.
  state.hush += 0.5 * (hiss - state.air - state.hush);
  const source = state.tilt * voiced * shiver + state.air * breath * 0.55;
  // Two formants in parallel over the warm fundamental; a closed mouth drops the first and hushes the second.
  const f1 = 280 + (voice.f1 - 280) * open,
    f2 = voice.f2 * (0.8 + 0.2 * open),
    c1 = 2 * Math.sin((Math.PI * f1) / rate),
    c2 = 2 * Math.sin((Math.PI * f2) / rate),
    damp1 = 0.22,
    damp2 = 0.16;
  state.low1 += c1 * state.band1;
  state.band1 += c1 * (source - state.low1 - damp1 * state.band1);
  state.low2 += c2 * state.band2;
  state.band2 += c2 * (source - state.low2 - damp2 * state.band2);
  state.warm += 0.06 * (source - state.warm);
  return (
    1.15 * state.band1 * damp1 * 2.4 +
    (0.4 + 0.6 * open) * state.band2 * damp2 * 2.4 +
    0.3 * state.warm +
    0.3 * state.hush * breath
  );
}
/** A whole line as samples, for tests, the audition page and anything that plays a buffer. */
export function renderPhrase(voice: ToneVoice, notes: readonly ToneNote[], rate: number, seed = 1, tail = 0.12): Float32Array {
  const frames = Math.ceil((phraseDuration(notes) + breathLead + tail) * rate),
    out = new Float32Array(frames),
    state = new ToneState(seed);
  for (let i = 0; i < frames; ++i) out[i] = toneSample(state, voice, notes, i / rate - breathLead, rate);
  return out;
}
export const renderTone = (line: VoiceLine, seed: number, take: number, rate: number): Float32Array =>
  renderPhrase(voiceOfLine(line, seed), tonePhrase(line, seed, take), rate, seed);

/** Odin's call to the band: one voice, low and large, a short rising call. */
export const rallyVoice: ToneVoice = { pitch: 104, f1: 640, f2: 1120, breath: 0.16, vibrato: 0.006, vibratoRate: 5, pace: 1 };
export const rallyCall: readonly ToneNote[] = [
  { at: 0, length: 0.16, from: 0, to: 3, level: 0.85, open: 0.7, press: true },
  { at: 0.18, length: 0.46, from: 5, to: 12, level: 1, open: 0.95, press: true },
];
export const rallyCallSeconds = phraseDuration(rallyCall) + 0.1;
/** The Allfather's Call: the same voice, low and long, one held breath that swells twice and settles. */
export const odinCall: readonly ToneNote[] = [
  { at: 0, length: 0.22, from: -7, to: -5, level: 0.75, open: 0.7, ease: 0.06 },
  { at: 0.24, length: 1.05, from: -5, to: -8, arch: 2, level: 1, open: 0.95, swells: 2, ease: 0.14 },
];
export const odinCallSeconds = phraseDuration(odinCall) + 0.12;
