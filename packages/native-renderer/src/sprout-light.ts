import { lerp, type Cubic, type DrawingPart, type Point } from './sprout-curves';

type Segment = [Point, Point, Point, Point];

function split(p: Segment, t: number): [Segment, Segment] {
  const a = lerp(p[0], p[1], t), b = lerp(p[1], p[2], t), c = lerp(p[2], p[3], t);
  const left = lerp(a, b, t), right = lerp(b, c, t), at = lerp(left, right, t);
  return [[p[0], a, left, at], [at, right, c, p[3]]];
}

/** Cut the original cubics at a plane in screen light. A shirt's panel, the rim of a
 * sleeve and a blade all keep their own silhouette when their owner turns or swings. */
export function shadeContours(path: Cubic, facing: number, share: number): Cubic[] {
  // Normalize each axis by the part's extent. A long shin still catches a side light.
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  for (let i = 0; i < path.length - 2; i += 6) {
    l = Math.min(l, path[i]); r = Math.max(r, path[i]);
    t = Math.min(t, path[i+1]); b = Math.max(b, path[i+1]);
  }
  const width = Math.max(1, r-l), height = Math.max(1, b-t);
  const nx = facing / width, origin = facing > 0 ? l : r, bend = .38;
  const v = (p: Point) => (p[1]-t)/height;
  const linear = (p: Point) => (p[0]-origin)*nx + .32*v(p) - share;
  const arc = (y: number) => bend*y*(y-1);
  const side = (p: Point) => linear(p)+arc(v(p));
  const pieces: {p: Segment; inside: boolean}[] = [];
  function visit(p: Segment, depth: number): void {
    const ys = p.map(v), loY = Math.min(...ys), hiY = Math.max(...ys), plane = p.map(linear);
    // Conservative bounds on the line and the quadratic over the cubic's control hull.
    if (Math.min(...plane) + arc(Math.max(loY,Math.min(.5,hiY))) >= -1e-10) {
      pieces.push({p,inside:true}); return;
    }
    if (Math.max(...plane) + Math.max(arc(loY),arc(hiY)) <= 1e-10) {
      pieces.push({p,inside:false}); return;
    }
    const slopes = [];
    for (let i=0; i<3; i++) {
      const dx=(p[i+1][0]-p[i][0])*nx, dy=ys[i+1]-ys[i];
      slopes.push(dx+(.32+bend*(2*loY-1))*dy,dx+(.32+bend*(2*hiY-1))*dy);
    }
    if (Math.min(...slopes) >= 0 || Math.max(...slopes) <= 0 || depth >= 14) {
      const a=side(p[0])>=0, d=side(p[3])>=0;
      if (a===d) { pieces.push({p,inside:a}); return; }
      let low=0,high=1;
      for (let j=0; j<24; j++) {
        const mid=(low+high)/2,u=1-mid;
        const x=u*u*u*p[0][0]+3*u*u*mid*p[1][0]+3*u*mid*mid*p[2][0]+mid*mid*mid*p[3][0];
        const y=u*u*u*p[0][1]+3*u*u*mid*p[1][1]+3*u*mid*mid*p[2][1]+mid*mid*mid*p[3][1];
        if ((side([x,y])>=0)===a) low=mid; else high=mid;
      }
      const [left,right]=split(p,(low+high)/2);
      pieces.push({p:left,inside:a},{p:right,inside:d});
    } else {
      const [left,right]=split(p,.5);
      visit(left,depth+1); visit(right,depth+1);
    }
  }
  for (let i=0; i<path.length-2; i+=6)
    visit([[path[i],path[i+1]],[path[i+2],path[i+3]],[path[i+4],path[i+5]],[path[i+6],path[i+7]]],0);
  const outside=pieces.findIndex(v=>!v.inside);
  if (outside<0) return [path];
  const runs: Cubic[]=[];
  let current: Cubic=[];
  for (let i=1;i<=pieces.length;i++) {
    const {p,inside}=pieces[(outside+i)%pieces.length];
    if (inside) {
      if (!current.length) current.push(...p[0]);
      current.push(...p[1],...p[2],...p[3]);
    } else if (current.length) { runs.push(current); current=[]; }
  }
  // At a concavity several runs can bound the same panel. Pair consecutive
  // intersections along the light boundary, then follow each closed perimeter.
  const crossings = runs.flatMap((run,index)=>[
    { y:run[1], index, end:false }, { y:run.at(-1)!, index, end:true },
  ]).sort((a,b)=>a.y-b.y);
  const next: number[]=[];
  for (let i=0;i<crossings.length;i+=2) {
    const a=crossings[i],b=crossings[i+1];
    next[a.end?a.index:b.index]=a.end?b.index:a.index;
  }
  const out: Cubic[]=[], visited=new Set<number>();
  const slope=(y:number)=>(-.32-bend*(2*(y-t)/height-1))/(height*nx);
  for (let start=0;start<runs.length;start++) {
    if (visited.has(start)) continue;
    const loop = runs[start].slice(0,2);
    let i=start;
    while (!visited.has(i)) {
      visited.add(i);
      const run=runs[i];
      loop.push(...run.slice(2));
      i=next[i];
      const x0=run.at(-2)!,y0=run.at(-1)!,x1=runs[i][0],y1=runs[i][1],dy=(y1-y0)/3;
      loop.push(x0+slope(y0)*dy,y0+dy,x1-slope(y1)*dy,y1-dy,x1,y1);
    }
    if (loop.length>8) out.push(loop);
  }
  return out;
}

// The other coloured marks are material boundaries (the iron rim, braid tie, cloth
// binding or buckle), or occlusion under the chin, the split hem and the back sleeve.
const faces: Record<string, number> = {
  tunic: .72, hauberk: .74, mantle: .64, stole: .71, 'apron-bib': .74, 'shoulder-wrap': .7,
  'near-sleeve': .75, 'far-sleeve': .59, 'near-cuff': .77, 'far-cuff': .62,
  'near-leg': .90, 'far-leg': .54, face: 1.04, hair: .83, beard: .76, crown: .78,
  headgear: .74, moustache: .71, 'near-mitten': 1.02, 'far-mitten': .96, 'far-grip-mitten': .96,
  'shield-face': .72, 'tool-head': .74, blade: .72, haft: .83, 'bow-stave': .76,
  quiver: .73, basket: .74, 'log-0': .73, 'log-1': .73,
};
const crowdFaces = new Set(['tunic','hauberk','mantle','near-leg']);
export function lightParts(parts: readonly DrawingPart[], facing: number, crowd = false): DrawingPart[] {
  const out: DrawingPart[] = [];
  const armoured = crowd && parts.some(p => p.name === 'hauberk');
  for (const part of parts) {
    if (crowd && ((armoured && part.name === 'tunic') || (part.name === 'far-leg'))) {
      out.push(part);
      continue;
    }
    const share = faces[part.name];
    if (share === undefined || (crowd && !crowdFaces.has(part.name))) {
      out.push(part);
      continue;
    }
    const ink = part.ink.split('.')[0];
    out.push({ ...part, ink });
    for (const path of shadeContours(part.path, facing, share))
      out.push({ name: part.name + '-shade', ink: ink + '.shade', path });
  }
  return out;
}
