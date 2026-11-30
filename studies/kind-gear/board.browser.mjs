// Captures the Codex session's tree-child board pages (read-only) for the review.
import { chromium } from 'playwright';
const src = '/home/soon/orca/GoldFantasy/artifacts/tree-child-modules';
const out = new URL('../../artifacts/refactor/opus-kindgear/board/', import.meta.url).pathname;
const browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const ready = () => page.waitForFunction(() => document.documentElement.dataset.renderer === 'webgl', null, { timeout: 30000 });
await page.goto('file://' + src + '/skills.html');
await ready();
const kits = await page.$$eval('#kits button', b => b.map(x => x.dataset.kit));
for (const kit of kits) {
  await page.click(`#kits [data-kit="${kit}"]`);
  const abilities = await page.$$eval('#abilities button', b => b.map(x => x.dataset.ability));
  for (const ability of abilities) {
    await page.click(`#abilities [data-ability="${ability}"]`);
    await page.click('#ranks [data-rank="2"]');
    const frames = Number(await page.$eval('#timeline', t => t.max)) + 1;
    for (const [tag, f] of [['a', Math.round(frames * .15)], ['b', Math.round(frames * .4)], ['peak', -1], ['d', Math.round(frames * .8)]]) {
      if (f >= 0) await page.$eval('#timeline', (t, v) => { t.value = String(v); t.dispatchEvent(new Event('input')); }, f);
      else { await page.click(`#abilities [data-ability="${ability}"]`); }
      await page.waitForTimeout(120);
      await (await page.$('#stage')).screenshot({ path: `${out}skill-${kit}-${ability}-${tag}.png` });
    }
  }
}
await page.goto('file://' + src + '/class-upgrades.html');
await page.waitForFunction(() => document.documentElement.dataset.renderer === 'webgl', null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(800);
await page.screenshot({ path: out + 'class-upgrades-page.png', fullPage: true });
const roles = await page.$$eval('#roles button', b => b.map(x => Object.values(x.dataset)[0]));
console.log('roles', roles);
for (const role of roles) {
  await page.click(`#roles button >> nth=${roles.indexOf(role)}`);
  await page.waitForTimeout(300);
  const stage = await page.$('#class-stage') ?? await page.$('#vector-stage');
  await stage.screenshot({ path: `${out}class-${role}.png` });
}
await browser.close();
