import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subdivideLongTriangles } from '../src/vehicle/subdivide.js';

// The two triangles share a shorter edge than either of the long edges
// on the lower face. A longest-edge-only split used to crack this joint.
test('adjacent faces agree even at a UV seam and at the subdivision pass limit', () => {
  const upper = [0,0,0, 1,0,0, 0.5,0.2,0];
  const lower = [1,0,0, 0,0,0, 0.5,-2,0];
  function edgeSamples(face, v, passes) {
    const {pos,uv} = subdivideLongTriangles(face, [], [0,v, 1,v, 0.5,v], 0.14, passes);
    const xs = new Set();
    for (let i = 0; i < pos.length / 3; i++) {
      if (pos[3*i+1] !== 0) continue;
      assert.equal(uv[2*i+1], v);
      xs.add(pos[3*i]);
    }
    return [...xs].sort((a,b) => a-b);
  }
  for (const passes of [1,2,3]) {
    const xs = edgeSamples(upper, 0, passes);
    assert.deepEqual(xs, edgeSamples(lower, 1, passes));
    assert.equal(xs.length, 2 ** passes + 1);
  }
});

test('all split patterns preserve area, winding, normals and UV interpolation', () => {
  // Longest, middle and shortest edge lengths are 5, 4 and 3.
  const corners = [[0,0,0], [4,0,0], [0,3,0]];
  for (let start = 0; start < 3; start++) {
    const face = [...corners.slice(start), ...corners.slice(0,start)];
    const uv = face.flatMap(([x,y]) => [x/4, y/3]);
    for (const [limit, count] of [[5,1], [4,2], [3,3], [2,4]]) {
      const out = subdivideLongTriangles(face.flat(), [0,0,1, 0,1,0, 1,0,0], uv, limit, 1);
      assert.equal(out.pos.length, count * 9);
      let area = 0;
      for (let i = 0; i < out.pos.length; i += 9) {
        const [ax,ay,,bx,by,,cx,cy] = out.pos.slice(i, i+9);
        const signed = ((bx-ax)*(cy-ay) - (by-ay)*(cx-ax)) / 2;
        assert.ok(signed > 0);
        area += signed;
      }
      assert.equal(area, 6);
      for (let i = 0; i < count * 3; i++) {
        assert.equal(out.uv[2*i], out.pos[3*i] / 4);
        assert.equal(out.uv[2*i+1], out.pos[3*i+1] / 3);
        assert.ok(Math.abs(Math.hypot(...out.norm.slice(3*i, 3*i+3)) - 1) < 1e-8);
      }
    }
  }
});
