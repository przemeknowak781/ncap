import { skinGauge, panelAxis } from './PanelStock.js';

// The physical skins are the short edges of the panel grids. The diagonal
// braces and long tie beams cross them by design and carry no contact volume.
const clamp01 = x => Math.max(0, Math.min(1, x));

function edgeKind(a, b) {
  if (a.partId !== 'chassis') {
    return panelAxis(a,b) ? a.partId : null;
  }
  const [slice, i] = a.id.split('_'), [other, j] = b.id.split('_');
  if (slice !== other || !['f0','f05','f1','c0'].includes(slice)) return null;
  if (i === 'web' || j === 'web' || i[0] === 'r' || j[0] === 'r') return null;
  return i[1] === j[1] || (i[0] === j[0] && (i[1] === 'm' || j[1] === 'm')) ? slice : null;
}

// Closest points on two finite segments, including the parallel and
// collapsed cases. Reuse scratch space across the 960 Hz substeps.
export function closest(a,b,c,d, out) {
  const x=b.x-a.x, y=b.y-a.y, z=b.z-a.z;
  const u=d.x-c.x, v=d.y-c.y, w=d.z-c.z;
  const rx=a.x-c.x, ry=a.y-c.y, rz=a.z-c.z;
  const aa=x*x+y*y+z*z, bb=u*u+v*v+w*w, ab=x*u+y*v+z*w;
  const ar=x*rx+y*ry+z*rz, br=u*rx+v*ry+w*rz;
  const det=aa*bb-ab*ab;
  let s=det>1e-14 ? clamp01((ab*br-bb*ar)/det) : 0;
  let t=bb>1e-14 ? (ab*s+br)/bb : 0;
  if (t<=0 || t>=1) {
    t=clamp01(t);
    s=aa>1e-14 ? clamp01((ab*t-ar)/aa) : 0;
  }
  out.s=s; out.t=t;
  out.x=rx+s*x-t*u; out.y=ry+s*y-t*v; out.z=rz+s*z-t*w;
  return out.x*out.x+out.y*out.y+out.z*out.z;
}

export function contactEdges(nodes, beams) {
  const edges=[], pairs=[], hit={};
  for (const beam of beams) {
    if (!['crumple','cabin','panel'].includes(beam.type)) continue;
    const a=nodes[beam.a], b=nodes[beam.b];
    const kind=edgeKind(a,b);
    if (!kind) continue;
    const panel=beam.type==='panel';
    // The existing 28 mm assembly envelope represents reinforcement
    // and padding. Add half the outer skin on each contacting edge.
    const radius=panel ? 0.028 + 0.5*(skinGauge[kind] ?? 0) : 0.048;
    const edge={a,b,beam,kind,panel,radius};
    for (const other of edges) {
      const {a:c,b:d}=other;
      if (a===c || a===d || b===c || b===d || (!panel && kind===other.kind)) continue;
      const gap=Math.sqrt(closest(a,b,c,d,hit));
      const clearance=Math.min(radius+other.radius, gap*0.8);
      if (clearance<0.005) continue;
      pairs.push({edge,other,clearance,skin:panel||other.panel,constraint:{a,b,c,d,clearance}});
    }
    edges.push(edge);
  }
  const bends=[];
  const byId=new Map(nodes.map(n=>[n.id,n]));
  for (const side of ['bl','bm','br','tl','tm','tr']) {
    const chain=['f0','f05','f1','c0','c1'].map((slice,i)=>byId.get(slice+'_'+(i<3?side:side.replace('t','m'))));
    for (let i=0;i<3;i++) {
      const [a,b,c]=chain.slice(i,i+3);
      if (!a || !b || !c) continue;
      const link=(u,v)=>beams.find(e=>(e.a===u.index&&e.b===v.index)||(e.a===v.index&&e.b===u.index));
      const first=link(a,b),second=link(b,c);
      if (first&&second) bends.push({a,b,c,first,second});
    }
  }
  return {edges,pairs,hit,active:[],bends,nodes,joints:[],supports:[]};
}


function impulse(p,x,y,z,k) {
  const scale=k*p.invMass;
  p.vx+=x*scale; p.vy+=y*scale; p.vz+=z*scale;
}

