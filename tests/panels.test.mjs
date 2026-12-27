import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, metrics, simulate } from '../tools/crash-fixture.mjs';
import { skinGauge, panelAxis, recordShortening } from '../src/physics/PanelStock.js';
import { updateFoldField, foldAt } from '../src/vehicle/PanelFolds.js';
import { updateFractures } from '../src/vehicle/Fractures.js';

const THREE = await import('three');
const { updateShell, shellMaterials } = await import('../src/vehicle/PanelShell.js');
const { createCoolingPack, updateCoolingPack } = await import('../src/vehicle/CoolingPack.js');
const { detailEngine, updateIntake } = await import('../src/vehicle/MechanicalDetail.js');

test('contact includes half the gauge only on short panel edges', () => {
  const { car } = fixture();
  for (const [part, gauge] of Object.entries(skinGauge)) {
    const edges = car.selfContact.edges.filter(e => e.kind === part);
    assert.ok(edges.length > 0);
    for (const edge of edges) {
      assert.equal(edge.radius, 0.028 + gauge / 2);
      assert.ok(edge.beam.panelAxis);
    }
  }
  const get = id => car.nodeMap.get('hd_' + id);
  const a = get('0_0'), b = get('0_1');
  assert.equal(panelAxis(a, b), 'foldU');
  assert.equal(panelAxis(a, get('1_0')), 'foldV');
  assert.equal(panelAxis(a, get('1_1')), null);
  assert.equal(panelAxis(a, get('0_2')), null);
  for (const restLen of [0.75, 0.95, 1.1]) {
    recordShortening({panelAxis:'foldU', origLen:1, restLen}, a, b);
  }
  assert.deepEqual([a.foldU, b.foldU, a.foldV, b.foldV], [0.25, 0.25, 0, 0]);
});

test('a folded patch rotates with the grid and its free boundary stays anchored', () => {
  const db = { grid:[0,1,2,3], cols:2, cell:[0,0], u:[0.5,0], v:[0.57,0.57] };
  const nodes = db.grid.map(i => ({x:i%2, y:0, z:-(i>>1), foldU:0, foldV:0}));
  const p = {};
  updateFoldField(db, nodes);
  foldAt(db, 0, 'hood', p);
  assert.equal(p.height, 0);
  assert.equal(p.y, 1);
  for (const n of nodes) { n.foldV = 0.33; n.y = -n.z; n.z = 0; }
  updateFoldField(db, nodes);
  foldAt(db, 0, 'hood', p);
  assert.ok(p.height > 0.05 && p.crease > 0.7);
  assert.equal(p.z, 1);
  foldAt(db, 1, 'hood', p);
  assert.equal(Math.abs(p.height), 0);
});

function panel(base, partKey = 'hood') {
  const pos = base.attributes.position;
  base.setAttribute('aRestPos', pos.clone());
  for (const name of ['aDamage','aScrape','aFold']) {
    base.setAttribute(name, new THREE.BufferAttribute(new Float32Array(pos.count),1));
  }
  return { base, mesh:new THREE.Mesh(base), partKey };
}

test('the same point evaluated from adjacent cells has one crease', () => {
  const db = { grid:[0,1,2,3,4,5], cols:3, cell:[0,1], u:[1,0], v:[0.54,0.54] };
  const nodes = db.grid.map(i => ({x:i%3, y:0, z:-Math.floor(i/3),
    foldU:i%2*0.2, foldV:i%3===1 ? 0.3 : 0.04}));
  const left = {}, right = {};
  updateFoldField(db, nodes);
  foldAt(db, 0, 'hood', left);
  foldAt(db, 1, 'hood', right);
  assert.deepEqual(left, right);
});

