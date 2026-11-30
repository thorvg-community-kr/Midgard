// Every level card offered to the scripted player of `studies/play` over a run, and the one it took: how varied the
// offers are minute by minute, and when the rows that change how the army plays run out.
//   npx esbuild studies/fun/cards.ts --bundle --platform=node --format=esm --outfile=<tmp>/cards.mjs && node <tmp>/cards.mjs 5 11 --minutes=25
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { perkOffer, perksOf, perkSpec } from '../../packages/engine/src/odin-perks';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(args.find((a) => a.startsWith('--minutes='))?.slice(10) ?? 25);
for (const seed of seeds) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), begun = town.time;
  const windows = new Map<number, { offers: number; endless: number; rare: number; kinds: Map<string, number> }>();
  let shown = '';
  for (let t = 0; t < (minutes * 60) / 0.1; ++t) {
    town.advance(0.1);
    app.dispatchWork();
    const offer = perkOffer(town), key = offer ? offer.cards.map((c) => c.id).join('|') + perksOf(town).length : '';
    if (offer && key !== shown) {
      shown = key;
      const at = (town.time - begun) / 60, w = Math.floor(at / 5) * 5;
      const row = windows.get(w) ?? { offers: 0, endless: 0, rare: 0, kinds: new Map() };
      windows.set(w, row);
      ++row.offers;
      if (offer.cards.every((c) => c.most === Infinity)) ++row.endless;
      if (offer.cards.some((c) => c.rare)) ++row.rare;
      for (const c of offer.cards) row.kinds.set(c.id, (row.kinds.get(c.id) ?? 0) + 1);
      if (at > 12 && at < 13.5) console.log(`  ${at.toFixed(1)}m ${offer.cards.map((c) => (c.rare ? 'RARE ' : '') + perkSpec(c.id)!.name).join(' | ')}`);
    }
    play.step(0.1);
  }
  console.log(`seed ${seed}: ${perksOf(town).length} choices`);
  for (const [w, row] of windows)
    console.log(`  ${String(w).padStart(2)}-${w + 5}m: ${row.offers} offers, ${row.endless} of only endless +% rows, ${row.rare} with a rare card; set cards ${[...row.kinds].filter(([k]) => k.startsWith('set:')).reduce((a, [, n]) => a + n, 0)}; distinct ${row.kinds.size}: ${[...row.kinds].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k}x${n}`).join(' ')}`);
}
