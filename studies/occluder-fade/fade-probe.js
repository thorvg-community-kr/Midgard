// A probe for `studies/perf/frame.browser.mjs --probe` (scene fight240 on the brow map): the fight is moved where the
// scenery stands in front of it. Odin and the 160 stand on the field three tiles below a wood of the play area, a knot
// of the horde is set behind that wood every `window.fadeEvery` frames (90) and the rest of the raiders come on as
// they will, and a boss comes down the way in, behind the saddle's peaks. So trees and peaks thin and come back all
// through the recording. The frames over 25 ms are listed with the occluders thin then (`probe` in the output).
(async () => {
  const g = goldfantasy.app.gameSession.game, t = g.town, r = g.renderer;
  // `window.fadeOff`: the thinning held at whole, to tell what it costs.
  if (window.fadeOff) (await import('/packages/native-renderer/src/occluder-fade.ts')).fadeRules.floor = 255;
  const area = (await import('/packages/engine/src/play-area.ts')).playArea(t.world);
  const boss = await import('/packages/engine/src/boss-raids.ts');
  const map = t.world, W = map.width(), open = t.home.open ?? t.grid, camp = map.camp();
  const way = area.entries[area.way >= 0 ? area.way : 0], gate = way.gate;
  // The wood: a tile of two or more trees in play whose own ground behind (up the screen) can be stood on, the
  // nearest to the middle of the way from the start to the gate.
  const mid = { x: (camp.x + gate.x) / 2, y: (camp.y + gate.y) / 2 };
  let wood = null, best = Infinity;
  for (let cell = 0; cell < area.inside.length; ++cell) {
    const x = cell % W, y = Math.floor(cell / W);
    if (!area.inside[cell] || map.tiles[cell].trees < 2 || !open.walkable({ x: x - 1, y: y - 1 }) || !t.grid.walkable({ x: x + 3.5, y: y + 3.5 })) continue;
    const d = Math.hypot(x - mid.x, y - mid.y);
    if (d < best) { best = d; wood = { x, y }; }
  }
  const o = t.folk.find((p) => p.race !== 3), kids = t.folk.filter((p) => p !== o && p.health > 0);
  const front = t.grid.nearestWalkable({ x: wood.x + 3.5, y: wood.y + 3.5 });
  o.position = front; o.path = [];
  kids.forEach((p, i) => { const a = i * 2.39996, d = 0.6 + 3 * Math.sqrt((i + 0.5) / kids.length); p.position = t.grid.nearestWalkable({ x: front.x + Math.cos(a) * d, y: front.y + Math.sin(a) * d }); p.path = []; });
  const every = window.fadeEvery ?? 90;
  const knot = () => {
    const foes = t.beasts.filter((m) => m.health > 0 && m.raider && m.animal === null && !m.insideLair && !boss.isBoss(m)).slice(0, 30);
    foes.forEach((m, i) => { m.position = open.nearestWalkable({ x: wood.x - 1 - (i % 6) * 0.45, y: wood.y - 1 - Math.floor(i / 6) * 0.45 }); m.path = []; });
  };
  knot();
  boss.sendBoss(t, area.way >= 0 ? area.way : 0, 0);
  const keepBoss = () => {
    if (!boss.bossAfield(t)) boss.sendBoss(t, area.way >= 0 ? area.way : 0, 0);
    const b = boss.bossAfield(t);
    if (b) b.health = Math.max(b.health, 1);
  };
  const thin = () => {
    let n = 0;
    for (const row of r.rowTrees) for (const c of row.children) if (c.alpha > 0 && c.alpha < 255) ++n;
    return n;
  };
  const frame = perf.frame, slow = [], counts = [], tvg = [];
  perf.frame = (i, dt) => {
    if (i % every === 0) knot();
    keepBoss();
    const parts = frame(i, dt), n = thin();
    if (i >= 150) { counts.push(n); tvg.push([+(parts['tvg update'] ?? 0).toFixed(1), +(parts['tvg render'] ?? 0).toFixed(1), parts['n opacities sent'] ?? 0, n, i]); }
    if (parts.frame > 25 && i >= 150)
      slow.push([i, n, Object.entries(parts).filter(([k, v]) => !k.startsWith('n ') && v > 3).map(([k, v]) => `${k.trim()} ${v.toFixed(0)}`).join(', ')]);
    counts.sort((a, b) => a - b);
    window.shadowCount = { wood, gate, thinMedian: counts[counts.length >> 1] ?? 0, thinMost: counts.at(-1) ?? 0, slow, topUpdate: [...tvg].sort((a, b) => b[0] - a[0]).slice(0, 8) };
    return parts;
  };
  window.fadeStaged = true;
})();
