import { mkdir, copyFile } from 'node:fs/promises';
import { verifyAudioAssets } from './verify-audio-assets.mjs';
await import('./patch-webcanvas.mjs');
await import('./prepare-character-references.mjs');
verifyAudioAssets();
const root = new URL('../', import.meta.url);
await mkdir(new URL('public/vendor/', root), { recursive: true });
await copyFile(
  new URL('node_modules/@thorvg/webcanvas/dist/thorvg.wasm', root),
  new URL('public/vendor/thorvg.wasm', root),
);
// The npm package omits the license file. Ship the copy from the matching upstream tag.
await copyFile(
  new URL('public/licenses/ThorVG-WebCanvas-1.1.4.txt', root),
  new URL('public/vendor/LICENSE', root),
);

await import('./prepare-audio-worklet.mjs');
