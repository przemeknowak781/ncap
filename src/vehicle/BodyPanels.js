// The E92 exterior material contains separate, complete pressed panels. Weld
// positions for connectivity only, leaving UV seams and authored normals intact.
export function classifyPanels(positions, indices, material) {
  const count = indices ? indices.length : positions.length / 3;
  const keys = new Array(count / 3);
  const fixed = {
    meshesbadges0011mtl: 'hood',
    meshesmisc1mtl: 'doorFL', meshesmisc0011mtl: 'doorFR',
    meshescab1mtl: 'doorFL', meshescab0021mtl: 'doorFR',
  }[material];
  if (fixed) return keys.fill(fixed);
  if (material !== 'extl21mtl' && material !== 'meshescab0011mtl') return keys;

  const parents = new Int32Array(keys.length);
  const firstFace = new Map();
  function root(i) {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]];
      i = parents[i];
    }
    return i;
  }
  for (let t = 0; t < keys.length; t++) {
    parents[t] = t;
    for (let k = 3 * t; k < 3 * t + 3; k++) {
      const i = (indices ? indices[k] : k) * 3;
      const key = positions[i] + ',' + positions[i + 1] + ',' + positions[i + 2];
      const first = firstFace.get(key);
      if (first === undefined) firstFace.set(key, t);
      else parents[root(t)] = root(first);
    }
  }

  const bounds = new Map();
  for (let k = 0; k < count; k++) {
    const id = root(Math.floor(k / 3));
    if (!bounds.has(id)) bounds.set(id, {
      x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity,
    });
    const b = bounds.get(id);
    const i = (indices ? indices[k] : k) * 3;
    b.x0 = Math.min(b.x0, positions[i]);
    b.x1 = Math.max(b.x1, positions[i]);
    b.y0 = Math.min(b.y0, positions[i + 1]);
    b.y1 = Math.max(b.y1, positions[i + 1]);
    b.z0 = Math.min(b.z0, positions[i + 2]);
    b.z1 = Math.max(b.z1, positions[i + 2]);
  }
  for (const b of bounds.values()) {
    if (b.z0 > 0.70 && b.z1 > 2.05 && b.y0 > 0.68 && b.y1 < 1.01) {
      b.part = 'hood';
    } else if (material === 'meshescab0011mtl' && b.z0 > -0.57 && b.z1 < 0.18 &&
               b.y0 > 0.32 && b.y1 < 1.12 && (b.x0 > 0.1 || b.x1 < -0.1)) {
      b.part = 'seat';
    } else if (material === 'extl21mtl' && b.z0 > -0.65 && b.z1 < 0.78 &&
               b.y0 > 0.30 && b.y1 < 1.11 && (b.x0 > 0.66 || b.x1 < -0.66)) {
      b.part = b.x0 > 0 ? 'doorFL' : 'doorFR';
    }
  }
  for (let t = 0; t < keys.length; t++) keys[t] = bounds.get(root(t)).part;
  return keys;
}

// Keep the shell's smooth shading away from the impact. At a fold, blend
// towards the area-weighted normals of the actual deformed triangles.
export function shadeFolds(geometry, damage, scratch) {
  const positions = geometry.attributes.position.array;
  const normals = geometry.attributes.normal.array;
  const indices = geometry.index.array;
  scratch.fill(0);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const dx = positions[b] - positions[a], dy = positions[b + 1] - positions[a + 1], dz = positions[b + 2] - positions[a + 2];
    const ex = positions[c] - positions[a], ey = positions[c + 1] - positions[a + 1], ez = positions[c + 2] - positions[a + 2];
    const nx = dy * ez - dz * ey, ny = dz * ex - dx * ez, nz = dx * ey - dy * ex;
    for (let j = t; j < t + 3; j++) {
      const i = indices[j] * 3;
      scratch[i] += nx;
      scratch[i + 1] += ny;
      scratch[i + 2] += nz;
    }
  }
  for (let v = 0; v < damage.length; v++) {
    const blend = Math.min(0.9, (damage[v] - 0.04) * 2.4);
    if (blend <= 0) continue;
    const i = v * 3;
    const x = scratch[i], y = scratch[i + 1], z = scratch[i + 2];
    const len = Math.sqrt(x*x + y*y + z*z);
    if (len < 1e-10) continue;
    const w = blend / len;
    const nx = normals[i] * (1 - blend) + x * w;
    const ny = normals[i + 1] * (1 - blend) + y * w;
    const nz = normals[i + 2] * (1 - blend) + z * w;
    const n = Math.sqrt(nx*nx + ny*ny + nz*nz);
    if (n < 1e-6) continue;
    normals[i] = nx / n;
    normals[i + 1] = ny / n;
    normals[i + 2] = nz / n;
  }
}

