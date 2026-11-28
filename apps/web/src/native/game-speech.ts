// Who voices a line when, and where it is heard. Lines are tones; nothing is captioned and nothing has a tail.
import { GameAppState } from './game-app-state';
import type { Point } from '../../../../packages/engine/src/geometry';
import { point } from '../../../../packages/engine/src/geometry';
import { f32 as f, clamp } from '../../../../packages/engine/src/numeric';
import { appearanceOf } from '../../../../packages/engine/src/person-look';
import type { Person } from '../../../../packages/engine/src/person';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import { Mood, moodOf } from '../../../../packages/native-renderer/src/person-portrait';
import { personSpeechAnchor } from '../../../../packages/native-renderer/src/world-sprites';
import {
  PersonSpeech,
  voiceSeed,
  voiceVolume,
  Cue,
  Sound,
  VoiceLine,
  SpeechChannel,
  EffectManager,
} from '../../../../packages/native-audio/src';
import { Align, Rect } from '../../../../packages/native-ui/src';
import { translate } from '../../../../packages/localization/src/index';
/** Seconds between the end of one person's line and another's answer. */
const answerGap = 0.12;
export class SpeakerState {
  speech = new PersonSpeech();
  heard = 0n;
  heardChannel = SpeechChannel.Selected;
}
export interface GameSpeechApp extends GameAppState {
  speakers: Map<number, SpeakerState>;
  editor: unknown | null;
  toScreen(at: Point): Point;
  spatial(cue: Cue, at: Point): Sound;
  speechAudio(
    speech: PersonSpeech,
    speaker: number,
    placement: Sound,
    seconds: number,
    state: { heard: bigint },
    audible: boolean,
  ): void;
}
export function speakerState(app: GameSpeechApp, id: number): SpeakerState {
  let state = app.speakers.get(id);
  if (!state) {
    state = new SpeakerState();
    app.speakers.set(id, state);
  }
  return state;
}
export function sayPerson(this: GameSpeechApp, id: number, text: string): boolean {
  const person = this.town.person(id);
  return !!person && speakerState(this, id).speech.say(text, Math.max(0, this.last), voiceSeed(person.look, person.id));
}
export function personSpeech(this: GameSpeechApp, id: number): PersonSpeech | null {
  return this.speakers.get(id)?.speech ?? null;
}
export function updateSpeech(this: GameSpeechApp, seconds: number): void {
  const audible = (person: Person) => {
    const screen = this.toScreen(person.position);
    return (
      !this.editor &&
      !person.inside &&
      !person.crossingDoorway() &&
      screen.x >= -24 &&
      screen.x <= f(this.viewWidth + 24) &&
      screen.y >= 0 &&
      screen.y <= f(this.viewHeight + 24) &&
      this.renderer.visible(person.position)
    );
  };
  // People answer each other: a line of its own accord waits until the one before it has ended.
  const talking = [0, 0];
  for (const person of this.town.people()) {
    const found = this.speakers.get(person.id);
    if (!found || !found.speech.playing(seconds) || !audible(person)) continue;
    ++talking[person.id === this.scenePick ? 0 : 1];
  }
  for (const person of this.town.people()) {
    // Tree children have their own small voices and their own budget.
    if (isSprout(person)) continue;
    const selected = person.id === this.scenePick,
      heardHere = audible(person);
    if (!heardHere && !this.speakers.has(person.id)) continue;
    const state = speakerState(this, person.id),
      speech = state.speech,
      channel = selected ? SpeechChannel.Selected : SpeechChannel.Nearby;
    if (state.heard && state.heardChannel !== channel) {
      const stop = new Sound(Cue.SpeechStop);
      stop.speaker = person.id;
      this.cues.push(stop);
      state.heard = 0n;
    }
    state.heardChannel = channel;
    const group = selected ? 0 : 1,
      limit = selected ? EffectManager.maxSelectedSpeech : EffectManager.maxNearbySpeech,
      automatic =
        heardHere && talking[0] + talking[1] === 0 && talking[group] < limit && seconds >= this.nextSpeechAt[group],
      before = speech.sequence();
    speech.update(person, moodOf(person) as Mood, seconds, automatic);
    if (speech.sequence() !== before) {
      ++talking[group];
      this.nextSpeechAt[0] = this.nextSpeechAt[1] = seconds + speech.duration() + answerGap;
    }
    const placement = this.spatial(Cue.Speech, person.position);
    placement.gain = f(placement.gain * f(0.6) * voiceVolume());
    placement.speechChannel = channel;
    this.speechAudio(speech, person.id, placement, seconds, state, heardHere);
  }
}
export function speechAudio(
  this: GameSpeechApp,
  speech: PersonSpeech,
  speaker: number,
  placement: Sound,
  seconds: number,
  state: { heard: bigint },
  audible: boolean,
): void {
  const stop = () => {
    const sound = new Sound(Cue.SpeechStop);
    sound.speaker = speaker;
    this.cues.push(sound);
  };
  if (!audible) {
    if (state.heard) stop();
    state.heard = 0n;
    return;
  }
  if (state.heard === speech.sequence()) return;
  state.heard = speech.sequence();
  if (!speech.playing(seconds) || speech.voice() === VoiceLine.None) {
    stop();
    return;
  }
  const offset = Math.max(0, seconds - speech.startedAt()),
    length = speech.duration() + 0.1;
  if (offset >= length || placement.gain < f(0.03)) return;
  placement.cue = Cue.Speech;
  placement.line = speech.voice();
  placement.seed = speech.voiceSeed();
  placement.take = speech.voiceTake();
  placement.speaker = speaker;
  placement.delay = 0;
  placement.offset = f(offset);
  placement.duration = f(length);
  const count = this.cues.filter(
      (sound) => sound.cue === Cue.Speech && sound.speechChannel === placement.speechChannel,
    ).length,
    limit =
      placement.speechChannel === SpeechChannel.Selected
        ? EffectManager.maxSelectedSpeech
        : EffectManager.maxNearbySpeech;
  if (count < limit) this.cues.push(placement);
}
