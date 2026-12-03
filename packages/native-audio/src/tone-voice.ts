// Voices without words. A tree child's voice is built from its own seed; each kind of line is a short contour of a
// few warm notes that begin on a breath, rendered in the mixer.
import { hash01 } from '../../engine/src/numeric';
import { VoiceLine } from './sound-types';

/** What makes one tree child's voice its own. */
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
  /** How round the tone is: 1 is a full voice, less takes the edge off toward a small, soft peep. */
  edge: number;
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
};
/** Each line has this many takes; a take bends the contour a little so one child does not repeat exactly. */
export const toneTakes = 3;
const unit = (seed: number, salt: number): number => hash01(seed | 0, salt, 0, 0x70be);

/** The seed a voice is built from: the same one always sounds the same. */
export const voiceSeed = (look: number, id: number): number => (Math.imul(look | 0, 0x9e3779b1) ^ Math.imul(id | 0, 0x85ebca6b)) >>> 0;
/** A tree child's seed carries its kind in its two lowest bits, so the mixer needs nothing else to voice it. */
export const sproutSeed = (seed: number, kind: number): number => (((seed >>> 0) & ~3) | (kind & 3)) >>> 0;
/**
 * A tree child's voice: high and quick, small in the mouth, round, never shrill. The four
 * kinds sit a little apart, so a crowd is a small chorus: the worker bright, the warrior a little lower and firmer,
 * the archer thin and quick, the mage lower, breathy and unhurried.
 */
export function sproutVoice(seed: number): ToneVoice {
  const kind = seed & 3,
    own = unit(seed >>> 2, 11),
    // Resting pitch in Hz, with about three semitones of each one's own.
    base = [470, 380, 540, 335][kind] * 2 ** ((own - 0.5) * 0.26),
    mouth = [1.0, 0.92, 1.1, 0.88][kind] * (0.96 + 0.08 * unit(seed >>> 2, 12));
  return {
    pitch: base,
    f1: 880 * mouth,
    f2: 1750 * mouth,
    breath: [0.14, 0.08, 0.22, 0.4][kind] + 0.08 * unit(seed >>> 2, 13),
    vibrato: 0.004 + 0.006 * unit(seed >>> 2, 14),
    vibratoRate: 5.5 + 1.5 * unit(seed >>> 2, 15),
    pace: [0.8, 0.9, 0.7, 1.1][kind] * (0.94 + 0.12 * unit(seed >>> 2, 16)),
    edge: [0.6, 0.78, 0.5, 0.42][kind],
  };
}
/** The notes of a line for one speaker, timed from the start of the phrase. */
export function tonePhrase(line: VoiceLine, seed: number, take = 0): ToneNote[] {
  const shapes = contours[line];
  if (!shapes) return [];
  const pace = sproutVoice(seed).pace,
    // The salt keeps each line's takes as they were while the residents' twenty lines came before them.
    bend = (k: number) => (take % toneTakes === 0 ? 0 : (unit(seed, 100 + (line + 20) * 16 + (take % toneTakes) * 4 + k) - 0.5) * 2),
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
    edge = (press ? 0.34 : 0.16) * voice.edge;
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
