import * as THREE from 'three';

function randomStream(seed) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

// Separate the scale of weathering and repairs from the 8.125 m PBR tile.
function wearTexture() {
  const rand = randomStream(6833);
  const c = document.createElement('canvas');
  const size = c.width = c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#aaa';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 1100; i++) {
    const r = 3 + 110 * rand() ** 3;
    const x = rand() * size, y = rand() * size;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, rand() < 0.5 ? '#0000001c' : '#ffffff30');
    grad.addColorStop(1, '#00000000');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  g.lineJoin = 'round';
  for (let i = 0; i < 22; i++) {
    let x = 160 + rand() * 704, y = 160 + rand() * 704;
    const a = rand() * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    const length = 8 + rand() * 32;
    for (let j = 0; j < length; j++) {
      const turn = a + (rand() - 0.5) * 2.4;
      x += Math.cos(turn) * 4;
      y += Math.sin(turn) * 4;
      g.lineTo(x, y);
    }
    g.strokeStyle = '#261e1622';
    g.lineWidth = 2.2;
    g.stroke();
    g.lineWidth = 0.65;
    g.strokeStyle = '#17191377';
    g.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

export function weatherAsphalt(mat) {
  const wear = wearTexture();
  mat.onBeforeCompile = shader => {
    shader.uniforms.uWear = { value: wear };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uWear;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 ground = vMapUv * 8.125;
        float weather = texture2D(uWear, ground / 21.7).r;
        float patches = texture2D(uWear, mat2(0.8, 0.6, -0.6, 0.8) * ground / 8.4).r;
        float wearFactor = clamp(1.45 * weather + 0.74 * patches - 0.5, 0.32, 1.22);
        diffuseColor.rgb *= wearFactor;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (wearFactor - 0.9) * 0.25, 0.4, 1.0);`);
  };
}

// A pair of crossed cutouts per tree, each with a tapered trunk, individual
// boughs and sprays of needles. Four variations share one draw per variation.
function spruceTexture(rand) {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 768;
  const g = c.getContext('2d');
  g.fillStyle = '#413627';
  g.beginPath();
  g.moveTo(185, 768);
  g.lineTo(192, 8);
  g.lineTo(199, 768);
  g.fill();
  g.lineCap = 'round';
  const branch = (x, y, u, v, width) => {
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(u, v);
    g.stroke();
  };
  const spread = 0.19 + rand() * 0.09;
  for (let y = 680; y > 6; y -= 3 + rand() * 6) {
    for (const sign of [-1, 1]) {
      const width = (0.32 + rand() * 0.68) * (y * spread + 3);
      const drop = width * (rand() * 0.65 - 0.08);
      g.strokeStyle = '#203528';
      branch(192, y, 192 + sign * width, y + drop, 2 + width * 0.035);
      const light = 18 + rand() * 11;
      for (let k = 0; k < 2; k++) {
        g.strokeStyle = 'hsl(' + (106 + rand() * 30) + ', 22%, ' + (light - 6 + k * 5) + '%)';
        for (let j = 0; j < width + 4; j += 1.7) {
          const t = j / width;
          const x = 192 + sign * j;
          const v = y + drop * t + 6 * Math.sin(t * Math.PI);
          const length = (0.4 + rand()) * (1.1 - t * 0.8) * (6 + width * 0.21);
          branch(x, v, x + sign * length * rand(), v + (k ? -0.68 : 1.1) * length, 1.5 + rand() * 3);
        }
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function addTreeline(group) {
  const rand = randomStream(461);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const geometry = new THREE.PlaneGeometry(0.5, 1);
  geometry.translate(0, 0.5, 0);
  for (let variation = 0; variation < 4; variation++) {
    const mat = new THREE.MeshLambertMaterial({
      map: spruceTexture(rand), side: THREE.DoubleSide, alphaTest: 0.38, alphaToCoverage: true,
    });
    const trees = new THREE.InstancedMesh(geometry, mat, 440);
    for (let i = 0; i < trees.count; i += 2) {
      const a = rand() * Math.PI * 2;
      const r = 138 + 78 * rand();
      const h = (6 + 16 * rand()) * (0.89 + 0.22 * Math.sin(9 * a));
      dummy.position.set(r * Math.cos(a), -0.2, 25 + r * Math.sin(a));
      dummy.rotation.set(0, -a + rand() * 0.85, (rand() - 0.5) * 0.09);
      dummy.scale.set(h * (0.8 + rand() * 0.6), h, h);
      color.setRGB(0.65 + rand() * 0.4, 0.68 + rand() * 0.32, 0.63 + rand() * 0.4);
      for (let j = i; j < i + 2; j++) {
        dummy.updateMatrix();
        trees.setMatrixAt(j, dummy.matrix);
        trees.setColorAt(j, color);
        dummy.rotation.y += Math.PI / 2;
      }
    }
    group.add(trees);
  }
}

// BoxGeometry and RoundedBoxGeometry store equal vertex blocks for ±X, ±Y,
// ±Z. Apply the same texel density to the long wall and its narrow ends.
export function scaleConcreteUVs(geometry, width, height, depth, repeat) {
  const uv = geometry.attributes.uv;
  const tileSize = 3.2;
  for (let i = 0; i < uv.count; i++) {
    const axis = Math.floor(3 * i / uv.count);
    const u = axis === 0 ? depth : width;
    const v = axis === 1 ? depth : height;
    uv.setXY(i, uv.getX(i) * u / (repeat.x * tileSize), uv.getY(i) * v / (repeat.y * tileSize));
  }
}
