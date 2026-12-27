import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Use the browser's pinned Three.js build without a second copy from npm.
const threeUrl = new URL('../vendor/three.module.min.js', import.meta.url).href;
registerHooks({ resolve: (id, ctx, next) => next(id === 'three' ? threeUrl : id, ctx) });
const THREE = await import('three');
const { CarVisuals } = await import('../src/vehicle/CarVisuals.js');
const { createHeadlamps, updateHeadlamps } = await import('../src/vehicle/Headlamps.js');
const { createClearcoatTexture } = await import('../src/vehicle/PaintFinish.js');
const { scaleConcreteUVs } = await import('../src/world/TrackDetail.js');
const { RoundedBoxGeometry } = await import('../vendor/jsm/geometries/RoundedBoxGeometry.js');

test('individual headlamp damage, X-Ray and reset affect both beams and projectors', () => {
  const lamps = createHeadlamps(new THREE.Group());
  const car = { getZoneIntegrity: () => 1 };
  const enabled = () => lamps.map(l => l.beam.intensity > 0 && l.projector.emissiveIntensity > 0);
  updateHeadlamps(lamps, car, false, 0);
  assert.deepEqual(enabled(), [false, false]);
  assert.ok(lamps.every(l => l.halo.emissiveIntensity > 0));
  car.headlightLeftBroken = true;
  car.getZoneIntegrity = () => 0.78;
  updateHeadlamps(lamps, car, true, 0);
  assert.deepEqual(enabled(), [false, true]);
  assert.equal(lamps[0].halo.emissiveIntensity, 0);
  car.headlightLeftBroken = false;
  car.headlightRightBroken = true;
  updateHeadlamps(lamps, car, true, 0);
  assert.deepEqual(enabled(), [true, false]);
  car.headlightRightBroken = false;
  for (const mode of [1, 2]) {
    updateHeadlamps(lamps, car, true, mode);
    assert.ok(lamps.every(l => !l.group.visible && l.beam.intensity === 0));
  }
  car.getZoneIntegrity = () => 1;
  updateHeadlamps(lamps, car, true, 0);
  assert.deepEqual(enabled(), [true, true]);
});

test('changing quality in ghost mode restores the selected glass on exit', () => {
  const v = Object.assign(Object.create(CarVisuals.prototype), {
    glazing: [], allMaterials: [], preXRay: new WeakMap(), xrayMode: 0,
    skinnedMeshes: [], beamLines: {}, nodeDots: {},
  });
  const window = v._createGlazing(0.005);
  const lens = v._createGlazing(0.003, true);
  v.setGlassQuality(true);
  for (const ultra of [false, true]) {
    v.cycleXRayMode();
    v.setGlassQuality(ultra);
    for (const mat of [window, lens]) {
      assert.equal(mat.transmission, 0);
      assert.equal(mat.depthWrite, false);
      assert.equal(mat.opacity, 0.28);
    }
    v.cycleXRayMode();
    v.cycleXRayMode();
    assert.equal(window.depthWrite, true);
    assert.equal(lens.depthWrite, ultra);
    for (const mat of [window, lens]) {
      assert.equal(mat.transmission > 0, ultra);
      assert.equal(mat.transparent, !ultra);
    }
  }
});

test('clear coat has a reproducible, non-flat mipmapped normal map', () => {
  const map = createClearcoatTexture();
  assert.deepEqual(map.image.data, createClearcoatTexture().image.data);
  assert.ok(map.generateMipmaps);
  assert.equal(map.wrapS, THREE.RepeatWrapping);
  assert.equal(map.wrapT, THREE.RepeatWrapping);
  const red = map.image.data.filter((_, i) => i % 4 === 0);
  assert.ok(red.some(x => x > 150) && red.some(x => x < 105));
});

