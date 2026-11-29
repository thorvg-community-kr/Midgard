/**
 * @thorvg/webcanvas 1.1.4 ownership compatibility patch.
 *
 * Native Scene::add/Canvas::add/Paint::clip/Paint::mask already acquire their
 * own reference. Upstream additionally acquires a wrapper reference on EVERY
 * attachment. Reordering retained paints leaks references until the native
 * uint16 counter wraps. Acquire the wrapper reference once in Paint's
 * constructor instead; borrowed Animation/Accessor wrappers have no registry
 * and must not acquire it. No rendering or WASM code is changed.
 * Finalizers also retain the originating module identity so delayed GC after
 * term/init cannot free an unrelated paint in the replacement WASM heap.
 *
 * The pinned package's four published JS entry points are guarded byte-for-byte.
 * Modified bundles omit their old sourceMappingURL: upstream maps describe the
 * original minified columns and must not be consumed as maps for this patch.
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const distributions = {
  'webcanvas.esm.js': [
    'c3ac4af72b509ce25b937d781d31e903d4a007c1fdb76cedea69ee49a6dad82e',
    '95d4871ab724f2ddb6bb81faab3691b9f8d401d3bba2546ab2c87911dd49e063',
    '9cbf7d6b1af7456188b173b955c038d757414fe9a408470ba3b7bcf768adb43b',
  ],
  'webcanvas.cjs.js': [
    '80d4d1331b7765344cb7ad0311ff45cea88fb3c7c776bb5d6ac654cfa59e93a0',
    'd7647e6874416d89996f53252f4c821ea62af89566238513bb939fb4b6093328',
    'a0e2c2de9c39ca3088c1fd02e736ad2e87c3579f86dd393ba2c8303a05ac2610',
  ],
  'webcanvas.js': [
    '1aa6d34b48f5047ad6850998fcda01cc6716fbd327e889b572c01a42ee9045c8',
    'b7eb5e14767a9252556ccf8f52f9a9f3c1cf211e7636a71ca3a65843fefb7450',
    '3662fe2cca332182daad5de30c111d9f07a00daa3c37e0a440160815738047bb',
  ],
  'thread/webcanvas.esm.js': [
    'd72471022cfe13ad56bf4a34f997a6f8c91b73ccae475492e2a28c2671c0b14a',
    '92ca87a61c2894d2cf2c76324fac18ebcdca03f1765112941dc9bb17069f975d',
    '1f0a3d78f2bea8a75a268a5aea0a89b53adf288932f1bc4a0409cb8a484babf5',
  ],
};
const hash = (source) => createHash('sha256').update(source).digest('hex');
function balancedOwnership(source) {
  const paint =
    /class (\w+) extends (\w+)\{static registerType\((\w+),(\w+)\)\{(\w+)\.set\(\3,\4\)\}_cleanup\((\w+)\)\{(\w+)\(\)\._tvg_paint_unref\(\6,1\)\}/;
  const match = source.match(paint);
  if (!match) throw new Error('WebCanvas Paint constructor patch no longer matches upstream.');
  const calls = /,\w+\._tvg_paint_ref\((?:\w+|this\.#[\w$]+)\.ptr\)/g;
  if ([...source.matchAll(calls)].length !== 4)
    throw new Error('WebCanvas attachment reference sites no longer match upstream.');
  return (
    source
      .replace(calls, '')
      .replace(
        paint,
        (_text, name, parent, a, b, factories, pointer, module) =>
          `class ${name} extends ${parent}{constructor(ptr,registry){super(ptr,registry);if(registry)${module}()._tvg_paint_ref(ptr)}static registerType(${a},${b}){${factories}.set(${a},${b})}_cleanup(${pointer}){${module}()._tvg_paint_unref(${pointer},1)}`,
      )
      .replace(/\n?\/\/# sourceMappingURL=[^\r\n]*/g, '') +
    '\n/* Midgard: balanced WebCanvas 1.1.4 paint ownership. */\n'
  );
}
function scopedFinalizers(source) {
  const record = /\{ptr:(\w+),cleanup:this\._cleanup\}/g;
  const cleanup = /(\w+)\.ptr&&(\w+)\(\)&&\1\.cleanup\(\1\.ptr\)/g;
  if ([...source.matchAll(record)].length !== 1 || [...source.matchAll(cleanup)].length !== 1)
    throw new Error('WebCanvas finalizer ownership sites no longer match upstream.');
  return (
    source
      .replace(record, '{ptr:$1,module:globalThis.__ThorVGModule,cleanup:this._cleanup}')
      .replace(cleanup, '$1.ptr&&$2()&&$1.module===globalThis.__ThorVGModule&&$1.cleanup($1.ptr)') +
    '/* Midgard: finalizers belong to their originating WASM module. */\n'
  );
}
export async function patchWebCanvas(
  packageRoot = new URL('../node_modules/@thorvg/webcanvas/', import.meta.url),
) {
  const metadata = JSON.parse(await readFile(new URL('package.json', packageRoot), 'utf8'));
  if (metadata.version !== '1.1.4')
    throw new Error('Review the WebCanvas ownership patch before changing SDK version.');
  const updates = [];
  // Validate every file before writing any of them.
  for (const [name, [originalHash, ownershipHash, patchedHash]] of Object.entries(distributions)) {
    const file = new URL('dist/' + name, packageRoot),
      source = await readFile(file, 'utf8'),
      digest = hash(source);
    if (patchedHash && digest === patchedHash) continue;
    if (digest !== originalHash && digest !== ownershipHash)
      throw new Error('Unexpected WebCanvas contents: ' + name);
    const patched = scopedFinalizers(digest === originalHash ? balancedOwnership(source) : source);
    if (patchedHash && hash(patched) !== patchedHash)
      throw new Error('Unexpected WebCanvas patch output: ' + name);
    updates.push({ file, patched, name });
  }
  for (const update of updates) await writeFile(update.file, update.patched);
  return updates.map((update) => update.name);
}
await patchWebCanvas();
