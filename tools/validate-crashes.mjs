import { metrics, simulate } from './crash-fixture.mjs';

const rows = [];
for (const mode of ['full', 'offset', 'honeycomb']) {
  const offset = mode !== 'full';
  const honeycomb = mode === 'honeycomb';
  for (const speed of offset ? [50, 40 * 1.609344, 90] : [40, 48, 50, 56, 90]) {
    const car = simulate(speed, offset, 60, 1, honeycomb);
    rows.push({ barrier: honeycomb ? 'honeycomb' : 'rigid', overlap: offset ? 40 : 100,
      targetKmh: speed, ...metrics(car) });
  }
}
console.log(JSON.stringify(rows, null, 2));