test('the concrete texture keeps a consistent scale on walls and beveled barriers', () => {
  for (const geometry of [new THREE.BoxGeometry(8, 2, 20), new RoundedBoxGeometry(8, 2, 20)]) {
    const uv = geometry.attributes.uv;
    scaleConcreteUVs(geometry, 8, 2, 20, { x: 4, y: 2 });
    for (const [axis, width, height] of [[0, 20, 2], [1, 8, 20], [2, 8, 2]]) {
      const start = axis * uv.count / 3;
      let u = 0, v = 0;
      for (let i = start; i < start + uv.count / 3; i++) {
        u = Math.max(u, uv.getX(i));
        v = Math.max(v, uv.getY(i));
      }
      assert.ok(Math.abs(u * 4 * 3.2 - width) < 0.001);
      assert.ok(Math.abs(v * 2 * 3.2 - height) < 0.001);
    }
  }
});

const { classifyPanels, gridBinding, interpolateGrid, shadeFolds, supportLoosePanels } =
  await import('../src/vehicle/BodyPanels.js');
const { tireGeometry } = await import('../src/vehicle/WheelDetail.js');
const { bindLampCovers } = await import('../src/vehicle/Headlamps.js');

test('duplicate vertices at a UV seam stay on one panel, adjacent body stays separate', () => {
  const pos = [
    0.81, 0.4, 0.2, 0.86, 0.8, 0.2, 0.80, 0.5, 0.6,
    0.81, 0.4, 0.2, 0.84, 0.4, 0.6, 0.80, 0.5, 0.6,
    0.81, 0.4, 0.21, 0.86, 0.8, 0.21, 0.80, 0.5, 1.2,
    0.81, 0.4, 0.21, 0.86, 0.8, 0.21, 0.80, 0.5, 0.5,
  ];
  const expected = ['doorFL', 'doorFL', undefined, undefined];
  assert.deepEqual(classifyPanels(pos, null, 'extl21mtl'), expected);
  assert.deepEqual(classifyPanels(pos, [0,1,2, 0,4,2, 6,7,8, 6,7,11], 'extl21mtl'), expected);
});

test('bilinear panel damage stays local and clamps to the outermost anchors', () => {
  const hood = [1,1,1, 0,0,0, 0,0,0];
  const sample = (x, y) => {
    const [cell, u, v] = gridBinding(x, y, 2, 2, 3, 3);
    return interpolateGrid(hood, cell, 3, u, v);
  };
  assert.equal(sample(-1, -1), 1);
  assert.equal(sample(0.25, -0.5), 0.5);
  assert.equal(sample(0, 0), 0);
  assert.equal(sample(1.3, 2), 0);
});

test('loose panel keeps the spacing of all its meshes on an uneven surface and resets', () => {
  const entries = [0.01, 0.08].map(y => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([1, y, 0], 3));
    return { mesh: new THREE.Mesh(geometry), partKey: 'hood', detachBind: {} };
  });
  const parts = { hood: { detached: true } };
  const world = { getGroundHeight: x => 0.2 * x };
  supportLoosePanels(entries, parts, world);
  for (const e of entries) assert.ok(Math.abs(e.mesh.position.y - 0.208) < 1e-6);
  parts.hood.detached = false;
  supportLoosePanels(entries, parts, world);
  for (const e of entries) assert.equal(e.mesh.position.y, 0);
});

test('only damaged vertices follow a fold and degenerate triangles stay finite', () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,1, 0,0,0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0,0,1, 0,0,1, 0,0,1, 0,0,1], 3));
  g.setIndex([0,1,2, 0,3,3]);
  shadeFolds(g, [1,0,1,1], new Float32Array(12));
  assert.ok(g.attributes.normal.getY(0) < -0.5);
  assert.equal(g.attributes.normal.getY(1), 0);
  assert.ok(g.attributes.normal.array.every(Number.isFinite));
  assert.equal(g.attributes.normal.getZ(3), 1);
});

test('new and worn tires change groove depth while preserving wheel radius on both sides', () => {
  for (const side of [-1, 1]) for (const worn of [false, true]) {
    const p = tireGeometry(side, worn).attributes.position;
    const r = i => Math.hypot(p.getY(i), p.getZ(i));
    assert.ok(Math.abs(r(5) - 0.344) < 1e-6);
    for (const i of [6, 10, 14]) assert.ok(Math.abs(r(5) - r(i) - (worn ? 0.0016 : 0.008)) < 1e-6);
    assert.ok(p.getX(0) * side < 0);
  }
});

