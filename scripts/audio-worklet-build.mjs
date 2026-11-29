// The mixer runs on the audio thread from one self-contained file, public/vendor/goldfantasy-audio.js, built from
// the TypeScript sources. It must be rebuilt whenever they change: a mixer from older sources reads every cue
// number by an older list. `prepare-audio-worklet.mjs` builds it before dev and build; the dev server rebuilds it
// when it has gone stale (see vite.config.ts).
import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
export const audioWorkletFile = join(root, 'public/vendor/goldfantasy-audio.js');
/** The sources the mixer is bundled from: its own package and the engine files it imports. */
const sourceFolders = ['packages/native-audio/src', 'packages/engine/src'];

function newest(folder) {
  let latest = 0;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) latest = Math.max(latest, newest(path));
    else if (/\.(ts|json)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) latest = Math.max(latest, statSync(path).mtimeMs);
  }
  return latest;
}
/** True when the built mixer is missing or older than any source it is made from. */
export function audioWorkletStale() {
  let built = 0;
  try {
    built = statSync(audioWorkletFile).mtimeMs;
  } catch {
    return true;
  }
  return sourceFolders.some((folder) => newest(join(root, folder)) > built);
}
let building;
export function buildAudioWorklet() {
  building ??= (async () => {
    // Earlier worklet builds copied these generated public files into their own output directory.
    rmSync(join(root, 'public/vendor/assets'), { recursive: true, force: true });
    rmSync(join(root, 'public/vendor/THIRD_PARTY_NOTICES.md'), { force: true });
    await build({
      configFile: false,
      logLevel: 'error',
      build: {
        target: 'es2022',
        emptyOutDir: false,
        copyPublicDir: false,
        minify: false,
        outDir: join(root, 'public/vendor'),
        lib: {
          entry: join(root, 'packages/native-audio/src/audio-worklet.ts'),
          name: 'GoldFantasyAudio',
          formats: ['iife'],
          fileName: () => 'goldfantasy-audio.js',
        },
      },
    });
  })().finally(() => {
    building = undefined;
  });
  return building;
}
