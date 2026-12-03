import type { DungeonSiege } from './dungeon-siege';
import { settlePlaces } from './place-order';
// Native Town storage and non-simulating constructor. Simulation methods are translated in separate modules.
import { WorldMap } from './world-map';
import { RoadNetwork } from './road-network';
import { WalkGrid } from './walk-paths';
import { Building, Field } from './town-models';
import { Person, Monster, AnimalCall, Expedition, Hit, TreeWorkEvent } from './person';
import { Point } from './geometry';
import { CampEconomy, CampReceipt } from './camp-economy';
import { Resources } from './building-catalog';
import { Sky } from './climate';
import { f32 } from './numeric';
import { NeutralSettlement } from './neutral-state';
import type { RealmArea, RealmPlan } from './realm-layout';
import { Chronicle, CombatCue as Cue, type CombatCue, type CombatEvent, type Fallen } from './combat-events';
import { noteMark, round as roundMark } from './danger-marks';
const CombatCueTelegraph = Cue.Telegraph;
import { CombatState } from './combat-state';
import { belongsToFaction } from './faction';
import { FirstSlam } from './first-slam';
import { ThorVisit } from './thor-visit';
import { Band } from './odin-band-state';
import { BehaviourState } from './behaviour-state';
import { OdinGait } from './odin-pace';
const indexes = new WeakMap<readonly unknown[], { size: number; at: Map<number, number> }>();
/**
 * Finds by id through an index of the list. The lists are replaced, cut and spliced all over the engine, so the
 * index is trusted only for an entry that still holds that id; anything else is looked for in the list itself.
 */
