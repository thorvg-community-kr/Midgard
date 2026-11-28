// Bundles the player script and runs it under node: `node studies/play/run.mjs [seed ...] [--minutes=N] [--lazy]`.
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)),
  out = mkdtempSync(join(tmpdir(), 'play-'));
try {
  const file = join(out, 'play.mjs');
  await build({ entryPoints: [join(here, 'play.ts')], bundle: true, platform: 'node', format: 'esm', outfile: file, logLevel: 'error' });
  await import(pathToFileURL(file).href);
} finally {
  rmSync(out, { recursive: true, force: true });
}
