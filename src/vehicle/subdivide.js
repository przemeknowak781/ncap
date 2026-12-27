// Split each edge by its own length. Both incident faces then create the same
// midpoint on every pass, including across UV seams and separate panel meshes.
// Splitting only the longest edge per face leaves cracks after nonlinear skinning.
export function subdivideLongTriangles(pos, norm, uv, maxEdgeLen = 0.14, maxPasses = 3) {
  const limit = maxEdgeLen * maxEdgeLen;
  const hasNormals = norm.length > 0;
  const hasUV = uv.length > 0;
  const p = new Float64Array(18);
  const n = new Float64Array(18);
  const u = new Float64Array(12);
  const lengthSq = (a, b) => {
    const i = 3 * a, j = 3 * b;
    return (p[i] - p[j]) ** 2 + (p[i+1] - p[j+1]) ** 2 + (p[i+2] - p[j+2]) ** 2;
  };

  for (let pass = 0; pass < maxPasses; pass++) {
    const out = { pos: [], norm: [], uv: [] };
    const vertex = (v) => {
      const i = 3 * v;
      out.pos.push(p[i], p[i+1], p[i+2]);
      if (hasNormals) out.norm.push(n[i], n[i+1], n[i+2]);
      if (hasUV) out.uv.push(u[2*v], u[2*v+1]);
    };
    const triangle = (a, b, c) => { vertex(a); vertex(b); vertex(c); };

    for (let base = 0; base < pos.length; base += 9) {
      for (let i = 0; i < 9; i++) {
        p[i] = pos[base+i];
        if (hasNormals) n[i] = norm[base+i];
      }
      if (hasUV) for (let i = 0; i < 6; i++) u[i] = uv[base/3*2+i];

      // Vertices 0,1,2 are the corners. 3,4,5 bisect edges 01,12,20.
      let count = 0, split = 0, unsplit = 0;
      for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3;
        if (lengthSq(a, b) <= limit) {
          unsplit = a;
          continue;
        }
        count++;
        split = a;
        const m = 3 + a;
        for (let i = 0; i < 3; i++) {
          p[3*m+i] = (p[3*a+i] + p[3*b+i]) * 0.5;
          if (hasNormals) n[3*m+i] = n[3*a+i] + n[3*b+i];
        }
        if (hasNormals) {
          const len = Math.hypot(n[3*m], n[3*m+1], n[3*m+2]) || 1;
          for (let i = 0; i < 3; i++) n[3*m+i] /= len;
        }
        if (hasUV) {
          u[2*m] = (u[2*a] + u[2*b]) * 0.5;
          u[2*m+1] = (u[2*a+1] + u[2*b+1]) * 0.5;
        }
      }

      if (count === 0) {
        triangle(0, 1, 2);
      } else if (count === 3) {
        triangle(0, 3, 5); triangle(1, 4, 3);
        triangle(2, 5, 4); triangle(3, 4, 5);
      } else if (count === 1) {
        const a = split, b = (a+1)%3, c = (a+2)%3;
        triangle(a, 3+a, c); triangle(3+a, b, c);
      } else {
        // AB and BC are split. Use the shorter diagonal in the remaining quad.
        const c = unsplit, a = (c+1)%3, b = (c+2)%3;
        const ab = 3+a, bc = 3+b;
        triangle(ab, b, bc);
        if (lengthSq(a, bc) < lengthSq(ab, c)) {
          triangle(a, ab, bc); triangle(a, bc, c);
        } else {
          triangle(a, ab, c); triangle(ab, bc, c);
        }
      }
    }
    if (out.pos.length === pos.length) break;
    ({ pos, norm, uv } = out);
  }
  return { pos, norm, uv };
}
