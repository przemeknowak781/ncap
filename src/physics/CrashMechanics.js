// SI units. Tuning parameters for the reduced beam model, not OEM material data.
// Longitudinal members yield first at the nose. Keep elastic unloading separate
// from permanent shortening, then harden as the available stroke runs out.
export const crushStages = [
  { k: 930000, yieldM: 0.021 },
  { k: 1625000, yieldM: 0.025 },
  { k: 3300000, yieldM: 0.022 },
];

export function compressRail(beam, distance, metrics) {
  const stroke = beam.origLen * (1 - beam.minLenRatio);
  const used = (beam.origLen - beam.restLen) / stroke;
  const limit = beam.yieldM * (1 + 0.36 * used + 3 * Math.max(0, used - 0.55) ** 2);
  const elastic = beam.restLen - distance;
  const flow = Math.min(stroke * (1 - used), elastic - limit);
  if (flow <= 0) return;
  beam.restLen -= flow;
  beam.deformRatio = (beam.origLen - beam.restLen) / stroke;
  // Potential lost during plastic return at fixed coordinates (excludes damping).
  metrics.railWorkJ += beam.k * flow * (elastic - 0.5 * flow);
}

// Three-axis compliant joints. The target offset rotates with the passenger cell.
// Only opening and shear contribute to the release criterion. A brief spike
// below the ultimate load relaxes if the joint unloads.
export function applyJoint(beam, a, b, basis, dt, damageEnabled) {
  const { left: l, up: u, forward: f } = basis;
  const dx = b.lx - a.lx, dy = b.ly - a.ly, dz = b.lz - a.lz;
  const x = l.x * dx + u.x * dy + f.x * dz;
  const y = l.y * dx + u.y * dy + f.y * dz;
  const z = l.z * dx + u.z * dy + f.z * dz;
  const ex = b.x - a.x - x, ey = b.y - a.y - y, ez = b.z - a.z - z;
  const compression = Math.min(0, (ex * x + ey * y + ez * z) / beam.origLen);
  const load = Math.sqrt(Math.max(0, ex*ex + ey*ey + ez*ez - compression*compression)) / beam.releaseM;
  beam.stress = Math.min(1, load);
  if (damageEnabled) {
    beam.overload = Math.max(0, beam.overload + dt * (load - 1));
    if (load > 1.8 || beam.overload > 0.002) {
      beam.broken = true;
      return;
    }
  }
  const fx = beam.k * ex + beam.d * (b.vx - a.vx);
  const fy = beam.k * ey + beam.d * (b.vy - a.vy);
  const fz = beam.k * ez + beam.d * (b.vz - a.vz);
  a.fx += fx; a.fy += fy; a.fz += fz;
  b.fx -= fx; b.fy -= fy; b.fz -= fz;
}

// Generate each cross-part pair once. Intact links constrain their own pairs.
// Limit the radius by the assembly gap so neighbouring skins don't push apart at rest.
export function panelPairs(nodes, beams) {
  const links = new Map(beams.map(b => [Math.min(b.a,b.b)*nodes.length + Math.max(b.a,b.b), b]));
  const pairs = [];
  for (const a of nodes) for (const b of nodes) {
    if (a.index >= b.index || a.partId === b.partId) continue;
    if ((a.isWheel || a.partId === 'chassis') && (b.isWheel || b.partId === 'chassis')) continue;
    const link = links.get(a.index * nodes.length + b.index);
    const rest = Math.hypot(a.lx - b.lx, a.ly - b.ly, a.lz - b.lz);
    const radius = Math.min(a.radius + b.radius, rest * 0.85);
    const mass = 1 / (a.invMass + b.invMass);
    const k = Math.min(160000, 90000 * mass);
    pairs.push({ a, b, link, radius, k, damping: 1.15 * Math.sqrt(k * mass) });
  }
  return pairs;
}

export function resolvePanels(pairs) {
  let count = 0;
  for (let i = 0; i < pairs.length; i++) {
    const { a, b, radius, link, k, damping } = pairs[i];
    const dz = b.z - a.z;
    if (Math.abs(dz) >= radius || (link && !link.broken)) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d2 = dx*dx + dy*dy + dz*dz;
    if (d2 >= radius * radius) continue;
    const d = Math.sqrt(d2);
    const nx = d ? dx/d : 1, ny = d ? dy/d : 0, nz = d ? dz/d : 0;
    const vx = b.vx-a.vx, vy = b.vy-a.vy, vz = b.vz-a.vz;
    const vn = vx*nx + vy*ny + vz*nz;
    const normal = k * (radius-d) - damping * vn;
    if (normal <= 0) continue;
    const tx = vx-vn*nx, ty = vy-vn*ny, tz = vz-vn*nz;
    const friction = Math.min(damping, 0.32 * normal / Math.max(0.001, Math.hypot(tx,ty,tz)));
    const fx = normal*nx - friction*tx;
    const fy = normal*ny - friction*ty;
    const fz = normal*nz - friction*tz;
    a.fx -= fx; a.fy -= fy; a.fz -= fz;
    b.fx += fx; b.fy += fy; b.fz += fz;
    count++;
  }
  return count;
}

// Signed local shortening cancels whole-car translation and rotation.
export function shortening(a, b, forward) {
  return a.lz - b.lz - (a.x-b.x)*forward.x - (a.y-b.y)*forward.y - (a.z-b.z)*forward.z;
}
