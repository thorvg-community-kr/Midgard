import { expect, test } from 'vitest';
import { resolve } from 'node:path';
import { engineAt, playFight } from './determinism';

const before = resolve(process.env.BEFORE ?? resolve(__dirname, '../../artifacts/refactor/opus-perf3/before')),
  after = resolve(__dirname, '../..');
// BEFORE=<a snapshot of the tree> picks the tree to compare with.
for (const [name, options] of [
  ['speed 1', { ticks: 1800 }],
  ['speed 3', { ticks: 900, seconds: 3 / 60 }],
  ['360 raiders, no stream', { ticks: 900, raiders: 360, stream: false }],
  ['a melee of 240 at the camp', { ticks: 3000, raiders: 240, battle: true }],
] as const)
  test(`plays the same, tick for tick: ${name}`, async () => {
    const a = playFight(await engineAt(before), options), b = playFight(await engineAt(after), options);
    const first = a.findIndex((h, i) => h !== b[i]);
    console.log(name, 'ticks', a.length, 'first difference', first);
    expect(first).toBe(-1);
  }, 600000);
