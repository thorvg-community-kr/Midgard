import { experiment } from './experiments';
import { isFighterType } from './unit-types';
import type { Town } from './town';
import { Activity, Role, type Person } from './person';
import { distance } from './geometry';
import { Product, structureSpec } from './building-catalog';
import { unsourcedMaterial } from './settlement-progression';
import { digsRoads } from './equipment';
import { siteHasWork, siteSourceInSight, siteStocked } from './construction-work';
import { isOdin } from './odin-identity';
import { odinLeavesSite } from './odin-on-his-own';
import { scoutForSites } from './sprout-scouting';
/** Twenty tiles are about ten ordinary two-tile buildings; direct orders have no range limit. */
export const automaticConstructionRadius = 20;
const blockedRetrySeconds = 30;
const assignments = new WeakMap<Person, string>();
/** Sites a unit left, until when it keeps away, and whether a source was in sight when it left (it could not reach it). */
const blocked = new WeakMap<Person, Map<string, { until: number; sourceSeen: boolean }>>();
const key = (work: Activity, id: number) => `${work}:${id}`;
const announced = new WeakMap<Town, Set<string>>();
/** A completed move leaves the resident holding until the player has had time to give another order. */
export function waitingForAutoWork(person: Person, now: number): boolean {
    return person.activity === Activity.Holding && person.task === Activity.Idle && person.role === Role.Resident &&
        person.autoMode && !person.ordered && Number.isFinite(person.until) && now < person.until;
}
/** Says once, per site and material, that a building waits for something nobody has found yet. */
function announceShortage(town: Town, id: number): void {
    const site = town.building(id),
        lacking = site ? unsourcedMaterial(town, site) : null;
    if (!site || lacking === null) return;
    let told = announced.get(town);
    if (!told) announced.set(town, (told = new Set()));
    if (told.has(`${id}:${lacking}`)) return;
    told.add(`${id}:${lacking}`);
    const material = lacking === Product.Stone ? 'stone' : 'wood';
    town.notify(`No ${material} in sight for the ${structureSpec(site.kind).name}`);
}
/** The requested road owns its clearing, supply and prerequisite-road work. */
export function hasUnfinishedRoadwork(town: Town, person: Person): boolean {
    if (person.task !== Activity.Roadwork) return false;
    const road = town.roads().road(person.taskSite);
    return !!road && road.faction === person.faction &&
        (road.built < 1 || road.paving >= 0 || road.wear > 0);
}
export function clearAutomaticConstruction(person: Person): void { assignments.delete(person); }
export function registerAutomaticConstruction(town: Town, person: Person, work: Activity, id: number): void {
    if (person.task === work && person.taskSite === id)
        assignments.set(person, key(work, id));
}
/**
 * A site taken up by itself is worked from where the unit stands: it sets out for what the site lacks, or to its place
 * at the site, without first walking to the door. False when it could do nothing there and is free again at once.
 */
export function startAutomaticConstruction(town: Town, person: Person): boolean {
    if (person.task !== Activity.Building) return Number(person.task) !== Activity.Idle;
    person.approachingOrder = false;
    town.resumeOrder(person);
    return Number(person.task) !== Activity.Idle;
}
/**
 * A free unit is offered a site only when it has something for one more builder (`siteHasWork`). One who left it for
 * want of materials keeps away for a while, unless what it lacks can be had now (`siteSupplied`).
 */
export function automaticConstructionAllowed(town: Town, person: Person, work: Activity, id: number): boolean {
    if (work === Activity.Roadwork && !digsRoads(person)) return false;
    // With the rounds on, the fighting kinds never build (`night-roles.ts`).
    if (experiment('rounds') && isFighterType(person)) return false;
    const site = work === Activity.Roadwork ? town.roads().road(id) : town.building(id);
    if (!site || site.faction !== person.faction)
        return false;
    const at = work === Activity.Roadwork ? town.roadWorkPosition(id) : town.building(id)!.door();
    if (!at || distance(person.position, at) > automaticConstructionRadius || !siteHasWork(town, work, id)) return false;
    const left = blocked.get(person)?.get(key(work, id));
    if (!left || left.until <= town.time || siteStocked(town, work, id)) return true;
    // A tree or rock coming into sight brings it back; one that was in sight already when it left was out of its reach.
    return !left.sourceSeen && siteSourceInSight(town, work, id, person);
}
/**
 * A builder who cannot supply its site never stands waiting: it leaves the job, cargo in hand, for automatic work at
 * once, roads and buildings alike. `unsourced`: nothing anywhere could be had, which the player is told once.
 */
export function deferAutomaticConstruction(town: Town, person: Person, unsourced = true): boolean {
    if (person.task !== Activity.Building && person.task !== Activity.Roadwork)
        return false;
    // The builder goes back to other work, but not without a word: the player placed this site.
    if (unsourced && person.task === Activity.Building) announceShortage(town, person.taskSite);
    const taskKey = assignments.get(person) ?? key(person.task, person.taskSite);
    let retries = blocked.get(person);
    if (!retries) {
        retries = new Map();
        blocked.set(person, retries);
    }
    retries.set(taskKey, {
        until: town.time + blockedRetrySeconds,
        sourceSeen: siteSourceInSight(town, person.task, person.taskSite, person),
    });
    if (isOdin(person)) odinLeavesSite(town, person.task === Activity.Roadwork ? 'dig' : 'build', person.taskSite);
    assignments.delete(person);
    person.task = person.activity = Activity.Idle;
    person.taskSite = person.target = person.tree = person.supplyTarget = -1;
    person.supplyRoad = person.ordered = person.approachingOrder = person.aggressive = false;
    // Odin's acts are the player's or his own: he is never put on automatic work.
    if (!isOdin(person)) person.autoMode = true;
    person.path = [];
    person.until = person.scheduleAt = town.time;
    // What nobody has seen is looked for at once: a tree child who found nothing to gather goes, unless one already is.
    if (unsourced && scoutForSites(town, person)) person.activity = Activity.Idle;
    return true;
}
