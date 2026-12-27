// Energy of the simulated DOFs in joules. Wheel spin is kinematic in this
// model, so it has no independent inertia. The remainder is never assigned
// to the crush zone or the barrier.
export function kinetic(n) {
  return 0.5 * n.mass * (n.vx*n.vx + n.vy*n.vy + n.vz*n.vz);
}

export function stored(beam, distance) {
  const x = distance - beam.restLen;
  let square = x*x;
  if (beam.isStrut) {
    // Integral of the piecewise spring law, continuous at each stop.
    if (distance < beam.bumpStopLen) square += 5.5 * (x*x - (beam.bumpStopLen - beam.restLen)**2);
    if (distance > beam.droopStopLen) square += 3.5 * (x*x - (beam.droopStopLen - beam.restLen)**2);
  }
  return 0.5 * beam.k * square;
}

export function beamEnergy(car, beam) {
  const a = car.nodes[beam.a], b = car.nodes[beam.b];
  let x = b.x-a.x, y = b.y-a.y, z = b.z-a.z;
  if (!beam.joint) return stored(beam, Math.hypot(x,y,z));
  const {left:l, up:u, forward:f} = car.basis;
  const dx = b.lx-a.lx, dy = b.ly-a.ly, dz = b.lz-a.lz;
  x -= l.x*dx + u.x*dy + f.x*dz;
  y -= l.y*dx + u.y*dy + f.y*dz;
  z -= l.z*dx + u.z*dy + f.z*dz;
  return 0.5 * beam.k * (x*x + y*y + z*z);
}

function snapshot(car) {
  let motion = 0, gravity = 0, elastic = 0;
  for (const n of car.nodes) {
    motion += kinetic(n);
    gravity += 9.81 * n.mass * n.y;
  }
  for (const b of car.beams) if (!b.broken) elastic += beamEnergy(car, b);
  return { motion, gravity, elastic };
}

export class Energy {
  constructor(car) {
    this.start = snapshot(car);
    this.damping = this.plastic = this.fracture = this.contact = 0;
    this.ground = this.limit = this.barrier = this.external = this.guards = 0;
    this.selfProjection = this.selfContact = this.stroke = this.projection = this.integration = 0;
  }

  report(car) {
    const end = snapshot(car);
    const initial = this.start.motion;
    const gravity = end.gravity - this.start.gravity;
    const elastic = end.elastic - this.start.elastic;
    const plastic = this.plastic + car.crashMetrics.railWorkJ;
    const { damping, fracture, contact, ground, limit, barrier, external, guards, selfContact, selfProjection, projection, integration, stroke } = this;
    const residual = initial + external - end.motion - gravity - elastic - plastic
      - damping - fracture - contact - ground - limit - barrier - guards - selfContact - selfProjection - projection - integration;
    return { initial, remaining: end.motion, external, gravity, elastic, plastic, damping,
      fracture, contact, ground, limit, barrier, guards, selfContact, selfProjection, projection, integration, residual, stroke };
  }
}
