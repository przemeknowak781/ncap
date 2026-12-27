// Node 24. Exercise the same car, scenarios and obstacle solver without a GPU.
import { registerHooks } from 'node:module';
import { skinGauge } from '../src/physics/PanelStock.js';
import { SoftBodyCar } from '../src/physics/SoftBodyCar.js';
import { SCENARIOS } from '../src/world/Scenarios.js';

const three = new URL('../vendor/three.module.min.js', import.meta.url).href;
registerHooks({ resolve: (id, ctx, next) => next(id === 'three' ? three : id, ctx) });
const { WorldBuilder } = await import('../src/world/WorldBuilder.js');

export function fixture() {
  const world = Object.assign(Object.create(WorldBuilder.prototype), {
    boxes: [], cylinders: [], surfaceZones: [], bumps: [], ramps: [], cones: [],
    worldGroup: { children: [], add(mesh) { this.children.push(mesh); } }, concretePbr: { map: null, normalMap: null, roughnessMap: null }, hazardTex: null,
    addSignboard() {}, addRoadMarkings() {},
  });
  return { car: new SoftBodyCar(), world };
}

export function simulate(speed, offsetBarrier, fps = 60, scale = 1, honeycomb = false) {
  const { car, world } = fixture();
  SCENARIOS['crash-compare'].launchAction({ speed }, car, world, { offsetBarrier, honeycomb });
  // Compare identical endpoints in simulation time, even at 144 fps.
  const seconds = 4;
  for (let frame = 0; frame < Math.round(seconds * fps / scale); frame++) {
    car.impactEvents.length = 0;
    car.step(scale / fps, world);
  }
  if (!car.majorCrashDetected || car.firstContact?.kind !== (honeycomb ? 'honeycomb' : 'wall')) throw Error('Expected barrier impact');
  return car;
}

export function metrics(car) {
  const m = car.crashMetrics;
  const round = x => Math.round(x * 100) / 100;
  const pulse = car.pulse.report();
  const brokenJoints = type => car.beams.filter(b => b.joint === type && b.broken).length;
  return {
    pulse: { peakG: round(pulse.peakG), peakMs: round(pulse.peakMs), deltaKmh: round(pulse.deltaKmh),
      hz: 960, g: pulse.g.map(round) },
    peakEdgeContacts: m.selfContacts, maxOverlapMm: round(m.maxPenetrationM*1000),
    maxSkinOverlapMm: round(m.skinPenetrationM*1000),
    contactKmh: round(car.firstContact.speedKmh),
    peakCabinG: round(car.peakG),
    peakCrushMm: round(m.peakCrushM * 1000),
    peakTimeMs: round((m.peakTime - car.firstContact.time) * 1000),
    peakYawDeg: round(m.peakYaw * 180 / Math.PI), peakSide: m.peakSide,
    peakSectionsMm: m.peakSectionsM.map(x => round(x * 1000)), peakFolded: m.peakFolded,
    leftMm: round(m.pillarLeftM * 1000), rightMm: round(m.pillarRightM * 1000),
    railWorkKJ: round(m.railWorkJ / 1000), peakContacts: m.peakContacts,
    broken: car.getBeamStats().broken,
    peakShorteningPct: Object.fromEntries(Object.keys(skinGauge).map(key => {
      const nodes = car.nodes.filter(n => n.partId === key);
      return [key, { u: round(100 * Math.max(...nodes.map(n => n.foldU))),
        v: round(100 * Math.max(...nodes.map(n => n.foldV))) }];
    })),
    failedHinges: brokenJoints('hinge'), failedLatches: brokenJoints('latch'),
    fractures: Object.fromEntries(Object.entries(car.parts).filter(([,p]) => p.fractures.length)
      .map(([k,p]) => [k, p.fractures.length])),
    wheels: car.wheels.map(w => ({ id: w.id, pressureRatio: round(w.pressure),
      rimDent: round(w.rimDent), toeRad: round(w.toe), camberRad: round(w.camberBend) })),
    energyJ: Object.fromEntries(Object.entries(car.energy.report(car))
      .filter(([key]) => key !== 'stroke').map(([key,v]) => [key, round(v)])),
    maxBarrierStrokeMm: round(car.energy.stroke * 1000),
    detached: Object.keys(car.parts).filter(k => car.parts[k].detached),
  };
}
