// Which tone line a moment calls for, and whose voice says it. Nothing here is recorded speech.
import { VoiceLine } from './sound-types';
import { toneDuration, tonePhrase, toneTakes } from './tone-voice';

/** A typed word chooses the nearest wordless line; anything else is a murmur. */
export function voiceLine(text: string): VoiceLine {
  let word = '';
  for (const value of new TextEncoder().encode(text)) {
    const c = value >= 65 && value <= 90 ? value + 32 : value;
    if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c >= 128) word += String.fromCharCode(c);
  }
  if (!word) return VoiceLine.None;
  if (word === 'hmm' || word === 'hm') return VoiceLine.Hmm;
  if (word === 'ahh' || word === 'ah') return VoiceLine.Ahh;
  if (word === 'attack') return VoiceLine.Attack;
  if (word === 'hut') return VoiceLine.Hut;
  if (word === 'phew' || word === 'hew') return VoiceLine.Phew;
  return VoiceLine.Murmur;
}
/** The seed a person's tone voice is built from: the same person always sounds the same. */
export const voiceSeed = (look: number, id: number): number => (Math.imul(look | 0, 0x9e3779b1) ^ Math.imul(id | 0, 0x85ebca6b)) >>> 0;
export const voiceTakes = (line: VoiceLine): number => (tonePhrase(line, 0).length ? toneTakes : 0);
/** Seconds a line takes in this person's voice. */
export const voiceSeconds = (line: VoiceLine, seed: number, take: number): number => toneDuration(line, seed, take);
