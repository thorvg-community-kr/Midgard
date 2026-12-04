import type { Phrases } from '../phrases';

// The ending played in the world when the last boss falls, and the sheet after it (`epilogue.ts` in the app).
export const epiloguePhrases: Phrases = {
  'The age of humans has begun': '인간의 시대가 열렸습니다',
  // The heading of the sheet after the ending.
  Victory: '승리',
  // The end sheets' best with the rounds on, "Best day 10 · 45:12": a list is split at " · " before patterns are tried.
  'Best day {0}': '최고 기록 {0}일째',
};