// Speculative, inelastic normal impulses at the closest points. Positive
// gaps allow approach up to the clearance within this substep. The small
// bias only resolves existing overlap (e.g. following a wall projection).
function separate({a,b,c,d,s,t,x,y,z,target,mass}) {
  const p=1-s,q=1-t;
  const vx=p*a.vx+s*b.vx-q*c.vx-t*d.vx;
  const vy=p*a.vy+s*b.vy-q*c.vy-t*d.vy;
  const vz=p*a.vz+s*b.vz-q*c.vz-t*d.vz;
  const vn=x*vx+y*vy+z*vz;
  if (vn>=target) return;
  const normal=(target-vn)*mass;
  const tx=vx-x*vn,ty=vy-y*vn,tz=vz-z*vn;
  const slip=Math.sqrt(tx*tx+ty*ty+tz*tz);
  const drag=Math.min(mass,0.22*normal/Math.max(1e-8,slip));
  const ix=x*normal-tx*drag,iy=y*normal-ty*drag,iz=z*normal-tz*drag;
  impulse(a,ix,iy,iz,p); impulse(b,ix,iy,iz,s);
  impulse(c,ix,iy,iz,-q); impulse(d,ix,iy,iz,-t);
}

// Limit jackknifing at intact rail joints. The gradient of the cosine
// distributes the impulse over three nodes without introducing net torque.
function prepareBend(joint,dt) {
  const {a,b,c,first,second}=joint;
  if (first.broken || second.broken) return;
  const x=a.x-b.x,y=a.y-b.y,z=a.z-b.z;
  const u=b.x-c.x,v=b.y-c.y,w=b.z-c.z;
  const len=Math.sqrt(x*x+y*y+z*z),base=Math.sqrt(u*u+v*v+w*w);
  if (len<1e-6 || base<1e-6) return;
  const dot=(x*u+y*v+z*w)/(len*base);
  const limit=0.78;
  if (dot>limit+0.2) return;
  const ax=(u/base-dot*x/len)/len,ay=(v/base-dot*y/len)/len,az=(w/base-dot*z/len)/len;
  const cx=(dot*u/base-x/len)/base,cy=(dot*v/base-y/len)/base,cz=(dot*w/base-z/len)/base;
  const bx=-ax-cx,by=-ay-cy,bz=-az-cz;
  const inv=(ax*ax+ay*ay+az*az)*a.invMass+(bx*bx+by*by+bz*bz)*b.invMass+(cx*cx+cy*cy+cz*cz)*c.invMass;
  if (inv<1e-10) return;
  const target=dot>limit ? (limit-dot)/dt : Math.min(3,0.2*(limit-dot)/dt);
  Object.assign(joint,{ax,ay,az,bx,by,bz,cx,cy,cz,inv,target});
  return true;
}

function bend({a,b,c,ax,ay,az,bx,by,bz,cx,cy,cz,inv,target}) {
  const rate=ax*a.vx+ay*a.vy+az*a.vz+bx*b.vx+by*b.vy+bz*b.vz+cx*c.vx+cy*c.vy+cz*c.vz;
  if (rate>=target) return;
  const j=(target-rate)/inv;
  impulse(a,ax,ay,az,j); impulse(b,bx,by,bz,j); impulse(c,cx,cy,cz,j);
}

