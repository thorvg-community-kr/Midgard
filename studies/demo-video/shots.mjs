// Photograph selected stretches during one uninterrupted live game on software WebGL.
// Every encoded interval keeps its original frame indices for the subsequent ffmpeg cut.
export function liveShots(fps, from) {
  const seen = new Set(),
    ranges = [],
    melee = [];
  let until = 0,
    phase = '',
    firstKills = 0,
    bossHealth = 0,
    lastBoss = -1,
    firstLife = false;
  const record = (t, seconds) => {
    until = Math.max(until, Math.ceil((t + seconds) * fps));
  };
  const once = (id, t, seconds) => {
    if (seen.has(id)) return false;
    seen.add(id);
    record(t, seconds);
    return true;
  };
  function prepare(action, t, detail) {
    if (from === 9) return;
    if (action === 'Tent') once('tent-gesture', t, 6);
    if (action === 'formation' && !seen.has('formation-drawn')) record(t, 13);
    if (action === 'level' && detail >= 1 && !seen.has('level-chosen')) record(t, 6);
    if (action === 'aesir' && !seen.has('god-' + detail)) record(t, 6.5);
  }
  function mark(m) {
    if (m.type === 'boss' && [3, 6, 9].includes(m.day)) record(m.t, 7.5);
    if (m.type === 'boss-in-view' && [3, 6, 9].includes(m.day)) record(m.t, 7);
    if (m.type === 'boss-fall' && [3, 6, 9].includes(m.day)) record(m.t, 5);
    if (m.type === 'line' && m.visible) once('surtr-line', m.t, 6);
    if (m.type === 'ending') record(m.t, 22);
    if (from === 9) return;
    if (m.type === 'first-life') {
      firstLife = true;
      record(m.t, 4);
    }
    if (m.type === 'stake' && m.name === 'Tent') once('tent-staked', m.t, 3);
    if (m.type === 'built' && m.name === 'Tent') once('tent-finished', m.t, 4);
    if (m.type === 'formation') once('formation-drawn', m.t, 2);
    if (m.type === 'card' && m.kind === 'level' && m.day >= 1) once('level-chosen', m.t, 3);
    if (m.type === 'card' && m.kind === 'aesir') once('god-' + m.day, m.t, 3);
    if (m.type === 'merge' && m.visible) once('merge', m.t, 6);
    if (m.type === 'home/upgrade') once('upgrade', m.t, 3.5);
  }
  function watch(s, day, t) {
    if (s.boss) {
      if (s.boss.id !== lastBoss) {
        bossHealth = s.boss.hp;
        lastBoss = s.boss.id;
      }
      if ([3, 6, 9].includes(day) && s.boss.hp < bossHealth * 0.15) record(t, 4);
      if (day === 9 && s.boss.visible && s.boss.hp < bossHealth * 0.65) once('surtr-melee', t, 9);
    }
    if (from === 9) return;
    if (!firstLife && day === 0) record(t, 3);
    const tent = s.buildings.find((b) => b.name === 'Tent');
    if (!seen.has('tent-finished') && tent && tent.progress > 0.82) record(t, 3);
    if (s.round?.phase === 'night' && s.round.wait < 3.5) record(t, 6);
    const state = day + '/' + s.round?.phase;
    if (state !== phase && s.round?.phase === 'round') {
      firstKills = s.kills;
      record(t, 5.5);
    }
    phase = state;
    if (
      s.round?.phase === 'round' &&
      !s.boss &&
      s.onScreen &&
      s.visibleFoes >= 7 &&
      s.kills - firstKills >= 5
    ) {
      const step = Math.ceil(day / 3);
      if (once('melee-' + step, t, 18)) melee.push({ type: 'filmed-melee', day, t: t + 8.3 });
    }
  }
  function keep(start, n) {
    if (n <= 0) return;
    const last = ranges.at(-1);
    if (last?.[1] === start) last[1] = start + n;
    else ranges.push([start, start + n]);
  }
  return { prepare, mark, watch, keep, ranges, melee, remaining: (frame) => Math.max(0, until - frame) };
}

export function mapToShotSource(plan, ranges, fps, minimum = 0) {
  let cumulative = 0;
  const spans = ranges.map(([a, b]) => {
    const span = { a, b, start: cumulative };
    cumulative += b - a;
    return span;
  });
  const blocks = [];
  for (const clip of plan.clips) {
    let duration = 0;
    for (const r of spans) {
      const a = Math.max(Math.round(clip.start * fps), r.a),
        b = Math.min(Math.round(clip.end * fps), r.b);
      if (b <= a) continue;
      duration += b - a;
      blocks.push({ label: clip.label, start: r.start + a - r.a, end: r.start + b - r.a });
    }
    if (duration < fps * 0.4) throw Error('This live take missed ' + clip.label);
  }
  const occupied = new Uint8Array(cumulative);
  let selected = 0;
  for (const b of blocks)
    for (let i = b.start; i < b.end; i++)
      if (!occupied[i]) {
        occupied[i] = 1;
        selected++;
      }
  // Extend already selected shots at their edges if removing unphotographed gaps made the cut too short.
  while (selected < minimum * fps) {
    const before = selected;
    for (const b of blocks) {
      const span = spans.find((r) => b.start >= r.start && b.end <= r.start + r.b - r.a);
      if (!span) continue;
      if (b.start > span.start && !occupied[b.start - 1]) {
        occupied[--b.start] = 1;
        selected++;
      }
      if (b.end < span.start + span.b - span.a && !occupied[b.end]) {
        occupied[b.end++] = 1;
        selected++;
      }
    }
    if (before === selected) throw Error('Too little live footage for the requested duration');
  }
  const clips = blocks
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start)
    .map((b) => ({ ...b, start: b.start / fps, end: b.end / fps }));
  const stills = plan.stills.map(([name, t]) => {
    const f = Math.round(t * fps),
      r = spans.find((r) => f >= r.a && f < r.b);
    if (!r) throw Error('This live take missed the ' + name + ' still');
    return [name, (r.start + f - r.a) / fps];
  });
  return { clips, stills };
}

// Keep the final cut in the original campaign's frame coordinates so it can be photographed again.
export function nativeShotPlan(plan, ranges, fps) {
  let cursor = 0;
  const spans = ranges.map(([start, end]) => {
    const flat = cursor;
    cursor += end - start;
    return { flat, limit: cursor, start };
  });
  function native(at, count = 1) {
    const frame = Math.round(at * fps);
    const span = spans.find((s) => frame >= s.flat && frame + count <= s.limit);
    if (!span) throw Error('An edit crosses an unphotographed interval');
    return span.start + frame - span.flat;
  }
  const clips = plan.clips.map((clip) => {
    const count = Math.round(clip.end * fps) - Math.round(clip.start * fps);
    const frame = native(clip.start, count);
    return { label: clip.label, start: frame / fps, end: (frame + count) / fps };
  });
  return { clips, stills: plan.stills.map(([name, t]) => [name, native(t) / fps]) };
}