test('projector tracks its lens, withdraws from a folded housing and reappears after reset', () => {
  const lamps = createHeadlamps(new THREE.Group());
  const car = { getZoneIntegrity: () => 1 };
  const g = new THREE.BufferGeometry();
  const rest = new THREE.Float32BufferAttribute([0.46,0.62,2.01, 0.71,0.63,1.85, 0.57,0.71,1.94], 3);
  g.setAttribute('aRestPos', rest);
  g.setAttribute('position', rest.clone());
  bindLampCovers([lamps[0]], g);
  g.translate(0.15, 0, 0);
  updateHeadlamps(lamps, car, true, 0);
  assert.ok(Math.abs(lamps[0].group.position.x - 0.15) < 1e-6);
  g.attributes.position.setY(1, 0.34);
  updateHeadlamps(lamps, car, true, 0);
  assert.equal(lamps[0].group.visible, false);
  assert.equal(lamps[0].beam.intensity, 0);
  g.attributes.position.copy(rest);
  updateHeadlamps(lamps, car, true, 0);
  assert.equal(lamps[0].group.visible, true);
});

test('a failed member splits both banks only on the damaged skin and reset restores its index', async () => {
  const { updateFractures } = await import('../src/vehicle/Fractures.js');
  const g = new THREE.PlaneGeometry(0.6, 0.6, 10, 10);
  const pos = g.attributes.position;
  g.setAttribute('aRestPos', pos.clone());
  for (const name of ['aDamage','aScrape']) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(pos.count),1));
  const entry = { base: g, mesh: new THREE.Mesh(g) };
  const car = {elapsedTime: 1, nodes: [{x:-1,y:0,z:0},{x:1,y:0,z:0}]};
  const cuts = [{a:0,b:1,x:0,y:0,z:0,dx:1,dy:0,dz:0,time:0}];
  updateFractures(entry,cuts,car);
  const split = entry.mesh.geometry.attributes.position;
  const center = [];
  for (let j=0; j<g.index.count; j++) {
    const id = g.index.getX(j);
    if (pos.getX(id)===0 && pos.getY(id)===0) center.push(split.getX(j));
    if (Math.abs(pos.getY(id))>0.25) assert.equal(pos.getX(id),split.getX(j));
  }
  assert.ok(Math.min(...center)<0 && Math.max(...center)>0);
  updateFractures(entry,[],car);
  assert.equal(entry.mesh.geometry, g);
});

test('damaged tyre and bent rim leave shared stock and original smooth normals recoverable', async () => {
  const { dentRim, flattenTire } = await import('../src/vehicle/WheelDetail.js');
  const stock = tireGeometry(1, false);
  const tire = new THREE.Mesh(stock);
  const wheel = {side:1,pressure:0,grounded:true,radius:0.279,rimDent:1,dentAngle:0};
  tire.rotation.x = 0.75;
  flattenTire(tire,stock,wheel);
  assert.notEqual(tire.geometry, stock);
  const p = tire.geometry.attributes.position;
  for (let i=0;i<p.count;i++) assert.ok(p.getY(i)*Math.cos(0.75)-p.getZ(i)*Math.sin(0.75) >= -0.28301);
  wheel.pressure = 1;
  flattenTire(tire,stock,wheel);
  assert.equal(tire.geometry, stock);
  const rim = new THREE.Mesh(new THREE.SphereGeometry(0.25));
  const {position, normal} = rim.geometry.attributes;
  const rest = position.array.slice(), normals = normal.array.slice();
  dentRim(rim,wheel);
  assert.notDeepEqual(position.array,rest);
  wheel.rimDent = 0;
  dentRim(rim,wheel);
  assert.deepEqual(position.array, rest);
  assert.deepEqual(normal.array,normals);
});
