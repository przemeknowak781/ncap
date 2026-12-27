import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, simulate } from '../tools/crash-fixture.mjs';
import { applyJoint, compressRail, resolvePanels, shortening } from '../src/physics/CrashMechanics.js';
import { Honeycomb } from '../src/physics/Honeycomb.js';
import { strikeWheel, updateWheel } from '../src/physics/WheelDamage.js';

test('fixed steps reproduce all node positions, damage and telemetry at different frame rates', () => {
  for (const speed of [50, 90]) for (const mode of [0, 1, 2]) {
    const offset = mode > 0;
    const reference = simulate(speed, offset, 60, 1, mode === 2);
    assert.ok(Math.abs(reference.majorCrashSpeedKmh - speed) < 0.3);
    assert.equal(reference.majorCrashSpeedKmh, reference.firstContact.speedKmh);
    for (const [fps, scale] of [[30, 1], [120, 1], [144, 1], [60, 0.25], [60, 0.1]]) {
      const actual = simulate(speed, offset, fps, scale, mode === 2);
      assert.deepEqual(actual.energy.report(actual), reference.energy.report(reference));
      assert.deepEqual(actual.nodes, reference.nodes);
      assert.deepEqual(actual.beams, reference.beams);
      assert.deepEqual(actual.crashMetrics, reference.crashMetrics);
      assert.deepEqual(actual.pulse.report(), reference.pulse.report());
      assert.equal(actual.peakG, reference.peakG);
      assert.equal(actual.airbagsDeployed, reference.airbagsDeployed);
      assert.equal(actual.engineAlive, reference.engineAlive);
    }
  }
});

test('frontal impacts retain the doors, stronger impact produces more plastic work and crush', () => {
  const low = simulate(50, false), high = simulate(90, false);
  for (const car of [low, high]) {
    for (const key of ['doorFL', 'doorFR', 'hood']) {
      assert.equal(car.parts[key].detached, false);
      assert.ok(car.parts[key].mountBeams.some(b => b.joint === 'hinge' && !b.broken));
    }
    assert.ok(car.crashMetrics.peakContacts > 0);
    const energy = 0.5 * car.totalMass * (car.majorCrashSpeedKmh / 3.6) ** 2;
    assert.ok(car.crashMetrics.railWorkJ > 0 && car.crashMetrics.railWorkJ < energy);
    assert.ok(car.nodes.every(n => [n.x,n.y,n.z].every(Number.isFinite)));
  }
  assert.ok(high.crashMetrics.railWorkJ > low.crashMetrics.railWorkJ);
  assert.ok(high.crashMetrics.peakCrushM > low.crashMetrics.peakCrushM);
  assert.equal(low.parts.hood.fractures.length, 0);
  assert.equal(high.parts.hood.fractures.length, 4);
  assert.ok(high.parts.hood.fractures.some(cut => cut.x < 0));
  assert.ok(high.parts.hood.fractures.some(cut => cut.x > 0));
  for (const cut of high.parts.hood.fractures) {
    assert.ok(high.beams.some(b => b.a === cut.a && b.b === cut.b && b.broken));
  }
  high.reset();
  assert.equal(high.crashMetrics.railWorkJ, 0);
  assert.equal(high.firstContact, null);
  assert.deepEqual(high.parts.hood.fractures, []);
  assert.ok(high.beams.every(b => !b.broken && !b.overload));
});

test('40% overlap loads the left side and tears just the loaded edge', () => {
  const car = simulate(40 * 1.609344, true);
  // The door aperture can extend during rebound. Test the loaded side at peak.
  assert.equal(car.crashMetrics.peakSide, 'L');
  assert.ok(Math.abs(car.crashMetrics.pillarLeftM) > Math.abs(car.crashMetrics.pillarRightM));
  assert.ok(car.parts.hood.fractures.length > 0);
  assert.ok(car.parts.hood.fractures.every(c => c.x > 0));
});

