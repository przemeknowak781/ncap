// Nominal skin gauges in metres. Shared by the contact proxy and the
// rendered cut edges. These are tuning inputs, not measured E92 data.
export const skinGauge = Object.freeze({
  hood: 0.0009, doorFL: 0.0008, doorFR: 0.0008,
  frontBumper: 0.003, rearBumper: 0.003,
});

// Record irreversible shortening along the two grid axes. Long ties and
// diagonal stabilisers do not represent local lengths of sheet metal.
export function panelAxis(a, b) {
  const [,r0,c0] = a.id.split('_');
  const [,r1,c1] = b.id.split('_');
  if (Math.abs(r0-r1) + Math.abs(c0-c1) !== 1) return null;
  return r0 === r1 ? 'foldU' : 'foldV';
}

export function recordShortening(beam, a, b) {
  const axis = beam.panelAxis;
  if (!axis || beam.restLen >= beam.origLen) return;
  const strain = 1 - beam.restLen / beam.origLen;
  a[axis] = Math.max(a[axis], strain);
  b[axis] = Math.max(b[axis], strain);
}