export function lookupById<T extends { id: number }>(list: readonly T[], id: number): T | null {
  if (id < 0) return null;
  let index = indexes.get(list);
  if (!index) indexes.set(list, (index = { size: -1, at: new Map() }));
  if (index.size !== list.length) {
    index.size = list.length;
    index.at.clear();
    for (let i = list.length - 1; i >= 0; --i) index.at.set(list[i].id, i);
  }
  const at = index.at.get(id),
    known = at === undefined ? undefined : list[at];
  if (known && known.id === id) return known;
  const found = list.findIndex((item) => item.id === id);
  if (found < 0) return null;
  index.at.set(id, found);
  return list[found];
}
/** Odin giving a tree life (`sprouts.ts`: `beginGiveLife`, `pressGiveLife`, `advanceGiveLife`). Not saved. */
export interface Giving {
  cell: number;
  index: number;
  /** Clock time his spear came to the tree, -1 while he walks up. */
  since: number;
  /** How far it has come, 0 to 1; at 1 the tree folds into its children. */
  done: number;
  /** True while the press is held (or the act was given whole): it runs on by itself. */
  held: boolean;
  /** Clock time of the last press or hold on it: let go, it is kept a moment for the next press. */
  touched: number;
  /** Presses given while he walked up, counted when he gets there. */
  pending: number;
  /** Clock time of the last tick that ran it on. */
  at: number;
  /** Clock time of the last press that counted. */
  pressedAt?: number;
}
export class TownState {
  /** Live movement input for the player. It is released on blur, menus and load. */
  odinDirection?: Point;
  /** How far a touch joystick is pushed, 0 to 1: Odin walks that share of his pace. Transient, never saved. */
  odinPush?: number;
  /** When the player last sent Odin past the rim of the play area and he did not go (`town.time`). Transient. */
  odinAtRim = -Infinity;
  /** The fighters who follow Odin or stand where he posted them. Not saved: a load rebuilds it from who holds. */
  band = new Band();
  /** The behaviour of tree children and Odin between ticks: states, loads on the ground, Odin's own acts. Not saved. */
  behaviour = new BehaviourState();
  /** Each walker's last planned route, walked again either way between the same two ends (`walkTo`). Not saved. */
  routes = new Map<number, { path: Point[]; shape: number }>();
  /** Odin's eased pace between ticks; not saved. */
  odinGait = new OdinGait();
  /** Scoped settlement planners execute the same rules for their own faction. */
  controlFaction = 0;
  neutralSettlements: NeutralSettlement[] = [];
  /** The one world beyond a gate that is raised right now; -1 when every party is home. */
  realmGate = -1; realmFloor = 0; realmLoot = new Resources(); realmCleared = false; realmGuardian = -1; realmArea: RealmArea | null = null;
  // Transient presentation and cache state.
  realmRevision = 0; realmPlanKey = ''; realmPlanCache: RealmPlan | null = null;
  realmPatrol: number[] = []; realmPatrolAt = 0; realmBroodCalled = false;
  raidWarnedDay = -1; volleyAt = new Map<number, number>();
  /** Short-lived combat cues for the renderer, HUD and sound; pruned after combatRules.eventSeconds. */
  events: CombatEvent[] = []; nextEvent = 0n;
  /** Everyone the settlement has lost, oldest first. */
  fallen: Fallen[] = [];
  chronicle = new Chronicle();
  firstExpedition = { departureSeconds: -1, withdrew: false, slam: FirstSlam.Unseen };
  /**
   * The tree Odin is giving life: its cell and tree, the clock time his spear came to it (-1 while he walks up), and how
   * far the giving has come (`done`, 0 to 1: a press adds a step, a held press runs on by itself). Not saved.
   */
  giving: Giving | null = null;
  /** A new game in which nothing has been staked yet: the guide's opening still stands. Nobody waits for it. Not saved. */
  unfounded = false;
  /** Keys of the first-time explanations the player has already been given; never shown twice in one game. */
  told: string[] = [];
  /** Clock time until which the mage tower's ward softens monster blows in the settlement. */
  wardUntil = 0;
  /** Transient fight bookkeeping (taunts, pending bursts, slam timers); not saved. */
  combatState = new CombatState();
  /** Thor's visits: whether he is here, when he came and when he comes again. */
  thor = new ThorVisit();
  static readonly secondsPerDay = 300; static readonly daysPerMonth = 5; static readonly maxRoadLength = 24; static readonly maxBridgeSpan = 7; static readonly roadHalfWidth = f32(.3); static readonly maxFieldAcres = 48; static readonly farmReach = 6; static readonly joinReach = f32(.8); static readonly campReach = 12; static readonly paidWorkSeconds = f32(300 * f32(.12)); static readonly maxRaiders = 128;
  /** Shown behind the title, playing itself; the guide and the game's windows stay quiet. Not saved. */ titleShowcase = false; /** The Combat Simulator's field: the fight it was set up with and nothing more (no stream of raids). Not saved. */ combatField = false; /** The war is over (the ending, `epilogue.ts` in the app): no group sets out any more. Not saved. */ peace = false; /** Daylight a save's title preview stays at, so Continue reveals the sky already on screen. */ titleSky: { year: number; day: number } | null = null; /** Whom the title's camera follows. */ titleBuilder = -1;
  network = new RoadNetwork(); placed: Building[] = []; farmland: Field[] = []; folk: Person[] = []; sky: Sky;
  /**
   * The ground of Odin's side. In a game the player is in it is fenced to the play area (`play-area.ts`), and its
   * `open` twin is all the land, where the creatures of the thought walk.
   */
  home = new WalkGrid();
  /** True while the creatures stir: whoever asks for `grid` then means the open land. Not saved. */
  afield = false;
  /** The ground that is walked: the play area for Odin's side, all the land for the creatures while they stir. */
  get grid(): WalkGrid { return this.afield ? this.home.open ?? this.home : this.home; }
  /** Only damaged or breached dungeons need a record. */
  sieges: (DungeonSiege | null)[] = [];
  open: Uint8Array; depth: number[] = []; beasts: Monster[] = []; animals: Monster[] = []; animalCalls: AnimalCall[] = []; nextAnimalCall = 0n; wildlifeDay = -1;
  parties: Expedition[] = []; nextMonster = 0; giantDay = -1; raidedDay = -1; raidCount = 0; raidKills = 0; raidBounty = 0; blows: Hit[] = []; nextBlow = 0n; timberEvents: TreeWorkEvent[] = []; nextTreeEvent = 0n;
  provisions = new CampEconomy(); villages: CampEconomy[] = []; deliveries: CampReceipt[] = []; nextReceipt = 0n; nextId = 0; nextPerson = 0; time = 0; days = 0; walkRevision = 0n; dice: number; notices: string[] = []; changes = 1n; roadChanges = 1n; roadOnlyChanges = 0n; sceneryOnlyChanges = 0n;
  static readonly startingTime = TownState.secondsPerDay * .3;
  constructor(public world: WorldMap) { settlePlaces(world); this.sky = new Sky(world.seed()); this.dice = (Math.imul(world.seed(), 2246822519) + 7) >>> 0; this.open = new Uint8Array(world.dungeons().length); this.time = TownState.startingTime; }
  map(): WorldMap { return this.world; } roads(): RoadNetwork { return this.network; } walking(): WalkGrid { return this.grid; } buildings(): readonly Building[] { return this.placed; } fields(): readonly Field[] { return this.farmland; } people(): readonly Person[] { return this.folk; }
  building(id: number): Building | null { return lookupById(this.placed, id); } person(id: number): Person | null { return lookupById(this.folk, id); }
  opened(dungeon: number): boolean { return dungeon >= 0 && dungeon < this.open.length && !!this.open[dungeon]; }
  settlements(): readonly CampEconomy[] { return this.villages; } receipts(): readonly CampReceipt[] { return this.deliveries; } monsters(): readonly Monster[] { return this.beasts; } wildlife(): readonly Monster[] { return this.animals; } wildlifeCalls(): readonly AnimalCall[] { return this.animalCalls; } hits(): readonly Hit[] { return this.blows; } treeEvents(): readonly TreeWorkEvent[] { return this.timberEvents; } expeditions(): readonly Expedition[] { return this.parties; }
  raids(): number { return this.raidCount; } clock(): number { return this.time; } climate() { return this.sky.now(); } weather(): Sky { return this.sky; } isTitleAutoplay(): boolean { return this.titleShowcase; } titleAutoplaySubject(): Person | null { return this.person(this.titleBuilder); }
  /** Object revision at which the only new scenery was Fire Mountain. */
  volcanoRevision = -1n;
  revision(): bigint { return this.changes; } roadRevision(): bigint { return this.roadChanges; } objectRevision(): bigint { return this.changes - this.roadOnlyChanges - this.sceneryOnlyChanges; }
  roadChanged(onlyRoad = true): void { ++this.changes; ++this.roadChanges; if (onlyRoad) ++this.roadOnlyChanges; }
  /** A tree or rock of one cell changed: the walk grid is refreshed, and the renderer redraws only that cell's row. */
  sceneryChanged(cell: number): void { ++this.changes; ++this.sceneryOnlyChanges; this.world.sceneryChanged(cell); }
  notify(text: string): void { this.notices.push(text); }
  /** The player has acted: residents may go about their work. Other factions' doings do not count. */

