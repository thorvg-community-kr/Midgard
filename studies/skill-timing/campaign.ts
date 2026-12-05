// A stretch of the campaign with the scripted player (`studies/foe-families/campaign.ts` takes the other arguments), then
// how far from the dashing body each raider's Charge or Pounce and each tree child's charge or glide struck, and the
// bosses' dashes let go early.  `node studies/skill-timing/run.mjs campaign 5 --user --setup --from=4 --minutes=3`
import * as foe from '../../packages/engine/src/foe-skills';
import * as kind from '../../packages/engine/src/kind-skills';
import * as boss from '../../packages/engine/src/boss-patterns';

if (process.argv.includes('--no-release')) boss.releaseRules.on = false;
await import('../foe-families/campaign');
const pct = (a: number[], q: number) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))] : NaN);
const fc = (foe as { foeContacts?: number[] }).foeContacts, kp = (kind as { kindPasses?: number[] }).kindPasses,
  rt = (boss as { releaseTally?: { released: number; full: number } }).releaseTally;
console.log(`casts ${[...foe.foeSkillTally.casts].map(([k, v]) => `${foe.FoeSkill[k]} ${v}`).join(', ')}`);
if (fc) console.log(`raider charge/pounce: n ${fc.length}, struck at body distance median ${pct(fc, 0.5).toFixed(2)} max ${pct(fc, 1).toFixed(2)}`);
if (kp) console.log(`tree children charge/glide: n ${kp.length}, struck at body distance median ${pct(kp, 0.5).toFixed(2)} max ${pct(kp, 1).toFixed(2)}`);
if (rt) console.log(`boss dashes: released early ${rt.released}, run whole ${rt.full}`);
