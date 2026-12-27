// Nominal core and bumper dimensions and crush pressures from UN R94, Annex 9.
// Each patch yields independently. Stock thickness and work are irreversible.
export class Honeycomb {
  constructor(left, backingZ) {
    this.left = left;
    this.backingZ = backingZ;
    this.bottom = 0.2;
    this.cols = 14;
    this.rows = 10;
    this.workJ = 0;
    this.maxStroke = 0;
    this.revision = 0;
    this.cells = [];
    for (let j = 0; j < this.rows; j++) {
      const bumper = j < 5;
      const dy = (bumper ? 0.33 : 0.32) / 5;
      for (let i = 0; i < this.cols; i++) {
        const area = dy / this.cols;
        this.cells.push({
          x: left + (i + 0.5) / this.cols,
          y: this.bottom + (bumper ? 0 : 0.33) + (j % 5 + 0.5) * dy,
          dy, bumper, depth: bumper ? 0.54 : 0.45, stroke: 0,
          coreN: 342000 * area, bumperN: 1711000 * area,
        });
      }
    }
  }

  // The compacted region carries static load just like the backing plate.
  // Recheck the footprint so a sliding node can leave a bottomed patch.
  supports(n) {
    if (n.z+n.radius<this.backingZ-0.065) return false;
    for (const c of this.cells) {
      if (c.stroke<c.depth*0.88-1e-9) continue;
      const dz=Math.max(0,this.backingZ-c.depth+c.stroke-n.z);
      if ((n.x-c.x)**2+(n.y-c.y)**2+dz**2 <= n.radius**2+1e-9) return true;
    }
    return false;
  }

  resolve(n, dt = 1 / 960) {
    const r = n.radius;
    const advance = n.vz * dt;
    if (n.vz <= 0 || n.z + r <= this.backingZ - 0.54 || n.z > this.backingZ ||
        n.x < this.left - r || n.x > this.left + 1 + r ||
        n.y < this.bottom - r || n.y > this.bottom + 0.65 + r) return null;

    // Sample the spherical nose over each patch, then share the available
    // normal kinetic energy across the footprint, independent of cell order.
    let demand = 0, penetration = 0, blocked = 0;
    for (const c of this.cells) {
      c.request = 0;
      const dx = n.x - c.x, dy = n.y - c.y;
      const d2 = r*r - dx*dx - dy*dy;
      if (d2 <= 0) continue;
      const gap = this.backingZ - c.depth + c.stroke - n.z;
      // A node sliding into an adjacent, less crushed patch must never
      // be teleported back by the depth of a previously made crater.
      const overlap = Math.min(advance, Math.sqrt(d2) - gap);
      if (overlap <= 0) continue;
      penetration = Math.max(penetration, overlap);
      // The weaker core collapses first. The last 12% acts as compacted stock.
      c.request = Math.min(overlap, c.depth * 0.88 - c.stroke);
      blocked = Math.max(blocked, overlap - c.request);
      demand += this.cost(c, c.request);
    }
    if (penetration === 0) return null;
    const speed = n.vz;
    const budget = 0.5 * n.mass * speed * speed;
    const fraction = demand > budget ? budget / demand : 1;
    let used = 0;
    blocked = Math.max(blocked, penetration * (1 - fraction));
    for (const c of this.cells) {
      if (!c.request) continue;
      const travel = c.request * fraction;
      used += this.cost(c, travel);
      c.stroke += travel;
      this.maxStroke = Math.max(this.maxStroke, c.stroke);
    }
    if (used > 0) {
      this.revision++;
      this.workJ += used;
    }
    n.z -= blocked;
    n.vz = blocked > 1e-8 ? 0 : Math.sqrt(Math.max(0, speed * speed - 2 * used / n.mass));
    return { x: n.x, y: n.y, z: n.z + r, impactSpeed: speed, kind: 'honeycomb', crushJ: used };
  }

  cost(cell, distance) {
    const core = Math.min(distance, Math.max(0, 0.45 * 0.88 - cell.stroke));
    return core * cell.coreN + (distance - core) * cell.bumperN;
  }
}
