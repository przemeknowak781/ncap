import * as THREE from 'three';
import { RoundedBoxGeometry } from '../../vendor/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';

const box = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 1, r);
const cap = (r, h, segments = 16) => new THREE.CylinderGeometry(r, r, h, segments);
const hose = (r, points, steps = 14) => new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), steps, r, 8, false
);

function combine(pieces) {
  return mergeGeometries(pieces.map(g => g.index ? g.toNonIndexed() : g));
}

// Only rigid engine components can be batched in engine space. The strut
// towers, scuttle and radiator support are separate deformable chassis parts.
export function detailEngine(engine, rubber, alloy, chrome, plastic) {
  const add = (geometry, material) => engine.add(new THREE.Mesh(geometry, material));
  for (const s of [-1, 1]) {
    const x = 0.21 * s;
    add(hose(0.012, [[x, 0.184, -0.26], [x, 0.206, -0.16], [x, 0.208, 0.11],
      [x, 0.194, 0.22], [s * 0.26, 0.11, 0.25]]), rubber);
    for (const z of [-0.19, -0.07, 0.05, 0.17]) {
      add(box(0.046, 0.034, 0.056, 0.008).translate(x, 0.2, z), plastic);
      add(cap(0.009, 0.009, 6).translate(s * 0.245, 0.193, z), chrome);
      add(hose(0.01, [[x, 0.2, z], [s * 0.16, 0.227, z], [s * 0.13, 0.216, z]], 5), alloy);
    }
    for (const z of [-0.215, -0.07, 0.075, 0.22]) {
      add(cap(0.006, 0.005, 6).translate(s * 0.121, 0.272, z), chrome);
    }
  }
  const intake = new Map();
  function flexible(geometry, material) {
    if (!intake.has(material)) intake.set(material, []);
    intake.get(material).push(geometry);
  }
  // Ribbed intake from the airbox to the plenum, with two steel clamps.
  flexible(box(0.227, 0.18, 0.29, 0.032).translate(-0.385, 0.128, 0.266), plastic);
  for (let i = 0; i < 7; i++) {
    flexible(box(0.174, 0.012, 0.012, 0.005).translate(-0.386, 0.218, 0.16 + 0.032 * i), rubber);
  }
  flexible(hose(0.054, [[-0.085, 0.2, 0.216], [-0.11, 0.2, 0.315],
    [-0.172, 0.194, 0.343], [-0.315, 0.174, 0.343]]), rubber);
  for (let i = 0; i < 10; i++) {
    const collar = cap(0.057, 0.007, 20).rotateZ(Math.PI / 2 + 0.14);
    flexible(collar.translate(-0.18 - i * 0.011, 0.193 - i * 0.00155, 0.343), i === 0 || i === 9 ? chrome : plastic);
  }
  for (const [x, y, r] of [[0, -0.05, 0.065], [0.15, 0.05, 0.042], [-0.14, 0.04, 0.045], [0, 0.08, 0.048]]) {
    add(new THREE.TorusGeometry(r * 0.74, 0.004, 5, 20).translate(x, y, 0.355), alloy);
    add(cap(0.013, 0.012, 6).rotateX(Math.PI / 2).translate(x, y, 0.358), chrome);
  }

  // Group static parts by finish, preserving texture coordinates and shadows.
  const batches = new Map();
  for (const child of [...engine.children]) {
    child.updateMatrix();
    if (!batches.has(child.material)) batches.set(child.material, []);
    batches.get(child.material).push(child.geometry.clone().applyMatrix4(child.matrix));
    engine.remove(child);
  }
  for (const [material, pieces] of batches) {
    const mesh = new THREE.Mesh(combine(pieces), material);
    mesh.castShadow = mesh.receiveShadow = true;
    engine.add(mesh);
  }
  return Array.from(intake, ([material, pieces]) => {
    const mesh = new THREE.Mesh(combine(pieces), material);
    mesh.castShadow = mesh.receiveShadow = true;
    engine.add(mesh);
    const position = mesh.geometry.attributes.position;
    position.setUsage(THREE.DynamicDrawUsage);
    return { mesh, position, rest: position.array.slice(), load: 0,
      normals: mesh.geometry.attributes.normal.clone() };
  });
}

