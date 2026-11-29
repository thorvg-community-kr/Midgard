// Bundles the builder-wait measurement and runs it under node:
// `node studies/nowait/run.mjs [seed ...] [--entry=measure|scenario] [--minutes=N] [--baseline=<tree>]`.
// `--baseline` takes the files this change touched from another tree (the code before it) for a before-and-after.
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)),
  root = resolve(here, '../..'),
  flag = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  entry = flag('entry') ?? 'measure',
  baseline = flag('baseline'),
  touched = [
    'packages/engine/src/construction-work.ts',
    'packages/engine/src/automatic-work.ts',
    'packages/engine/src/unit-scheduler.ts',
    'packages/engine/src/odin-on-his-own.ts',
    'apps/web/src/native/game-commands.ts',
    'packages/engine/src/unit-orders.ts',
    'packages/engine/src/town-tick.ts',
    'packages/engine/src/resource-harvesting.ts',
  ],
  out = mkdtempSync(join(tmpdir(), 'nowait-'));
const before = {
  name: 'baseline',
  setup(b) {
    b.onLoad({ filter: /\.ts$/ }, async (args) => {
      const path = relative(root, args.path);
      if (!touched.includes(path)) return undefined;
      const { readFile } = await import('node:fs/promises');
      return { contents: await readFile(join(baseline, path), 'utf8'), loader: 'ts', resolveDir: dirname(args.path) };
    });
  },
};
try {
  const file = join(out, 'play.mjs');
  await build({
    entryPoints: [join(here, `${entry}.ts`)],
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
