import { describe, expect, it } from 'vitest';
import manifest from '../../packages/native-audio/src/data/audio-manifest.json';
import { VoiceLine } from '../../packages/native-audio/src/sound-types';
import {
  phraseDuration,
  renderTone,
  toneDuration,
  tonePhrase,
  toneVoice,
} from '../../packages/native-audio/src/tone-voice';
import { voiceSeed } from '../../packages/native-audio/src/spoken-voice';
import { PersonSpeech } from '../../packages/native-audio/src/person-speech';

const peak = (samples: Float32Array) => samples.reduce((most, v) => Math.max(most, Math.abs(v)), 0);

describe('voices are tones', () => {
  it('ships no spoken file: no voice bank, no narration', () => {
    expect(manifest.filter((e) => e.name.startsWith('voice/') || e.name.startsWith('narration/'))).toEqual([]);
    expect(manifest.some((e) => 'caption' in e)).toBe(false);
  });
  it('gives every person a voice of their own that is the same every time', () => {
    const seeds = Array.from({ length: 40 }, (_, i) => voiceSeed(1000 + i * 7919, i + 1)),
      pitches = seeds.map((seed) => toneVoice(seed).pitch);
    // Low and warm: between a deep man's voice and a woman's, never a bleep.
    for (const pitch of pitches) {
      expect(pitch).toBeGreaterThanOrEqual(88);
      expect(pitch).toBeLessThanOrEqual(217);
    }
    expect(new Set(pitches.map((pitch) => Math.round(pitch / 4))).size).toBeGreaterThan(12);
    expect(toneVoice(seeds[3])).toEqual(toneVoice(seeds[3]));
    const once = renderTone(VoiceLine.Select, seeds[3], 0, 22050),
      again = renderTone(VoiceLine.Select, seeds[3], 0, 22050),
      other = renderTone(VoiceLine.Select, seeds[4], 0, 22050);
    expect(Array.from(again)).toEqual(Array.from(once));
    expect(Array.from(other)).not.toEqual(Array.from(once));
  });
  it('voices every line as sound, a few notes long', () => {
    // Residents' lines; a tree child's are shorter and have their own test.
    for (let line = VoiceLine.Hmm; line < VoiceLine.SproutMade; ++line) {
      const notes = tonePhrase(line, 77, 0),
        samples = renderTone(line, 77, 0, 22050);
      expect(notes.length, VoiceLine[line]).toBeGreaterThanOrEqual(1);
      expect(notes.length, VoiceLine[line]).toBeLessThanOrEqual(3);
      // Never a bleep: the shortest note is still a tenth of a second.
      for (const note of notes) expect(note.length, VoiceLine[line]).toBeGreaterThan(0.1);
      expect(peak(samples), VoiceLine[line]).toBeGreaterThan(0.2);
      expect(samples.some(Number.isNaN)).toBe(false);
    }
  });
  it('shapes each kind of line: a select rises, an answer falls twice, an alarm is a high triple, a death falls long', () => {
    const [select] = tonePhrase(VoiceLine.Select, 5, 0);
    expect(select.to).toBeGreaterThan(select.from + 3);
    const ack = tonePhrase(VoiceLine.Ack, 5, 0);
    expect(ack).toHaveLength(2);
    expect(ack[0].to).toBeLessThan(ack[0].from);
    expect(ack[1].to).toBeLessThan(ack[1].from);
    expect(ack[1].from).toBeLessThan(ack[0].to);
    const alarm = tonePhrase(VoiceLine.Alarm, 5, 0);
    expect(alarm).toHaveLength(3);
    for (const note of alarm) expect(note.from).toBeGreaterThanOrEqual(8);
    expect(phraseDuration(alarm)).toBeLessThan(1);
    const [death] = tonePhrase(VoiceLine.Death, 5, 0);
    expect(death.from - death.to).toBeGreaterThanOrEqual(10);
    expect(death.length).toBeGreaterThan(0.7);
    const [yawn] = tonePhrase(VoiceLine.Yawn, 5, 0);
    expect(yawn.arch).toBeGreaterThan(4);
    expect(yawn.length).toBeGreaterThan(0.9);
    const [hurt] = tonePhrase(VoiceLine.Hut, 5, 0);
    expect(hurt.press).toBe(true);
    expect(hurt.to).toBeLessThan(hurt.from);
    expect(hurt.length).toBeLessThan(0.3);
    const [fall] = tonePhrase(VoiceLine.Fall, 5, 0);
    expect(fall.press).toBe(true);
    expect(fall.level).toBe(1);
    expect(fall.length).toBeGreaterThan(hurt.length);
  });
  it('lets a person say a line for as long as its notes last, with no words kept', () => {
    const speech = new PersonSpeech();
    expect(speech.say(VoiceLine.Ack, 3, 4711)).toBe(true);
    expect(speech.voice()).toBe(VoiceLine.Ack);
    expect(speech.voiceSeed()).toBe(4711);
    expect(speech.duration()).toBeGreaterThan(toneDuration(VoiceLine.Ack, 4711, speech.voiceTake()));
    expect(speech.playing(3.2)).toBe(true);
    expect(speech.playing(6)).toBe(false);
    expect('caption' in speech).toBe(false);
    // A typed word names a line; anything else is a murmur.
    expect(speech.say('Attack!', 10, 4711)).toBe(true);
    expect(speech.voice()).toBe(VoiceLine.Attack);
    expect(speech.say('Good morning to you', 20, 4711)).toBe(true);
    expect(speech.voice()).toBe(VoiceLine.Murmur);
  });
});
