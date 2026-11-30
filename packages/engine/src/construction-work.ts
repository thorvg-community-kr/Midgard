import { isStore } from './building-catalog';
import { nativeSort } from './native-sort';
// Literal construction_work.cpp supply additions; geometry clearing remains in resource-harvesting.ts.
import { ownStand } from './odin-on-his-own';
import { gapTo } from './odin-act';
import type { Town } from './town';
import { Activity, Person } from './person';
import { isSeat, Product } from './building-catalog';
import {
  ConstructionMaterials,
  constructionProducts,
  resourceAmount,
  resourceBundle,
} from './construction-materials';
import { distance, point, type Point } from './geometry';
import { f32 as f } from './numeric';
import { TownState } from './town-state';
import { gleanJob } from './behaviour-jobs';
import { behaviourRules } from './behaviour-state';
import { canHarvest } from './harvest-material';
import { belongsToFaction, sameFaction } from './faction';
import { deferAutomaticConstruction } from './automatic-work';
import { isTreeBorn } from './sprout-rules';
import { siteRingSpot } from './site-ring';
import { isOdin, odinOf } from './odin-identity';
import { fromPool, handReach, notePoolMove, odinAtHand, odinNearer, poolAmount, stowOdin } from './odin-pouch';
import {
  drawFromPack,
  handoverReach,
  handoverSearch,
  heldAmount,
  packAmount,
  stowCargo,
  packRoom,
  roomForMore,
  takeHeld,
} from './carried-resources';

function constructionOwner(town: Town, work: Activity, id: number): { faction: number } | null {
  return work === Activity.Roadwork ? town.network.road(id) : town.building(id);
}
function ownConstruction(town: Town, work: Activity, id: number, person?: Person): boolean {
  const owner = constructionOwner(town, work, id);
  return !!owner && belongsToFaction(owner, town.controlFaction) && (!person || sameFaction(person, owner));
}
function cancelForeignSupply(town: Town, person: Person): void {
  // A saved/in-transit order can outlive the ownership of its source or target.
  // Keep carried goods with their owner instead of gifting or deleting them.
  person.task = person.activity = Activity.Idle;
  person.target = person.taskSite = person.supplyTarget = -1;
  person.supplyRoad = person.ordered = person.aggressive = person.approachingOrder = false;
  person.autoMode = true;
  person.path = [];
  person.inside = false;
  person.until = town.time;
}
/** Residents building or supplying one site, the asker included. */
function supplyCrew(town: Town, p: Person, work: Activity, id: number): Person[] {
  const road = work === Activity.Roadwork;
  return town.folk.filter(
    (other) =>
      other.id === p.id ||
      (other.health > 0 &&
        sameFaction(other, p) &&
        (other.task === Activity.Building || other.task === Activity.Roadwork) &&
        ((other.task === work && other.taskSite === id) ||
          (other.supplyTarget === id && other.supplyRoad === road))),
  );
}
/** Supplying or building right now, so what they hold will reach the site; a mate gone to eat or sleep is not. */
const onTheJob = (other: Person): boolean =>
  [
    Activity.Felling,
    Activity.Mining,
    Activity.Collecting,
    Activity.FetchingMaterials,
    Activity.DeliveringMaterials,
    Activity.WaitingMaterials,
    Activity.Building,
    Activity.Roadwork,
  ].includes(other.activity);
