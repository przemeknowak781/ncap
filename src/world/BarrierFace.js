import * as THREE from 'three';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';
import { Honeycomb } from '../physics/Honeycomb.js';

// Continuous cladding over the two pressure zones. Sample at four times the
// physical resolution to keep the rolled edges and buckling visible up close.
export function addBarrierFace(world, x, z) {
  const panel = world.honeycomb = new Honeycomb(x, z);
  const layers = [0, 1].map(layer => {
    const bottom = layer ? 0.33 : 0;
    const c = panel.cells[layer * panel.cols * 5];
    const g = new THREE.BoxGeometry(1, c.dy*5, c.depth, panel.cols*4, 20, 32);
    g.translate(0.5, bottom + c.dy*2.5, -c.depth*0.5);
    return g;
  });
  const g = mergeGeometries(layers);
  const boundary = layers[0].attributes.position.count;
  for (const layer of layers) layer.dispose();
  const p = g.attributes.position;
  const rest = p.array.slice();
  const colors = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  g.setAttribute('color', colors);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    roughness: 0.49, metalness: 0.48, vertexColors: true, side: THREE.DoubleSide,
  }));
  mesh.position.set(x, panel.bottom, z);
  const color = new THREE.Color();
  let revision = -1;
  world.syncBarrier = () => {
    if (revision === panel.revision) return;
    revision = panel.revision;
    for (let i = 0; i < p.count; i++) {
      const lower = i < boundary;
      const row = lower ? 0 : 5;
      const { dy, depth } = panel.cells[row * panel.cols];
      const u = rest[3*i], v = rest[3*i+1], w = -rest[3*i+2] / depth;
      const gx = Math.max(0, Math.min(panel.cols-1, u*panel.cols - 0.5));
      const gy = Math.max(0, Math.min(4, (v - (lower ? 0 : 0.33))/dy - 0.5));
      const j = Math.min(panel.cols-2, Math.floor(gx)), k = Math.min(3, Math.floor(gy));
      const fx = gx-j, fy = gy-k, a = (row+k)*panel.cols+j;
      const b = a + panel.cols, cells = panel.cells;
      const stroke = (1-fy)*((1-fx)*cells[a].stroke + fx*cells[a+1].stroke)
        + fy*((1-fx)*cells[b].stroke + fx*cells[b+1].stroke);
      const crush = stroke/depth;
      const buckle = 0.012 * crush * w * Math.sin(55*u+33*v) * Math.sin(86*v+23*w);
      p.setXYZ(i, u + buckle, v + buckle * 0.6, -w * (depth - stroke) + buckle);
      const front = w > 0.999;
      const slot = lower && front && Math.min(Math.abs(v-0.11), Math.abs(v-0.22)) < 0.006;
      color.set(slot ? 0x383c43 : front ? (lower ? 0xe59a33 : 0x90bcd5) : 0xadbac3);
      const foil = front ? 1 : 0.79 + 0.16 * Math.cos(32*Math.PI*w);
      color.multiplyScalar(foil * (1 - 0.62*crush));
      colors.setXYZ(i, color.r, color.g, color.b);
    }
    p.needsUpdate = colors.needsUpdate = true;
    g.computeVertexNormals();
  };
  mesh.castShadow = mesh.receiveShadow = true;
  world.syncBarrier();
  world.worldGroup.add(mesh);
  world.barrierMesh = mesh;
}
