import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const out = resolve(import.meta.dirname, '../../artifacts/sprout-rig');
const profile = await mkdtemp(resolve(tmpdir(), 'midgard-rig-firefox-'));
await writeFile(resolve(profile, 'user.js'), [
  'user_pref("media.volume_scale", "0.0");',
  'user_pref("webgl.force-enabled", true);',
  'user_pref("gfx.webrender.force-enabled", true);',
  'user_pref("ui.prefersReducedMotion", 1);',
].join('\n'));
const firefox = spawn('firefox', ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0', 'about:blank'], {
  env: { ...process.env, MOZ_HEADLESS_WIDTH: '1200', MOZ_HEADLESS_HEIGHT: '1000' },
  stdio: ['ignore', 'ignore', 'pipe'],
});
const exited = once(firefox, 'exit');
let socket, last = 0;
try {
  const address = await new Promise((done, reject) => {
    const timeout = setTimeout(() => reject(new Error('Firefox did not start its local automation session.')), 12000);
    let log = '';
    firefox.stderr.setEncoding('utf8').on('data', data => {
      log += data;
      const found = /WebDriver BiDi listening on (ws:\/\/127\.0\.0\.1:\d+)/.exec(log);
      if (!found) return;
      clearTimeout(timeout);
      done(found[1]);
    });
  });
  socket = new WebSocket(`${address}/session`);
  await Promise.race([
    once(socket, 'open'),
    once(socket, 'error').then(() => { throw new Error('Cannot connect to the local Firefox session.'); }),
  ]);
  function send(method, params = {}, timeoutMs = 15000) {
    const id = ++last;
    return new Promise((done, reject) => {
      const timeout = setTimeout(() => {
        socket.removeEventListener('message', read);
        reject(new Error(`Firefox timed out during ${method}.`));
      }, timeoutMs);
      function read(event) {
        const reply = JSON.parse(event.data);
        if (reply.id !== id) return;
        clearTimeout(timeout);
        socket.removeEventListener('message', read);
        if (reply.type === 'error') reject(new Error(`${method}: ${reply.message}`));
        else done(reply.result);
      }
      socket.addEventListener('message', read);
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  await send('session.new', { capabilities: {} });
  const { contexts: [{ context }] } = await send('browsingContext.getTree');
  await send('browsingContext.navigate', {
    context, url: pathToFileURL(resolve(out, 'index.html')).href, wait: 'complete',
  });
  async function evaluate(expression, timeoutMs) {
    const result = await send('script.evaluate', { expression, target: { context }, awaitPromise: true }, timeoutMs);
    if (result.type === 'exception') throw new Error(result.exceptionDetails.text);
    return result.result.value;
  }
  const status = await evaluate(`new Promise((done) => {
    const check = () => {
      const status = document.querySelector('#status');
      if (window.sproutReview || status.dataset.error) done(status.textContent);
      else requestAnimationFrame(check);
    };
    check();
  })`);
  assert.match(status, /waistband/);
  assert.equal(await evaluate(`document.querySelector('#roster img').naturalWidth`), 1142);
  const readTimings = `Array.from(document.querySelectorAll('#performance-rows [data-units]'), row => ({
    units: Number(row.dataset.units),
    ms: Array.from(row.querySelectorAll('[data-mean], [data-p95]'), cell => Number(cell.textContent))
  }))`;
  const recorded = JSON.parse(await evaluate(`JSON.stringify(${readTimings})`));
  assert.deepEqual(recorded.map(row => row.units), [1, 40, 160]);
  for (const { ms } of recorded) assert.ok(ms.length === 4 && ms.every(Number.isFinite));
  assert.equal(await evaluate(`window.sproutReview.inspectFrames().every(row =>
    row.silhouette >= .995 && row.lower >= .995 && row.paintOrder >= .995 &&
      (row.capeContinuity ?? 1) >= .98)`), true);
  const selected = await evaluate(`(() => {
    document.querySelector('[data-clip="hop"]').click();
    document.querySelector('#skeleton').click();
    document.querySelector('#cape').click();
    document.querySelector('#cape').click();
    const slider = document.querySelector('#playhead');
    slider.value = '7';
    slider.dispatchEvent(new Event('input'));
    return document.querySelector('button[aria-pressed="true"]').textContent + ' ' +
      document.querySelector('#position').textContent;
  })()`);
  assert.equal(selected, 'Jump 0.29 s');
  const image = await send('browsingContext.captureScreenshot', { context });
  await writeFile(resolve(out, 'firefox-review.png'), Buffer.from(image.data, 'base64'));
  assert.equal(await evaluate(`new Promise(done => {
    document.querySelector('#play').click();
    const start = performance.now();
    const check = now => {
      if (document.querySelector('#playhead').value !== '7') done(true);
      else if (now - start > 400) done(false);
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  })`), true);
  await evaluate(`(() => {
    document.querySelector('[data-clip="run"]').click();
    const slider = document.querySelector('#playhead');
    slider.value = '1';
    slider.dispatchEvent(new Event('input'));
    document.querySelector('#skeleton').click();
    document.querySelector('#measure-performance').click();
  })()`);
  const measured = await evaluate(`new Promise(done => {
    const button = document.querySelector('#measure-performance');
    const check = () => {
      if (button.disabled) requestAnimationFrame(check);
      else done(document.querySelector('#performance-source').textContent);
    };
    check();
  })`, 45000);
  assert.equal(measured, 'Measured in this browser');
  assert.match(await evaluate(`document.querySelector('#mixed-performance').textContent`), /160 units.*ms p95/);
  for (const { ms } of JSON.parse(await evaluate(`JSON.stringify(${readTimings})`))) {
    assert.ok(ms.length === 4 && ms.every(value => Number.isFinite(value) && value >= 0));
  }
  const performanceImage = await send('browsingContext.captureScreenshot', { context });
  await writeFile(resolve(out, 'firefox-performance.png'), Buffer.from(performanceImage.data, 'base64'));

  const handsUrl = new URL(pathToFileURL(resolve(out, 'index.html')));
  handsUrl.search = 'compare=hands&clip=axe';
  await send('browsingContext.navigate', { context, url: handsUrl.href, wait: 'complete' });
  const labels = await evaluate(`new Promise(done => {
    const check = () => {
      if (window.sproutReview || document.querySelector('#status').dataset.error)
        done(document.querySelector('.labels').textContent);
      else requestAnimationFrame(check);
    };
    check();
  })`);
  assert.match(labels, /Right hand · Reference.*Left hand · Game rig/);
  assert.equal(await evaluate(`(() => {
    window.sproutReview.seek('axe', 8 / 26);
    return document.querySelector('#frame').textContent;
  })()`), 'Frame 9 / 26');
  const handsImage = await send('browsingContext.captureScreenshot', { context });
  await writeFile(resolve(out, 'firefox-hands.png'), Buffer.from(handsImage.data, 'base64'));
  assert.equal(await evaluate(`(() => {
    const gear = document.querySelector('#hand-loadout');
    gear.value = 'spear';
    gear.dispatchEvent(new Event('change'));
    document.querySelector('#skeleton').click();
    return document.querySelector('button[aria-pressed="true"]').textContent + ' ' + document.querySelector('#frame').textContent;
  })()`), 'Thrust Frame 9 / 26');
  assert.equal(await evaluate(`(() => {
    const gear = document.querySelector('#hand-loadout');
    gear.value = 'axe-shield';
    gear.dispatchEvent(new Event('change'));
    document.querySelector('#skeleton').click();
    window.sproutReview.seek('idle', 0);
    return gear.selectedOptions[0].text + ' · ' + document.querySelector('button[aria-pressed="true"]').textContent;
  })()`), 'Axe and shield · Idle');
  const shieldImage = await send('browsingContext.captureScreenshot', { context });
  await writeFile(resolve(out, 'firefox-shields.png'), Buffer.from(shieldImage.data, 'base64'));
  if (process.argv.includes('--docs')) {
    const docs = resolve(import.meta.dirname, '../../docs/character-left-hand/index.html');
    await send('browsingContext.navigate', { context, url: pathToFileURL(docs).href, wait: 'complete' });
    const initial = await evaluate(`new Promise(done => {
      const check = () => {
        if (document.querySelector('#status').dataset.error) done(document.querySelector('#status').textContent);
        else if (window.sproutReview) done([
          document.querySelector('#comparison').value,
          document.querySelector('#hand-loadout').value,
          document.querySelector('button[aria-pressed="true"]').textContent,
          document.querySelector('#comparison-second').textContent,
        ].join(' · '));
        else requestAnimationFrame(check);
      };
      check();
    })`);
    assert.equal(initial, 'hands · axe-shield · Idle · Left hand · Game rig');
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('a[download]'), link => link.href)
      .filter(url => url.startsWith('data:image/svg+xml;base64,')).length`), 2);
    const docsImage = await send('browsingContext.captureScreenshot', { context });
    await writeFile(resolve(out, 'firefox-left-hand-doc.png'), Buffer.from(docsImage.data, 'base64'));
  }
  await send('session.end');
  console.log('Firefox passed the WebGL review, including the roster, handedness comparison, playback, and live benchmark.');
} finally {
  socket?.close();
  firefox.kill();
  await exited.catch(() => {});
  await rm(profile, { recursive: true, force: true });
}
