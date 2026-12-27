const unit = x => Math.max(0, Math.min(1, x));

// Local impulse delivered to the unsprung mass, not vehicle approach speed.
// A bend stays at the same material angle as the wheel continues to turn.
export function strikeWheel(w, deltaV, angle) {
  if (deltaV < 0.65) return;
  w.impactPulse += deltaV;
  const load = 0.5 * w.node.mass * w.impactPulse ** 2;
  const dent = unit((load - 520) / 5500);
  if (dent > w.rimDent) {
    w.rimDent = dent;
    w.dentAngle = angle - w.spinAngle;
  }
  w.leakRate = Math.max(w.leakRate, 7 * unit((load - 340) / 2800));
}

export function updateWheel(w, dt) {
  w.impactPulse *= Math.exp(-dt / 0.012);
  const { frontArm, rearArm, lateralArm } = w;
  const bend = b => b.broken ? 0.34 : (b.origLen - b.restLen) / b.origLen;
  w.toe = w.side * Math.max(-0.4, Math.min(0.4, 0.95 * (bend(frontArm) - bend(rearArm))));
  w.camberBend = w.side * Math.max(-0.38, Math.min(0.38, 1.4 * bend(lateralArm) + (w.strut.broken ? 0.24 : 0)));
  w.pressure = Math.max(0, w.pressure - w.leakRate * dt);
  w.deflated = w.pressure < 0.5;
  w.radius = w.node.radius = 0.34 - (1 - w.pressure) * 0.061;
}
