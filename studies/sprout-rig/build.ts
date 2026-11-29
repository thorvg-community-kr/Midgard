/** Build a server-free Firefox review from the game's exact rig source. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { benchmarkSettings, comparisonModes, mixedCount, type BenchmarkReport } from './benchmark-settings.ts';

const root = resolve(import.meta.dirname, '../..');
const aurum = resolve(process.env.MIDGARD_AURUM_ART ?? '../Build/src/Vector/characters/goldfantasy_tree_child');
const out = resolve(root, 'artifacts/sprout-rig');
const template = readFileSync(new URL('review.html', import.meta.url), 'utf8');
const encode = (file: string, mime: string) => `data:${mime};base64,${readFileSync(file).toString('base64')}`;
const moduleData = await build({
  stdin: {
    contents: 'export * from "./clips"; export * from "./lottie"; export * from "./sheet"; export * from "./roster";',
    resolveDir: import.meta.dirname,
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { reviewClips, lottieClip, moduleSheet, rosterSheet, mixedRoster } = await import(
  `data:text/javascript;base64,${Buffer.from(moduleData.outputFiles[0].contents).toString('base64')}`
);
mkdirSync(resolve(out, 'lottie'), { recursive: true });
const clips = Object.fromEntries(['cape', 'plain'].map(style => [
  style,
  Object.fromEntries((reviewClips as { id: string; label: string }[]).map(clip => {
    const json = lottieClip(clip, style === 'cape');
    const name = style === 'cape' ? clip.id : `${clip.id}-plain`;
    writeFileSync(resolve(out, 'lottie', `${name}.json`), json + '\n');
    return [clip.id, JSON.parse(json)];
  })),
]));
const svg = moduleSheet();
writeFileSync(resolve(out, 'modules.svg'), svg + '\n');
writeFileSync(resolve(out, 'roster.svg'), rosterSheet() + '\n');
const { outputFiles } = await build({
  entryPoints: [resolve(import.meta.dirname, 'review.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  write: false,
});
const gameRoster = existsSync(resolve(out, 'game-roster.png')) ? `
    <figure><img class="game" alt="All five roles drawn by the game renderer on the founding shore" src="${encode(resolve(out, 'game-roster.png'), 'image/png')}">
    <figcaption>Worker, warrior, archer, mage, and breaker</figcaption></figure>` : '';
const game = ['game-hop.png', 'game-detail.png'].every(file => existsSync(resolve(out, file))) ? `
  <section id="in-midgard">
    <header><h2>In Midgard</h2></header>
    ${gameRoster}
    <div class="game-pair">
      <figure><img class="game" alt="The newborn tree child in midair beside Odin's spear" src="${encode(resolve(out, 'game-hop.png'), 'image/png')}"><figcaption>Newborn jump · close view</figcaption></figure>
      <figure><img class="game" alt="The same worker cutting wood with a wooden axe" src="${encode(resolve(out, 'game-detail.png'), 'image/png')}"><figcaption>Woodcutting · close view</figcaption></figure>
    </div>
  </section>` : '';
const perfFile = resolve(out, 'measurements.json');
const auditFile = resolve(out, 'frame-check.json');
const recorded: BenchmarkReport | null = existsSync(perfFile)
  ? JSON.parse(readFileSync(perfFile, 'utf8'))
  : null;
const measurements = recorded?.timings.every(row => Number.isFinite(row.mean))
  ? recorded
  : null;
let frameAudit = '';
if (existsSync(auditFile)) {
  const audit = JSON.parse(readFileSync(auditFile, 'utf8')) as {
    frames: number; silhouette: number; lower: number; paintOrder: number;
  }[];
  if (audit.every(row => row.silhouette >= .995 && row.lower >= .995 && row.paintOrder >= .995)) {
    const count = audit.reduce((sum, row) => sum + row.frames, 0);
    frameAudit = `<p class="frame-audit">${count} frames checked at 24 fps for silhouette, hem and feet, and paint order.</p>`;
  }
}
const { counts, zoom, samples, warmup } = benchmarkSettings;
const performanceRows = counts.map(count => `<tr data-units="${count}">
      <th scope="row">${count}</th>
      ${comparisonModes.map(mode => `
        <td data-mean="${mode}">—</td>
        <td data-mode="${mode}"><span data-p95="${mode}">—</span><span class="time-bar" aria-hidden="true"></span></td>
      `).join('')}
    </tr>`).join('');
const replacements: Record<string, string> = {
  motions: reviewClips.map((clip: { id: string; label: string }) =>
    `<button type="button" data-clip="${clip.id}" aria-pressed="false">${clip.label}</button>`).join(''),
  performanceRows,
  performanceScenario: `Run · 24 fps poses · ${zoom}× zoom · Shoulder cape`,
  performanceSampling: `${samples} frames after ${warmup} warmup frames`,
  frameAudit,
  sheet: encode(resolve(out, 'modules.svg'), 'image/svg+xml'),
  roster: encode(resolve(out, 'roster.svg'), 'image/svg+xml'),
  concept: encode(resolve(aurum, 'concept.png'), 'image/png'),
  portraitSource: encode(resolve(aurum, 'head-reference.png'), 'image/png'),
  portraitTrace: encode(resolve(aurum, 'head-trace.svg'), 'image/svg+xml'),
  game,
  payload: JSON.stringify({ clips, measurements, mixedRoster: mixedRoster(mixedCount), wasm: encode(resolve(root, 'public/vendor/thorvg.wasm'), 'application/wasm') }),
  script: outputFiles[0].text.replaceAll('</script', '<\\/script'),
};

function writeReview(folder: string, defaultView: 'lottie' | 'hands'): void {
  const values = { ...replacements, defaultView } as Record<string, string>;
  const destination = resolve(folder, 'index.html');
  mkdirSync(folder, { recursive: true });
  writeFileSync(destination, template.replace(/{{(\w+)}}/g, (_tag, key) => values[key]));
  console.log(pathToFileURL(destination).href);
}

writeReview(out, 'lottie');
if (process.argv.includes('--docs')) writeReview(resolve(root, 'docs/character-left-hand'), 'hands');
