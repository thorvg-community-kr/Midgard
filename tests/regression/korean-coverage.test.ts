// The Korean phrase tables: every syllable must be in the font subset and every placeholder kept.
import { describe, expect, it } from 'vitest';
import { combatPhrases } from '../../packages/localization/src/korean/combat';
import { progressPhrases } from '../../packages/localization/src/korean/progress';
import { expeditionResultPhrases } from '../../packages/localization/src/korean/expedition-result';

describe('Korean tables', () => {
  it('use only syllables the Korean font subset carries, and keep every placeholder', () => {
    // The subset holds the KS X 1001 syllables, which are exactly the two-byte Hangul of EUC-KR.
    const decoder = new TextDecoder('euc-kr'),
      carried = new Set<string>();
    for (let lead = 0xb0; lead < 0xc9; ++lead)
      for (let trail = 0xa1; trail < 0xff; ++trail) carried.add(decoder.decode(new Uint8Array([lead, trail])));
    const tables = [combatPhrases, progressPhrases, expeditionResultPhrases],
      used = new Set(tables.flatMap((t) => [...Object.values(t).join('')]).filter((c) => /[가-힣]/.test(c)));
    expect([...used].filter((c) => !carried.has(c))).toEqual([]);
    const placeholders = (text: string) => [...text.matchAll(/\{(\d+)\}/g)].map((hit) => hit[1]).sort();
    for (const table of tables)
      for (const [key, value] of Object.entries(table)) expect(placeholders(value), key).toEqual(placeholders(key));
  });
});
