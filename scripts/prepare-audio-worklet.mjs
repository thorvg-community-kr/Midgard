// Builds the audio-thread mixer before dev and build; see audio-worklet-build.mjs.
import { buildAudioWorklet } from './audio-worklet-build.mjs';
await buildAudioWorklet();