/** What the rest of the crew on the job already holds of a product for the site. */
function coming(town: Town, p: Person, work: Activity, id: number, product: Product): number {
  let held = 0;
  for (const other of supplyCrew(town, p, work, id)) if (other.id !== p.id && onTheJob(other)) held += heldAmount(other, product);
  return held;
}
/** What one builder should bring so the crew together covers what the site lacks. */
function supplyShare(town: Town, p: Person, work: Activity, id: number, product: Product): number {
  const materials = town.constructionMaterials(work, id);
  if (!materials) return 0;
  const crew = supplyCrew(town, p, work, id).filter((other) => other.id === p.id || onTheJob(other));
  let coming = 0;
  for (const other of crew) if (other.id !== p.id) coming += heldAmount(other, product);
  const mine = heldAmount(p, product);
  // Never less than what is still uncovered once everyone else has delivered.
  return Math.max(
    Math.ceil(materials.missing(product) / crew.length),
    Math.min(materials.missing(product) - coming, mine + 3),
  );
}
/** A builder keeps what the site they are supplying still lacks. */
function needsOwnCargo(town: Town, person: Person, product: Product): boolean {
  if (person.task !== Activity.Building && person.task !== Activity.Roadwork) return false;
  const materials = town.constructionMaterials(
    person.supplyRoad ? Activity.Roadwork : Activity.Building,
    person.supplyTarget,
  );
  return !!materials && materials.missing(product) > 0;
}
/** Completes a hand-to-hand delivery once the two residents stand together. */
function receiveHandover(town: Town, p: Person): void {
  const giver = town.person(p.giver),
    target = town.constructionMaterials(p.supplyRoad ? Activity.Roadwork : Activity.Building, p.supplyTarget),
    done = (wait: number): void => {
      p.giver = -1;
      p.activity = Activity.Idle;
      p.until = town.time + wait;
    };
  if (giver && isOdin(giver)) return receiveFromOdin(town, p, giver, target, done);
  // A mate who has gone indoors or far off is not waited for or followed: the next source is looked for.
  if (
    !giver ||
    giver.health <= 0 ||
    giver.inside ||
    distance(giver.position, p.position) > handoverSearch ||
    !target ||
    heldAmount(giver, p.carriedProduct) <= 0
  )
    return done(0);
  if (distance(giver.position, p.position) > handoverReach) {
    if (!town.walkTo(p, giver.position)) done(0);
    return;
  }
  const room = Math.max(1, packRoom(p, p.carriedProduct)),
    count = Math.min(target.missing(p.carriedProduct), heldAmount(giver, p.carriedProduct), room);
  const taken = takeHeld(giver, p.carriedProduct, count);
  if (taken > 0) {
    p.carrying += taken;
    p.transfer = { taking: true, at: town.time, toward: { ...giver.position } };
    giver.transfer = { taking: false, at: town.time, toward: { ...p.position } };
  }
  done(0);
}
/**
 * Odin hands a builder what its site lacks out of the pool, the stores (the user: "show units receiving from Odin when
 * they need resources"): within his reach it flies from him into its hands; farther off it walks to him.
 */
