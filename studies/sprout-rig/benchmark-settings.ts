export const benchmarkSettings = { counts: [1, 40, 160], zoom: 1.4, warmup: 32, samples: 100 } as const;
export const comparisonModes = ['rig', 'lottie'] as const;
export const mixedCount = benchmarkSettings.counts[2];
export type BenchmarkMode = 'cels' | 'mixed' | typeof comparisonModes[number];

export interface FrameTiming {
  mode: BenchmarkMode;
  count: number;
  mean: number;
  p95: number;
}

export interface BenchmarkReport {
  source: string;
  timings: FrameTiming[];
}
