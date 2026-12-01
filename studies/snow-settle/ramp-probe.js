// A probe for `studies/perf/frame.browser.mjs --probe`: the frost's lying snow is held at nothing through the scene's
// settling (150 frames), then laid from nothing to whole over `window.snowRamp` frames (600 by default: ten seconds
// in place of the step's fifty, so every change of look falls inside one recording), or taken away with `snowMelt`.
// Run with `--day 6`, so the step of the frost poses the sky and lays the snow through `Sky.settle`. The frames over
// 25 ms are listed with the snow lying then (`probe` in the study's output).
(async () => {
  const t = goldfantasy.app.gameSession.game.town, sky = t.weather(), settle = sky.settle.bind(sky);
  const ramp = window.snowRamp ?? 600, melt = !!window.snowMelt, slow = [];
  sky.settle = () => {
    const f = perf.frameNo - 150, share = Math.max(0, Math.min(1, f / ramp));
    settle(melt ? 1 - share : share);
  };
  const frame = perf.frame;
  perf.frame = (i, dt) => {
    const parts = frame(i, dt);
    if (parts.frame > 25 && i >= 150)
      slow.push([i, +t.climate().snow.toFixed(3), Object.entries(parts).filter(([k, v]) => !k.startsWith('n ') && v > 3).map(([k, v]) => `${k.trim()} ${v.toFixed(0)}`).join(', ')]);
    window.shadowCount = { snow: +t.climate().snow.toFixed(3), slow };
    return parts;
  };
})();