function receiveFromOdin(
  town: Town,
  p: Person,
  odin: Person,
  target: ConstructionMaterials | null,
  done: (wait: number) => void,
): void {
  const product = p.carriedProduct;
  if (!target || target.missing(product) <= 0 || poolAmount(town, product) <= 0 || odinAtHand(town) !== odin) return done(0);
  if (distance(odin.position, p.position) > handReach(town)) {
    const end = p.path.at(-1);
    if ((!end || distance(end, odin.position) > 1) && !town.walkTo(p, town.grid.nearestWalkable(odin.position))) done(0);
    return;
  }
  const room = Math.max(1, packRoom(p, product)),
    taken = fromPool(town, product, Math.min(target.missing(product), room));
  if (taken > 0) {
    p.carrying += taken;
    p.path = [];
    p.transfer = { taking: true, at: town.time, toward: { ...odin.position } };
    notePoolMove(town, 'give', product, odin.position, taken, p.id);
  }
  done(0);
}
export function constructionMaterials(this: Town, work: Activity, id: number): ConstructionMaterials | null {
  return work === Activity.Roadwork
    ? (this.network.road(id)?.materials ?? null)
    : (this.site(id)?.materials ?? null);
}
export function constructionPoint(this: Town, work: Activity, id: number): Point {
  return work === Activity.Roadwork
    ? (this.network.road(id)?.workPoint() ?? point())
    : (this.building(id)?.door() ?? point());
}
export function constructionSupplyCamp(this: Town, workOrId: number, target?: number): number {
  const work = target === undefined ? Activity.Building : workOrId,
    id = target ?? workOrId;
  if (!ownConstruction(this, work, id) || odinOf(this)) return -1;
  if (work === Activity.Roadwork) {
    const road = this.network.road(id),
      seat = road ? this.camp(road.village) : null;
    return seat &&
      seat.built() &&
      sameFaction(seat, road!) &&
      this.roadReady(id) &&
      distance(road!.workPoint(), seat.center) <= TownState.campReach
      ? seat.id
      : -1;
  }
  const place = this.building(id);
  if (!place) return -1;
  let result = -1,
    best = 3.4028234663852886e38;
  for (const road of this.network.roads()) {
    const seat = this.camp(road.village);
    if (
      !seat ||
      !seat.built() ||
      !sameFaction(seat, place) ||
      !sameFaction(road, place) ||
      seat.id === place.id ||
      road.built < 1 ||
      road.wear >= 1 ||
      !this.roadReady(road.id)
    )
      continue;
    const gap = distance(place.center, seat.center);
    if (gap > TownState.campReach) continue;
    let beside = false;
    for (const p of road.line) beside ||= place.footprint().contains(p, f(TownState.roadHalfWidth + f(0.7)));
    if (beside && gap < best) {
      best = gap;
      result = seat.id;
    }
  }
  return result;
}
export function reserveConstructionMaterials(this: Town, work: Activity, id: number): void {
  const supplier = this.constructionSupplyCamp(work, id),
    materials = this.constructionMaterials(work, id);
  if (supplier < 0 || !materials) return;
  for (const product of constructionProducts) {
    const take = Math.min(materials.missing(product), resourceAmount(this.stock(supplier), product)),
      cargo = resourceBundle(product, take);
    this.reserves(supplier).subtract(cargo);
    materials.delivered.add(cargo);
  }
}
export function prepareConstruction(this: Town, p: Person, work: Activity, id: number): boolean {
  if (!belongsToFaction(p, this.controlFaction)) return true;
  if (!ownConstruction(this, work, id, p)) {
    cancelForeignSupply(this, p);
    return true;
  }
  const materials = this.constructionMaterials(work, id);
  if (!materials) return false;
  this.reserveConstructionMaterials(work, id);
  const at = this.constructionPoint(work, id);
  p.supplyTarget = id;
  p.supplyRoad = work === Activity.Roadwork;
  // Odin on his own puts what he brings into a site within his reach from where he stands.
  const site = work === Activity.Building ? this.building(id) : null,
    stand = site && isOdin(p) ? ownStand(this, p, 'build', gapTo(site, p.position)) : null;
  // A tree child brings what it fetched to its own place round the site, never to the door the whole crew shares.
  const own = site && !site.built() && isTreeBorn(p) && p.task === Activity.Building ? siteRingSpot(this, p, site) : null;
  const go = (activity: Activity, target: number, where: Point): boolean => {
    if (!this.walkTo(p, (activity === Activity.DeliveringMaterials && (stand ?? own)) || where)) return false;
    p.activity = activity;
    p.target = target;
    p.until = this.time;
    if (!p.moving()) this.arrive(p);
    return true;
  };
  // Odin's hands go into the stores, which take all and are his pouch: he builds out of them (`supplyConstruction`).
  if (isOdin(p)) stowOdin(this as unknown as Town, p);
  if (p.carrying > 0) {
    // Raw inputs gathered for a refined material go straight to the depot the
    // workshop draws from. Anything else the site does not lack stays with the
    // builder: into the pack, or to storage only when the pack is full.
    const spare = materials.missing(p.carriedProduct) <= 0,
      refined = p.carriedProduct === Product.Wood ? Product.Planks : Product.CutStone,
      feedsWorkshop =
        spare &&
        (p.carriedProduct === Product.Wood || p.carriedProduct === Product.Stone) &&
        materials.missing(refined) > 0;
    if (feedsWorkshop && this.haulCargo(p)) return true;
    if (spare && !this.keepCargo(p) && this.haulCargo(p)) return true;
    if (p.carrying > 0) {
      // One trip, not one load: keep gathering into the pack until this
      // builder's share of what the site lacks is in hand, then walk it back.
      const product = p.carriedProduct,
        raw = product === Product.Wood || product === Product.Stone;
      if (
        raw &&
        heldAmount(p, product) < supplyShare(this, p, work, id, product) &&
        roomForMore(p) &&
        stowCargo(p) &&
        this.startHarvest(p, at, TownState.campReach, product)
      )
        return true;
      // This product is covered: fetch the other raw material on the same outing.
      if (raw && roomForMore(p)) {
        const other = product === Product.Wood ? Product.Stone : Product.Wood;
        if (
          materials.missing(other) > 0 &&
          heldAmount(p, other) < supplyShare(this, p, work, id, other) &&
          stowCargo(p)
        ) {
          p.carriedProduct = other;
          if (this.startHarvest(p, at, TownState.campReach, other)) return true;
        }
      }
      p.carriedProduct = product;
      p.carrying += drawFromPack(p, product, Math.max(0, materials.missing(product) - p.carrying));
      if (p.carrying > 0 && go(Activity.DeliveringMaterials, id, at)) return true;
    }
  }
  if (p.carrying > 0) {
    // A changed obstacle can invalidate the delivery leg after collection: the builder keeps the cargo and goes to
    // other work; the site takes it back once the way or the stores allow.
    return leaveConstruction(this, p, false);
  }
  const road = work === Activity.Roadwork ? this.network.road(id)! : null;
  const progress = road ? (road.paving >= 0 ? road.paving : road.built) : this.building(id)!.progress;
  if (materials.limit() >= 1) return false;
  // Materials come first so that building, once started, is not broken up by
  // supply trips. A builder hammers on what is already delivered only while
  // crew mates are out fetching the rest, or when nothing more can be had.
  const canWork = f(progress + f(0.0001)) < materials.limit();
  const wanted: { product: Product; share: number }[] = [];
  let outstanding = false;
  for (const product of constructionProducts) {
    const missing = materials.missing(product);
    if (missing <= 0) continue;
    outstanding = true;
    let coming = 0,
      fetching = false;
    for (const other of supplyCrew(this, p, work, id)) {
      if (other.id === p.id || !onTheJob(other)) continue;
      coming += heldAmount(other, product);
      fetching ||=
        other.carriedProduct === product &&
        [
          Activity.Felling,
          Activity.Mining,
          Activity.Collecting,
          Activity.FetchingMaterials,
          Activity.DeliveringMaterials,
        ].includes(other.activity);
    }
    // What a builder already holds goes in first. Counting on the others' packs instead
    // left a crew that each held a part of it waiting on one another for good.
    if (packAmount(p, product) <= 0 && (missing <= coming || (canWork && fetching))) continue;
    const share = f(
      f(resourceAmount(materials.delivered, product)) /
        Math.max(1, resourceAmount(materials.required, product)),
    );
    wanted.push({ product, share });
  }
  if (!wanted.length) {
    if (!outstanding || canWork) return false;
    // Crew mates are bringing the rest and nothing is left to hammer on: this one goes to other work meanwhile.
    return leaveConstruction(this, p, false);
  }
  // The scarcest first; a lack that cannot be had now gives way to the next one that can (stone unseen, wood at hand).
  nativeSort(wanted, (a, b) => a.share < b.share);
  for (const { product } of wanted) if (supplyConstruction(this, p, work, id, product, at, go)) return true;
  if (canWork) return false;
  return leaveConstruction(this, p, true);
}
/** Sets `p` out to bring `wanted` to the site: from its pack, a surplus near, a mate's pack, gathering, the stores. */
function supplyConstruction(
  town: Town,
  p: Person,
  work: Activity,
  id: number,
  wanted: Product,
  at: Point,
  go: (activity: Activity, target: number, where: Point) => boolean,
): boolean {
  const materials = town.constructionMaterials(work, id)!;
  p.carriedProduct = wanted;
  p.giver = -1;
  // Odin's pouch is the stores: what he builds with comes straight out of them, however far the site.
  const own = isOdin(p)
    ? fromPool(town, wanted, Math.max(1, materials.missing(wanted) - coming(town, p, work, id, wanted)))
    : drawFromPack(p, wanted, materials.missing(wanted));
  if (own > 0) {
    p.carrying = own;
    if (go(Activity.DeliveringMaterials, id, at)) return true;
  }
  const reuse: { id: number; at: Point }[] = [];
  for (const b of town.placed)
    if (
      !(work === Activity.Building && b.id === id) &&
      sameFaction(b, p) &&
      b.materials.surplus(wanted) > 0 &&
      distance(b.center, at) <= TownState.campReach
    )
      reuse.push({ id: b.id, at: b.door() });
  for (const lane of town.network.roads())
    if (
      !(work === Activity.Roadwork && lane.id === id) &&
      ownConstruction(town, Activity.Roadwork, lane.id, p) &&
      lane.materials.surplus(wanted) > 0 &&
      distance(lane.workPoint(), at) <= TownState.campReach
    )
      reuse.push({ id: -lane.id - 2, at: lane.workPoint() });
  nativeSort(reuse, (a, b) => distance(p.position, a.at) < distance(p.position, b.at));
  for (const source of reuse) if (go(Activity.FetchingMaterials, source.id, source.at)) return true;
  // What lies on the ground by the site (the rest of a tree a clearer felled, a fighter's drop) is taken up before
  // anything more is felled or fetched: the claim makes the walk a glean (`behaviour-jobs.ts`), and its one comes here.
  if (isTreeBorn(p) && !p.carrying && gleanJob(town, p, at, behaviourRules.gleanReach, wanted, true)) return true;
  // Before any store stands Odin is the stores' only door, and a crew in the thick of the horde never reached him
  // (54 wood held while a campfire lacked one for a minute and a half): he hands it over wherever the builder stands,
  // before anyone chases a mate on its way to put its one into him.
  const odin = odinAtHand(town);
  if (
    odin &&
    !isOdin(p) &&
    !town.placed.some((b) => isStore(b.kind) && b.built() && b.health > 0 && sameFaction(b, p)) &&
    town.grid.sharesLand(p.position, odin.position)
  ) {
    const taken = fromPool(town, wanted, Math.min(materials.missing(wanted) - coming(town, p, work, id, wanted), Math.max(1, packRoom(p, wanted))));
    if (taken > 0) {
      p.carrying = taken;
      p.transfer = { taking: true, at: town.time, toward: { ...odin.position } };
      notePoolMove(town, 'give', wanted, odin.position, taken, p.id);
      if (go(Activity.DeliveringMaterials, id, at)) return true;
    }
  }
  // A neighbour who already carries it hands it over before anyone walks to storage, one taker for each it holds: a
  // crowd of builders chasing one tree child's one is a crowd not fetching from the stores.
  const claimed = new Map<number, number>();
  for (const other of town.folk)
    if (other !== p && other.giver >= 0 && other.activity === Activity.FetchingMaterials)
      claimed.set(other.giver, (claimed.get(other.giver) ?? 0) + 1);
  const givers = town.folk.filter(
    (other) =>
      other.id !== p.id &&
      sameFaction(other, p) &&
      other.health > 0 &&
      !other.inside &&
      other.activity !== Activity.Leaving &&
      heldAmount(other, wanted) > (claimed.get(other.id) ?? 0) &&
      distance(other.position, p.position) <= handoverSearch &&
      !needsOwnCargo(town, other, wanted),
  );
  nativeSort(givers, (a, b) => distance(p.position, a.position) < distance(p.position, b.position));
  for (const giver of givers) {
    p.giver = giver.id;
    if (go(Activity.FetchingMaterials, -1, giver.position)) return true;
    p.giver = -1;
  }
  const sources = town.placed.filter(
    (b) => (isStore(b.kind) || (!odinOf(town) && isSeat(b.kind))) && b.built() && b.health > 0 && sameFaction(b, p) && resourceAmount(town.stock(b.id), wanted) > 0,
  );
  nativeSort(sources, (a, b) => distance(p.position, a.center) < distance(p.position, b.center));
  // The stores hold it: from the nearer of Odin and a store. Odin nearer, it is fetched from him before anything is
  // gathered; a store nearer, the site's own trees and rocks come first, as before, then the store.
  if (odin && !isOdin(p) && poolAmount(town, wanted) > 0 && odinNearer(town, p, sources[0]?.door() ?? null)) {
    p.giver = odin.id;
    if (go(Activity.FetchingMaterials, -1, town.grid.nearestWalkable(odin.position))) return true;
    p.giver = -1;
  }
  if (
    (wanted === Product.Wood || wanted === Product.Stone) &&
    town.startHarvest(p, at, TownState.campReach, wanted)
  )
    return true;
  for (const source of sources) if (go(Activity.FetchingMaterials, source.id, source.door())) return true;
  if (
    (wanted === Product.Wood || wanted === Product.Stone) &&
    town.startHarvest(p, at, f(Math.hypot(f(town.world.width()), f(town.world.height()))), wanted)
  )
    return true;
  if (town.produceConstructionMaterial(p, wanted)) return true;
  return false;
}
/** Nobody stands waiting for materials: the builder leaves the site for automatic work at once (`deferAutomaticConstruction`). */
function leaveConstruction(town: Town, p: Person, unsourced: boolean): true {
  if (deferAutomaticConstruction(town, p, unsourced)) return true;
  p.activity = Activity.Idle;
  p.target = -1;
  p.path = [];
  p.until = town.time;
  return true;
}
/** How far the work on a site can go with what has been delivered, and how far it has gone. Null when it is not a site. */
function workLeft(town: Town, work: Activity, id: number): { progress: number; limit: number; materials: ConstructionMaterials } | null {
  const materials = town.constructionMaterials(work, id);
  if (!materials) return null;
  if (work === Activity.Roadwork) {
    const road = town.network.road(id)!;
    return { progress: road.paving >= 0 ? road.paving : road.built, limit: materials.limit(), materials };
  }
  const place = town.building(id)!;
  // A repair needs no materials of its own.
  return { progress: place.built() ? 0 : place.progress, limit: place.built() ? 1 : materials.limit(), materials };
}
/** What one tick has found out about a site, so that every free unit asking in the same tick costs nothing more. */
const siteLooks = new WeakMap<
  Town,
  { at: number; changes: bigint; work: Map<string, boolean>; supplied: Map<string, boolean>; source: Map<string, boolean> }
