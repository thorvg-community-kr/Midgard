import { exposures, studies } from './callings.ts';
import { atlasColumns, framesPerSecond, loopFrames, poseIndex, residents, rowsPerResident } from './motion.ts';

const root = document.documentElement;
const button = document.querySelector<HTMLButtonElement>('#playback')!;
const gameView = document.querySelector<HTMLInputElement>('#in-game')!;
const gameplay = document.querySelector<HTMLVideoElement>('video.runtime')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let override: boolean | undefined;
let elapsed = 0;
let since: number | undefined;
let request = 0;
let shown = -1;

function paint(now: number): void {
  if (since === undefined) return;
  const time = elapsed + now - since;
  const frame = Math.floor(time * framesPerSecond / 1000) % loopFrames;
  if (frame !== shown) {
    const studyFrame = Math.floor(time * exposures / 1800) % exposures;
    root.style.setProperty('--calling-column', (100 * studyFrame / (exposures - 1)) + '%');
    for (const [row, who] of residents.entries()) {
      const next = poseIndex(who, frame);
      if (shown >= 0 && next === poseIndex(who, shown)) continue;
      const line = row * rowsPerResident + Math.floor(next / atlasColumns);
      root.style.setProperty('--' + who + '-column', (100 * (next % atlasColumns) / (atlasColumns - 1)) + '%');
      root.style.setProperty('--' + who + '-row', (100 * line / (residents.length * rowsPerResident - 1)) + '%');
    }
    shown = frame;
  }
  request = requestAnimationFrame(paint);
}

function sync(): void {
  const now = performance.now();
  if (since !== undefined) elapsed += now - since;
  since = undefined;
  cancelAnimationFrame(request);
  const wanted = override ?? !reduced.matches;
  const running = wanted && !document.hidden;
  root.dataset.playing = String(running);
  button.textContent = wanted ? 'Pause motion' : 'Play motion';
  if (running && gameView.checked) void gameplay.play().catch(() => {});
  else gameplay.pause();
  if (running) {
    since = now;
    paint(now);
  }
}

button.addEventListener('click', () => {
  override = !(override ?? !reduced.matches);
  sync();
});
if (new URLSearchParams(location.search).get('view') === 'game') {
  gameView.checked = true;
  gameView.closest('section')?.scrollIntoView();
}
document.querySelectorAll<HTMLInputElement>('input[name="scene"]').forEach(input => input.addEventListener('change', sync));
for (const choice of document.querySelectorAll<HTMLSelectElement>('.work-choice')) {
  choice.addEventListener('change', () => {
    choice.closest('li')!.style.setProperty('--action-row', (100 * Number(choice.value) / (studies.length - 1)) + '%');
  });
}
reduced.addEventListener('change', sync);
document.addEventListener('visibilitychange', sync);
button.hidden = false;
sync();