test('inner surface reverses winding and closes both banks of a tear through reset', () => {
  const entry = panel(new THREE.PlaneGeometry(0.6, 0.6, 10, 10));
  const materials = shellMaterials();
  const car = {elapsedTime:1, nodes:[{x:-1,y:0,z:0},{x:1,y:0,z:0}]};
  const cuts = [];
  const draw = list => {
    updateFractures(entry, list, car);
    updateShell(entry, materials);
    assert.equal(entry.mesh.children.length, 2);
    return entry.sheet;
  };
  const clean = draw(cuts);
  assert.equal(clean.pairs.length, 40);
  const g = clean.inner.geometry;
  assert.equal(g.attributes.normal.getZ(0), -1);
  assert.ok(Math.abs(g.attributes.position.getZ(0) + skinGauge.hood) < 1e-8);
  assert.deepEqual(Array.from(g.index.array.slice(0,3)), [0,2,1]);
  cuts.push({a:0,b:1,x:0,y:0,z:0,dx:1,dy:0,dz:0,time:0});
  entry.base.attributes.aFold.array.fill(0.5);
  const torn = draw(cuts);
  assert.ok(torn.pairs.length > 40);
  assert.equal(torn.front.attributes.aFold.getX(3), 0.5);
  assert.equal(draw(cuts), torn);
  cuts.push({...cuts[0], dx:0,dy:1});
  assert.ok(draw(cuts).pairs.length > torn.pairs.length);
  assert.equal(draw([]).pairs.length, 40);
  assert.equal(entry.mesh.geometry, entry.base);
});

test('UV and normal splits on a closed box introduce no false cut edges', () => {
  const entry = panel(new THREE.BoxGeometry(), 'frontBumper');
  const materials = shellMaterials();
  updateFractures(entry, [], {});
  updateShell(entry, materials);
  assert.equal(entry.sheet.pairs.length, 0);
  assert.equal(entry.sheet.inner.material, materials.polymer);
  assert.equal(entry.sheet.gauge, 0.003);
});

test('one-sided crush bends only the loaded end of the radiator and compresses the intake reversibly', () => {
  const { car } = fixture();
  const engine = new THREE.Group();
  const mats = Array.from({length:4}, () => new THREE.MeshStandardMaterial());
  const pack = createCoolingPack(new THREE.Group(), ...mats);
  const intake = detailEngine(engine, ...mats);
  const draw = () => {
    updateCoolingPack(pack, car, engine, {x:0.5168,y:0.65,z:1.3}, {x:-0.5168,y:0.65,z:1.3});
    updateIntake(intake, pack.pressure[0]);
  };
  draw();
  const core = pack.stack[0].position;
  const initial = core.array.slice();
  const end = car.nodeMap.get('f0_br'), z = end.z;
  end.z -= 0.5;
  draw();
  assert.ok(pack.pressure[0] > 0.8);
  assert.equal(pack.pressure[2], 0);
  let changed = 0;
  for (let i=0; i<core.count; i++) {
    if (core.getX(i) > 0.1) assert.equal(core.getY(i), initial[i*3+1]);
    if (core.getX(i) < -0.2 && Math.abs(core.getY(i)-initial[i*3+1])>0.005) changed++;
  }
  assert.ok(changed > 20);
  assert.ok(intake.some(t => t.position.array.some((x,i) => x !== t.rest[i])));
  const crushed = core.array.slice();
  draw();
  assert.deepEqual(core.array, crushed);
  end.z = z;
  draw();
  assert.deepEqual(core.array, initial);
  for (const part of intake) {
    assert.deepEqual(part.position.array, part.rest);
    assert.deepEqual(part.mesh.geometry.attributes.normal.array, part.normals.array);
  }
});

test('a frontal impact records permanent shortening on the hood and reset clears it', () => {
  const car = simulate(50, false);
  const { hood } = metrics(car).peakShorteningPct;
  assert.ok(hood.v > 10 && hood.v > hood.u);
  car.reset();
  for (const n of car.nodes) assert.ok(n.foldU === 0 && n.foldV === 0);
});