>();
function siteLook(town: Town, which: 'work' | 'supplied' | 'source', work: Activity, id: number, look: () => boolean): boolean {
  let memo = siteLooks.get(town);
  // A delivery counts as a change, so what was found out before it in the same tick is asked again.
  if (!memo || memo.at !== town.time || memo.changes !== town.changes)
    siteLooks.set(town, (memo = { at: town.time, changes: town.changes, work: new Map(), supplied: new Map(), source: new Map() }));
  const key = `${work}:${id}`,
    known = memo[which].get(key);
  if (known !== undefined) return known;
  const found = look();
  memo[which].set(key, found);
  return found;
}
const hammerWork = (left: { progress: number; limit: number }): boolean => f(left.progress + f(0.0001)) < left.limit;
/**
 * True when `p` would reach the site with nothing to build with: nothing delivered is left to work on, it holds none of
 * what the site lacks, and no tree stands in the way to clear. Such a unit sets out for the material first.
 */
export function emptyHanded(town: Town, p: Person, work: Activity, id: number): boolean {
  const left = workLeft(town, work, id);
  if (!left || left.limit >= 1 || hammerWork(left)) return false;
  for (const product of constructionProducts) if (left.materials.missing(product) > 0 && heldAmount(p, product) > 0) return false;
  return town.constructionTree(p, work, id) < 0;
}
/** True when a site has something for one more builder: work on what was delivered, or a lack nobody on it carries. */
export function siteHasWork(town: Town, work: Activity, id: number): boolean {
  return siteLook(town, 'work', work, id, () => {
    const left = workLeft(town, work, id);
    if (!left || left.limit >= 1 || hammerWork(left)) return true;
    const road = work === Activity.Roadwork;
    for (const product of constructionProducts) {
      const missing = left.materials.missing(product);
      if (missing <= 0) continue;
      let coming = 0;
      for (const other of town.folk)
        if (
          other.health > 0 &&
          onTheJob(other) &&
          ((other.task === work && other.taskSite === id) || (other.supplyTarget === id && other.supplyRoad === road))
        )
          coming += heldAmount(other, product);
      if (missing > coming) return true;
    }
    return false;
  });
}
/**
 * True when what a site lacks can be had now without gathering: work on what was delivered, the stores, or the
 * pack of someone near who is not bringing it already.
 */
