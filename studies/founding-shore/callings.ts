// The worksheet follows the names the guild and the character studio already use.
export const exposures = 16;
export const callings = [
  { role: 'Settler', seed: 9, motion: 'fell', label: 'Felling', stock: '#eee5d2' },
  { role: 'Traveller', seed: 37, motion: 'walk', label: 'Trail walk', stock: '#efdfc7' },
  { role: 'Warrior', seed: 5, motion: 'sword', label: 'Sword cut', stock: '#e1e4ed' },
  { role: 'Ranger', seed: 138, motion: 'bow', label: 'Bow draw', stock: '#dbe7dc' },
  { role: 'Mage', seed: 48, motion: 'frost', label: 'Frost casting', stock: '#e2def0' },
  { role: 'Cleric', seed: 61, motion: 'prayer', label: 'Offering', stock: '#f0e8d1' },
  { role: 'Bard', seed: 29, motion: 'lyre', label: 'Lyre phrase', stock: '#eee1e4' },
] as const;

const settler = callings[0];
const work = [
  { ...settler, motion: 'mine', label: 'Mining' },
  { ...settler, motion: 'build', label: 'Building' },
  { ...settler, motion: 'till', label: 'Tilling' },
  { ...settler, motion: 'water', label: 'Watering' },
  { ...settler, motion: 'reap', label: 'Reaping' },
] as const;
export const studies = [...callings, ...work, { ...callings[2], motion: 'downstroke', label: 'Downward cut' }] as const;
