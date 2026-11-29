// Profiles building the title once (the world, the app, its first frame) and a stretch of its frames with the
// browser's CPU profiler, and prints the functions that took the most time. Run from the repository root:
//   node studies/title-still/profile-build.mjs [width height dpr]
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const [width, height, dpr] = [Number(process.argv[2] ?? 1920), Number(process.argv[3] ?? 1080), Number(process.argv[4] ?? 1)];
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
function top(profile, total) {
  const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const dt = profile.timeDeltas;
  const counts = new Map();
  profile.samples.forEach((id, i) => counts.set(id, (counts.get(id) ?? 0) + (dt[i] ?? 0)));
  for (const [id, us] of counts) {
    const n = byId.get(id), f = n.callFrame, key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + us);
  }
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, total).map(([k, us]) => `${(us / 1000).toFixed(1).padStart(8)} ms  ${k}`);
}
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr })).newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
  await page.evaluate(() => goldfantasy.host.stop());
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  for (const [label, body] of [
    ['build', () => { const a = goldfantasy.app, h = goldfantasy.host; a.preparePreview(); a.stage(); h.render(performance.now() / 1000); }],
    ['frames', () => { const h = goldfantasy.host; let t = performance.now() / 1000; for (let i = 0; i < 300; i++) h.render((t += 1 / 60)); }],
  ]) {
    await cdp.send('Profiler.start');
    const ms = await page.evaluate(`(() => { const t = performance.now(); (${body})(); return performance.now() - t; })()`);
    const { profile } = await cdp.send('Profiler.stop');
    console.log(`== ${label}: ${ms.toFixed(0)} ms`);
    for (const line of top(profile, 28)) console.log(line);
  }
} finally {
  await browser?.close();
  await server.close();
}
