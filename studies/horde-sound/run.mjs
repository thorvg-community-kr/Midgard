// Bundles one of the studies in this folder and runs it under node: `node studies/horde-sound/run.mjs record <out> [scene ...]`.
// `HORDE_SOUND_ROOT` names another tree to bundle and hear (a copy of the sources as they were), else this one.
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)),
  name = process.argv[2] ?? 'record',
  root = process.env.HORDE_SOUND_ROOT ? resolve(process.env.HORDE_SOUND_ROOT) : resolve(here, '../..'),
  out = mkdtempSync(join(tmpdir(), 'horde-sound-'));
process.env.HORDE_SOUND_ROOT = root;
try {
  const file = join(out, `${name}.mjs`);
  await build({ entryPoints: [join(root, 'studies/horde-sound', `${name}.ts`)], bundle: true, platform: 'node', format: 'esm', outfile: file,
    logLevel: 'error', nodePaths: [join(here, '../../node_modules')] });
  await import(pathToFileURL(file).href);
} finally {
  rmSync(out, { recursive: true, force: true });
}
