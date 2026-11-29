import { footBoxesOverlap } from '../../packages/engine/src/person-collision';
import { dispatchWork, queueWork, type GameCommandApp } from '../../apps/web/src/native/game-commands';
import { beforeAll, describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { Activity, Person, Role, Calling, Race, Monster, AnimalKind } from '../../packages/engine/src/person';
import { Structure, Resources, Product } from '../../packages/engine/src/building-catalog';
import { Building } from '../../packages/engine/src/town-models';
import { MapDocument } from '../../packages/native-editors/src/map-document';
import { WorldMap } from '../../packages/engine/src/world-map';
import { Terrain, Layer } from '../../packages/engine/src/world-types';
import { point, add, distance, segmentDistance } from '../../packages/engine/src/geometry';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { copyNative } from '../../packages/engine/src/native-copy';
import { deposit } from '../../packages/engine/src/mining';
import { separatePeople } from '../../packages/engine/src/person-navigation';
import { enter } from '../../packages/engine/src/town-residents';
import { packAmount } from '../../packages/engine/src/carried-resources';
import { decodeTown, encodeTown } from '../../packages/engine/src/save-game';
let base: Town;
beforeAll(() => {
  const doc = new MapDocument(WorldMap.generate(5, 64, 64));
  doc.paint(point(32,32), 45, Terrain.Grass);
  doc.clearTrees(point(32,32),45);
  const world=doc.gameMap();
  world.ymir=null; world.fire=null; world.stream={path:[],width:[]}; world.sites=[];
  for (const layer of world.layers) layer.fill(.4);
  world.layer(Layer.Land).fill(1); world.layer(Layer.Ridge).fill(-1);
  // Policy fixtures remove unrelated map obstacles; real designed-map road tests
  // separately exercise all four directions and natural first-Camp construction.
  for (let y = 0; y < 64; ++y) for (let x = 0; x < 64; ++x)
    Object.assign(world.at(x, y), { terrain: Terrain.Grass, trees: 0, revealed: true, dungeon: -1 });
  world.reveal(32,32,100);
  base = new Town(world, 64);
  base.wildlifeDay = 0;
  const home = new Building(0, Structure.Camp, point(30, 30), 0, 0);
  base.placed.push(home); base.nextId = 1;
  base.migrateSettlements();
  Object.assign(base.stock(), new Resources(1000, 1000, 1000, 1000, 1000, 1000));
  const p = new Person(0, 'Policy worker', Role.Resident, Calling.Settler, Race.Human, 0, home.door());
  p.home = p.village = 0; p.food = p.rest = p.health = 1;
  base.folk = [p]; base.nextPerson = 1;
  base.editHour(12); base.tick(0);
});
function fixture(...tools: string[]) {
  const town = copyNative(base), worker = town.people()[0];
  // These policy cases isolate scheduling from optional tool-speed penalties.
  tools.forEach((item, index) => { worker.inventory[index] = { item, quantity: 1 }; worker.equipment[index ? 'tool2' : 'tool1'] = index + 1; });
  return town;
}
function step(town: Town, seconds: number) { for (let i=0;i<Math.ceil(seconds*10);++i) town.advance(.1); }
function road(town: Town) {
  const path=[sharpAnchor(point(31.2,30)), sharpAnchor(point(36,30))];
  expect(town.canBuildRoad(path).ok,town.canBuildRoad(path).reason).toBe(true);
  expect(town.buildRoad(path)).toBe(true);
  return town.roads().roads().at(-1)!;
}
describe('resident automatic policy', () => {
  it('selects a road before an unfinished building', () => {
    const town=fixture('camp-shovel'), p=town.people()[0], r=road(town);
    const b=new Building(town.nextId++, Structure.Tent, point(32,34),0,0);b.progress=0;town.placed.push(b);
    town.scheduleAutomatic(p);
    expect(p.task).toBe(Activity.Roadwork);expect(p.taskSite).toBe(r.id);
  });
  it('returns to Auto after a direct Move issued from Auto OFF', () => {
    const town=fixture(), p=town.people()[0]; town.setAuto(p.id,false);
    town.orderMove([p.id],add(p.position,point(2,0)));step(town,4);
    expect(p.autoMode).toBe(true);expect(p.ordered).toBe(false);expect(p.task).not.toBe(Activity.Moving);
  });
  it.each([1, 5])('waits at the clicked ground for 1.5 play seconds before taking work at %i×', (speed) => {
    const town = fixture('camp-shovel'), p = town.people()[0], goal = point(36, 34);
    const site = road(town);
    town.orderMove([p.id], goal);
    expect(p.ordered).toBe(true);
    for (let frame = 0; frame < 1200 && p.ordered; ++frame) town.advance(speed / 60, 1 / 60);
    expect(distance(p.position, goal)).toBeLessThan(.2);
    const arrival = { ...p.position };
    for (let frame = 0; frame < 89; ++frame) {
      town.advance(speed / 60, 1 / 60);
      expect(p.task).toBe(Activity.Idle);
      expect(p.position).toEqual(arrival);
    }
    for (let frame = 0; frame < 6; ++frame) town.advance(speed / 60, 1 / 60);
    expect(p.task).toBe(Activity.Roadwork);
    expect(p.taskSite).toBe(site.id);
  });
  it('preserves the remaining wait through a save and a speed change', () => {
    const town = fixture('camp-shovel'), p = town.people()[0], site = road(town);
    town.orderMove([p.id], point(36, 34));
    for (let frame = 0; frame < 1200 && p.ordered; ++frame) town.advance(5 / 60, 1 / 60);
    for (let frame = 0; frame < 45; ++frame) town.advance(5 / 60, 1 / 60);
    const loaded = decodeTown(encodeTown(town), map => new Town(map, 64, true));
    const resident = loaded.person(p.id)!;
    for (let frame = 0; frame < 43; ++frame) loaded.advance(2 / 60, 1 / 60);
    expect(resident.task).toBe(Activity.Idle);
    for (let frame = 0; frame < 8; ++frame) loaded.advance(2 / 60, 1 / 60);
    expect(resident.task).toBe(Activity.Roadwork);
    expect(resident.taskSite).toBe(site.id);
  });
  it('leaves the actual shelter when a new workplace changes the command target', () => {
    const town=fixture(),p=town.people()[0],home=town.camp()!;
    const job=new Building(1,Structure.Lumberyard,point(40,30),0,0);town.placed.push(job);
    p.position=home.door();enter(p,home.threshold());p.doorway=1;p.position=home.threshold();p.target=home.id;
    expect(town.assignJob([p.id],job.id)).toBe(true);town.resumeOrder(p);
    expect(distance(p.position,home.threshold())).toBeLessThan(.01);
    expect(distance(p.entrance,home.door())).toBeLessThan(.01);
  });
  it('does not automatically gather below two-thirds rest', () => {
    const town=fixture(),p=town.people()[0];p.rest=.5;
    town.map().at(33,32).trees=1;
    town.scheduleAutomatic(p);
    expect([Activity.Felling,Activity.Mining]).not.toContain(p.activity);
  });
  it('prioritizes a new road over ordinary hunger and thirst', () => {
    const town=fixture('camp-shovel'),p=town.people()[0],r=road(town);p.food=.2;p.hydration=.2;
    town.scheduleAutomatic(p);expect(p.task).toBe(Activity.Roadwork);expect(p.taskSite).toBe(r.id);
  });
  it('keeps hydration above the thirsty threshold for at least three days', () => {
    const town=fixture(),p=town.people()[0];town.setAuto(p.id,false);p.hydration=1;
    for(let i=0;i<3*3000;++i) town.tick(.1);
    expect(p.hydration).toBeGreaterThanOrEqual(.25);
  });
  it('does not replace an explicit target with hunger or rest', () => {
    const town=fixture(),p=town.people()[0];p.food=.1;p.rest=.1;p.health=.3;
    town.orderMove([p.id],point(36,32));const goal={...p.goal};
    town.scheduleAutomatic(p);expect(p.task).toBe(Activity.Moving);expect(p.goal).toEqual(goal);
    expect(p.ordered).toBe(true);
  });
  it('separates two residents following the same route without reversing progress', () => {
    const town=fixture(),p=town.people()[0];p.position=point(31,34);
    const other=copyNative(p);other.id=1;town.folk.push(other);
    town.orderMove([p.id],point(42,34));town.orderMove([other.id],point(42,34));
    let last=p.position.x;
    for(let i=0;i<20;++i) { town.advance(.1);expect(p.position.x).toBeGreaterThanOrEqual(last-.001);last=p.position.x; }
    expect(footBoxesOverlap(p.position,other.position)).toBe(false);
  });
  it('refuses an Attack order on a companion and leaves them unharmed', () => {
    const town=fixture(),p=town.people()[0],other=copyNative(p);other.id=1;other.position=add(p.position,point(.5,0));town.folk.push(other);
    town.orderStop([other.id]);expect(town.orderAttackPerson([p.id],other.id)).toBe(false);step(town,1.1);
    expect(p.attackPerson).toBe(-1);expect(other.health).toBe(1);expect(town.hits().some(h=>h.onPerson&&h.person===other.id)).toBe(false);
  });
  it('still strikes a resident of another settlement on an explicit Attack order', () => {
    const town=fixture(),p=town.people()[0],other=copyNative(p);other.id=1;other.faction=1;other.position=add(p.position,point(.5,0));town.folk.push(other);
    expect(town.orderAttackPerson([p.id],other.id)).toBe(true);step(town,1.1);
    expect(other.health).toBeLessThan(.95);expect(town.hits().some(h=>h.onPerson&&h.person===other.id)).toBe(true);
  });
  it('finishes a connected extension from an unfinished parent, including its reverse half', () => {
    const town=fixture('shovel','hammer'),p=town.people()[0];
    expect(town.buildRoad([sharpAnchor(point(31.2,30)),sharpAnchor(point(42,30))])).toBe(true);
    const parent=town.roads().roads().at(-1)!;
    expect(town.buildRoad([sharpAnchor(point(38,25)),sharpAnchor(point(38,38))])).toBe(true);
    const child=town.roads().roads().at(-1)!;expect(child.parent).toBe(parent.id);
    expect(town.orderRoadwork([p.id],child.id)).toBe(true);
    for(let i=0;i<1800 && child.built<1;++i)town.advance(.1);
    expect(parent.built).toBeGreaterThan(.6);expect(child.built,JSON.stringify({activity:Activity[p.activity],target:p.target,position:p.position,front:child.workPoint()})).toBe(1);
  });
  it('fetches distant paving materials beyond Camp reach and finishes the extension', () => {
    const town=fixture('camp-shovel'),p=town.people()[0];
    expect(town.buildRoad([sharpAnchor(point(31.2,30)),sharpAnchor(point(45,30))])).toBe(true);
    const parent=town.roads().roads().at(-1)!;parent.built=1;
    expect(town.buildRoad([sharpAnchor(point(45,30)),sharpAnchor(point(52,30))])).toBe(true);
    const child=town.roads().roads().at(-1)!;child.built=1;town.roadChanged();
    expect(town.pave(child.id)).toBe(true);expect(town.constructionSupplyCamp(Activity.Roadwork,child.id)).toBe(-1);
    expect(town.orderRoadwork([p.id],child.id)).toBe(true);
    // Standing by the camp's stores, the unit takes the stone there before it sets out, and carries it to the road.
    let carried=false;for(let i=0;i<2200 && !child.paved;++i){town.advance(.1);carried ||= p.activity===Activity.DeliveringMaterials&&p.carriedProduct===Product.Stone&&p.carrying>0;}
    expect(carried).toBe(true);expect(child.paved,JSON.stringify({activity:Activity[p.activity],position:p.position,material:child.materials})).toBe(true);
  });
  it('mines missing paving stone, returns to the distant road and completes it', () => {
    const town=fixture('camp-shovel'),p=town.people()[0];town.stock().stone=0;
    expect(town.buildRoad([sharpAnchor(point(31.2,30)),sharpAnchor(point(45,30))])).toBe(true);
    town.roads().roads().at(-1)!.built=1;
    expect(town.buildRoad([sharpAnchor(point(45,30)),sharpAnchor(point(52,30))])).toBe(true);
    const child=town.roads().roads().at(-1)!;child.built=1;town.roadChanged();
    let rocks=0;for(let x=45;x<53&&rocks<2;++x){town.map().at(x,32).terrain=Terrain.Rock;town.map().at(x,32).quarried=false;if(deposit(town.map(),x,32))++rocks;}
    expect(rocks).toBe(2);++town.changes;
    expect(town.pave(child.id)).toBe(true);expect(town.orderRoadwork([p.id],child.id)).toBe(true);
    const activities=new Set<Activity>();
    for(let i=0;i<2400&&!child.paved;++i){town.advance(.1);activities.add(p.activity);}
    expect(activities.has(Activity.Mining)).toBe(true);expect(activities.has(Activity.DeliveringMaterials)).toBe(true);
    expect(child.paved,JSON.stringify({activity:Activity[p.activity],task:p.task,target:p.target,cargo:p.carrying,materials:child.materials})).toBe(true);
  });
  it('immediately takes a building order during the arrival wait and goes for the materials before visiting the site', () => {
    const town=fixture(),p=town.people()[0],site=new Building(1,Structure.Tent,point(39,34),0,0);
    site.progress=0;site.materials.required.wood=3;town.placed.push(site);town.stock().wood=0;town.map().at(32,34).trees=1;
    town.orderMove([p.id],point(35,34));
    for (let frame = 0; frame < 1200 && p.ordered; ++frame) town.advance(1 / 60);
    expect(p.activity).toBe(Activity.Holding);
    expect(town.orderBuild([p.id],site.id)).toBe(true);
    expect(p.ordered).toBe(true);expect(p.taskSite).toBe(site.id);
    // Nothing to build with: no walk to the site; the tree is the first stop.
    expect(p.approachingOrder).toBe(false);expect(p.activity).toBe(Activity.Felling);expect(p.tree).toBe(34*town.map().width()+32);
    expect(distance(p.path.at(-1)!,site.door())).toBeGreaterThan(2);
  });
  it('keeps a road walk moving forward through a right-angle junction', () => {
    const town=fixture(),p=town.people()[0],path=[sharpAnchor(point(31.2,30)),sharpAnchor(point(40,30)),sharpAnchor(point(40,38))];
    expect(town.buildRoad(path)).toBe(true);const lane=town.roads().roads().at(-1)!;lane.built=1;town.roadChanged();town.tick(0);
    p.position=point(31.3,30);town.orderMove([p.id],point(40,37.5));
    let previous=0;
    for(let i=0;i<200&&p.ordered;++i){
      town.advance(.1);
      const progress=p.position.x<39.7?p.position.x-31.3:8.7+Math.max(0,p.position.y-30);
      expect(progress).toBeGreaterThanOrEqual(previous-.05);previous=progress;
      expect(Math.min(segmentDistance(p.position,point(31.2,30),point(40,30)),segmentDistance(p.position,point(40,30),point(40,38)))).toBeLessThan(.35);
    }
    expect(distance(p.position,point(40,37.5))).toBeLessThan(.3);
  });
  it('lets two road workers finish without occupying one identical work position', () => {
    const town=fixture('shovel'),p=town.people()[0],other=copyNative(p);other.id=1;other.position=add(p.position,point(.5,0));town.folk.push(other);
    const r=road(town);town.orderRoadwork([p.id,other.id],r.id);
    let separated=false;
    for(let i=0;i<600&&r.built<1;++i){town.advance(.1);if(p.activity===Activity.Roadwork&&other.activity===Activity.Roadwork)separated ||= distance(p.position,other.position)>.3;}
    expect(r.built).toBe(1);expect(separated).toBe(true);
  });
  it('keeps a melee settler moving past an enemy until given an attack-move order', () => {
    const town=fixture(),p=town.people()[0],destination=point(37,33);
    town.orderMove([p.id],destination);const foe=new Monster(88,-1,add(p.position,point(.5,0)));
    foe.animal=AnimalKind.Wolf;foe.angry=true;foe.health=1;foe.home={...foe.position};foe.provokedBy=p.id;town.animals.push(foe);
    town.advance(.1);expect(p.activity).toBe(Activity.Moving);expect(p.task).toBe(Activity.Moving);expect(p.goal).toEqual(destination);
    for(let i=0;i<100&&p.ordered;++i){town.advance(.1);if(p.ordered)expect(p.activity).not.toBe(Activity.Fighting);}
    expect(p.ordered).toBe(false);expect(p.autoMode).toBe(true);expect(distance(p.position,destination)).toBeLessThan(.3);expect(foe.health).toBe(1);
    foe.position=add(p.position,point(.5,0));foe.home={...foe.position};foe.angry=true;foe.provokedBy=p.id;
    town.orderAttackMove([p.id],point(33,33));town.advance(.1);expect(p.activity).toBe(Activity.Fighting);
  });
  it('keeps two workshop workers at distinct stable outdoor apron positions', () => {
    const town=fixture(),p=town.people()[0],other=copyNative(p);other.id=1;town.folk.push(other);
    const mill=new Building(1,Structure.Sawmill,point(36,34),0,0);mill.village=0;town.placed.push(mill);++town.changes;
    expect(town.assignJob([p.id,other.id],mill.id)).toBe(true);step(town,12);
    expect(p.activity).toBe(Activity.Working);expect(other.activity).toBe(Activity.Working);
    expect(footBoxesOverlap(p.position,other.position)).toBe(false);
    const positions=town.people().map(p=>({...p.position}));step(town,3);
    expect(town.people().map(p=>p.position)).toEqual(positions);
    expect(p.inside||other.inside).toBe(false);expect(mill.workedSeconds).toBeGreaterThan(4);
  });
  it('separates stationary fighters within attack range while attacks continue', () => {
    const town=fixture(),p=town.people()[0],other=copyNative(p);other.id=1;town.folk.push(other);
    const foe=new Monster(88,-1,add(p.position,point(.5,0)));foe.animal=AnimalKind.Cow;foe.health=100;foe.home={...foe.position};town.animals.push(foe);
    town.orderAttack([p.id,other.id],foe.id);step(town,4);
    expect(footBoxesOverlap(p.position,other.position)).toBe(false);
    expect(distance(p.position,foe.position)).toBeLessThan(.91);expect(distance(other.position,foe.position)).toBeLessThan(.91);
    // Attacks go on while they stand apart (blows land on their swings' contact, so the count is not pinned).
    expect(foe.health).toBeLessThan(100);
  });
  it('finishes a clicked gathering target, keeps the wood in the pack, then returns to Auto', () => {
    const town=fixture(),p=town.people()[0];town.stock().wood=0;town.map().at(33,32).trees=1;town.setAuto(p.id,false);
    expect(town.orderChop([p.id],32*64+33)).toBe(true);
    for(let i=0;i<300&&(!p.autoMode||p.carrying>0);++i)town.advance(.1);
    expect(town.map().at(33,32).trees).toBe(0);expect(town.stock().wood).toBe(0);expect(packAmount(p,Product.Wood)).toBe(3);expect(p.autoMode).toBe(true);expect(p.ordered).toBe(false);
  });
  it('a builder an older save left waiting for materials goes to gather them at once', () => {
    const town=fixture(),p=town.people()[0],b=new Building(1,Structure.Tent,point(36,34),0,0);b.progress=0;b.materials.required.wood=3;town.placed.push(b);town.stock().wood=0;
    town.map().at(37,35).trees=1;
    p.task=Activity.Building;p.taskSite=b.id;p.activity=Activity.WaitingMaterials;p.until=town.clock()+3;
    town.scheduleAutomatic(p);expect(p.activity).toBe(Activity.Felling);expect(p.task).toBe(Activity.Building);expect(p.taskSite).toBe(b.id);
  });
  it('an assigned mill worker gathers raw input, delivers it and resumes production', () => {
    const town=fixture('axe','saw'),p=town.people()[0],mill=new Building(1,Structure.Sawmill,point(36,34),0,0);mill.village=0;
    town.placed.push(mill);town.stock().wood=0;town.stock().planks=0;town.map().at(34,35).trees=1;++town.changes;
    expect(town.assignJob([p.id],mill.id)).toBe(true);
    const seen=new Set<Activity>();for(let i=0;i<1000&&town.stock().planks<1;++i){town.advance(.1);seen.add(p.activity);}
    expect(seen.has(Activity.Felling)).toBe(true);expect(seen.has(Activity.Hauling)).toBe(true);
    expect(town.stock().planks,JSON.stringify({activity:Activity[p.activity],tree:p.tree,until:p.until,time:town.clock(),stock:town.stock()})).toBeGreaterThan(0);
    expect(p.job).toBe(mill.id);expect(p.task).toBe(Activity.Working);
  });
  it('returns to a partial bridge front after gathering the next material load', () => {
    const town=fixture('shovel','axe'),p=town.people()[0];town.stock().wood=town.stock().stone=0;
    town.map().stream={path:[point(38.5,25),point(38.5,35)],width:[3,3]};
    for(let y=25;y<=35;++y)for(let x=37;x<=39;++x)town.map().at(x,y).terrain=Terrain.Water;
    town.map().at(34,32).trees=4;
    let rocks=0;for(let x=31;x<37;++x){town.map().at(x,34).terrain=Terrain.Rock;town.map().at(x,34).quarried=false;if(deposit(town.map(),x,34))++rocks;}
    expect(rocks).toBeGreaterThan(0);++town.changes;
    const path=[sharpAnchor(point(31.2,30)),sharpAnchor(point(43,30))];
    expect(town.canBuildRoad(path).ok,town.canBuildRoad(path).reason).toBe(true);expect(town.buildRoad(path)).toBe(true);
    const bridge=town.roads().roads().at(-1)!;expect(bridge.materials.required.wood).toBeGreaterThan(3);
    expect(town.orderRoadwork([p.id],bridge.id)).toBe(true);
    const states:unknown[]=[];let last='';
    for(let i=0;i<3000&&bridge.built<1;++i){town.advance(.1);const now=Activity[p.activity]+':'+p.target;if(now!==last){states.push({time:town.clock(),state:now,progress:bridge.built,front:bridge.workPoint(),walkable:town.grid.walkable(bridge.workPoint()),cargo:p.carrying});last=now;}}
    expect(bridge.built,JSON.stringify(states.slice(-12))).toBe(1);
  });
  it('finishes the entire chosen prerequisite road before resuming the building', () => {
    const town=fixture('shovel','hammer'),p=town.people()[0];
    expect(town.buildRoad([sharpAnchor(point(31.2,30)),sharpAnchor(point(42,30))])).toBe(true);
    const lane=town.roads().roads().at(-1)!,site=new Building(1,Structure.Tent,point(36,31.1),0,0);
    site.progress=0;town.placed.push(site);p.task=Activity.Building;p.taskSite=site.id;p.ordered=false;
    expect(town.layRoadFirst(p,site.id)).toBe(true);
    let firstBuildingAt=-1;
    for(let i=0;i<1000&&(!site.built()||lane.built<1);++i){town.advance(.1);if(site.progress>0&&firstBuildingAt<0)firstBuildingAt=lane.built;}
    expect(firstBuildingAt).toBe(1);expect(lane.built).toBe(1);expect(site.built()).toBe(true);
  });
  it('global parent and bridge requests complete through gathering and delivery', () => {
    const town=fixture('shovel','axe'),p=town.people()[0],other=copyNative(p);other.id=1;other.position=add(p.position,point(.5,0));town.folk.push(other);
    town.stock().wood=town.stock().stone=0;
    town.map().stream={path:[point(38.5,25),point(38.5,35)],width:[3,3]};
    for(let y=25;y<=35;++y)for(let x=37;x<=39;++x)town.map().at(x,y).terrain=Terrain.Water;
    town.map().at(34,32).trees=4;
    for(let x=31;x<37;++x){town.map().at(x,34).terrain=Terrain.Rock;town.map().at(x,34).quarried=false;}
    ++town.changes;
    expect(town.buildRoad([sharpAnchor(point(31.2,30)),sharpAnchor(point(36,30))])).toBe(true);
    const parent=town.roads().roads().at(-1)!;
    expect(town.buildRoad([sharpAnchor(point(36,30)),sharpAnchor(point(43,30))])).toBe(true);
    const child=town.roads().roads().at(-1)!;
    const app={town,workQueue:[],workSerial:0n,lastDispatch:-1,stoppedWork:new Map<number,bigint>()} as unknown as GameCommandApp;
    app.dispatchWork=dispatchWork.bind(app);app.queueWork=queueWork.bind(app);
    app.queueWork(Activity.Roadwork,parent.id);app.queueWork(Activity.Roadwork,child.id);
    let harvested=false;
    // Keep the same deadline while the next dispatch retires completed requests. A crew mate with nothing to bring
    // goes to other work meanwhile instead of keeping the road (nobody waits for materials).
    for(let i=0;i<2400&&(child.built<1||app.workQueue.length>0);++i){
      town.advance(.1);app.dispatchWork();
      harvested ||= town.people().some(p=>p.activity===Activity.Felling||p.activity===Activity.Mining);
      expect(town.people().some(p=>p.activity===Activity.WaitingMaterials)).toBe(false);
    }
    expect(harvested).toBe(true);expect(parent.built).toBe(1);expect(child.built).toBe(1);expect(app.workQueue).toHaveLength(0);
  });
  it('walks around an anchored worker without moving its work position', () => {
    const town=fixture(),mover=town.people()[0],worker=copyNative(mover);worker.id=1;
    mover.position=point(32,35);mover.path=[point(39,35)];mover.activity=Activity.Moving;mover.ordered=true;
    worker.position=point(35,35);worker.path=[];worker.activity=Activity.Working;worker.task=Activity.Working;worker.ordered=true;town.folk.push(worker);
    let last=mover.position.x;
    for(let i=0;i<80&&mover.moving();++i){town.walk(mover,.1);separatePeople(town,.1);expect(footBoxesOverlap(mover.position,worker.position)).toBe(false);expect(mover.position.x).toBeGreaterThanOrEqual(last-.001);last=mover.position.x;expect(worker.position).toEqual(point(35,35));}
    expect(distance(mover.position,point(39,35))).toBeLessThan(.01);
  });
  for (const kind of ['lay', 'pave', 'repair'] as const)
    it(`returns to Auto after a direct ${kind} road command issued from Auto OFF`, () => {
      const town=fixture('camp-shovel'),p=town.people()[0],r=road(town);
      if(kind!=='lay'){r.built=1;town.roadChanged();}
      if(kind==='pave')expect(town.pave(r.id)).toBe(true);
      if(kind==='repair')r.wear=.5;
      town.setAuto(p.id,false);expect(town.orderRoadwork([p.id],r.id)).toBe(true);
      for(let i=0;i<1200&&!p.autoMode;++i)town.advance(.1);
      expect(r.built).toBe(1);if(kind==='pave')expect(r.paved).toBe(true);if(kind==='repair')expect(r.wear).toBe(0);
      expect(p.autoMode,JSON.stringify({activity:Activity[p.activity],task:Activity[p.task],ordered:p.ordered,site:p.taskSite})).toBe(true);
      expect(p.ordered).toBe(false);
    });
  it('returns to Auto after direct mining with the stone kept in the pack', () => {
    const town=fixture(),p=town.people()[0];town.stock().stone=0;
    let cell=-1;for(let x=32;x<39;++x){town.map().at(x,33).terrain=Terrain.Rock;town.map().at(x,33).quarried=false;if(deposit(town.map(),x,33)){cell=33*64+x;break;}}
    expect(cell).toBeGreaterThan(0);++town.changes;town.setAuto(p.id,false);expect(town.orderMine([p.id],cell)).toBe(true);
    for(let i=0;i<500&&(!p.autoMode||p.carrying>0);++i)town.advance(.1);
    expect(town.map().at(cell%64,Math.floor(cell/64)).quarried).toBe(true);expect(town.stock().stone).toBe(0);expect(packAmount(p,Product.Stone)).toBe(3);expect(p.autoMode).toBe(true);expect(p.ordered).toBe(false);
  });
  it('releases a legacy mining order walking to a boulder removed by the new spacing', () => {
    const town = fixture(), miner = town.people()[0], oldCell = 34 * 64 + 31;
    town.stock().stone = 0;
    town.map().at(31, 34).terrain = Terrain.Rock;
    expect(town.orderMine([miner.id], oldCell)).toBe(true);
    expect(miner.moving()).toBe(true);
    // Two adjoining boulders existed on old maps. Only the second is exposed by the new spacing.
    town.map().at(32, 34).terrain = Terrain.Rock;
    expect(deposit(town.map(), 31, 34)).toBe(false);
    const loaded = decodeTown(encodeTown(town), map => new Town(map, 64, true));
    const resident = loaded.person(miner.id)!;
    for (let n = 0; n < 300 && resident.ordered; ++n) loaded.advance(.1);
    expect(resident.ordered).toBe(false);
    expect(resident.taskSite).not.toBe(oldCell);
    expect(resident.autoMode).toBe(true);
  });
  it('returns to Auto after the explicit attack target dies', () => {
    const town=fixture(),p=town.people()[0],animal=new Monster(88,-1,add(p.position,point(.5,0)));animal.animal=AnimalKind.Chicken;animal.health=1;animal.home={...animal.position};town.animals.push(animal);
    town.setAuto(p.id,false);expect(town.orderAttack([p.id],animal.id)).toBe(true);
    for(let i=0;i<200&&!p.autoMode;++i)town.advance(.1);
    expect(animal.health).toBeLessThanOrEqual(0);expect(p.autoMode).toBe(true);expect(p.ordered).toBe(false);
  });
  it('preserves an explicit Stop until another command', () => {
    const town=fixture(),p=town.people()[0];town.orderStop([p.id]);step(town,4);
    expect(p.autoMode).toBe(false);expect(p.activity).toBe(Activity.Holding);expect(p.path).toHaveLength(0);
  });
});
