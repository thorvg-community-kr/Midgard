// When a person voices a line, and which. Lines are tones (`tone-voice.ts`); nothing is captioned.
import { Activity, type Person } from '../../engine/src/person';
import { Mood } from '../../engine/src/person-look';
import { f32 as f, hash01 } from '../../engine/src/numeric';
import { VoiceLine } from './sound-types';
import { voiceLine, voiceSeconds, voiceSeed, voiceTakes } from './spoken-voice';
import { toneLead } from './tone-voice';

const randomDelay = (seed: number, seconds: number): number =>
  f(7 + f(hash01(seed, Math.trunc(Math.max(0, seconds)), 0, 0x501ce) * 7));
export class PersonSpeech {
  private started = -1;
  private length = 0;
  private nextUtterance = -1;
  private previous = Activity.Idle;
  private observed = false;
  private serial = 0n;
  private sound = VoiceLine.None;
  private speaker = 0;
  private take = 0;
  /** Voices `text` (a line, or a typed word that names one) in the voice built from `seed`. */
  say(text: string | VoiceLine, seconds: number, seed = 0, pick = -1): boolean {
    const line = typeof text === 'string' ? voiceLine(text) : text,
      takes = line > VoiceLine.None && line < VoiceLine.Count ? voiceTakes(line) : 0;
    if (!Number.isFinite(seconds) || !takes) return false;
    if (pick < 0 || pick >= takes)
      pick =
        Math.trunc(f(hash01(Number(BigInt.asUintN(32, this.serial)), Math.trunc(seconds * 1000), 2, 0x7a4e) * takes)) %
        takes;
    this.serial = BigInt.asUintN(64, this.serial + 1n);
    this.started = seconds;
    this.sound = line;
    this.speaker = seed >>> 0;
    this.take = pick;
    this.length = toneLead + voiceSeconds(line, this.speaker, pick);
    this.nextUtterance = seconds + this.length + 9;
    return true;
  }
  stop(): void {
    this.serial = BigInt.asUintN(64, this.serial + 1n);
    this.started = -1;
    this.length = 0;
    this.sound = VoiceLine.None;
  }
  playing(seconds: number): boolean {
    return this.started >= 0 && seconds >= this.started && seconds < this.started + this.length + 0.2;
  }
  update(person: Person, mood: Mood, seconds: number, automatic = true): void {
    if (!Number.isFinite(seconds)) return;
    const attack =
      (!this.observed || this.previous !== Activity.Fighting) && person.activity === Activity.Fighting;
    this.previous = person.activity;
    this.observed = true;
    if (this.nextUtterance < 0) this.nextUtterance = seconds + randomDelay(person.look, person.id);
    if (!automatic || this.playing(seconds) || (!attack && seconds < this.nextUtterance)) return;
    const roll = hash01(person.look, Math.trunc(seconds), person.id, 0x5a1d);
    // Nobody cheers of their own accord: content people hum now and then, and that is all.
    let line = roll < f(0.45) ? VoiceLine.Hmm : VoiceLine.None;
    if (mood === Mood.Fierce) line = VoiceLine.Attack;
    else if (mood === Mood.Hurt) line = VoiceLine.Hut;
    else if (mood === Mood.Tired || mood === Mood.Exhausted)
      line = roll < f(0.55) ? VoiceLine.Phew : VoiceLine.Yawn;
    else if (mood === Mood.Hungry) line = VoiceLine.Complain;
    else if (mood === Mood.Stressed) line = roll < f(0.5) ? VoiceLine.Phew : VoiceLine.Complain;
    else if (mood === Mood.Cheerful) line = roll < f(0.6) ? VoiceLine.Hmm : VoiceLine.None;
    else if (mood === Mood.Asleep) line = VoiceLine.Sleep;
    if (line === VoiceLine.None) {
      this.nextUtterance = seconds + randomDelay(person.look, seconds);
      return;
    }
    if (this.say(line, seconds, voiceSeed(person.look, person.id)))
      this.nextUtterance =
        seconds + this.length + f(randomDelay(person.look, seconds) * (mood === Mood.Asleep ? 6 : 1));
  }
  /** Seconds from the first breath to the end of the last note. */
  duration(): number {
    return this.length;
  }
  sequence(): bigint {
    return this.serial;
  }
  startedAt(): number {
    return this.started;
  }
  voice(): VoiceLine {
    return this.sound;
  }
  voiceSeed(): number {
    return this.speaker;
  }
  voiceTake(): number {
    return this.take;
  }
}
