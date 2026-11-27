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
async function open(width: number, height: number): Promise<Page> {
  const page = await session.page(width, height);
  await page.evaluate(async ({ width, height }) => {
    const { exposure } = await import('/studies/first-land/exposure.ts');
    window.showLand = await exposure(width, height);
  }, { width, height });
  return page;
}
try {
  const page = await open(1600, 900);
  for (const name of ['world', 'ice', 'rib', 'fire', 'shore'] as const) {
    await page.evaluate((name: Frame) => window.showLand(name, 3, true), name);
    await page.screenshot({ path: fileURLToPath(new URL(name + '.jpg', here)), quality: 92 });
  }
  await page.context().close();
  // The last creation beat of the opening uses the same world as a newly started game.
  const opening = await open(2560, 1440);
  await opening.evaluate(() => window.showLand('world', 3, true));
  await opening.screenshot({ path: fileURLToPath(new URL('../../public/assets/saga/midgard.jpg', here)), quality: 90 });
  await opening.context().close();
  const motion = await open(960, 540);
  const fps = 15;
  for (let i = 0; i < 5 * fps; i++) {
    await motion.evaluate(({ i, fps }) => window.showLand('fire', 3 + i / fps, i === 0), { i, fps });
    await motion.screenshot({ path: join(frames, String(i).padStart(3, '0') + '.png') });
  }
  const movie = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps),
    '-i', join(frames, '%03d.png'), '-an', '-c:v', 'libvpx-vp9', '-row-mt', '1', '-threads', '3',
    '-b:v', '0', '-crf', '32', '-pix_fmt', 'yuv420p', fileURLToPath(new URL('fire.webm', here))], { encoding: 'utf8' });
  if (movie.status !== 0) throw new Error(movie.error?.message ?? movie.stderr);
  if (session.errors.length) throw new Error(session.errors.join('\n'));
} finally {
  await session.close();
  await rm(frames, { recursive: true, force: true });
}
