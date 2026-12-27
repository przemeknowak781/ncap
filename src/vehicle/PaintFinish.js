import * as THREE from 'three';

// Model-space profiles in metres, measured on the undeformed E92 shell.
// The UVs are reconstructed from aRestPos even on clipped or detached panels.
export const doorZY = [
  [0.71, 0.8413], [0.738, 0.7735], [0.744, 0.745], [0.7493, 0.7081],
  [0.7527, 0.6681], [0.7533, 0.5952], [0.7493, 0.495], [0.7408, 0.3781],
  [0.7345, 0.3101], [0.0734, 0.3292], [-0.3695, 0.3579], [-0.416, 0.367],
  [-0.456, 0.385], [-0.48, 0.41], [-0.537, 0.534], [-0.5726, 0.633],
  [-0.5983, 0.7136], [-0.6153, 0.7832], [-0.6211, 0.8198], [-0.6235, 0.8598],
];
const hoodZX = [
  [0.7481, 0.7623], [1.0021, 0.748], [1.2822, 0.7289], [1.3737, 0.7204],
  [1.4903, 0.7096], [1.6261, 0.6917], [1.7403, 0.6724], [1.8767, 0.6397],
];

export function createPanelMask() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'black';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'lighten';
  for (const [profile, offset, channel] of [[doorZY, 1, 'red'], [hoodZX, -0.5, 'lime']]) {
    ctx.beginPath();
    for (const [z, y] of profile) ctx.lineTo((z + offset) * 1024, y * 1024);
    ctx.strokeStyle = channel;
    for (const [width, opacity] of [[8, 0.17], [5, 0.5], [3.5, 1]]) {
      ctx.lineWidth = width;
      ctx.globalAlpha = opacity;
      ctx.stroke();
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.flipY = false;
  map.anisotropy = 8;
  return map;
}

// Periodic height field, differentiated after smoothing to avoid white noise
// on specular highlights. One tile spans 16 cm of clear coat.
export function createClearcoatTexture() {
  const n = 256;
  const height = new Float32Array(n * n);
  const tmp = new Float32Array(height.length);
  let seed = 1977;
  for (let i = 0; i < height.length; i++) {
    seed = seed * 16807 % 2147483647;
    height[i] = seed / 2147483647;
  }
  const index = (x, y) => (y & 255) * n + (x & 255);
  for (let pass = 0; pass < 4; pass++) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      tmp[index(x, y)] = (height[index(x-1, y)] + height[index(x+1, y)]
        + height[index(x, y-1)] + height[index(x, y+1)] + 2 * height[index(x, y)]) / 6;
    }
    height.set(tmp);
  }
  const pixels = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = index(x, y) * 4;
    pixels[i] = 127.5 + 520 * (height[index(x-1, y)] - height[index(x+1, y)]);
    pixels[i+1] = 127.5 + 520 * (height[index(x, y-1)] - height[index(x, y+1)]);
    pixels[i+2] = pixels[i+3] = 255;
  }
  const map = new THREE.DataTexture(new Uint8Array(pixels.buffer), n, n);
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return map;
}

// Blend tangent-space slopes on the three faces of a box projection.
// The rest-space triangle normal selects the projections independently of
// the camera, so the texture stays on the metal during a crash.
export const clearcoatFragment = /* glsl */ `
#ifdef USE_CLEARCOAT_NORMALMAP
  vec3 p = vRestPos / 0.16;
  vec3 w = cross(dFdx(p), dFdy(p));
  w *= w;
  w /= max(1e-18, w.x + w.y + w.z);
  vec2 slopeX = texture2D(clearcoatNormalMap, p.zy).rg * 2.0 - 1.0;
  vec2 slopeY = texture2D(clearcoatNormalMap, p.xz).rg * 2.0 - 1.0;
  vec2 slopeZ = texture2D(clearcoatNormalMap, p.xy).rg * 2.0 - 1.0;
  vec3 ripple = w.x * (getTangentFrame(-vViewPosition, nonPerturbedNormal, p.zy) * vec3(slopeX * clearcoatNormalScale, 0.0))
              + w.y * (getTangentFrame(-vViewPosition, nonPerturbedNormal, p.xz) * vec3(slopeY * clearcoatNormalScale, 0.0))
              + w.z * (getTangentFrame(-vViewPosition, nonPerturbedNormal, p.xy) * vec3(slopeZ * clearcoatNormalScale, 0.0));
  clearcoatNormal = normalize(clearcoatNormal + ripple);
#endif
`;
