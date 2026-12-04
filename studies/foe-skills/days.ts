// The common raiders' skills on and off over a run of the campaign: `node studies/foe-skills/run.mjs days 5 --from=2 --minutes=4 [--no-skills]`
// (every other argument goes to studies/foe-families/campaign.ts). Prints the casts of each skill a minute.
import { FoeSkill, foeSkillSwitch, foeSkillTally } from '../../packages/engine/src/foe-skills';

foeSkillSwitch.on = !process.argv.includes('--no-skills');
const started = Date.now();
await import('../foe-families/campaign');
const minutes = Number(process.argv.find((a) => a.startsWith('--minutes='))?.slice(10) ?? 4);
console.log(`skills ${foeSkillSwitch.on ? 'on' : 'off'}: ` + [...foeSkillTally.casts].map(([k, n]) => `${FoeSkill[k]} ${(n / minutes).toFixed(1)}/min`).join(', ') +
  ` | revived ${foeSkillTally.revived}, split ${foeSkillTally.split} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
