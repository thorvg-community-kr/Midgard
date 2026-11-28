import { countsAsResident, isOdin } from './odin-identity';
// Town keeps native storage and method names. Implementations are split along native translation units.
import { TownState } from './town-state';
import { WorldMap } from './world-map';
import { Building } from './town-models';
import { Role, Calling, Race, Person } from './person';
import { Structure, isSeat, structureSpec } from './building-catalog';
import { Point, point, add } from './geometry';
import { f32 } from './numeric';
import { copyNative } from './native-copy';
import { founderAppearance } from './person-look';
import { foundingPeople } from './ymir-born';
import * as construction from './town-construction';
import * as farms from './farm-layout';
import { pastureLayout, layPasture } from './pasture-layout';
import * as supplies from './construction-work';
import * as roadConstruction from './road-construction';
import * as orders from './unit-orders';
import * as scheduler from './unit-scheduler';
import * as needs from './unit-needs';
import * as housing from './unit-housing';
import * as residents from './town-residents';
import * as hiring from './town-hiring';
import * as devotion from './town-devotion';
import * as equipment from './town-equipment';
import * as stress from './stress-control';
import * as neutral from './neutral-settlements';
import * as harvesting from './resource-harvesting';
import * as people from './town-people';
import * as ticking from './town-tick';
import * as combat from './town-monsters';
import { orderAttackDungeon } from './dungeon-siege';
import * as encounters from './town-encounters';
import * as giants from './town-giants';
import * as wildlife from './town-wildlife';
import * as status from './unit-status';
import * as economy from './town-economy';
import * as production from './town-production';
import * as settlements from './town-settlements';
import * as title from './title-autoplay';
import * as realm from './town-realm';
import * as defences from './town-defences';
import * as memorial from './town-memorial';
import * as downed from './town-downed';
import * as abilities from './calling-abilities';
import * as market from './town-trade';
import * as rituals from './town-rites';
import { advanceThor } from './thor-visit';
const { population: scopedPopulation, guests: scopedGuests, housing: scopedHousing, guestBeds: scopedGuestBeds, fieldAcres: scopedFields, tendedFieldAcres: scopedTended, roadSettlement: scopedRoadSettlement, ...settlementMethods } = settlements;
const { fieldAcres: totalFields, tendedFieldAcres: totalTended, ...economyMethods } = economy;
const { finishCeremony: unusedCeremonyHelper, ceremonySeconds: unusedCeremonySeconds, ...devotionMethods } = devotion;
const { humanNames: unusedHumanNames, ...residentMethods } = residents;
const { stressPolicy: unusedStressPolicy, ...stressMethods } = stress;
const { realmRules: unusedRealmRules, ...realmMethods } = realm;
const { defectionPolicy: unusedDefectionPolicy, ...neutralMethods } = neutral;
const methods = { ...supplies, ...construction, ...farms, pastureLayout, layPasture, ...roadConstruction, ...orders, ...scheduler, ...needs, ...housing, ...residentMethods, ...hiring, ...devotionMethods, ...equipment, ...stressMethods, ...neutralMethods, ...harvesting, ...people, ...ticking, ...combat, orderAttackDungeon, ...encounters, ...giants, ...wildlife, ...realmMethods, ...defences, ...memorial, ...downed, ...abilities, ...market, ...rituals, ...status, ...economyMethods, ...production, ...settlementMethods, ...title, advanceThor };
type Bound<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => R : never };
export interface Town extends Bound<typeof methods> {}
export class Town extends TownState {
  // `preview` is the native MapPreview overload. `founders=false` still builds navigation.
  constructor(mapOrSeed: WorldMap | number = 5, mapSize = 176, founders = true, preview = false) {
    super(typeof mapOrSeed === 'number' ? WorldMap.generate(mapOrSeed, mapSize, mapSize) : copyNative(mapOrSeed));
    if (preview) return;
    this.grid.rebuild(this.world, this.network, []);
    if (!founders) return;
    const start = this.world.camp();
    this.placeFounders([start, add(start, point(.8, .4))]);
  }
  placeFounders(positions: readonly [Point, Point]): void {
    for (const [i, position] of positions.entries()) {
      const story = foundingPeople[i];
      const founder = this.makePerson(Role.Resident, Calling.Settler, { ...position });
      founder.name = story.name;
      founder.race = Race.Human;
      founder.past = story.past;
      founder.customLook = founderAppearance(founder, story.bodyType);
      this.folk.push(founder);
    }
  }
  camp(id?: number): Building | null { return id === undefined ? this.placed.find(item => isSeat(item.kind) && item.faction === this.controlFaction) ?? null : settlements.campById.call(this, id); }
  population(id?: number): number { return id === undefined ? this.folk.filter(p => countsAsResident(p) && p.faction === this.controlFaction).length : scopedPopulation.call(this, id); }
  guests(id?: number): number { return id === undefined ? this.folk.filter(p => p.role === Role.Guest && !isOdin(p) && p.faction === this.controlFaction).length : scopedGuests.call(this, id); }
  housing(id?: number): number { return id === undefined ? this.placed.reduce((n, b) => n + (b.built() && b.faction === this.controlFaction ? structureSpec(b.kind).residents : 0), 0) : scopedHousing.call(this, id); }
  guestBeds(id?: number): number { return id === undefined ? this.placed.reduce((n, b) => n + (b.built() && b.faction === this.controlFaction ? structureSpec(b.kind).beds : 0), 0) : scopedGuestBeds.call(this, id); }
  fieldAcres(id?: number): number { return id === undefined ? this.farmland.reduce((n, field) => n + (field.faction === this.controlFaction ? field.acres() : 0), 0) : scopedFields.call(this, id); }
  tendedFieldAcres(id?: number): number { return id === undefined ? totalTended.call(this) : scopedTended.call(this, id); }
  roadSettlement(path: Parameters<typeof scopedRoadSettlement>[0], ignore = -1): number { return scopedRoadSettlement.call(this, path, ignore); }
  gold(): number { return this.stock().gold; } wood(): number { return this.stock().wood; }
  idle(): number { return this.folk.filter(p => p.role === Role.Resident && p.faction === this.controlFaction).length - this.employed(); }
  editHour(hour: number): boolean { if (!Number.isFinite(hour) || hour < 0 || hour >= 24) return false; this.time = this.days * TownState.secondsPerDay + hour / 24 * TownState.secondsPerDay; this.sky.previewTime(this.yearFraction(), this.dayFraction()); return true; }
  scout(x: number, y: number, radius: number): void { this.reveal(f32(x), f32(y), f32(radius)); ++this.changes; }
}
Object.assign(Town.prototype, methods);
