import * as THREE from 'three';
import { RoundedBoxGeometry } from '../../vendor/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';

// Measured relative to the glTF hub, in metres. The hub is outboard of
// the tyre centreline. The last column maps the profile into the rubber UVs.
const profile = [
  [-0.168, 0.252, 0], [-0.176, 0.298, 54], [-0.174, 0.326, 90],
  [-0.164, 0.338, 106], [-0.15, 0.343, 126],
  [-0.105, 0.344, 186], [-0.102, null, 190], [-0.096, null, 198], [-0.093, 0.344, 202],
  [-0.046, 0.344, 264], [-0.043, null, 268], [-0.037, null, 276], [-0.034, 0.344, 280],
  [0.013, 0.344, 342], [0.016, null, 346], [0.022, null, 354], [0.025, 0.344, 358],
  [0.07, 0.343, 418], [0.083, 0.339, 431], [0.093, 0.329, 442],
  [0.099, 0.315, 456], [0.101, 0.295, 477], [0.1, 0.278, 493],
  [0.096, 0.265, 504], [0.093, 0.252, 512],
];

export function tireGeometry(side, worn = false) {
  // Keep the outside rolling radius used by the solver. Only the groove
  // floor changes when the driver selects 8 mm or 1.6 mm tread depth.
  const floor = 0.344 - (worn ? 0.0016 : 0.008);
  const ring = new THREE.LatheGeometry(profile.map(([x, r]) => new THREE.Vector2(r ?? floor, x)), 72);
  const uv = ring.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), profile[i % profile.length][2] / 512);
  ring.rotateZ(-side * Math.PI / 2);
  return ring;
}

export function tireMaterial(worn) {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#909090';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = worn ? '#787878' : '#444';
  for (const y of [190, 268, 346]) g.fillRect(0, y, c.width, 8);
  g.lineWidth = worn ? 1.2 : 3.8;
  g.strokeStyle = worn ? '#858585' : '#555';
  for (let x = -32; x <= c.width; x += 32) {
    for (const [ya, yb, offset] of [[109, 189, 0], [200, 264, 12], [345, 283, 3], [430, 357, 16]]) {
      g.beginPath();
      g.moveTo(x + offset, ya);
      g.quadraticCurveTo(x + offset + 8, (ya + yb) / 2, x + offset + 25, yb);
      g.stroke();
    }
  }
  g.fillStyle = '#bdbdbd';
  for (const y of [446, 451, 496, 501]) g.fillRect(0, y, c.width, 2);
  g.font = 'bold 25px sans-serif';
  g.textAlign = 'center';
  for (let i = 0; i < 4; i++) {
    g.fillText(i % 2 ? 'RADIAL    •    TUBELESS' : 'SPORT   /   TRACK', 256 + i * 512, 483);
    for (let j = 0; j < 20; j++) g.fillRect(i * 512 + j * 4, 465, 2, 19);
  }
  const rubber = new THREE.CanvasTexture(c);
  rubber.flipY = false;
  rubber.wrapS = THREE.RepeatWrapping;
  rubber.anisotropy = 8;
  return new THREE.MeshStandardMaterial({
    color: 0x242529, roughness: 0.88, map: rubber, bumpMap: rubber, bumpScale: worn ? 0.00055 : 0.0014,
  });
}

// Fixed caliper bridges sit clear of the rotating disc face at x = 46 mm.
// Merge the casting, cylinder bosses and bridge into a single draw.
export function caliperGeometry() {
  const pieces = [];
  const add = g => pieces.push(g.index ? g.toNonIndexed() : g);
  add(new RoundedBoxGeometry(0.028, 0.188, 0.072, 2, 0.013).translate(0.063, 0, 0));
  add(new RoundedBoxGeometry(0.11, 0.14, 0.021, 1, 0.009).translate(0.022, 0, -0.05));
  add(new RoundedBoxGeometry(0.028, 0.164, 0.07, 1, 0.012).translate(-0.02, 0, 0));
  for (const y of [-0.054, 0, 0.054]) {
    const boss = new THREE.CylinderGeometry(0.023, 0.028, 0.01, 12);
    add(boss.rotateZ(-Math.PI / 2).translate(0.078, y, 0));
  }
  add(new RoundedBoxGeometry(0.007, 0.167, 0.024, 1, 0.003).translate(0.084, 0, -0.004));
  return mergeGeometries(pieces);
}

export function caliperBolts() {
  const bolts = [];
  for (const y of [-0.077, 0.077]) {
    bolts.push(new THREE.CylinderGeometry(0.007, 0.007, 0.005, 6).rotateZ(Math.PI / 2).translate(0.088, y, -0.004));
  }
  return mergeGeometries(bolts);
}

// Bend just the outer barrel of each unique rim mesh in wheel coordinates.
// Preserve the authored hub, rotor and other wheels, including after a reset.
export function dentRim(mesh, w) {
  const state = mesh.userData;
  if (!w.rimDent && !state.rest) return;
  if (state.dent === w.rimDent && state.angle === w.dentAngle) return;
  const p = mesh.geometry.attributes.position, normals = mesh.geometry.attributes.normal;
  state.rest ??= p.array.slice();
  state.normals ??= normals.array.slice();
  state.dent = w.rimDent;
  state.angle = w.dentAngle;
  p.array.set(state.rest);
  if (!w.rimDent) {
    normals.array.set(state.normals);
    normals.needsUpdate = true;
  } else {
    const cy = Math.cos(w.dentAngle), cz = Math.sin(w.dentAngle);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i);
      const depth = Math.max(0, (y*cy + z*cz - 0.185) / 0.084);
      const dent = w.rimDent * Math.min(1, depth * depth);
      // Transform the original smooth normals with the local bend gradient.
      const k = depth >= 1 ? 0 : w.rimDent * 2 * depth / 0.084;
      const nx = state.normals[3*i], ny = state.normals[3*i+1], nz = state.normals[3*i+2];
      const correction = k * (0.017*w.side*nx + 0.039*(ny*cy+nz*cz)) / (1 - 0.039*k);
      const ay = ny+correction*cy, az = nz+correction*cz;
      const len = Math.hypot(nx,ay,az) || 1;
      normals.setXYZ(i,nx/len,ay/len,az/len);
      p.setXYZ(i, p.getX(i)-w.side*dent*0.017, y-dent*cy*0.039, z-dent*cz*0.039);
    }
    normals.needsUpdate = true;
  }
  p.needsUpdate = true;
}

// A leaking tyre loses height at the contact patch. Work in the spinning
// rubber's coordinates, keeping the flattened area facing the ground.
export function flattenTire(mesh, stock, w) {
  const state = mesh.userData;
  if (state.stock !== stock) {
    state.flatGeometry?.dispose();
    state.flatGeometry = null;
    state.stock = stock;
  }
  if (w.pressure === 1 || !w.grounded) {
    mesh.geometry = stock;
    return;
  }
  const g = mesh.geometry = state.flatGeometry ??= stock.clone();
  const p = g.attributes.position, rest = stock.attributes.position;
  const c = Math.cos(mesh.rotation.x), s = Math.sin(mesh.rotation.x);
  for (let i = 0; i < p.count; i++) {
    const x = rest.getX(i), y = rest.getY(i), z = rest.getZ(i);
    const down = z*s - y*c;
    const squash = Math.max(0, down - w.radius - 0.004);
    const wall = Math.min(1, Math.max(0, (down - 0.22) / 0.075));
    const bulge = (1-w.pressure) * wall * Math.sign(x + 0.04*w.side) * 0.023;
    p.setXYZ(i, x + bulge, y + c*squash, z - s*squash);
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
}