test('compression hardens after yield and elastic unloading never restores plastic shortening', () => {
  const { car } = fixture();
  const rail = car.beams.find(b => b.yieldM);
  const m = car.crashMetrics;
  compressRail(rail, rail.origLen - rail.yieldM / 2, m);
  assert.equal(m.railWorkJ, 0);
  compressRail(rail, rail.origLen * 0.51, m);
  const length = rail.restLen, work = m.railWorkJ;
  assert.ok(length < rail.origLen && work > 0);
  compressRail(rail, length + 0.01, m);
  compressRail(rail, length - rail.yieldM, m);
  assert.equal(rail.restLen, length);
  assert.equal(m.railWorkJ, work);
  compressRail(rail, 0, m);
  assert.ok(rail.restLen >= rail.minLenRatio * rail.origLen - 1e-10);
});

test('compressed hinge survives, loss of a latch does not eject a door, severe shear still can', () => {
  const { car, world } = fixture();
  car.step(0.001, world);
  assert.equal(car.elapsedTime, 0);
  const door = car.parts.doorFL;
  const hinge = door.mountBeams[0];
  const a = car.nodes[hinge.a], b = car.nodes[hinge.b];
  for (const k of ['x','y','z']) a[k] = b[k];
  for (let i = 0; i < 10; i++) applyJoint(hinge, a, b, car.basis, 1/960, true);
  assert.equal(hinge.broken, false);
  for (const joint of door.mountBeams.slice(1)) joint.broken = true;
  car._updatePartStates();
  assert.equal(door.detached, false);
  a.z += 0.3;
  applyJoint(hinge, a, b, car.basis, 1/960, true);
  car._updatePartStates();
  assert.equal(door.detached, true);
});

test('panel contact excludes intact links, conserves linear momentum and opposes slipping', () => {
  const { car } = fixture();
  assert.equal(resolvePanels(car.contactPairs), 0);
  const pair = car.contactPairs.find(p => p.link?.joint === 'hinge');
  const { a, b } = pair;
  b.x = a.x + pair.radius / 2;
  b.y = a.y; b.z = a.z; b.vz = 1;
  assert.equal(resolvePanels([pair]), 0);
  pair.link.broken = true;
  assert.equal(resolvePanels([pair]), 1);
  assert.ok(b.fx > 0 && b.fz < 0);
  for (const k of ['fx','fy','fz']) assert.equal(a[k] + b[k], 0);
});

test('measuring shortening cancels rigid translation and yaw', () => {
  const { car } = fixture();
  car.reset({ x: 8, y: 1, z: -1 }, 1.4);
  const d = shortening(car.nodeMap.get('c0_ml'), car.nodeMap.get('c1_ml'), car.basis.forward);
  assert.ok(Math.abs(d) < 1e-12);
});

test('settling on flat ground is not recorded as crash damage', () => {
  const { car, world } = fixture();
  for (let i = 0; i < 240; i++) car.step(1/60, world);
  assert.equal(car.firstContact, null);
  assert.equal(car.crashMetrics.peakCrushM, 0);
  assert.equal(car.crashMetrics.railWorkJ, 0);
  assert.ok(car.beams.every(b => !b.broken && b.deformRatio === 0));
});

test('front refinement preserves the mass and first moments of the original cage', () => {
  const { car } = fixture();
  const web = car.nodes.filter(n => n.id.includes('_web_'));
  assert.equal(web.length, 12);
  assert.equal(car.beams.filter(b => b.type === 'web').length, 58);
  assert.ok(Math.abs(car.totalMass - 1691.8) < 1e-8);
  assert.ok(car.nodes.every(n => n.mass > 0 && n.invMass === 1 / n.mass));
  for (const n of web) {
    const [slice, , location] = n.id.split('_');
    const a = car.nodeMap.get(slice + '_' + location);
    const b = car.nodeMap.get(slice + '_' + location[0] + 'm');
    for (const k of ['lx','ly','lz']) assert.equal(n[k], (a[k] + b[k]) / 2);
    assert.ok(car.beams.some(b => b.a === n.index || b.b === n.index));
  }
});

