// Prints the ways into the play area within Ymir's brow on seeds 5, 11 and 42: where each gate lies (in the screen's
// measure from the start), how broad it is, and which is the one way; and the play area's size.
import { it } from 'vitest';
import { setExperiments } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { browOf, browUV, crestAt } from '../../packages/engine/src/brow-shape';
import { playArea } from '../../packages/engine/src/play-area';
it('ways', () => {
  setExperiments({ arena: true });
  for (const seed of [5, 11, 42]) {
    const t = newOdinTown(seed), b = browOf(t.world)!, a = playArea(t.world);
    const ways = a.entries.map((e, k) => { const g = browUV(b, e.gate.x, e.gate.y), m = browUV(b, e.mouth.x, e.mouth.y); return `${k === a.way ? '*' : ''}(${g.u.toFixed(0)},${g.v.toFixed(0)})w${e.width}->(${m.u.toFixed(0)},${m.v.toFixed(0)})`; });
    process.stderr.write(`seed ${seed} land ${a.land} saddle u ${b.saddle.toFixed(1)} v ${crestAt(b, b.saddle).toFixed(1)} notch ${b.notch.toFixed(1)} ways ${ways.join(' ')}\n`);
  }
});
