/** Follow the ground at a steady speed, then ease the lifted foot toward its next landing. */
export function plantedStep(cycle: number, support: number, travel: number, height: number): readonly [number, number] {
  const phase = cycle - Math.floor(cycle), reach = travel * support / 2;
  if (phase < support) return [reach - phase * travel, 0];
  const lift = (phase - support) / (1 - support);
  const forward = lift * lift * (3 - 2 * lift);
  return [-reach + 2 * reach * forward, height * Math.sin(Math.PI * lift) ** 2];
}
