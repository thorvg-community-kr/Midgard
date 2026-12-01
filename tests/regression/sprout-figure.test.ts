import { describe, expect, it } from 'vitest';
import {
  SproutFigure,
  sproutCut,
  sproutItem,
  sproutHeight,
  sproutInk,
  type SproutLook,
  type SproutMake,
} from '../../packages/native-renderer/src/sprout-figure';
import {
  cuePhase,
  cueTo,
  keyPose,
  mixPose,
  newPose,
  rig,
  sampleClip,
} from '../../packages/native-renderer/src/sprout-skeleton';
import { drawGuide } from '../../packages/native-renderer/src/sprout-ink-drawing';
import { lightParts } from '../../packages/native-renderer/src/sprout-light';
import { portrait } from '../../packages/native-renderer/src/sprout-portrait';
import type { DrawingPart } from '../../packages/native-renderer/src/sprout-curves';
import { guideAt, intervals } from '../../packages/native-renderer/src/sprout-drawings';
import { changeDrawing, drawingAt, exposure } from '../../packages/native-renderer/src/sprout-inbetweens';
import { newFacing, walkerFacing, wayAlong } from '../../packages/native-renderer/src/figure-facing';
import { OdinDoll, odinLevel, odinRest, odinSeat, odinSpear, odinStride, odinThrust } from '../../packages/native-renderer/src/odin-figure';
import odinKit from '../../packages/native-renderer/src/assets/odin.json';
import { batchSprouts, crowdLayers, SproutBatch } from '../../packages/native-renderer/src/sprout-batches';
import { PictureNode, SceneNode, ShapeNode } from '../../packages/native-renderer/src/paint';
import { Rings } from '../../packages/native-renderer/src/outline-rings';

import { Calling, Person, Race, Role } from '../../packages/engine/src/person';
import { hammerTiming, harvestTiming } from '../../packages/engine/src/work-timing';
import { strikePhase } from '../../packages/native-renderer/src/hit-response';
import { sproutLook } from '../../packages/native-renderer/src/world-sprouts';

const itemLooks = [null, 'axe', 'pickaxe', 'hammer', 'sword', 'mace', 'spear', 'bow'];
const makes: SproutMake[] = ['wood', 'stone', 'iron'];
const person = (i: number): SproutLook => ({ tree: i % 4, person: i % 12 });

