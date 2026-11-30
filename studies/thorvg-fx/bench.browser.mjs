// Runs `bench.ts` in headless Chromium on the real GPU and prints a table of what each technique costs a frame
// (median ms: ThorVG's update, its render with gl.finish, and both), and the blur-past-the-view check.
//   node studies/thorvg-fx/bench.browser.mjs [--frames 120] [--cases a,b] [--json FILE]
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const root = resolve('.');
const server = await createServer({ root, configFile: resolve(root, 'vite.config.ts'), server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  const url = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', (e) => console.error('page error', e.message));
  await page.goto(`${url}studies/thorvg-fx/bench.html`);
  await page.waitForFunction(() => window.bench, null, { timeout: 60000 });
  const all = await page.evaluate(() => window.bench.init());
  const chosen = arg('cases', null)?.split(',') ?? all;
  if (arg('cases', null) === 'none') chosen.length = 0;
  const frames = Number(arg('frames', 120));
  const rows = [];
  // Twice over, in turn, so the machine's load falls on every case alike; the lower of the two is kept.
  for (let round = 0; round < 2; round++)
    for (const name of chosen) {
      const r = await page.evaluate(([n, f]) => window.bench.run(n, f), [name, frames]);
      const had = rows.find((x) => x.name === name);
      if (!had) rows.push(r);
      else if (r.total < had.total) Object.assign(had, r);
    }
  console.log('| case | tvg update | tvg render + finish | frame |\n|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.name} | ${r.update} | ${r.render} | ${r.total} |`);
  const blur = {};
  for (const [sigma, reach, pan, iso, picture] of [[4, 400, 0], [4, 2000, 0], [12, 2000, 0], [4, 2000, 37], [4, 2000, 0, 1], [4, 2000, 37, 1], [4, 2000, 0, 1, 1], [4, 2000, 37, 1, 1], [4, 2000, 0, 0, 1]])
    blur[`sigma ${sigma}, reaching ${reach} px past${pan ? ', panned' : ''}${iso ? ', under the iso matrix' : ''}${picture ? ', a picture' : ''}`] =
      await page.evaluate(([s, r, p, i, q]) => window.bench.blurPastView(s, r, p, !!i, !!q), [sigma, reach, pan, iso, picture]);
  console.log('\nShare of the view light after blurring a light rectangle:');
  for (const [k, v] of Object.entries(blur)) console.log(`  ${k}: ${JSON.stringify(v)}`);
  if (arg('json', null)) await writeFile(arg('json'), JSON.stringify({ rows, blur }, null, 2));
} finally {
  await browser?.close();
  await server.close();
}
