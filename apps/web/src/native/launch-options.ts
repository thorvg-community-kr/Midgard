import { defaultLaunchOptions, type LaunchOptions } from './application-contracts';

// main.cpp uses decimal std::stoul, then casts its native 64-bit unsigned long
// to uint32_t. Prefix parsing (including a sign) is intentionally preserved.
function seedNumber(text: string): number {
  const token = /^[\t\n\v\f\r ]*([+-]?)(\d+)/.exec(text);
  if (!token) throw new Error('stoul');
  const magnitude = BigInt(token[2]);
  if (magnitude > 0xffffffffffffffffn) throw new Error('stoul');
  return Number(BigInt.asUintN(32, token[1] === '-' ? -magnitude : magnitude));
}
/** Browser query spelling mirrors native main.cpp flags; order is significant.
 * Host-only parameters (renderer, viewport and test controls) are left to the host.
 * Random entropy is resolved by worldSeed after parsing, preserving this pure API.
 */
export function parseLaunchQuery(query: URLSearchParams): Partial<LaunchOptions> {
  const options: LaunchOptions = { ...defaultLaunchOptions(), titleScreen: true };
  for (const [name, value] of query) {
    switch (name) {
      case 'seed':
        options.seed = seedNumber(value);
        options.world = 'Random';
        break;
      case 'world':
        if (value === 'designed') options.world = 'Designed';
        else if (value === 'random') options.world = 'Random';
        else throw new Error('World must be designed or random');
        break;
      case 'map-file':
        options.mapFile = value;
        break;
      case 'building-assets':
        options.buildingAssets = value;
        break;
      case 'weather':
        options.weather = value;
        break;
      case 'building-studio':
        options.buildingStudio = true;
        break;
      case 'building-file':
        options.buildingFile = value;
        break;
      case 'save-file':
        options.saveFile = value;
        break;
      case 'epilogue':
        // The ending on a staged shore, for review; `held,felled[,round]` fills its sheet.
        options.epilogue = value;
        break;
      case 'day':
        // A debug start at the dawn of a day of the campaign (`day-start.ts`).
        options.startDay = Math.max(1, Math.min(9, Math.trunc(Number(value)) || 1));
        break;
      case 'combat-simulator':
        // A preset of the Combat Simulator; an old scenario's name maps to the nearest.
        options.combatScenario = value || 'first-one';
        break;
    }
  }
  return options;
}