test('crushable face retains local damage, does not absorb twice or return energy', () => {
  const face = new Honeycomb(0, 1);
  const c = face.cells[0];
  const n = { x: c.x, y: c.y, z: 0.427, mass: 2, radius: 0.04, vz: 12 };
  const initial = 0.5 * n.mass * n.vz**2;
  const hit = face.resolve(n);
  assert.equal(hit.kind, 'honeycomb');
  assert.ok(c.stroke > 0 && face.cells[50].stroke === 0);
  assert.ok(face.workJ > 0 && face.workJ <= initial);
  assert.ok(Math.abs(initial - face.workJ - 0.5*n.mass*n.vz**2) < 1e-8);
  n.vz = -10;
  assert.equal(face.resolve(n), null);
  assert.equal(face.workJ, hit.crushJ);
  assert.ok(face.cost(c,0.01) < face.cost({ ...c, stroke: 0.4 },0.01));
});

test('face work agrees with the car even at the backing plate, reset rebuilds both', async () => {
  const { SCENARIOS } = await import('../src/world/Scenarios.js');
  const { car, world } = fixture();
  const start = () => SCENARIOS['crash-compare'].launchAction({ speed: 40*1.609344 }, car, world, { honeycomb: true });
  start();
  const face = world.honeycomb;
  for (let i=0; i<240; i++) car.step(1/60, world);
  assert.ok(face.cells.every(c => c.stroke >= 0 && c.stroke <= c.depth * 0.88 + 1e-10));
  assert.equal(face.workJ, car.energy.barrier);
  assert.ok(face.workJ > 0 && face.workJ < car.energy.start.motion);
  assert.equal(car.wheels[0].deflated, true);
  assert.equal(car.wheels[1].pressure, 1);
  assert.ok(car.wheels[0].rimDent > 0 && car.wheels[1].rimDent === 0);
  world.syncBarrier();
  assert.ok(world.barrierMesh.geometry.attributes.position.array.every(Number.isFinite));
  start();
  assert.notEqual(face, world.honeycomb);
  assert.equal(world.honeycomb.workJ, 0);
  assert.equal(car.energy, null);
  assert.ok(car.wheels.every(w => w.pressure===1 && !w.rimDent && !w.toe));
});

test('impulses drive local pressure loss gradually and arm damage changes alignment', () => {
  const { car } = fixture();
  const w = car.wheels[0];
  strikeWheel(w, 16, 0.3);
  assert.equal(w.pressure, 1);
  w.frontArm.restLen *= 0.8;
  updateWheel(w, 1/240);
  assert.ok(w.toe > 0 && w.radius < 0.34 && w.pressure > 0);
  updateWheel(w, 1);
  assert.ok(w.deflated && w.radius > 0.25 && w.node.radius === w.radius);
  assert.equal(car.wheels[1].radius, 0.34);
});

test('energy accounting keeps solver corrections visible, including in the rigid baseline', () => {
  for (const honeycomb of [false, true]) {
    const c = simulate(90, honeycomb, 60, 1, honeycomb);
    const e = c.energy.report(c);
    assert.ok(Object.values(e).every(Number.isFinite));
    assert.ok(e.plastic >= c.crashMetrics.railWorkJ && e.damping > 0 && e.fracture > 0);
    assert.ok(e.projection !== 0 && e.integration !== 0);
    assert.ok(Math.abs(e.residual) < e.initial * 0.02);
    assert.equal(e.barrier > 0, honeycomb);
  }
});

test('peak sections belong to the same side and instant with no reversed lower rail at peak', () => {
  for (const speed of [50, 40*1.609344, 90]) {
    const m = simulate(speed, true, 60, 1, true).crashMetrics;
    assert.equal(m.peakSectionsM.length, 3);
    assert.ok(Math.abs(m.peakSectionsM.reduce((a,b) => a+b, 0) - m.peakCrushM) < 1e-10);
    const reversed = m.peakSectionsM.map((loss,i) => loss > [0.36, 0.41, 0.75][i]);
    assert.deepEqual(reversed, [false, false, false]);
    assert.equal(m.peakFolded, reversed.some(Boolean));
  }
});
