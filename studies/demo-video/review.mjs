// Sample frame zero, the requested intervals and the final frame from each delivered file.
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { scratch } from './session.mjs';

const args = process.argv.slice(2),
  at = args.indexOf('--out');
const out = resolve(at < 0 ? '/home/soon/Videos/midgard-demo' : args[at + 1]);
const only = args.indexOf('--only'),
  names = only < 0 ? ['full', 'highlight'] : [args[only + 1]];
if (names.some((k) => !k || !/^[a-z0-9-]+$/.test(k)))
  throw Error('Pass the media filename without its extension');
const review = join(scratch, 'review');
await mkdir(review, { recursive: true });
function command(name, argv) {
  const result = spawnSync(name, argv, { encoding: 'utf8' });
  if (result.error || result.status) throw result.error ?? Error(result.stderr);
  return result.stdout;
}
const summary = {};
for (const stem of names) {
  const interval = stem === 'full' ? 60 : 10;
  const file = join(out, stem + '.mp4');
  const meta = JSON.parse(
    command('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]),
  );
  const s = meta.streams[0],
    duration = Number(meta.format.duration),
    [n, d] = s.avg_frame_rate.split('/').map(Number);
  if (
    meta.streams.length !== 1 ||
    s.codec_name !== 'h264' ||
    s.width !== 1920 ||
    s.height !== 1080 ||
    ![30, 60].includes(n / d)
  )
    throw Error('Unexpected delivery format for ' + file);
  if (stem === 'highlight' && (duration < 120 || duration > 180))
    throw Error('Unexpected highlight duration');
  const times = Array.from({ length: Math.ceil(duration / interval) }, (_, i) => i * interval);
  times.push(Math.max(0, duration - 0.25));
  const images = [];
  for (const [i, t] of times.entries()) {
    const fileName = stem + '-' + String(i).padStart(3, '0') + '.jpg',
      label = Math.floor(t / 60) + 'm ' + String(Math.floor(t % 60)).padStart(2, '0') + 's';
    command('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-ss',
      String(t),
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      "scale=480:270,drawtext=fontfile=/usr/share/fonts/TTF/DejaVuSans.ttf:text='" +
        label +
        "':x=7:y=6:fontsize=15:fontcolor=white:box=1:boxcolor=black@0.8:boxborderw=3",
      '-q:v',
      '2',
      join(review, fileName),
    ]);
    images.push(fileName);
  }
  for (let i = 0; i < images.length; i += 9) {
    const list = join(review, stem + '-sheet-' + i + '.txt');
    await writeFile(
      list,
      images
        .slice(i, i + 9)
        .map((name) => "file '" + name + "'")
        .join('\n') + '\n',
    );
    command('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'concat',
      '-safe',
      '1',
      '-i',
      list,
      '-vf',
      'tile=3x3:padding=3:margin=3',
      '-frames:v',
      '1',
      '-update',
      '1',
      join(review, stem + '-sheet-' + i + '.jpg'),
    ]);
  }
  summary[stem] = {
    seconds: duration,
    bytes: Number(meta.format.size),
    fps: n / d,
    frames: s.nb_frames,
    samples: times,
  };
}
console.log(JSON.stringify(summary, null, 2));
await writeFile(
  join(review, only < 0 ? 'media.json' : names[0] + '-media.json'),
  JSON.stringify(summary, null, 2),
);