export function siteStocked(town: Town, work: Activity, id: number): boolean {
  return siteLook(town, 'supplied', work, id, () => {
    const left = workLeft(town, work, id);
    if (!left || hammerWork(left)) return true;
    const owner = constructionOwner(town, work, id);
    if (!owner) return true;
    const at = town.constructionPoint(work, id),
      road = work === Activity.Roadwork;
    for (const product of constructionProducts) {
      if (left.materials.missing(product) <= 0) continue;
      if (odinAtHand(town) && poolAmount(town, product) > 0) return true;
      for (const b of town.placed)
        if ((isStore(b.kind) || (!odinOf(town) && isSeat(b.kind))) && b.built() && sameFaction(b, owner) && resourceAmount(town.stock(b.id), product) > 0) return true;
      for (const other of town.folk)
        if (
          other.health > 0 &&
          !other.inside &&
          sameFaction(other, owner) &&
          !(other.supplyTarget === id && other.supplyRoad === road) &&
          heldAmount(other, product) > 0 &&
          distance(other.position, at) <= handoverSearch &&
          !needsOwnCargo(town, other, product)
        )
          return true;
    }
    return false;
  });
}
/** True when a tree or rock of what the site lacks is in sight near it and nobody works it; `person` must be able to work it. */
export function siteSourceInSight(town: Town, work: Activity, id: number, person?: Person): boolean {
  const materials = town.constructionMaterials(work, id);
  if (!materials) return false;
  for (const product of [Product.Wood, Product.Stone])
    if (
      materials.missing(product) > 0 &&
      (!person || canHarvest(person, product)) &&
      siteLook(town, 'source', work, id * 8 + product, () =>
        town.resourceNearby(town.constructionPoint(work, id), TownState.campReach, product, true),
      )
    )
      return true;
  return false;
}
/** What a site lacks can be had now: stocked (`siteStocked`) or a source in sight (`siteSourceInSight`). */
export const siteSupplied = (town: Town, work: Activity, id: number, person?: Person): boolean =>
  siteStocked(town, work, id) || siteSourceInSight(town, work, id, person);
