import { countsAsResident } from './odin-identity';
// Town keeps native storage and method names. Implementations are split along native translation units.
import { TownState } from './town-state';
import { WorldMap } from './world-map';
import { Building } from './town-models';
import { Role } from './person';
import { isSeat } from './building-catalog';
import { f32 } from './numeric';
import { copyNative } from './native-copy';
import * as construction from './town-construction';
import * as supplies from './construction-work';
import * as roadConstruction from './road-construction';
import * as orders from './unit-orders';
import * as scheduler from './unit-scheduler';
import * as housing from './unit-housing';
import * as residents from './town-residents';
import * as harvesting from './resource-harvesting';
import * as people from './town-people';
import * as ticking from './town-tick';
import * as combat from './town-monsters';
import { orderAttackDungeon } from './dungeon-siege';
import * as encounters from './town-encounters';
import * as wildlife from './town-wildlife';
import * as economy from './town-economy';
import * as production from './town-production';
import * as settlements from './town-settlements';
import * as defences from './town-defences';
import * as downed from './town-downed';
import { advanceThor } from './thor-visit';
import { rebuildGround } from './play-area';
const { population: scopedPopulation, fieldAcres: scopedFields, roadSettlement: scopedRoadSettlement, ...settlementMethods } = settlements;
const { fieldAcres: totalFields, ...economyMethods } = economy;
const methods = { ...supplies, ...construction, ...roadConstruction, ...orders, ...scheduler, ...housing, ...residents, ...harvesting, ...people, ...ticking, ...combat, orderAttackDungeon, ...encounters, ...wildlife, ...defences, ...downed, ...economyMethods, ...production, ...settlementMethods, advanceThor };
type Bound<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => R : never };
export interface Town extends Bound<typeof methods> {}
export class Town extends TownState {
  // `preview` is the native MapPreview overload. A town begins with nobody: Odin is set down by `ensureOdin`.
  // `own`: the map is the town's to keep, not copied (a fresh one nobody else holds).
  constructor(mapOrSeed: WorldMap | number = 5, mapSize = 176, preview = false, own = false) {
    super(typeof mapOrSeed === 'number' ? WorldMap.generate(mapOrSeed, mapSize, mapSize) : own ? mapOrSeed : copyNative(mapOrSeed));
    if (preview) return;
    rebuildGround(this, []);
  }
  camp(id?: number): Building | null { return id === undefined ? this.placed.find(item => isSeat(item.kind) && item.faction === this.controlFaction) ?? null : settlements.campById.call(this, id); }
  population(id?: number): number { return id === undefined ? this.folk.filter(p => countsAsResident(p) && p.faction === this.controlFaction).length : scopedPopulation.call(this, id); }
  fieldAcres(id?: number): number { return id === undefined ? this.farmland.reduce((n, field) => n + (field.faction === this.controlFaction ? field.acres() : 0), 0) : scopedFields.call(this, id); }
  roadSettlement(path: Parameters<typeof scopedRoadSettlement>[0], ignore = -1): number { return scopedRoadSettlement.call(this, path, ignore); }
  gold(): number { return this.stock().gold; } wood(): number { return this.stock().wood; }
  idle(): number { return this.folk.filter(p => p.role === Role.Resident && p.faction === this.controlFaction).length - this.employed(); }
  editHour(hour: number): boolean { if (!Number.isFinite(hour) || hour < 0 || hour >= 24) return false; this.time = this.days * TownState.secondsPerDay + hour / 24 * TownState.secondsPerDay; this.sky.previewTime(this.yearFraction(), this.dayFraction()); return true; }
  scout(x: number, y: number, radius: number): void { this.reveal(f32(x), f32(y), f32(radius)); ++this.changes; }
}
Object.assign(Town.prototype, methods);