describe('the small figure of a tree child', () => {
  it('is drawn in a crowd with at most seven fills, whoever it is and whatever it wears and holds', () => {
    for (let i = 0; i < 24; i++)
      for (const make of makes)
        for (const item of itemLooks)
          for (const armour of [0, 1, 2, 3]) {
            const look = {
                ...person(i),
                head: armour & 1 ? { part: 'helmet' as const, make } : null,
                mail: armour & 2 ? make : null,
                shield: item === 'sword' ? make : null,
              },
              crowd = new SproutFigure(look, 'crowd');
            crowd.hold(sproutItem(item, make), make);
            crowd.carry(i % 5 === 0);
            crowd.pose(keyPose(newPose(), 'walk-contact'));
            expect(crowd.fills.length, `${i} ${item} ${make} ${armour}`).toBeLessThanOrEqual(7);
          }
  });
  it('keeps the wide populated view batched and reveals the cubic detail as the camera approaches', () => {
    expect([sproutCut(60, true), sproutCut(2.46 * sproutHeight, true), sproutCut(30, false), sproutCut(16, false), sproutCut(16, true)]).toEqual([
      'fine',
      'crowd',
      'middle',
      'coarse',
      'crowd',
    ]);
  });
  it('shares disjoint crowd outlines while preserving each person, reflection and painter slot', () => {
    const people = [0, 1, 2].map(i => {
      const f = new SproutFigure(person(i), 'crowd');
      f.hold('axe');
      f.pose(keyPose(newPose(), 'walk-pass'));
      f.root.transform([i === 1 ? -1 : 1, 0, i * 20, 0, 1, 0, 0, 0, 1]);
      return f;
    });
    const order = people.map(f => f.root);
    const batch = batchSprouts(order, 1.4)[0] as SproutBatch;
    expect(batch).toBeInstanceOf(SproutBatch);
    expect(batch.members.map(m => m.paint)).toEqual(order);
    const inkAt = (root: SceneNode, x: number, y: number) => {
      const m = root.matrix;
      let ink;
      for (const node of root.children) {
        if (node instanceof ShapeNode && node.rings?.covers((x - m[2]) / m[0], (y - m[5]) / m[4]))
          ink = node.color!.join();
      }
      return ink;
    };
    for (let x = -8.3; x <= 49; x += 0.5)
      for (let y = -14.2; y <= 1; y += 0.5)
        expect(inkAt(batch, x, y)).toBe(order.map(root => inkAt(root, x, y)).find(Boolean));
    const versions = batch.children.map(node => node.version);
    order.forEach(root => root.translate(root.matrix[2] + 3, 1));
    expect(batchSprouts(order, 1.4)[0]).toBe(batch);
    expect(batch.children.map(node => node.version)).toEqual(versions);
    people[0].pose(keyPose(newPose(), 'walk-down'));
    expect(batchSprouts(order, 1.4)[0]).toBe(batch);
    expect(batch.children.some((node, i) => node.version !== versions[i])).toBe(true);
    const tree = new SceneNode();
    const separated = [order[0], tree, order[1], order[2]];
    expect(batchSprouts(separated, 1.4)).toEqual(separated);
    order[1].translate(order[0].matrix[2], order[0].matrix[5]);
    expect(batchSprouts(order, 1.4)).toEqual(order);
    people[0].detail('fine');
    order[1].translate(23, 1);
    expect(batchSprouts(order, 1.4)).toEqual(order);
  });
  it('keeps the palette and transparent gaps of a crowd drawing when its held picture is reused', () => {
    const people = Array.from({ length: 8 }, (_, i) => {
      const f = new SproutFigure({ person: i, tree: i % 4 }, 'crowd');
      f.root.translate(i * 24, 0);
      return f;
    });
    const order = people.map(f => f.root);
    const batch = batchSprouts(order, 2.46)[0] as SproutBatch;
    expect(batch.cards).toBe(true);
    const holder = batch.children[0] as SceneNode;
    const first = holder.children[0] as PictureNode;
    const reference = (x: number, y: number) => {
      for (const shape of [...people[0].fills].reverse()) {
        const rings = shape.rings!;
        let winding = 0, first = 0;
        for (let n = 0; n < rings.count; n++) {
          const end = first + rings.sizes[n] * 2;
          for (let i = first, last = end - 2; i < end; last = i, i += 2) {
            const ax = rings.points[last], ay = rings.points[last+1], bx = rings.points[i], by = rings.points[i+1];
            const side = (bx-ax)*(y-ay) - (by-ay)*(x-ax);
            if (ay <= y && by > y && side > 0) winding++;
            if (ay > y && by <= y && side < 0) winding--;
          }
          first = end;
        }
        if (winding) return shape.color;
      }
    };
    let solid = 0;
    for (let y = 0; y < first.height; y++) for (let x = 0; x < first.width; x++) {
      const px = first.matrix[2] + (x + .5) / 4, py = first.matrix[5] + (y + .5) / 4;
      const samples = [[-1,-1],[-1,1],[1,-1],[1,1]].map(([a,b]) => reference(px + a/16, py + b/16));
      const i = (x + y * first.width) * 4;
      const rgba = [0,1,2,3].map(ch => Math.round(samples.reduce((v,c) => v + (c?.[ch] ?? 0), 0)/4));
      expect([...first.data.subarray(i,i+4)]).toEqual(rgba);
      if (rgba[3] === 255) solid++;
    }
    expect(solid).toBeGreaterThan(100);
    people[0].pose(keyPose(newPose(), 'walk-down'));
    batchSprouts(order, 2.46);
    expect(first.alpha).toBe(0);
    people[0].pose(newPose());
    batchSprouts(order, 2.46);
    expect(first.alpha).toBe(255);
    expect(holder.children).toEqual([first]);
  });
  it('preserves the local order when two people wear equipment of different makes in opposite layers', () => {
    const people = [[80, 160], [160, 80], [80, 160]].map((inks, i) => {
      const root = new SceneNode().translate(i * 16, 0);
      const layers = inks.map(ink => {
        const rings = new Rings().corner(0, 0).corner(5, 0).corner(5, 5).corner(0, 5).close();
        const shape = new ShapeNode().fill(ink, 0, 0).outline(rings);
        root.add(shape);
        return { rank: 8, rings, shape };
      });
      crowdLayers(root, layers);
      return root;
    });
    const [batch] = batchSprouts(people, 1.4) as SproutBatch[];
    const colours = [2, 18, 34].map(x => (batch.children as ShapeNode[]).filter(shape =>
      shape.rings!.covers(x, 2)).at(-1)?.color?.[0]);
    expect(colours).toEqual([160, 80, 160]);
  });
  it("lands the blow of a clip on the engine's contact, wherever that falls in the stroke", () => {
    // The axe's strike key is at 0.62 of its clip; the engine's contact at 0.3 or 0.8 of the stroke.
    expect(cueTo('axe', 0.3, 0.3)).toBeCloseTo(0.62);
    expect(cueTo('axe', 0.8, 0.8)).toBeCloseTo(0.62);
    expect(cueTo('axe', 0.15, 0.3)).toBeCloseTo(0.31);
  });
  it('selects the twelve complete illustrated faces reproducibly from the world and child', () => {
    const portraits = new Set<number>();
    for (let id = 0; id < 160; id++) {
      const child = new Person(id, 'Child', Role.Resident, Calling.Settler, Race.TreeBorn, 0, { x: 1, y: 2 });
      const first = sproutLook(child, 5);
      child.loot = (id + 1) % 4;
      expect(sproutLook(child, 5).person).toBe(first.person);
      portraits.add(first.person);
    }
    expect([...portraits].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i));
  });
  it('visits every drawn contact at its authored time and has passing drawings between keys', () => {
    for (const [clip, names] of Object.entries(rig.clips)) {
      const times=intervals(clip);
      for(const name of names){
        const p=keyPose(newPose(),name),a=exposure(p,{person:0,item:null});
        expect(times[a.index]).toBeCloseTo(rig.keys[name].phase);
      }
      if(names.length>1)expect(times.length).toBeGreaterThan(names.length);
    }
    for(const [clips,at] of [
      [['cut','thrust','bow','maul','brace'],strikePhase],
      [['hammer'],hammerTiming.impact/hammerTiming.period],
      [['axe','pick'],harvestTiming.impact/harvestTiming.period],
    ] as const)for(const clip of clips)expect(cueTo(clip,at,at)).toBeCloseTo(cuePhase(clip));
  });
  it('draws the passing reaction and return poses while the garment and grip keep their marks', () => {
    const rest = newPose(), recoil = keyPose(newPose(), 'struck-recoil');
    const figure = new SproutFigure({ ...person(0), shield: 'iron' });
    const exposures = new Set<string>();
    for (const weight of [0, .25, .5, .75, 1]) {
      figure.pose(mixPose(newPose(), rest, recoil, weight));
      exposures.add(JSON.stringify(figure.fills.map(fill => fill.commands)));
    }
    expect(exposures.size).toBe(5);
    const costume = {person: 4, item: 'maul'};
    const a = exposure(keyPose(newPose(), 'maul-overhead'), costume);
    const b = exposure(keyPose(newPose(), 'axe-follow'), costume);
    const drawing = changeDrawing(a,b,costume,.5);
    const start=drawingAt(a,costume), end=drawingAt(b,costume);
    expect(drawing.marks.waist[1]).toBeCloseTo((start.marks.waist[1]+end.marks.waist[1])/2);
    const [x,y]=drawing.marks.grip, [xx,yy]=drawing.marks.secondGrip, [tipX,tipY]=drawing.marks.tip;
    expect((xx-x)*(tipY-y)-(yy-y)*(tipX-x)).toBeCloseTo(0);
  });
  it('sends closed native cubics to ThorVG and flattens only the distant drawing', () => {
    const f=new SproutFigure(person(0),'fine');
    f.hold('axe','iron'); f.pose(keyPose(newPose(),'axe-overhead'));
    for(const shape of f.fills){
      expect(shape.commands[0][0]).toBe('M');
      expect(shape.commands.at(-1)).toEqual(['Z']);
      expect(shape.commands.slice(1,-1).every(c=>c[0]==='C')).toBe(true);
      expect(shape.rings).toBeUndefined();
    }
    const at=(t:number)=>exposure(sampleClip(newPose(),'axe',t),{person:0,item:'axe'});
    const a=drawingAt(at(.46),{person:0,item:'axe'}), b=drawingAt(at(.54),{person:0,item:'axe'});
    expect(a.parts.map(p=>[p.name,p.path.length])).toEqual(b.parts.map(p=>[p.name,p.path.length]));
    const handed=(p:typeof a)=>{
      const {grip,secondGrip,tip}=p.marks,dx=tip[0]-grip[0],dy=tip[1]-grip[1];
      return (secondGrip[0]-grip[0])*dy-(secondGrip[1]-grip[1])*dx;
    };
    expect(handed(a)).toBeCloseTo(0);expect(handed(b)).toBeCloseTo(0);
    expect(a.marks.tip[1]).toBeLessThan(a.marks.grip[1]);
    expect(b.marks.tip[0]).toBeGreaterThan(b.marks.grip[0]);
    f.detail('crowd');f.pose(keyPose(newPose(),'axe-overhead'));
    expect(f.fills.every(s=>s.commands.length===0 && s.rings!.used>0)).toBe(true);
  });
  it('keeps both endpoint drawings exact and moves the controls of an admitted middle exposure', () => {
    const costume={person:0,item:null};
    const times=intervals('portrait');
    const pose=(t:number)=>exposure(sampleClip(newPose(),'portrait',t),costume);
    const middle=pose(times[1]/3);
    expect(middle.t).toBeCloseTo(1/3);
    const start=drawingAt(pose(0),costume),end=drawingAt(pose(times[1]),costume),between=drawingAt(middle,costume);
    expect(between.parts.map(p=>p.name)).toEqual(start.parts.map(p=>p.name));
    expect(between.parts.every(p=>p.path.slice(0,2).join()===p.path.slice(-2).join())).toBe(true);
    expect(between.parts.find(p=>p.name==='near-leg')!.path).toEqual(start.parts.find(p=>p.name==='near-leg')!.path);
    const near=(d:typeof start)=>d.parts.find(p=>p.name==='near-mitten')!.path;
    expect(near(between)).not.toEqual(near(start));expect(near(between)).not.toEqual(near(end));
  });
  it('releases the string and shaft together at the engine’s bow contact', () => {
    const costume={person:8,item:'bow'};
    const take=(name:string)=>drawingAt(exposure(keyPose(newPose(),name),costume),costume);
    const drawn=take('bow-draw'), loose=take('bow-loose');
    expect(drawn.marks.string).toEqual(drawn.marks.near);
    expect(drawn.parts.some(p=>p.name==='arrow')).toBe(true);
    expect(loose.parts.some(p=>p.name==='arrow')).toBe(false);
    expect(loose.marks.string[0]-loose.marks.near[0]).toBeGreaterThan(45);
  });
  it('draws a plain rounded leg on eight cubics and exchanges the leg ends over the stride', () => {
    const c={person:0,item:null};
    const g=drawingAt(exposure(keyPose(newPose(),'walk-contact'),c),c);
    for(const side of ['near','far']){
      const path=g.parts.find(p=>p.name===side+'-leg')!.path;
      expect(path.length).toBe(2+8*6);
      expect(path.slice(-2)).toEqual(path.slice(0,2));
    }
    const guide=guideAt('walk',0);
    expect(guideAt('walk',0,true).back).toEqual(guide.front);
    expect(guideAt('walk',1-1e-6).back[0]).toBeCloseTo(guide.front[0],2);
    expect(guideAt('portrait',0).back).toEqual(guideAt('portrait',.5).back);
  });

  it('brings two separate round ends under the hips at the top of the newborn hop and lands on both', () => {
    for (const name of ['hop-air', 'hop-land']) {
      const g = guideAt('hop', rig.keys[name].phase);
      const d = drawGuide(g,'hop',{ person: 0, item: null });
      const { backContact, frontContact } = d.marks;
      expect(Math.abs(frontContact[1]-backContact[1])).toBeLessThan(.01);
      expect(frontContact[0]-backContact[0]).toBeGreaterThan(16.4);
      if (name === 'hop-air') {
        expect(frontContact[0]-backContact[0]).toBeLessThan(30);
        expect(Math.abs((frontContact[0]+backContact[0])/2-g.hip[0])).toBeLessThan(5);
        expect(backContact[1]).toBeLessThan(-30);
      } else expect(backContact[1]).toBeCloseTo(2.5);
      for (const side of ['near','far']) {
        const leg=d.parts.find(p=>p.name===side+'-leg')!;
        expect(leg.ink.split('.')[0]).toBe('folkLeather');
        const path=leg.path;
        expect(Math.hypot(path[18]-path[30],path[19]-path[31])).toBeCloseTo(16.4);
      }
    }
  });
  it('lights the right of the garment in world space and keeps the same centred oval eye on all twelve faces', () => {
    for (let i=0;i<12;i++) {
      const features: DrawingPart[]=[];
      portrait(features,(x,y)=>[x,y],i);
      const eye=features.find(p=>p.name==='eye')!.path;
      expect(eye[0]).toBe(30);
      expect(eye[1]).toBeCloseTo(-14-4.1*1.15);
      expect(eye[6]).toBeCloseTo(30+2.05*1.15);
      const d=drawGuide(guideAt('portrait',0),'portrait',{person:i,item:null});
      const coat=d.parts.find(p=>p.name==='tunic')!, centre=coat.path.filter((_,j)=>j%6===0).reduce((a,b)=>a+b,0)/((coat.path.length-2)/6+1);
      for (const side of [-1,1]) {
        const parts=lightParts(d.parts,side),shade=parts.find(p=>p.name==='tunic-shade')!;
        expect(shade.ink).toBe(coat.ink+'.shade');
        const xs=shade.path.filter((_,j)=>j%2===0);
        expect(side*(xs.reduce((a,b)=>a+b,0)/xs.length-centre)).toBeGreaterThan(4);
        expect(d.marks.headAnchor).toEqual(d.marks.neck);
      }
    }
  });
  it('retains bow paints through nock and release and skips an already displayed exposure', () => {
    for (const cut of ['fine','crowd'] as const) {
      const f=new SproutFigure(person(8),cut), p=newPose();
      f.hold('bow');
      for (const n of ['bow-draw','bow-loose','bow-draw']) f.pose(keyPose(p,n));
      const retained=[...f.root.children];
      for (const n of ['bow-loose','bow-draw','bow-loose']) f.pose(keyPose(p,n));
      expect(f.root.children).toEqual(retained);
      const before=f.fills.map(layer=>layer.pathVersion);
      f.pose(p);
      expect(f.fills.map(layer=>layer.pathVersion)).toEqual(before);
      expect(f.face(-1)).toBe(true);
      f.pose(p);
      expect(f.fills.some((layer,i)=>layer.pathVersion!==before[i])).toBe(true);
      expect(f.face(-1)).toBe(false);
    }
  });

});
describe('the facing of a small figure', () => {
  it('turns for a path that leads clearly across the screen, never for a shove while standing, toward its foe, never mid-stroke', () => {
    const f = newFacing(1),
      at = { x: 10, y: 10 };
    // Up the screen (north-west in tiles) and a little to the left: no turn.
    expect(walkerFacing(f, wayAlong(at, [{ x: 9.6, y: 9.4 }]), 0, false)).toBe(1);
    // Standing, whatever pushes it: no way, no turn.
    expect(walkerFacing(f, wayAlong(at, []), 0, false)).toBe(1);
    expect(walkerFacing(f, wayAlong(at, [{ x: 10.02, y: 10 }]), 0, false)).toBe(1);
    // A path that leads to the left of the screen (west in tiles is up and left): it turns at once.
    expect(walkerFacing(f, wayAlong(at, [{ x: 9, y: 11 }]), 0, false)).toBe(-1);
    // Fighting, toward the foe on the right; mid-stroke it keeps its side.
    expect(walkerFacing(f, null, -9, true)).toBe(-1);
    expect(walkerFacing(f, null, 9, false)).toBe(1);
    expect(walkerFacing(f, wayAlong(at, [{ x: 9, y: 11 }]), 0, true)).toBe(1);
  });
});
describe("Odin's doll", () => {
  it('keeps the cubic rig within its paint and path budgets', () => {
    const fills = Object.values(odinKit.layers).flat();
    expect(fills).toHaveLength(16);
    expect(new OdinDoll().nodes).toBeLessThanOrEqual(22);
    expect(fills.reduce((sum, fill) => sum + fill.commands.length, 0)).toBeLessThanOrEqual(150);
    expect(fills.every(fill => fill.commands.some(command => command[0] === 'C') && fill.commands.at(-1)?.[0] === 'Z')).toBe(true);
    expect(odinKit.layers.spear).toHaveLength(4);
    expect(odinKit.layers.spear.some(fill => fill.commands.some(command =>
      command[0] === 'M' && command[1] === 0 && command[2] === -odinSpear.point))).toBe(true);
  });

  it('keeps the cloak clasp on the fixed shoulder and the sleeve on the grip while posing', () => {
    const doll = new OdinDoll();
    const trunk = doll.figure.children[2] as SceneNode;
    const [sleeve, , cloak, clasp] = trunk.children as ShapeNode[];
    const hand = trunk.children.at(-1)!;
    const standing = cloak.commands, claspMatrix = [...clasp.matrix], claspPath = clasp.commands;
    const { shoulder } = odinKit.pivots;
    let moves = false;
    for (let frame = 0; frame <= 32; frame++) {
      const phase = frame / 32;
      for (const pose of [
        odinStride(odinRest(), phase * 2 * Math.PI),
        odinLevel(odinRest(), phase, 315, 152),
        odinThrust(odinRest(), phase, strikePhase, 330, 150),
        odinSeat(odinRest(), phase),
      ]) {
        doll.pose(pose);
        const [, b, x, , d, y] = sleeve.matrix;
        expect(x).toBeCloseTo(hand.matrix[2], 4);
        expect(y).toBeCloseTo(hand.matrix[5], 4);
        expect(x - b * odinKit.sleeveLength).toBeCloseTo(shoulder[0], 4);
        expect(y - d * odinKit.sleeveLength).toBeCloseTo(shoulder[1], 4);
        expect(cloak.commands.slice(0, 3)).toEqual(standing.slice(0, 3));
        expect(trunk.children.indexOf(clasp)).toBe(trunk.children.indexOf(cloak) + 1);
        expect(clasp.matrix).toEqual(claspMatrix);
        expect(clasp.commands).toBe(claspPath);
        moves ||= cloak.commands[4][1] !== standing[4][1];
      }
    }
    expect(moves).toBe(true);
  });
});