// Keep the plenum joint in place while the airbox and hose collars yield
// together towards the block, in the engine's local frame.
export function updateIntake(intake, load) {
  for (const part of intake) {
    if (load === part.load) continue;
    part.load = load;
    const { mesh, position, rest } = part;
    for (let k = 0; k < rest.length; k += 3) {
      const x = rest[k], y = rest[k+1], z = rest[k+2];
      const flex = load * THREE.MathUtils.smoothstep(z, 0.18, 0.41)
        * THREE.MathUtils.smoothstep(-x, 0.08, 0.27);
      position.setXYZ(k/3, x, y - 0.27 * y * flex, z - 0.087 * flex);
    }
    position.needsUpdate = true;
    if (load > 0) mesh.geometry.computeVertexNormals();
    else {
      mesh.geometry.attributes.normal.copyArray(part.normals.array);
      mesh.geometry.attributes.normal.needsUpdate = true;
    }
    mesh.geometry.computeBoundingSphere();
  }
}

export function detailBay(bind, plastic, metal, paint) {
  const trim = [], alloy = [], towers = [];
  for (const s of [-1, 1]) {
    const x = 0.51 * s;
    towers.push(cap(0.114, 0.102).translate(x, 0.664, 1.37));
    trim.push(cap(0.077, 0.014).translate(x, 0.716, 1.37));
    alloy.push(cap(0.041, 0.023).translate(x, 0.724, 1.37));
    for (let j = 0; j < 3; j++) {
      const a = j * 2 * Math.PI / 3;
      alloy.push(cap(0.011, 0.012, 6).translate(x + 0.09 * Math.cos(a), 0.72, 1.37 + 0.09 * Math.sin(a)));
    }
    trim.push(hose(0.014, [[x, 0.62, 1.78], [s * 0.59, 0.655, 1.54],
      [s * 0.636, 0.698, 1.27], [x, 0.703, 0.99], [s * 0.23, 0.69, 0.88]]));
    trim.push(box(0.25, 0.115, 0.18, 0.02).translate(x, 0.658, 1.046));
  }
  trim.push(box(1.22, 0.12, 0.17, 0.03).translate(0, 0.746, 0.875));
  for (let i = -10; i <= 10; i++) {
    trim.push(box(0.014, 0.011, 0.114, 0.004).translate(i * 0.05, 0.807, 0.875));
  }
  // Coolant reservoir with a separate cap and return hose.
  alloy.push(box(0.159, 0.145, 0.225, 0.033).translate(0.389, 0.552, 1.596));
  trim.push(cap(0.044, 0.03, 20).translate(0.389, 0.636, 1.57));
  trim.push(hose(0.012, [[0.378, 0.58, 1.64], [0.354, 0.61, 1.728], [0.206, 0.558, 1.79]]));
  bind(combine(trim), plastic, 'bayTrim');
  bind(combine(alloy), metal, 'bayHardware');
  bind(combine(towers), paint, 'strutTowers');
}

