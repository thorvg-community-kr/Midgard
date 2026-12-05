// Cut from the encoded continuous take. Markers use video time, including pauses, rather than the town's clock.
import { readFile, writeFile, mkdtemp, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { scratch } from './session.mjs';
import { muxH264 } from './media.mjs';

function ff(args) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', ...args], {
    stdio: 'inherit',
  });
  if (r.error || r.status) throw r.error ?? Error('ffmpeg exited ' + r.status);
}
export async function readEdit(file, run) {
  const plan = JSON.parse(await readFile(file, 'utf8'));
  if (
    plan.seed !== run.seed ||
    plan.from !== run.from ||
    plan.fps !== run.fps ||
    plan.duration !== run.duration
  )
    throw Error('The edit belongs to a different campaign');
  let previous = 0;
  for (const clip of plan.clips) {
    if (
      !Number.isFinite(clip.start) ||
      !Number.isFinite(clip.end) ||
      clip.start < previous ||
      clip.end <= clip.start ||
      clip.end > run.duration
    )
      throw Error('Invalid chronological frame range in the edit');
    previous = clip.end;
  }
  if (
    !plan.clips.length ||
    !Array.isArray(plan.stills) ||
    plan.stills.some(
      ([name, t]) => !/^[a-z0-9-]+$/.test(name) || !Number.isFinite(t) || t < 0 || t >= run.duration,
    )
  )
    throw Error('Invalid still or empty edit');
  return { clips: plan.clips.map(({ label, start, end }) => ({ label, start, end })), stills: plan.stills };
}
export async function saveEdit(file, run, plan) {
  const { seed, from, fps, duration } = run;
  await writeFile(file, JSON.stringify({ seed, from, fps, duration, ...plan }, null, 2));
}
export function dayNinePreview(run) {
  if (!run.won || run.from !== 9) throw Error('The day-nine preview requires a winning day-select rehearsal');
  return surtrShots(run);
}
function mergeCuts(clips) {
  const ordered = [];
  for (const shot of [...clips].sort((a, b) => a.start - b.start)) {
    const prev = ordered.at(-1);
    if (prev && shot.start - prev.end < 0.35) {
      prev.end = Math.max(prev.end, shot.end);
      prev.label += ' / ' + shot.label;
    } else ordered.push({ ...shot });
  }
  return ordered;
}
function surtrShots(run) {
  const at = (type, predicate = () => true) => run.markers.find((m) => m.type === type && predicate(m))?.t;
  const arrives = at('boss-in-view', (m) => m.day === 9),
    line = at('line', (m) => m.day === 9 && m.visible),
    falls = at('boss-fall', (m) => m.day === 9),
    ending = at('ending');
  if (![arrives, line, falls, ending].every(Number.isFinite))
    throw Error('Day-nine preview is missing a boss or ending event');
  const clips = [
    { label: 'Surtr arrives', start: arrives - 1.5, end: arrives + 4.5 },
    { label: 'Surtr marks the shore', start: line - 0.9, end: line + 4.4 },
    { label: 'The fighting line', start: falls - 17.5, end: falls - 10 },
    { label: 'Surtr falls and the ending plays', start: falls - 4, end: run.duration },
  ];
  return {
    clips: mergeCuts(clips),
    stills: [
      ['day-9-preview-surtr', line + 0.32],
      ['day-9-preview-victory', run.duration - 1],
    ],
  };
}
export function editPlan(run) {
  if (run.from === 9) return dayNinePreview(run);
  if (run.from > 1) {
    const clips = [],
      stills = [];
    for (let day = run.from; day <= 9; day++) {
      const phase = run.markers.find((m) => m.type === 'phase' && m.day === day && m.phase === 'round'),
        fight = run.samples
          .filter((s) => s.day === day && s.phase === 'round' && s.odinInView)
          .sort((a, b) => b.visible - a.visible)[0];
      if (phase) clips.push({ label: 'Day ' + day, start: Math.max(0, phase.t - 1), end: phase.t + 3.2 });
      if (fight) {
        clips.push({ label: 'Defending the shore', start: fight.t - 4, end: fight.t + 5 });
        stills.push(['from-day-' + run.from + '-battle-' + day, fight.t]);
      }
    }
    clips.push(...surtrShots(run).clips);
    return { clips: mergeCuts(clips), stills };
  }
  const spans = [],
    marks = run.markers;
  const event = (type, pred = () => true) => marks.find((m) => m.type === type && pred(m));
  const add = (label, t, before, after) => {
    if (!Number.isFinite(t)) throw Error('Missing shot: ' + label);
    spans.push({ label, start: Math.max(0, t - before), end: Math.min(run.duration, t + after) });
  };
  const day = (n) => event('phase', (m) => m.day === n && m.phase === 'round')?.t;
  const band = (first, last) => {
    const filmed = event('filmed-melee', (m) => m.day >= first && m.day <= last);
    if (filmed) return filmed.t;
    const eligible = run.samples.filter(
      (s) =>
        s.day >= first && s.day <= last && s.phase === 'round' && !s.boss && s.visible >= 3 && s.odinInView,
    );
    // Prefer a sustained visible exchange, reading the kills either side of each candidate.
    const score = (s) => {
      const window = eligible.filter((h) => Math.abs(h.t - s.t) < 5.5);
      const delta = window.at(-1).kills - window[0].kills;
      const shown = window.reduce((a, h) => a + h.visible, 0) / window.length;
      const cards = marks.some((m) => m.type === 'card' && Math.abs(m.t - s.t) < 6);
      return delta * 2 + Math.min(22, shown) - Number(cards) * 30;
    };
    return [...eligible].sort((a, b) => score(b) - score(a))[0]?.t;
  };
  const life = event('first-life')?.t,
    tent = event('stake', (m) => m.name === 'Tent')?.t,
    shelter = event('built', (m) => m.name === 'Tent')?.t,
    formation = event('formation'),
    merge = event('merge', (m) => m.visible)?.t,
    level = event('card', (m) => m.kind === 'level' && m.day >= 1)?.t,
    frost = band(4, 5),
    fire = band(7, 8),
    line = event('line', (m) => m.visible)?.t,
    ending = event('ending')?.t;
  // Leave the newborn's name visible before the native first-use tooltip opens beside it.
  add('Give life', life, 4.2, 0.3);
  add('Stake the first tent', tent, 3.8, 2);
  add('First tent stands', shelter, 1.6, 2.5);
  add(
    'Draw the formation',
    formation?.start,
    0.35,
    Math.min(10, (formation?.t ?? 0) - (formation?.start ?? 0) + 0.75),
  );
  add('First battle day', day(1), 1.1, 3.4);
  for (const n of [2, 3, 5, 6, 8]) {
    const t = day(n),
      f = Math.round(t * run.fps);
    const filmed = run.photographed?.some(([a, b]) => a <= f && b >= f + 2 * run.fps);
    if (filmed || !event('filmed-melee')) add('Day ' + n, t, 0.25, 2.4);
  }
  add('Ymir’s remnant', band(1, 2), 5, 7.5);
  add('Choose a level card', level, 2.8, 1.7);
  add('Tree children merge', merge, 2.4, 4.1);
  add('First giant arrives', event('boss-in-view', (m) => m.day === 3)?.t, 1.1, 5.8);
  add('First giant falls', event('boss-fall', (m) => m.day === 3)?.t, 3.1, 3.5);
  for (const [i, m] of marks
    .filter((m) => m.type === 'card' && m.kind === 'aesir')
    .slice(0, 2)
    .entries())
    add('The Æsir answer ' + (i + 1), m.t, 2.6, 1.6);
  add('Frost arrives', day(4), 1, 3.3);
  add('Frost melee', frost, 6.2, 8.2);
  add('The frost boss falls', event('boss-fall', (m) => m.day === 6)?.t, 2.7, 2.5);
  add('Muspell arrives', day(7), 0.8, 3.4);
  add('Muspell melee', fire, 6.2, 8.8);
  add('Day nine', day(9), 0.7, 3.3);
  add('Surtr arrives', event('boss-in-view', (m) => m.day === 9)?.t, 1.3, 4.7);
  add('Surtr lays the line of fire', line, 1.4, 4.4);
  add('Surtr falls', event('boss-fall', (m) => m.day === 9)?.t, 3, 2.3);
  add('The age of humans and Victory', ending, 0.5, 20);
  let clips = mergeCuts(spans),
    duration = () => clips.reduce((n, c) => n + c.end - c.start, 0);
  for (const m of marks.filter(
    (m) =>
      m.type === 'home/upgrade' || (m.type === 'stake' && ['Watchtower', 'TrainingYard'].includes(m.name)),
  )) {
    if (duration() >= 136) break;
    add(m.name ?? m.type, m.t, 3.2, 3.5);
    clips = mergeCuts(spans);
  }
  if (duration() < 120 || duration() > 180)
    throw Error('Review the highlight selection, duration ' + duration());
  return {
    clips,
    stills: [
      ['first-life', life + 0.16],
      ['formation', formation.start + (formation.t - formation.start) * 0.65],
      ['frost', frost],
      ['surtr-line', line + 0.32],
      ['victory', run.duration - 1.2],
    ],
  };
}
export async function cut(source, run, fps, out, work, stem = 'highlight', plan = editPlan(run)) {
  const { clips, stills } = plan;
  const dir = await mkdtemp(join(work, 'cut-')),
    list = [];
  let frames = 0;
  for (const [i, c] of clips.entries()) {
    const file = 'clip-' + String(i).padStart(2, '0') + '.mp4',
      start = Math.round(c.start * fps) / fps;
    const count = Math.max(1, Math.round(c.end * fps) - Math.round(c.start * fps));
    ff([
      '-ss',
      String(start),
      '-i',
      c.source ?? source,
      '-frames:v',
      String(count),
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '17',
      '-bf',
      '0',
      '-pix_fmt',
      'yuv420p',
      join(dir, file),
    ]);
    frames += count;
    list.push("file '" + file + "'");
  }
  await writeFile(join(dir, 'list.txt'), list.join('\n') + '\n');
  const joined = join(dir, 'joined.h264');
  ff([
    '-f',
    'concat',
    '-safe',
    '1',
    '-i',
    join(dir, 'list.txt'),
    '-c:v',
    'copy',
    '-bsf:v',
    'h264_mp4toannexb',
    '-f',
    'h264',
    joined,
  ]);
  muxH264(joined, join(out, stem + '.mp4'), fps, frames);
  await writeFile(join(work, 'edit.json'), JSON.stringify(clips, null, 2));
  for (const [name, at] of stills) {
    ff(['-ss', String(at), '-i', source, '-frames:v', '1', '-update', '1', join(out, name + '.png')]);
  }
  console.log(
    'Highlight',
    clips.reduce((n, c) => n + c.end - c.start, 0).toFixed(1),
    'seconds from',
    clips.length,
    'clips',
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const i = process.argv.indexOf('--out'),
    out = resolve(i < 0 ? '/home/soon/Videos/midgard-demo' : process.argv[i + 1]);
  const run = JSON.parse(await readFile(join(out, 'full.json'), 'utf8'));
  await mkdir(scratch, { recursive: true });
  const edit = process.argv.indexOf('--edit');
  await cut(
    join(out, 'full.mp4'),
    run,
    run.fps,
    out,
    scratch,
    'highlight',
    edit < 0 ? editPlan(run) : await readEdit(process.argv[edit + 1], run),
  );
}