export function resolveEdges({edges,pairs,hit,active,bends,nodes,joints,supports}, dt, metrics) {
  for (const e of edges) {
    const {a,b,radius}=e;
    const r=radius+0.02;
    e.x0=Math.min(a.x,b.x)-r; e.x1=Math.max(a.x,b.x)+r;
    e.y0=Math.min(a.y,b.y)-r; e.y1=Math.max(a.y,b.y)+r;
    e.z0=Math.min(a.z,b.z)-r; e.z1=Math.max(a.z,b.z)+r;
  }
  let count=0;
  active.length=0;
  for (let i=0;i<pairs.length;i++) {
    const pair=pairs[i];
    const {edge:e,other:f,clearance,skin}=pair;
    if (e.z0>f.z1 || e.z1<f.z0 || e.x0>f.x1 || e.x1<f.x0 ||
        e.y0>f.y1 || e.y1<f.y0 || e.beam.broken || f.beam.broken) continue;
    const {a,b}=e,{a:c,b:d}=f;
    const squared=closest(a,b,c,d,hit);
    if (squared>(clearance+0.04)**2) continue;
    const {s,t}=hit, p=1-s,q=1-t;
    const dist=Math.sqrt(squared);
    let x=hit.x,y=hit.y,z=hit.z;
    if (dist<1e-9) {
      x=p*a.lx+s*b.lx-q*c.lx-t*d.lx;
      y=p*a.ly+s*b.ly-q*c.ly-t*d.ly;
      z=p*a.lz+s*b.lz-q*c.lz-t*d.lz;
    }
    const length=dist>=1e-9 ? dist : Math.hypot(x,y,z)||1;
    const depth=clearance-dist;
    const h=pair.constraint;
    h.x=x/length; h.y=y/length; h.z=z/length;
    h.s=s; h.t=t;
    h.mass=1/(p*p*a.invMass+s*s*b.invMass+q*q*c.invMass+t*t*d.invMass);
    h.target=depth<0 ? depth/dt : Math.min(7,0.45*depth/dt);
    active.push(h);
    if (depth>=0) count++;
    metrics.maxPenetrationM=Math.max(metrics.maxPenetrationM,depth);
    if (skin) metrics.skinPenetrationM=Math.max(metrics.skinPenetrationM,depth);
  }
  joints.length=supports.length=0;
  for (const joint of bends) if (prepareBend(joint,dt)) joints.push(joint);
  for (const n of nodes) if (n.support || n.compacted) supports.push(n);
  for(let pass=0;pass<14;pass++) {
    for(const joint of joints) bend(joint);
    for(let i=0;i<active.length;i++) separate(active[pass%2 ? active.length-i-1 : i]);
    for (const n of supports) {
      if (n.vz>0) {
        n.wallDelta-=n.vz;
        n.vz=0;
      }
    }
  }
  metrics.selfContacts=Math.max(metrics.selfContacts,count);
}

// Correct only the residual gap after the obstacle solver has stopped or
// redirected a corner. Do not feed displacements into node velocities.
function move(n,x,y,z,scale,energy) {
  const w=scale*n.invMass;
  const dx=w*x,dy=n.groundContact?Math.max(0,w*y):w*y;
  const dz=n.blockedFront?Math.min(0,w*z):w*z;
  n.x+=dx; n.y+=dy; n.z+=dz;
  energy.selfProjection+=dx*(n.baseX-n.dragX-n.dampX)+dy*(n.baseY-n.dampY)+dz*(n.baseZ-n.dragZ-n.dampZ);
}

function mobility(n,w,x,y,z) {
  const availableY=n.groundContact && y*w<0 ? 0 : y*y;
  const availableZ=n.blockedFront && z*w>0 ? 0 : z*z;
  return w*w*n.invMass*(x*x+availableY+availableZ);
}

export function correctEdges({active,hit},energy) {
  for (let pass=0;pass<20;pass++) {
    let moves=0;
    for (let i=0;i<active.length;i++) {
      const {a,b,c,d,clearance}=active[pass%2 ? active.length-1-i : i];
      const squared=closest(a,b,c,d,hit);
      if (squared>=(clearance-0.0005)**2 || squared<1e-14) continue;
      const dist=Math.sqrt(squared);
      const {s,t,x,y,z}=hit,p=1-s,q=1-t;
      const inv=mobility(a,p,x,y,z)+mobility(b,s,x,y,z)+mobility(c,-q,x,y,z)+mobility(d,-t,x,y,z);
      if (inv<1e-12) continue;
      const r=Math.min(dist*(clearance-dist)/inv,0.008/(dist*Math.max(
        p*a.invMass,s*b.invMass,q*c.invMass,t*d.invMass)));
      move(a,x,y,z,r*p,energy); move(b,x,y,z,r*s,energy);
      move(c,x,y,z,-r*q,energy); move(d,x,y,z,-r*t,energy);
      moves++;
    }
    if (!moves) break;
  }
}