// A continuous strip follows the seat contour. Webbing and hardware use the
// same chassis binding as the cushions, independent of the detachable door.
function strap(x, side) {
  const path = [
    [0.09, 0.81, -0.56], [0.085, 0.992, -0.466], [0.084, 0.977, -0.395],
    [0.093, 0.92, -0.35], [0.113, 0.815, -0.301], [0.12, 0.69, -0.265],
    [0.106, 0.545, -0.239], [0.084, 0.477, -0.198], [0.043, 0.454, -0.107],
  ];
  const positions = [], indices = [];
  for (const [j, [dx, y, z]] of path.entries()) {
    for (const edge of [-0.025, 0.025]) positions.push(x + side * dx + edge, y, z);
    const i = 2 * j;
    if (i) indices.push(i - 2, i, i + 1, i - 2, i + 1, i - 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function detailCabin(bind, fabric, shell, webbing, steel) {
  const pads = [], trim = [], belts = [], hardware = [];
  for (const side of [-1, 1]) {
    const x = side * 0.357;
    trim.push(box(0.456, 0.096, 0.53, 0.034).translate(x, 0.357, -0.09));
    trim.push(box(0.446, 0.69, 0.085, 0.042).rotateX(-0.3).translate(x, 0.726, -0.411));
    pads.push(box(0.327, 0.079, 0.454, 0.038).translate(x, 0.411, -0.067));
    for (let i = 0; i < 4; i++) {
      pads.push(box(0.302, 0.118, 0.078, 0.03).rotateX(-0.3)
        .translate(x, 0.521 + 0.116 * i, -0.283 - 0.036 * i));
    }
    pads.push(box(0.286, 0.21, 0.123, 0.06).rotateX(-0.25).translate(x, 1.052, -0.462));
    for (const sign of [-1, 1]) {
      pads.push(box(0.086, 0.16, 0.48, 0.043).rotateX(0.14).translate(x + sign * 0.196, 0.443, -0.074));
      pads.push(box(0.09, 0.48, 0.196, 0.044).rotateX(-0.32).translate(x + sign * 0.193, 0.705, -0.287));
      trim.push(box(0.088, 0.051, 0.063, 0.021).rotateX(-0.26).translate(x + sign * 0.084, 0.966, -0.397));
      belts.push(strap(x, sign));
      hardware.push(box(0.061, 0.041, 0.012, 0.005).rotateX(-0.3).translate(x + sign * 0.116, 0.8, -0.293));
    }
    hardware.push(cap(0.034, 0.014).translate(x, 0.464, -0.107));
    const s = side;
    trim.push(hose(0.014, [[s*0.68, 0.931, 0.61], [s*0.731, 0.7, 0.66],
      [s*0.727, 0.381, 0.638], [s*0.726, 0.337, 0.44], [s*0.726, 0.35, -0.25],
      [s*0.72, 0.418, -0.437], [s*0.686, 0.965, -0.517]], 30));
    hardware.push(box(0.069, 0.008, 0.794, 0.004).translate(s * 0.733, 0.348, 0.109));
  }
  bind(combine(pads), fabric, 'seatPads');
  bind(combine(trim), shell, 'seatShells');
  bind(combine(belts), webbing, 'harness');
  bind(combine(hardware), steel, 'buckles');
}

// A closed inner door pressing connects the glTF's thin outer skin and trim.
// The original card keeps its texture on the cabin-facing side.
export function doorCore(side, outline) {
  const shape = new THREE.Shape();
  for (const [i, [z, y]] of outline.entries()) {
    const u = (z * 0.93 + 0.005) * side;
    if (i === 0) shape.moveTo(u, y);
    else shape.lineTo(u, y + 0.018);
  }
  shape.lineTo(-0.49 * side, 0.933);
  shape.lineTo(0.587 * side, 0.918);
  shape.closePath();
  const inner = new THREE.ExtrudeGeometry(shape, {
    depth: 0.105, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, steps: 2,
  });
  inner.rotateY(-side * Math.PI / 2);
  inner.translate(0.794 * side, 0, 0);
  const armrest = box(0.078, 0.068, 0.54, 0.025).translate(side * 0.663, 0.65, 0.033);
  const handle = box(0.036, 0.063, 0.19, 0.015).translate(side * 0.661, 0.809, 0.283);
  const grille = cap(0.084, 0.018, 24).rotateZ(Math.PI / 2).translate(side * 0.67, 0.51, 0.439);
  return combine([inner, armrest, handle, grille]);
}
