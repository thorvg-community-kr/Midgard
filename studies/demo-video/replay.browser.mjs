// Re-photograph the exact trusted inputs of a completed take. Empty stretches can be simulated
// between highlight shots. A replay must reach the original kill count, level, room and outcome.
import { access, mkdir, mkdtemp, open, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fullRecordingCache, muxH264, reusePhotographs } from './media.mjs';
import { editPlan, dayNinePreview, readEdit } from './highlight.mjs';
import { openGame, scratch } from './session.mjs';
import { liveShots, mapToShotSource } from './shots.mjs';

const args = process.argv.slice(2),
  value = (key, fallback) => (args.includes(key) ? args[args.indexOf(key) + 1] : fallback);
if (!args.includes('--take')) throw Error('Pass --take with a completed capture directory');
const take = resolve(value('--take')),
  out = resolve(value('--out', '/home/soon/Videos/midgard-demo'));
const run = JSON.parse(await readFile(join(take, 'run.json'), 'utf8'));
const inputs = JSON.parse(await readFile(join(take, 'inputs.json'), 'utf8'));
const check = args.includes('--check'),
  full = args.includes('--full');
const preview = args.includes('--day-nine-preview');
const verifyOutcome = args.includes('--verify-outcome');
const editFile = value('--edit');
const dayCards = args.includes('--day-cards')
  ? [...new Set((value('--day-cards') ?? '').split(',').map(Number))].sort((a, b) => a - b)
  : null;
if (
  dayCards &&
  (run.from !== 1 || check || full || preview || dayCards.some((d) => !Number.isInteger(d) || d < 1 || d > 9))
)
  throw Error('Use --day-cards with a comma-separated list of battle days from a fresh campaign tape');
if (!check && ![30, 60].includes(run.fps)) throw Error('A video delivery needs a 30 or 60 fps input take');
let stopping = false;
process.once('SIGINT', () => {
  stopping = true;
});
process.once('SIGTERM', () => {
  stopping = true;
});
const compare = Number(value('--compare-day', 0));
if (compare && (!check || !Number.isInteger(compare) || compare < 1 || compare > 9))
  throw Error('Use --compare-day 1 through 9 with --check');
if (!check && !run.won) throw Error('A delivery replay requires a winning take');
if (!check && run.from !== 1 && !preview) throw Error('A campaign edit must start from a fresh game');
if (preview && full) throw Error('Choose the separate day-nine preview or the complete campaign');
if (verifyOutcome && !check && !preview) throw Error('An outcome-only recording requires --day-nine-preview');
if (editFile && (check || full || preview || dayCards))
  throw Error('Use --edit for a standalone campaign highlight');
const followPreview = preview && verifyOutcome && !check;
const cardShots = dayCards?.map((day) => {
  const start = run.markers.find((m) => m.type === 'phase' && m.phase === 'round' && m.day === day)?.t;
  if (!Number.isFinite(start)) throw Error('Missing dawn for day ' + day);
  return { label: 'Day ' + day, start: start - 0.25, end: start + 2.4 };
});
const plan = editFile
  ? await readEdit(editFile, run)
  : cardShots
    ? { clips: cardShots, stills: [] }
    : check || full || followPreview
      ? { clips: [], stills: [] }
      : preview
        ? dayNinePreview(run)
        : editPlan(run);
const fps = run.fps,
  length = Math.round(run.duration * fps);
const shots = followPreview ? liveShots(fps, 9) : null;
let actualPlan;
const stills = new Map(plan.stills.map(([name, at]) => [Math.round(at * fps), name]));
await mkdir(scratch, { recursive: true });
const work = await mkdtemp(join(scratch, 'replay-'));
console.log('Replay directory', work);
const cache = full && !check ? await fullRecordingCache(scratch, work, take, fps, length) : null;
if (args.includes('--reuse-photographs')) {
  if (!cache) throw Error('Use --reuse-photographs with --full');
  await reusePhotographs(cache, take, resolve(value('--reuse-photographs')));
}
const spans = full
  ? [[cache?.ready ?? 0, length]]
  : plan.clips.map((c) => [Math.round(c.start * fps), Math.round(c.end * fps)]);
const media = join(work, 'replay.h264'),
  buttons = ['left', 'middle', 'right'];
