// From the repository root: node --experimental-strip-types studies/first-land/capture.ts
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import type { Frame } from './exposure.ts';
import { startSession } from '../../scripts/readme-media/capture-session.mjs';

declare global {
  interface Window { showLand: (name: Frame, seconds: number, warm?: boolean) => void; }
}
const here = new URL('./', import.meta.url);
const session = await startSession();
const frames = await mkdtemp(join(tmpdir(), 'midgard-formation-'));
async function open(width: number, height: number, settled = false): Promise<Page> {
  const page = await session.page(width, height);
  await page.evaluate(async ({ width, height, settled }) => {
    const { exposure } = await import('/studies/first-land/exposure.ts');
    window.showLand = await exposure(width, height, settled);
  }, { width, height, settled });
  return page;
}
try {
  const page = await open(1600, 900);
  for (const name of ['world', 'skull', 'ice', 'rib', 'fire', 'shore'] as const) {
    await page.evaluate((name: Frame) => window.showLand(name, 3, true), name);
    await page.screenshot({ path: fileURLToPath(new URL(name + '.jpg', here)), quality: 92 });
  }
  await page.context().close();
  // The last creation beat of the opening uses the same world as a newly started game.
  const opening = await open(2560, 1440);
  await opening.evaluate(() => window.showLand('world', 3, true));
  await opening.screenshot({ path: fileURLToPath(new URL('../../public/assets/saga/midgard.jpg', here)), quality: 90 });
  await opening.context().close();
  const fps = 15;
  for (const name of ['fire', 'hearth'] as const) {
    const motion = await open(960, 540, name === 'hearth');
    for (let i = 0; i < 5 * fps; i++) {
      await motion.evaluate(({ i, fps, name }) => window.showLand(name, 3 + i / fps, i === 0), { i, fps, name });
      await motion.screenshot({ path: join(frames, String(i).padStart(3, '0') + '.png') });
      if (name === 'hearth' && i === 14)
        await motion.screenshot({ path: fileURLToPath(new URL('hearth.jpg', here)), quality: 92 });
    }
    await motion.context().close();
    // Use the village study's VP8 profile for playback in Firefox and WebGL Chromium.
    const movie = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps),
      '-i', join(frames, '%03d.png'), '-an', '-c:v', 'libvpx', '-quality', 'good', '-threads', '2',
      '-b:v', '500k', '-crf', '8', '-g', String(fps), '-auto-alt-ref', '0', '-pix_fmt', 'yuv420p', fileURLToPath(new URL(name + '.webm', here))], { encoding: 'utf8' });
    if (movie.status !== 0) throw new Error(movie.error?.message ?? movie.stderr);
  }
  if (session.errors.length) throw new Error(session.errors.join('\n'));
} finally {
  await session.close();
  await rm(frames, { recursive: true, force: true });
}
