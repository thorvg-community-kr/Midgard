/** Where a frame's world update spends its time: a study sets `mark`, which is told each step's name as it ends. */
export const worldPhases: { mark?: (step: string) => void } = {};