export function collectConstructionSurplus(this: Town, p: Person, work: Activity, id: number): boolean {
  if (!belongsToFaction(p, this.controlFaction) || !ownConstruction(this, work, id, p)) return false;
  const materials = this.constructionMaterials(work, id);
  if (!materials || p.carrying) return false;
  for (const product of constructionProducts)
    if (materials.surplus(product) > 0) {
      if (!this.walkTo(p, this.constructionPoint(work, id))) return false;
      p.supplyTarget = id;
      p.supplyRoad = work === Activity.Roadwork;
      p.carriedProduct = product;
      p.target = p.supplyRoad ? -id - 2 : id;
      p.activity = Activity.FetchingMaterials;
      p.until = this.time;
      if (!p.moving()) this.arrive(p);
      return true;
    }
  return false;
}
export function fetchConstructionMaterials(this: Town, p: Person): void {
  if (!belongsToFaction(p, this.controlFaction)) return;
  if (p.giver >= 0) return receiveHandover(this, p);
  if (p.target === -1) {
    // A hand-over interrupted by a reload: plan again instead of treating it as foreign supply.
    p.activity = Activity.Idle;
    p.until = this.time;
    return;
  }
  const work = p.supplyRoad ? Activity.Roadwork : Activity.Building;
  const sourceWork = p.target < -1 ? Activity.Roadwork : Activity.Building,
    sourceId = p.target < -1 ? -p.target - 2 : p.target;
  if (!ownConstruction(this, work, p.supplyTarget, p) || !ownConstruction(this, sourceWork, sourceId, p)) {
    cancelForeignSupply(this, p);
    return;
  }
  const target = this.constructionMaterials(work, p.supplyTarget),
    source =
      p.target < -1
        ? this.constructionMaterials(Activity.Roadwork, -p.target - 2)
        : this.constructionMaterials(Activity.Building, p.target);
  let wanted = target ? target.missing(p.carriedProduct) : 0;
  // A Camp can supply its own maintenance batch from its treasury. Same-site
  // surplus collection applies only when that site's material need is already met.
  if (source === target && source && wanted === 0) wanted = source.surplus(p.carriedProduct);
  // A tree child brings its one; a resident of a test fills what its back takes, three at the least.
  const load = isTreeBorn(p) ? Math.max(1, packRoom(p, p.carriedProduct)) : Math.max(3, packRoom(p, p.carriedProduct));
  let count = 0;
  if (source && source.surplus(p.carriedProduct) > 0) {
    count = Math.min(load, wanted, source.surplus(p.carriedProduct));
    source.delivered.subtract(resourceBundle(p.carriedProduct, count));
  } else if (this.placed.some(b => b.id === p.target && b.built() && b.health > 0 && sameFaction(b, p) && (isStore(b.kind) || (!odinOf(this) && isSeat(b.kind))))) {
    count = Math.min(load, wanted, resourceAmount(this.stock(p.target), p.carriedProduct));
    this.reserves(p.target).subtract(resourceBundle(p.carriedProduct, count));
  }
  p.carrying += count;
  if (count > 0) p.transfer = { taking: true, at: this.time };
  p.activity = Activity.Idle;
  // Taken by another on the way: the next source is looked for at once, not after standing at the empty store.
  p.until = this.time;
}
export function deliverConstructionMaterials(this: Town, p: Person): void {
  if (!belongsToFaction(p, this.controlFaction)) return;
  if (!ownConstruction(this, p.supplyRoad ? Activity.Roadwork : Activity.Building, p.supplyTarget, p)) {
    cancelForeignSupply(this, p);
    return;
  }
  const target = this.constructionMaterials(
    p.supplyRoad ? Activity.Roadwork : Activity.Building,
    p.supplyTarget,
  );
  if (target && p.carrying > 0) {
    // Only what is missing goes into the site; the rest stays in the builder's pack.
    const used = Math.min(p.carrying, target.missing(p.carriedProduct));
    target.delivered.add(resourceBundle(p.carriedProduct, used));
    p.carrying -= used;
    if (used > 0) p.transfer = { taking: false, at: this.time };
    if (p.carrying > 0 && !this.keepCargo(p)) {
      target.delivered.add(resourceBundle(p.carriedProduct, p.carrying));
      p.carrying = 0;
      p.transfer = { taking: false, at: this.time };
    }
    ++this.changes;
  }
  p.activity = Activity.Idle;
  p.until = this.time;
}
