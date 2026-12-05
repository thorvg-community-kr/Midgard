import { spawnSync } from 'node:child_process';
import { renameSync, existsSync, unlinkSync } from 'node:fs';
import { mkdir, open, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

// Two seconds is the encoder's keyframe interval. Each finished block can survive a stopped browser.
export async function fullRecordingCache(scratch, work, take, fps, frames) {
  const digest = createHash('sha256').update(fps + '/' + frames);
  const root = new URL('../../', import.meta.url);
  for (const args of [
    ['rev-parse', 'HEAD'],
    ['diff', '--no-ext-diff', '--binary', 'HEAD', '--', 'apps/web', 'packages'],
  ]) {
    const state = spawnSync('git', args, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
    if (state.status === 0) digest.update(state.stdout);
  }
  for (const path of [
    join(take, 'run.json'),
    join(take, 'inputs.json'),
    new URL('./frames.mjs', import.meta.url),
    new URL('./session.mjs', import.meta.url),
  ])
    digest.update(await readFile(path));
  const dir = join(scratch, 'full-' + digest.digest('hex').slice(0, 20));
  await mkdir(dir, { recursive: true });
  const group = fps * 2;
  const endOf = (frame) => Math.min(frames, frame - (frame % group) + group);
  const name = (start) =>
    String(start).padStart(8, '0') + '-' + String(endOf(start)).padStart(8, '0') + '.h264';
  const existing = new Set(await readdir(dir));
  let ready = 0;
  while (ready < frames && existing.has(name(ready))) ready = endOf(ready);
  console.log('Continuous frame cache', dir, 'resuming at', ready, 'of', frames);
  return {
    ready,
    endOf,
    has(frame) {
      return existing.has(name(frame - (frame % group)));
    },
    async save(end, chunks) {
      const start = Math.floor((end - 1) / group) * group;
      if (!chunks.length || end !== endOf(start)) throw Error('Incomplete continuous frame block');
      const target = name(start),
        staged = join(work, target + '.partial');
      await writeFile(staged, Buffer.concat(chunks));
      await rename(staged, join(dir, target));
      existing.add(target);
    },
    async assemble(raw) {
      const f = await open(raw, 'w');
      try {
        for (let start = 0; start < frames; start = endOf(start))
          await f.writeFile(await readFile(join(dir, name(start))));
      } finally {
        await f.close();
      }
    },
  };
}

// Reuse only independently decodable groups from a photographically identical input take.
export async function reusePhotographs(cache, take, photographed) {
  const [original, source] = await Promise.all(
    [take, photographed].map(async (dir) => ({
      run: JSON.parse(await readFile(join(dir, 'run.json'), 'utf8')),
      inputs: await readFile(join(dir, 'inputs.json')),
    })),
  );
  if (
    !original.inputs.equals(source.inputs) ||
    !source.run.won ||
    ['seed', 'from', 'fps', 'driver', 'clockBase', 'duration'].some(
      (key) => original.run[key] !== source.run[key],
    ) ||
    JSON.stringify(original.run.samples) !== JSON.stringify(source.run.samples)
  )
    throw Error('These photographs belong to a different input take');
  const ranges = JSON.parse(await readFile(join(photographed, 'ranges.json'), 'utf8'));
  const raw = join(photographed, 'capture.h264');
  const probe = spawnSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-f',
      'h264',
      '-show_packets',
      '-show_entries',
      'packet=pos,size,flags',
      '-of',
      'json',
      raw,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (probe.error || probe.status) throw probe.error ?? Error(probe.stderr);
  const packets = JSON.parse(probe.stdout).packets;
  if (packets.length !== ranges.reduce((sum, [a, b]) => sum + b - a, 0))
    throw Error('Incomplete photographed source');
  const file = await open(raw, 'r'),
    group = 2 * original.run.fps;
  let flat = 0,
    imported = 0;
  try {
    for (const [a, b] of ranges) {
      for (let start = Math.ceil(a / group) * group; start < b; start += group) {
        const end = cache.endOf(start);
        if (end > b || cache.has(start)) continue;
        const first = packets[flat + start - a],
          last = packets[flat + end - a - 1];
        if (!first.flags.includes('K')) continue;
        const at = Number(first.pos);
        const bytes = Buffer.allocUnsafe(Number(last.pos) + Number(last.size) - at);
        let n = 0;
        while (n < bytes.length) {
          const { bytesRead } = await file.read(bytes, n, bytes.length - n, at + n);
          if (!bytesRead) throw Error('Truncated native picture group');
          n += bytesRead;
        }
        await cache.save(end, [bytes]);
        imported += end - start;
      }
      flat += b - a;
    }
  } finally {
    await file.close();
  }
  console.log('Reused', imported, 'exact native frames');
}

/** Annex B carries no frame timestamps. Set the input and output rates so ffmpeg ignores the codec's timing guess. */
export function muxH264(raw, target, fps, frames) {
  const staged = target + '.' + process.pid + '.partial.mp4';
  try {
    const ff = spawnSync(
      'ffmpeg',
      [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-r',
        String(fps),
        '-i',
        raw,
        '-map',
        '0:v:0',
        '-c:v',
        'copy',
        '-r',
        String(fps),
        '-an',
        '-movflags',
        '+faststart',
        staged,
      ],
      { stdio: 'inherit' },
    );
    if (ff.error || ff.status) throw ff.error ?? Error('ffmpeg exited ' + ff.status);
    const probe = spawnSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,width,height,avg_frame_rate,nb_frames',
        '-of',
        'json',
        staged,
      ],
      { encoding: 'utf8' },
    );
    if (probe.error || probe.status) throw probe.error ?? Error(probe.stderr);
    const streams = JSON.parse(probe.stdout).streams,
      s = streams[0];
    const [n, d] = s.avg_frame_rate.split('/').map(Number);
    if (
      streams.length !== 1 ||
      s.codec_name !== 'h264' ||
      s.width !== 1920 ||
      s.height !== 1080 ||
      n / d !== fps ||
      Number(s.nb_frames) !== frames
    )
      throw Error('Encoded stream does not match the capture ' + JSON.stringify(s));
    renameSync(staged, target);
  } finally {
    if (existsSync(staged)) unlinkSync(staged);
  }
}
