// The frame study's normal warmup allows merges and casualties. Keep the staged tiers
// and roster while leaving the fight and its attack and skill poses running.
(async () => {
  const game = goldfantasy.app.gameSession.game, town = game.town;
  const [{ Race }, { mergeRules }] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/sprout-merge.ts'),
  ]);
  const children = town.folk.filter(person => person.race === Race.TreeBorn);
  const raiders = town.beasts.filter(beast => beast.raider && !beast.insideLair && beast.animal === null);
  if (children.length !== 160 || raiders.length !== 240) throw new Error('The staged roster must be 160 children and 240 raiders');
  mergeRules.whole = Infinity;
  town.beasts.splice(0, town.beasts.length, ...raiders);
  for (const person of town.folk) person.health = 1000;
  for (const beast of raiders) beast.health = 1000;
  perf.keep = town.folk.map(person => [person, person.health]);
  perf.topUp = false;
  game.zoomGoal = -1;
  perf.zoom = 1.4;
  window.shadowCount = {
    tiers: [1, 2, 3].map(tier => children.filter(person => person.level === tier).length),
  };
})();
