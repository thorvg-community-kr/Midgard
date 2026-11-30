// Builds a before-and-after gallery from `frame.browser.mjs --shots DIR` pictures (NAME-before.png, NAME-after.png):
// copies them under OUT/captures and writes OUT/gallery.html.
//   node studies/thorvg-fx/gallery.mjs OUT TITLE "SECTION=DIR" ["SECTION=DIR" ...]
// A section's pictures are named after it, so the same scene can show in several sections.
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const [out, title, ...dirs] = process.argv.slice(2);
mkdirSync(resolve(out, 'captures'), { recursive: true });
const pairs = new Map();
for (const arg of dirs) {
  const [section, dir] = arg.includes('=') ? arg.split('=') : ['', arg],
    slug = section.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.png')).sort()) {
    const m = /^(.*)-(before|after)\.png$/.exec(name);
    if (!m) continue;
    const file = `${slug ? `${slug}-` : ''}${name}`,
      key = `${section ? `${section}: ` : ''}${m[1]}`;
    copyFileSync(resolve(dir, name), resolve(out, 'captures', file));
    pairs.set(key, { ...(pairs.get(key) ?? {}), [m[2]]: `captures/${file}` });
  }
}
const rows = [...pairs]
  .map(
    ([name, p]) => `<section><h2>${name}</h2><div class="pair">
<figure><img src="${p.before ?? ''}" alt="${name} before"><figcaption>before</figcaption></figure>
<figure><img src="${p.after ?? ''}" alt="${name} after"><figcaption>after</figcaption></figure></div></section>`,
  )
  .join('\n');
writeFileSync(
  resolve(out, 'gallery.html'),
  `<!doctype html><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px sans-serif;background:#1d1b26;color:#eee;margin:16px}h2{font-size:15px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}figure{margin:0}img{width:100%;display:block}
figcaption{opacity:.7}</style>
<h1>${title}</h1>
<p>The same deterministic frame of each scene (seed 5), drawn by the tree as handed over (before) and by the tree
named in the heading's section (after), on the real GPU in headless Chromium: scene, view, zoom (usual 2.455, mid 5,
close 12) and speed are in each heading (${basename(out)}). Sections other than "Applied" are variants that were
measured and left (see references/thorvg-fx.md of the effects skill).</p>
${rows}
`,
);
console.log(`${pairs.size} pairs -> ${resolve(out, 'gallery.html')}`);
