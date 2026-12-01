// A probe for `studies/perf/frame.browser.mjs --probe`: a boss beside Odin in the staged fight, kept there and whole,
// so it slams every few seconds while the frame is measured (the bosses' effects in a crowd). Counts its slams.
(async () => {
  const t = goldfantasy.app.gameSession.game.town,
    boss = await import('/packages/engine/src/boss-raids.ts'),
    gate = await import('/packages/engine/src/gate-progression.ts'),
    events = await import('/packages/engine/src/combat-events.ts'),
    odin = (await import('/packages/engine/src/odin-identity.ts')).odinOf(t);
  boss.sendBoss(t, gate.beyond, 0);
  const b = t.beasts.find(boss.isBoss);
  const place = () => {
    b.position = t.grid.nearestWalkable({ x: odin.position.x + 1.6, y: odin.position.y + 0.3 });
    b.path = [];
  };
  place();
  b.bornAt = -1;
  window.bossProbe = { slams: 0, seen: 0n };
  const upkeep = perf.upkeep;
  perf.upkeep = (frame) => {
    upkeep(frame);
    b.health = b.vigor;
    if (b.windupUntil < 0 && Math.hypot(b.position.x - odin.position.x, b.position.y - odin.position.y) > 2.6) place();
    for (const e of t.combatEvents()) {
      if (e.serial < window.bossProbe.seen) continue;
      window.bossProbe.seen = e.serial + 1n;
      // Printed by the measure (it echoes the page's errors), so the run says the boss slammed.
      if (e.cue === events.CombatCue.Slam) console.error(`boss slam ${++window.bossProbe.slams}`);
    }
  };
})();
