// The campaign of `studies/foe-families/campaign.ts` with the Æsir taken (`AESIR=thor|loki|freyja|tyr|none`, and
// `AESIR_FREE=1` to pay their price into the stores first, so the god's own worth is measured apart from the economy),
// then what each god felled: `node studies/aesir/run.mjs campaign 5 11 42 --user`.
import { aesirTally } from '../../packages/engine/src/aesir-heroes';
await import('../foe-families/campaign');
console.log('aesir felled', JSON.stringify(Object.fromEntries(aesirTally)));
