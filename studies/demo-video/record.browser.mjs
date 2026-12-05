import { openGame, scratch, captureEpoch } from './session.mjs';
import { access, copyFile, mkdir, mkdtemp, open, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { muxH264 } from './media.mjs';
import { liveShots, mapToShotSource, nativeShotPlan } from './shots.mjs';

const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const seed = Number(value('--seed', '455')),
  from = Number(value('--from-day', '1'));
if (
  !Number.isSafeInteger(seed) ||
  seed < 0 ||
  seed > 0xffffffff ||
  !Number.isInteger(from) ||
  from < 1 ||
  from > 9
)
  throw Error('Supply a uint32 seed and a start day from 1 to 9');
const out = resolve(value('--out', '/home/soon/Videos/midgard-demo'));
const rehearsal = args.includes('--rehearse'),
  probe = args.includes('--probe');
const selected = args.includes('--live-highlight');
if (selected && (probe || rehearsal))
  throw Error('Choose a live highlight, a timing probe or a rehearsal per invocation');
const fps = Number(value('--fps', '30'));
if (!(rehearsal ? [8, 30, 60] : [30, 60]).includes(fps)) throw Error('Use 30 or 60 fps for a recording');
await mkdir(scratch, { recursive: true });
const work = await mkdtemp(resolve(scratch, 'take-'));
const shots = selected ? liveShots(fps, from) : null;
let frame = 0;
console.log('Take directory', work);
let interrupted = false,
  lastStopCheck = 0;
const interrupt = () => {
  interrupted = true;
};
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);
const recorded = await openGame(seed, from, work, async (page) => {
  const driver = await page.evaluate(
    async ({ fps, encode }) => {
      const { makeCapture } = await import('/studies/demo-video/frames.mjs');
      window.demoCapture = makeCapture(fps, encode);
      return window.demoCapture.driver;
    },
    { fps, encode: !rehearsal },
  );
  console.log('WebGL', driver);
  const stream = await open(resolve(work, 'capture.h264'), 'w');
  const store = async (data) => {
    if (data) await stream.writeFile(Buffer.from(data, 'base64'));
  };
  const advance = async (frames) => {
    if (Date.now() - lastStopCheck > 1200) {
      lastStopCheck = Date.now();
      if (
        await access(resolve(work, 'STOP')).then(
          () => true,
          () => false,
        )
      )
        interrupted = true;
    }
    if (interrupted) throw Error('Capture stopped by request');
    while (frames > 0) {
      const remaining = shots?.remaining(frame) ?? frames,
        show = !shots || remaining > 0,
        count = show ? Math.min(frames, remaining) : frames;
      const { data, drew, normal } = await page.evaluate(
        ([n, fast, show]) => demoCapture.advance(n, fast, show),
        [count, !probe, show],
      );
      if (shots && show) shots.keep(frame, drew);
      frame += drew;
      await store(data);
      frames -= drew;
      if (normal) {
        for (
          let i = 0;
          i < 4 && (await page.evaluate(() => goldfantasy.app.gameSession.game.speed !== 1));
          i++
        )
          await page.keyboard.press('Tab');
        if (await page.evaluate(() => goldfantasy.app.gameSession.game.speed !== 1))
          throw Error('Could not restore normal speed before dawn');
      }
    }
  };
  let result;
  try {
    if (probe) {
      const start = performance.now();
      await advance(90);
      await store(await page.evaluate(() => demoCapture.finish()));
      console.log(
        'Measured render, composite and encode fps',
        (90000 / (performance.now() - start)).toFixed(1),
      );
      return;
    }
    const { play } = await import('./player.mjs');
    result = await play(page, {
      fps,
      advance,
      work,
      seed,
      from,
      rehearsal: true,
      shots,
      restAtFire: args.includes('--rest-at-fire'),
      limit: Number(value('--limit', 5200)),
    });
    await store(await page.evaluate(() => demoCapture.finish()));
  } finally {
    await stream.close();
  }
  if (shots) result.markers.push(...shots.melee);
  const record = {
    seed,
    from,
    fps,
    driver,
    clockBase: captureEpoch,
    captureMode: 'sampled-picking',
    recording: rehearsal ? 'rehearsal' : selected ? 'highlight' : 'full',
    ...(shots ? { photographed: shots.ranges } : {}),
    ...result,
  };
  await writeFile(resolve(work, 'run.json'), JSON.stringify(record, null, 2));
  const inputs = await page.evaluate(() => demoCapture.inputs);
  if (inputs) await writeFile(resolve(work, 'inputs.json'), JSON.stringify(inputs));
  if (!result.won) throw Error(`Run stopped: ${result.end}. Evidence in ${work}`);
  return record;
});
if (recorded && !rehearsal) await publish(recorded);

async function publish(record) {
  await mkdir(out, { recursive: true });
  if (from === 1) {
    const tape = resolve(out, 'campaign-replay');
    await mkdir(tape, { recursive: true });
    for (const name of ['run.json', 'inputs.json']) await copyFile(resolve(work, name), resolve(tape, name));
  }
  if (shots) {
    const { cut, editPlan, saveEdit } = await import('./highlight.mjs');
    const frames = shots.ranges.reduce((n, [a, b]) => n + b - a, 0),
      source = resolve(work, 'photographed.mp4');
    await writeFile(resolve(work, 'ranges.json'), JSON.stringify(shots.ranges));
    muxH264(resolve(work, 'capture.h264'), source, fps, frames);
    const sourcePlan = editPlan(record),
      plan = mapToShotSource(sourcePlan, shots.ranges, fps, from === 1 ? 128 : 0);
    await writeFile(resolve(work, 'live-edit.json'), JSON.stringify({ sourcePlan, plan }, null, 2));
    if (from === 1)
      await saveEdit(
        resolve(out, 'campaign-replay', 'highlight-edit.json'),
        record,
        nativeShotPlan(plan, shots.ranges, fps),
      );
    await cut(
      source,
      record,
      fps,
      out,
      work,
      from === 1 ? 'highlight' : from === 9 ? 'day-9-preview' : 'from-day-' + from + '-highlight',
      plan,
    );
    return;
  }
  const stem = from === 1 ? 'full' : 'from-day-' + from;
  const target = resolve(out, stem + '.mp4');
  muxH264(resolve(work, 'capture.h264'), target, fps, Math.round(record.duration * fps));
  await writeFile(resolve(out, stem + '.json'), JSON.stringify(record, null, 2));
  if (args.includes('--highlight')) {
    const { cut, editPlan, saveEdit } = await import('./highlight.mjs');
    const plan = editPlan(record);
    if (from === 1) await saveEdit(resolve(out, 'campaign-replay', 'highlight-edit.json'), record, plan);
    await cut(
      target,
      record,
      fps,
      out,
      work,
      from === 1 ? 'highlight' : 'from-day-' + from + '-highlight',
      plan,
    );
  }
}
