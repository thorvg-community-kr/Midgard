import { Role, type Person } from '../../../../packages/engine/src/person';
import type { GameAppState } from './game-app-state';

/** Opens the unit window on one person: to look, craft and train. It gives no orders. */
export function openUnitWindow(app: GameAppState, p: Person): void {
  app.selected = -1;
  app.rosterOpen = true;
  app.rosterTab = p.role === Role.Guest ? 'guests' : 'units';
  app.rosterSelected = app.rosterTab + ':' + p.id;
  app.equipmentTab = 'equipment';
  app.inventorySelected = -1;
}