// Bind a panel vertex to the four surrounding samples of its physical grid.
// A surface point outside the anchors (e.g. a mirror) follows the nearest edge.
export function gridBinding(c1, c2, length1, length2, rows, cols) {
  const x = Math.max(0, Math.min(1, c1 / length1 + 0.5)) * (cols - 1);
  const y = Math.max(0, Math.min(1, c2 / length2 + 0.5)) * (rows - 1);
  const i = Math.min(cols - 2, Math.floor(x));
  const j = Math.min(rows - 2, Math.floor(y));
  return [j * cols + i, x - i, y - j];
}

export function interpolateGrid(values, i, stride, u, v) {
  return (1 - v) * ((1 - u) * values[i] + u * values[i + 1])
       + v * ((1 - u) * values[i + stride] + u * values[i + stride + 1]);
}

// All materials on a loose part must move together. Clamping each vertex
// independently would flatten the mirror, inner trim and handles on the road.
export function supportLoosePanels(entries, parts, world) {
  const lift = new Map();
  for (const { partKey, mesh, detachBind } of entries) {
    if (!detachBind) continue;
    mesh.position.y = 0;
    if (!parts[partKey].detached) continue;
    const p = mesh.geometry.attributes.position.array;
    let dy = lift.get(partKey) || 0;
    for (let i = 0; i < p.length; i += 3) {
      dy = Math.max(dy, world.getGroundHeight(p[i], p[i + 2]) + 0.018 - p[i + 1]);
    }
    lift.set(partKey, dy);
  }
  for (const { partKey, mesh } of entries) {
    if (lift.has(partKey)) mesh.position.y = lift.get(partKey);
  }
}

// A wheel is a finite cylinder about its steered, cambered axle. The rubber
// sits inboard of the hub and bulges as the pressure drops (WheelDetail).
export function wheelEnvelope(w,basis) {
  const {left,up,forward}=basis;
  const u=Math.sin(w.camberBend), c=Math.cos(w.camberBend);
  const l=Math.cos(w.steerAngle)*c, f=-Math.sin(w.steerAngle)*c;
  const sn=Math.sin(w.steerAngle), cs=Math.cos(w.steerAngle);
  const load=w.grounded ? w.compression*0.045 : 0;
  return {fx:sn*left.x+cs*forward.x, fy:sn*left.y+cs*forward.y, fz:sn*left.z+cs*forward.z,
    x:w.node.x,y:w.node.y-load*0.28,z:w.node.z,
    ax:l*left.x+u*up.x+f*forward.x, ay:l*left.y+u*up.y+f*forward.y,
    az:l*left.z+u*up.z+f*forward.z,side:w.side,bulge:(1-w.pressure)*0.023};
}

export function clearWheel(point,w,overTread=false) {
  const x=point.x-w.x,y=point.y-w.y,z=point.z-w.z;
  if (x*x+y*y+z*z>(overTread ? 0.6**2 : 0.42**2)) return;
  const axial=x*w.ax+y*w.ay+z*w.az;
  const lateral=axial*w.side;
  const out=0.11+w.bulge-lateral, inside=0.185+w.bulge+lateral;
  if (overTread && out>-0.09 && inside>-0.09) {
    // The returns originate ahead of the tyre. Sliding them over the
    // front arc avoids choosing opposite sides of the rim on one triangle.
    const forward=x*w.fx+y*w.fy+z*w.fz;
    const height2=x*x+y*y+z*z-axial*axial-forward*forward;
    const travel=Math.sqrt(Math.max(0,0.354**2-height2));
    if (forward>=travel || forward < -0.3 || height2>=0.354**2) return;
    const shift=(travel-forward)*Math.min(1,1+Math.min(out,inside)/0.09);
    point.x+=w.fx*shift; point.y+=w.fy*shift; point.z+=w.fz*shift;
    return;
  }
  if (out<=0 || inside<=0) return;
  const rx=x-axial*w.ax,ry=y-axial*w.ay,rz=z-axial*w.az;
  const radius=Math.sqrt(rx*rx+ry*ry+rz*rz);
  if (radius>=0.354) return;
  // Resolve to the sidewall near a rim, to the tread above the tyre.
  if ((!overTread && Math.min(out,inside)<0.354-radius) || radius<1e-8) {
    const shift=(out<inside ? out : -inside)*w.side;
    point.x+=w.ax*shift; point.y+=w.ay*shift; point.z+=w.az*shift;
  } else {
    const k=0.354/radius-1;
    point.x+=rx*k; point.y+=ry*k; point.z+=rz*k;
  }
}
