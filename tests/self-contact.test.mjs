import test from 'node:test';
import assert from 'node:assert/strict';
import { closest, contactEdges, resolveEdges, correctEdges } from '../src/physics/SelfContact.js';
import { Honeycomb } from '../src/physics/Honeycomb.js';
import { clearWheel, wheelEnvelope } from '../src/vehicle/BodyPanels.js';
import { simulate } from '../tools/crash-fixture.mjs';

const pt = (x,y,z) => ({ x,y,z });
test('closest points handle interior crossings, parallel edges, endpoints and collapsed beams', () => {
  const h = {}, a = pt(-1,0,0), b = pt(1,0,0);
  assert.equal(closest(a,b,pt(0,-1,0),pt(0,1,0),h),0);
  assert.equal(h.s,0.5);
  assert.equal(h.t,0.5);
  assert.equal(closest(a,b,pt(0,1,0),pt(2,1,0),h),1);
  assert.equal(closest(a,b,pt(2,0,0),pt(3,0,0),h),1);
  assert.equal(closest(a,a,b,b,h),4);
  assert.equal(closest(a,b,pt(0,0,2),pt(0,0,2),h),4);
});

test('same-panel edges exchange momentum before crossing, with no constraint after fracture', () => {
  const nodes=[pt(-1,0,0),pt(1,0,0),pt(0,-1,1),pt(0,1,1)].map((p,i)=>({
    ...p, id:'hd_'+['0_0','0_1','1_2','2_2'][i],partId:'hood',invMass:1,
    vx:0,vy:0,vz:i<2 ? 10 : -10, baseX:0,baseY:0,baseZ:0,dragX:0,dragZ:0,dampX:0,dampY:0,dampZ:0,
  }));
  const beams=[{a:0,b:1,type:'panel'},{a:2,b:3,type:'panel'}];
  const set=contactEdges(nodes,beams);
  const metrics={selfContacts:0,maxPenetrationM:0,skinPenetrationM:0};
  assert.equal(set.pairs.length,1);
  nodes[2].z=nodes[3].z=0.065;
  resolveEdges(set,1/960,metrics);
  assert.ok(nodes[0].vz<10 && nodes[2].vz>-10);
  assert.ok(Math.abs(nodes.reduce((n,p)=>n+p.vz,0))<1e-10);
  assert.ok(nodes[2].z+(nodes[2].vz-nodes[0].vz)/960>=0.056-1e-9);
  nodes[2].z=nodes[3].z=0.04;
  correctEdges(set,{selfProjection:0});
  assert.ok(nodes[2].z-nodes[0].z>=0.0555);
  beams[0].broken=true;
  const before=nodes.map(p=>p.vz);
  resolveEdges(set,1/960,metrics);
  assert.equal(set.active.length,0);
  assert.deepEqual(nodes.map(p=>p.vz),before);
});

test('a compacted honeycomb patch supports the node only inside its footprint', () => {
  const face=new Honeycomb(0,1), cell=face.cells[0];
  const node={x:cell.x,y:cell.y,z:1-cell.depth*0.12-0.03,radius:0.03};
  assert.equal(face.supports(node),false);
  cell.stroke=0.88*cell.depth;
  assert.ok(face.supports(node));
  node.x+=0.12;
  assert.equal(face.supports(node),false);
});

test('wheel clearance respects steering and projects the bumper towards the leading tread', () => {
  const basis={left:pt(1,0,0),up:pt(0,1,0),forward:pt(0,0,1)};
  const e=wheelEnvelope({node:pt(0,0,0),side:1,pressure:1,steerAngle:Math.PI/2,camberBend:0},basis);
  const p=pt(0.1,0,0);
  clearWheel(p,e,true);
  assert.ok(Math.abs(p.x-0.354)<1e-8);
  const outside=pt(0.1,0,-0.25);
  clearWheel(outside,e);
  assert.deepEqual(outside,pt(0.1,0,-0.25));
});

test('bounded rail overlap, finite pulse and independent work terms across all barrier settings', () => {
  for (const mode of [0,1,2]) for (const speed of mode ? [50,40*1.609344,90] : [40,48,50,56,90]) {
    const car=simulate(speed,mode>0,60,1,mode===2);
    const m=car.crashMetrics, e=car.energy.report(car), p=car.pulse.report();
    assert.ok(m.selfContacts>0 && m.maxPenetrationM<0.001);
    assert.equal(m.peakFolded,false);
    assert.ok(e.selfContact>0 && e.selfProjection!==0);
    assert.ok(Math.abs(e.residual)<e.initial*0.01);
    assert.equal(p.g.length,193);
    assert.ok(p.g.every(Number.isFinite));
    assert.equal(Math.max(...p.g),p.peakG);
    if (speed===56) {
      assert.ok(Math.abs(p.peakG-40.6)<3 && Math.abs(p.peakMs-51.5)<5);
      assert.ok(Math.abs(p.deltaKmh-64.2)<4);
    }
    car.reset();
    assert.equal(car.pulse,null);
    assert.equal(car.crashMetrics.maxPenetrationM,0);
  }
});
