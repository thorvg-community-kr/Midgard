// A probe for `studies/perf/frame.browser.mjs --probe`, after `fade-probe.js`: once the scene has settled the thinning
// is switched on and off every 40 frames (nobody
// counts as behind for the second 40, `fadeRules.behind`). The cost of each frame of the cycle is averaged over the cycles (`cycle` in the probe's output:
// frame of the cycle, tvg update, tvg render, frame, opacities sent, occluders thin, paths sent).
(async () => {
  while (!window.fadeStaged) await new Promise((r) => setTimeout(r, 10));
  const fade = await import('/packages/native-renderer/src/occluder-fade.ts'), g = goldfantasy.app.gameSession.game, r = g.renderer;
  const frame = perf.frame, sums = Array.from({ length: 80 }, () => [0, 0, 0, 0, 0, 0, 0]);
  const thin = () => {
    let n = 0;
    for (const row of r.rowTrees) for (const c of row.children) if (c.alpha > 0 && c.alpha < 255) ++n;
    return n;
  };
  perf.frame = (i, dt) => {
    if (i < 150) return frame(i, dt);
    const k = (i - 150) % 80;
    fade.fadeRules.behind = k < 40 ? 6 : 1e9;
    const parts = frame(i, dt), s = sums[k];
    s[0] += parts['tvg update'] ?? 0; s[1] += parts['tvg render'] ?? 0; s[2] += parts.frame; s[3] += parts['n opacities sent'] ?? 0; s[4] += thin(); s[6] += parts['n paths sent'] ?? 0; s[5]++;
    window.shadowCount = { cycle: sums.map((s, k) => [k, ...[...s.slice(0, 5), s[6]].map((v) => +(v / Math.max(1, s[5])).toFixed(1))]).filter((_, k) => k < 12 || (k >= 38 && k < 52) || k > 76) };
    return parts;
  };
})();
