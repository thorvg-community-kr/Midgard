// Bundles the pack measurement and runs it under node: `node studies/pack/run.mjs [scene] [--seeds=5,11,42] [--baseline=<tree>]`.
// `--baseline` reads every engine and app source from another tree (the code before the change) for a before-and-after.
import { build } from 'esbuild';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)),
  root = resolve(here, '../..'),
  baseline = process.argv.find((a) => a.startsWith('--baseline='))?.split('=')[1],
  out = mkdtempSync(join(tmpdir(), 'pack-study-'));
const before = {
  name: 'baseline',
  setup(b) {
    // A module the change removed still resolves in the tree before it.
    b.onResolve({ filter: /^\./ }, (args) => {
      if (!args.importer) return undefined;
      const wanted = resolve(dirname(args.importer), args.path);
      for (const file of [wanted, wanted + '.ts']) {
        const path = relative(root, file);
        if (!existsSync(file) && existsSync(join(baseline, path)) && !path.startsWith('..')) return { path: file };
      }
      return undefined;
    });
    b.onLoad({ filter: /\.(ts|json)$/ }, async (args) => {
      const path = relative(root, args.path);
      if (!path.startsWith('packages/') && !path.startsWith('apps/')) return undefined;
      const other = join(baseline, path);
      if (!existsSync(other)) return undefined;
      return { contents: await readFile(other, 'utf8'), loader: path.endsWith('.json') ? 'json' : 'ts', resolveDir: dirname(args.path) };
    });
  },
};
try {
  const file = join(out, 'measure.mjs');
  await build({
    entryPoints: [join(here, 'measure.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: file,
    logLevel: 'error',
    plugins: baseline ? [before] : [],
  });
  await import(pathToFileURL(file).href);
} finally {
  rmSync(out, { recursive: true, force: true });
}
