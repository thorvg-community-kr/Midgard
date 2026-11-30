// Bundles one of the studies in this folder and runs it under node: `node studies/merge/run.mjs measure 5 11 --minutes=10`.
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)),
  name = process.argv[2] ?? 'measure',
  out = mkdtempSync(join(tmpdir(), 'merge-'));
process.argv.splice(2, 1);
try {
  const file = join(out, `${name}.mjs`);
  await build({ entryPoints: [join(here, `${name}.ts`)], bundle: true, platform: 'node', format: 'esm', outfile: file, logLevel: 'error' });
  await import(pathToFileURL(file).href);
} finally {
  rmSync(out, { recursive: true, force: true });
}