await openGame(
  run.seed,
  run.from,
  work,
  async (page) => {
    await page.evaluate(
      async ({ fps, encode }) => {
        const { makeCapture } = await import('/studies/demo-video/frames.mjs');
        const { observe } = await import('/studies/demo-video/observe.mjs');
        window.demoCapture = makeCapture(fps, encode);
        window.pilot = observe();
      },
      { fps, encode: !check },
    );
    const file = cache ? null : await open(media, 'w');
    const block = [];
    const store = async (data) => {
      if (!data) return;
      const bytes = Buffer.from(data, 'base64');
      if (cache) block.push(bytes);
      else await file.writeFile(bytes);
    };
    let frame = 0,
      input = 0,
      clip = 0;
    let nextStopCheck = 0;
    const checkpoints = [];
    const period = Number(value('--check-every', 60));
    let nextMinute = period;
    for (const s of run.samples)
      if (s.t >= nextMinute && s.phase !== 'dawn') {
        checkpoints.push([Math.round(s.t * fps), s]);
        nextMinute += period;
      }
    let checkpoint = 0,
      nextEvidence = 0,
      mismatches = 0;
    const witnessed = {
      days: [],
      lines: [],
      surtrArrived: null,
      surtrFell: null,
      ending: null,
      victory: null,
      midFight: null,
    };
    let surtrMax = 0;
    let losses = 0,
      bossSeen = false,
      bossFell = false,
      compareAt = 0;
    async function dispatch(e) {
      const [, type, x, y, button] = e;
      if (type === 'present') return page.evaluate(() => demoCapture.sync());
      if (type === 'pointermove') return page.mouse.move(x, y);
      if (type === 'wheel') return page.mouse.wheel(x, y);
      if (type === 'keydown') return page.keyboard.down(x);
      if (type === 'keyup') return page.keyboard.up(x);
      if (type === 'pointerdown') {
        // Pointer-down uses the silhouette of the most recently presented world.
        if (!run.captureMode) await page.evaluate(() => goldfantasy.host.render(demoNow));
        await page.mouse.move(x, y);
        return page.mouse.down({ button: buttons[button] });
      }
      if (type === 'pointerup') return page.mouse.up({ button: buttons[button] });
      throw Error('Unexpected input ' + type);
    }
    try {
      while (frame < length) {
        if (Date.now() >= nextStopCheck) {
          nextStopCheck = Date.now() + 2000;
          if (
            await access(join(work, 'STOP')).then(
              () => true,
              () => false,
            )
          )
            stopping = true;
        }
        if (stopping) throw Error('Replay stopped by request');
        if (verifyOutcome && frame >= nextEvidence) {
          nextEvidence = frame + Math.ceil(fps / 2);
          const s = await page.evaluate(() => pilot.snapshot(true)),
            day = s.round?.round ?? 0,
            t = frame / fps;
          shots?.watch(s, day, t);
          if (s.round?.phase === 'round' && !witnessed.days.includes(day)) witnessed.days.push(day);
          if (day === 9) {
            if (s.boss?.name === 'Surtr') {
              surtrMax = Math.max(surtrMax, s.boss.hp);
              if (s.boss.visible && witnessed.surtrArrived == null) {
                witnessed.surtrArrived = t;
                shots?.mark({ type: 'boss-in-view', t, day });
              }
              if (s.boss.visible && s.boss.hp < surtrMax * 0.65) witnessed.midFight ??= t;
            }
            if (witnessed.surtrArrived != null && !s.boss && witnessed.surtrFell == null) {
              witnessed.surtrFell = t;
              shots?.mark({ type: 'boss-fall', t, day });
            }
            for (const e of s.events)
              if (e.type === 'line' && e.visible) {
                witnessed.lines.push(t);
                shots?.mark({ ...e, t, day });
              }
            if (s.ending >= 0 && witnessed.ending == null) {
              witnessed.ending = t;
              shots?.mark({ type: 'ending', t, day });
            }
            if (s.ending >= 15 && s.end === 'Won') witnessed.victory ??= t;
          }
        }
        if (compare && frame >= compareAt) {
          compareAt = frame + fps;
          const s = await page.evaluate(() => pilot.snapshot(true)),
            day = s.round?.round ?? 0;
          if (day === compare) {
            losses += s.events.filter((e) => e.type === 'loss').length;
            if (s.boss) bossSeen = true;
            else if (bossSeen) bossFell = true;
          }
          if (day > compare || (day === compare && s.round.phase === 'night') || s.end === 'Fallen') {
            console.log(
              'Balance comparison',
              JSON.stringify({
                day,
                phase: s.round?.phase,
                end: s.end,
                bossFell,
                losses,
                seconds: frame / fps,
                kills: s.kills,
                hp: s.hp,
                wood: s.wood,
                stone: s.stone,
                kids: s.kids,
              }),
            );
            return;
          }
        }
        if (checkpoints[checkpoint]?.[0] === frame) {
          const expected = checkpoints[checkpoint++][1],
            at = await page.evaluate(() => pilot.snapshot(false));
          if (
            (!compare || expected.day < compare) &&
            (at.kills !== expected.kills ||
              at.level !== expected.level ||
              (at.round?.round ?? 0) !== expected.day ||
              Math.abs(at.time - expected.sim) > 0.1)
          ) {
            const delta =
              'Replay diverged at ' +
              expected.t +
              ' seconds ' +
              JSON.stringify({
                actual: [
                  at.kills,
                  at.level,
                  at.round?.round ?? 0,
                  at.time,
                  at.odin,
                  at.kids,
                  at.hp,
                  at.boss?.hp,
                ],
                source: [
                  expected.kills,
                  expected.level,
                  expected.day,
                  expected.sim,
                  expected.position,
                  expected.kids,
                  expected.hp,
                  expected.bossHP,
                ],
              });
            if (!verifyOutcome) throw Error(delta);
            if (++mismatches <= 3) console.log(delta);
          }
          if (full && !check) {
            const progress = {
              frame,
              totalFrames: length,
              seconds: frame / fps,
              day: expected.day,
              kills: at.kills,
            };
            await writeFile(join(work, 'progress.json'), JSON.stringify(progress));
            console.log('Full recording', JSON.stringify(progress));
          }
        }
        while (input < inputs.length && inputs[input][0] === frame) await dispatch(inputs[input++]);
        while (clip < spans.length && frame >= spans[clip][1]) clip++;
        const span = spans[clip],
          remaining = shots?.remaining(frame) ?? 0,
          show = cache
            ? !cache.has(frame)
            : shots
              ? remaining > 0
              : !!span && frame >= span[0] && frame < span[1];
        if (stills.has(frame)) {
          const png = await page.evaluate(() => demoCapture.still(true));
          await writeFile(join(work, stills.get(frame) + '.png'), Buffer.from(png, 'base64'));
        }
        const nextStill = [...stills.keys()].find((t) => t > frame) ?? length;
        const stop = Math.min(
          length,
          inputs[input]?.[0] ?? length,
          cache
            ? cache.endOf(frame)
            : shots
              ? show
                ? frame + remaining
                : length
              : show
                ? span[1]
                : (span?.[0] ?? length),
          nextStill,
          checkpoints[checkpoint]?.[0] ?? length,
          verifyOutcome ? nextEvidence : length,
          frame + 30,
        );
        const fast = run.captureMode ? run.captureMode !== 'continuous' : !show;
        const batch = await page.evaluate(
          ([count, fast, show]) => demoCapture.advance(count, fast, show),
          [stop - frame, fast, show],
        );
        if (batch.normal)
          throw Error('Replay reached dawn before the recorded speed input at frame ' + frame);
        if (shots && show) shots.keep(frame, batch.drew);
        await store(batch.data);
        frame += batch.drew;
        if (cache && show && frame === cache.endOf(frame - 1)) {
          await store(await page.evaluate(() => demoCapture.flush()));
          await cache.save(frame, block);
          block.length = 0;
        }
      }
      await store(await page.evaluate(() => demoCapture.finish()));
      const last = await page.evaluate(() => pilot.snapshot(false)),
        original = run.samples.at(-1);
      if (verifyOutcome) {
        console.log(
          'Witnessed campaign',
          JSON.stringify({ ...witnessed, final: last.end, level: last.level, kills: last.kills, mismatches }),
        );
        await writeFile(join(work, 'witness.json'), JSON.stringify(witnessed, null, 2));
        if (shots) await writeFile(join(work, 'ranges.json'), JSON.stringify(shots.ranges));
        const required = Array.from({ length: 10 - run.from }, (_, i) => run.from + i);
        if (
          last.end !== 'Won' ||
          required.some((day) => !witnessed.days.includes(day)) ||
          !witnessed.lines.length ||
          [witnessed.surtrArrived, witnessed.surtrFell, witnessed.ending, witnessed.victory].some(
            (t) => t == null,
          )
        )
          throw Error('The replay did not independently reach the Victory sheet');
        if (shots) {
          const w = witnessed,
            line = w.lines[0],
            end = Math.min(frame / fps, w.victory + 4);
          actualPlan = mapToShotSource(
            {
              clips: [
                { label: 'Surtr arrives', start: w.surtrArrived, end: w.surtrArrived + 5.5 },
                { label: 'Surtr marks the shore', start: line, end: line + 5 },
                ...(w.midFight == null
                  ? []
                  : [{ label: 'The fighting line', start: w.midFight + 1, end: w.midFight + 7.5 }]),
                { label: 'Surtr falls and the ending plays', start: w.surtrFell - 3.5, end },
              ]
                .sort((a, b) => a.start - b.start)
                .filter((c, i, list) => i === 0 || c.end > list[i - 1].end)
                .map((c, i, list) => ({ ...c, start: i ? Math.max(c.start, list[i - 1].end) : c.start })),
              stills: [
                ['day-9-preview-surtr', line + 0.26],
                ['day-9-preview-victory', end - 0.8],
              ],
            },
            shots.ranges,
            fps,
          );
        } else if (!check && !full) {
          const shown = (t) => spans.some(([a, b]) => t * fps >= a && t * fps < b);
          if (
            !witnessed.lines.some(shown) ||
            ![witnessed.surtrArrived, witnessed.surtrFell, witnessed.ending, witnessed.victory].every(shown)
          )
            throw Error('A required final event fell outside the photographed intervals');
        }
        return;
      }
      if (compare) {
        console.log(
          'Balance comparison at end of inputs',
          JSON.stringify({
            day: last.round?.round,
            phase: last.round?.phase,
            end: last.end,
            bossFell,
            bossHealth: last.boss?.hp,
            losses,
            hp: last.hp,
            kids: last.kids,
            kills: last.kills,
          }),
        );
        return;
      }
      const same =
        last.kills === original.kills &&
        last.level === original.level &&
        last.room === original.room &&
        last.kids === original.kids &&
        (last.round?.round ?? 0) === original.day &&
        last.end === (run.won ? 'Won' : run.end === 'time limit' ? 'Playing' : run.end);
      if (!same)
        throw Error(
          'Replay diverged ' +
            JSON.stringify({
              actual: [last.end, last.kills, last.level, last.room, last.kids, last.round?.round],
              original: [run.end, original.kills, original.level, original.room, original.kids, original.day],
            }),
        );
      console.log(
        'Matched the source take',
        last.end,
        'on day',
        last.round?.round ?? 0,
        'with',
        last.kills,
        'kills',
      );
    } finally {
      await file?.close();
    }
  },
  run.clockBase ?? null,
);
if (!check) {
  if (!dayCards) await mkdir(out, { recursive: true });
  const target = dayCards
    ? join(work, 'day-cards.mp4')
    : join(out, preview ? 'day-9-preview.mp4' : full ? 'full.mp4' : 'highlight.mp4');
  if (cache) await cache.assemble(media);
  if (shots) {
    const source = join(work, 'photographed.mp4');
    muxH264(
      media,
      source,
      fps,
      shots.ranges.reduce((n, [a, b]) => n + b - a, 0),
    );
    const { cut } = await import('./highlight.mjs');
    await cut(source, run, fps, out, work, 'day-9-preview', actualPlan);
  } else muxH264(media, target, fps, full ? length : spans.reduce((n, [a, b]) => n + b - a, 0));
  for (const [, name] of stills)
    await writeFile(join(out, name + '.png'), await readFile(join(work, name + '.png')));
  if (dayCards)
    await writeFile(
      join(work, 'day-cards.json'),
      JSON.stringify(
        {
          days: dayCards,
          nativeFrames: spans,
          fps,
          seed: run.seed,
          duration: run.duration,
          inputSha256: createHash('sha256').update(JSON.stringify(inputs)).digest('hex'),
        },
        null,
        2,
      ),
    );
  if (full) await writeFile(join(out, 'full.json'), JSON.stringify(run, null, 2));
  console.log('Wrote', target);
}
