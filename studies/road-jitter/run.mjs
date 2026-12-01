// Bundles and runs a road-jitter study: node studies/road-jitter/run.mjs crew [args]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), [name, ...rest] = process.argv.slice(2),
  dir = mkdtempSync(join(tmpdir(), 'road-jitter-')), out = join(dir, `${name}.mjs`);
try {
  execFileSync('npx', ['esbuild', `studies/road-jitter/${name}.ts`, '--bundle', '--platform=node', '--format=esm', '--log-level=warning', `--outfile=${out}`], { cwd: root, stdio: 'inherit' });
  execFileSync('node', [out, ...rest], { cwd: root, stdio: 'inherit' });
} finally { rmSync(dir, { recursive: true, force: true }); }
