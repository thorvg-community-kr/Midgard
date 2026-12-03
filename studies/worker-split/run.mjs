// Bundles split.ts and runs it under node: `node studies/worker-split/run.mjs [seed ...] [--minutes=N]`.
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)),
  out = mkdtempSync(join(tmpdir(), 'worker-split-'));
try {
  const file = join(out, 'split.mjs');
  await build({ entryPoints: [join(here, (process.argv.find((a) => a.endsWith('.ts')) ?? 'split.ts'))], bundle: true, platform: 'node', format: 'esm', outfile: file, logLevel: 'error' });
  await import(pathToFileURL(file).href);
} finally {
  rmSync(out, { recursive: true, force: true });
}
