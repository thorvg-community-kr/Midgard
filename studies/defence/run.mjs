// Bundles one of the studies in this folder and runs it under node:
//   node studies/defence/run.mjs measure 5 11 42 --minutes=20
//   node studies/defence/run.mjs crowd-cost [args ...]
//   node studies/defence/run.mjs crowd-cost --tree=/path/to/other/checkout [args ...]
// With `--tree` the studies' own imports of `packages/` and `apps/` are taken from that checkout, so the same staging
// measures the game before a change. With `--no-march` the scripted player of `studies/play` sees no place to march
// on (its `gateOrder` is empty), so it only builds and gives life; the engine is untouched.
import { build } from 'esbuild';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)),
  root = resolve(here, '../..'),
  name = process.argv[2] ?? 'measure',
  tree = process.argv.find((a) => a.startsWith('--tree='))?.slice(7),
  noMarch = process.argv.includes('--no-march'),
  out = mkdtempSync(join(tmpdir(), 'defence-'));
// A study reads its own arguments from the third on.
process.argv.splice(2, 1);
const located = (path) => {
  const base = join(tree ?? root, path.replace(/^\.\.\/\.\.\//, ''));
  for (const file of [base, `${base}.ts`]) if (existsSync(file)) return file;
  return undefined;
};
const studies = {
  name: 'studies',
  setup(b) {
    b.onResolve({ filter: /gate-progression$/ }, (args) => {
      if (!noMarch || !args.importer.endsWith(join('studies', 'play', 'player.ts'))) return undefined;
      return { path: located(args.path), namespace: 'no-march' };
    });
    b.onLoad({ filter: /.*/, namespace: 'no-march' }, (args) => ({
      contents: `export * from ${JSON.stringify(args.path)};\nexport const gateOrder = () => [];\n`,
      resolveDir: dirname(args.path),
      loader: 'ts',
    }));
    if (!tree) return;
    b.onResolve({ filter: /^\.\.\/\.\.\/(packages|apps)\// }, (args) => {
      if (!resolve(args.resolveDir).startsWith(join(root, 'studies'))) return undefined;
      const file = located(args.path);
      return file ? { path: file } : undefined;
    });
  },
};
try {
  const file = join(out, `${name}.mjs`);
  await build({ entryPoints: [join(here, `${name}.ts`)], bundle: true, platform: 'node', format: 'esm', outfile: file, logLevel: 'error', plugins: [studies] });
  await import(pathToFileURL(file).href);
} finally {
  rmSync(out, { recursive: true, force: true });
}