  combatEvents(): readonly CombatEvent[] { return this.events; }
  /** A resident or building of the player's settlement has made contact with an enemy. */
  engage(participant: Pick<Person, 'faction'>): void {
    if (belongsToFaction(participant)) this.combatState.lastEngagedAt = this.time;
  }
  inCombat(): boolean {
    // A fight stays active between blows, including the wind-up of a guardian's slam.
    const elapsed = this.time - this.combatState.lastEngagedAt;
    return elapsed >= 0 && elapsed < 3;
  }
  /** Records a combat cue for presentation. Unset fields default to none. */
  emit(cue: CombatCue, position: Point, fields: Partial<Omit<CombatEvent, 'serial' | 'cue' | 'at' | 'position'>> = {}): void {
    if (this.events.length >= 256) this.events.shift();
    this.events.push({ serial: this.nextEvent++, cue, at: this.time, position: { ...position }, person: -1, creature: -1, amount: 0, radius: 0, duration: 0, text: '', ...fields });
    // A mark that fills is kept until it strikes, so tree children can step out of it (`danger-marks.ts`).
    // A boss's pattern lays its own shaped marks (`boss-patterns.ts`); a plain telegraph is a round.
    if (cue === CombatCueTelegraph && fields.duration && !fields.mark) noteMark(this, roundMark(position, fields.radius ?? 0), this.time + fields.duration);
  }
  roll(): number { this.dice ^= this.dice << 13; this.dice ^= this.dice >>> 17; this.dice ^= this.dice << 5; this.dice >>>= 0; return f32((this.dice >>> 8) / 16777216); }
}
