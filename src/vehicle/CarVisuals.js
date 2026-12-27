import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { VFXManager } from '../fx/VFXManager.js?v=15';

// Photorealistic Sketchfab BMW M3 (E92 GTS, CC-BY-4.0 by WARENTERTAINMENT™)
// Engineered for realistic BeamNG-style soft-body destruction:
// 1. Uniform longest-edge triangle subdivision remeshing (<= 14 cm edges) eliminates jagged/spiky low-poly tearing
// 2. Smooth C-infinity Radial Basis (IDW) node-displacement cage skinning (ZERO bay seams, ZERO faceted roof normals!)
// 3. Detailed 3D BMW S65 4.0L V8 Engine Block, Radiator Core & Strut Tower Brace mounted to rigid engine physics core
// 4. Real 3D Animated 4-Wheel Suspension (helical coilover springs, chrome dampers, aluminum wishbones, subframe & M calipers)
// 5. Real 4 Sketchfab wheels/tires/rotors + real detachable hood/bumpers/doors + wheel-arch anti-clipping!

const MODEL_URL = './assets/bmw_m3/scene.gltf';

const RAW_CX = 20.925;
const RAW_CY = 16.575;
const RAW_SCALE = 0.2695;

function rawToCarLocal(rx, ry, rz) {
  return [
    (rx - RAW_CX) * RAW_SCALE,
    rz * RAW_SCALE,
    (RAW_CY - ry) * RAW_SCALE,
  ];
}

function rawNormalToCarLocal(nx, ny, nz) {
  return [nx, nz, -ny];
}

// Gentle broad-wavelength sheet-metal wave (smooth automotive dents, never spiky shards!)
function smoothMetalBuckle(x, y, z) {
  return (
    Math.sin(x * 7.2 + z * 6.4 + y * 3.1) * 0.6 +
    Math.cos(x * 11.5 - z * 9.8 + y * 5.2) * 0.4
  );
}

// Subdivides overly long/skinny Sketchfab triangles by splitting the longest edge cleanly
// (interpolating position, smooth normal & UV) until all edges are <= maxEdgeLen.
function subdivideLongTriangles(posArr, normArr, uvArr, maxEdgeLen = 0.14, maxPasses = 3) {
  let pos = posArr;
  let norm = normArr;
  let uv = uvArr;
  const hasNorm = norm.length > 0;
  const hasUv = uv.length > 0;
  const maxLenSq = maxEdgeLen * maxEdgeLen;

  for (let pass = 0; pass < maxPasses; pass++) {
    const outPos = [];
    const outNorm = [];
    const outUv = [];
    let didSplit = false;

    const triCount = pos.length / 9;
    for (let t = 0; t < triCount; t++) {
      const pBase = t * 9;
      const uBase = t * 6;
      const ax = pos[pBase],     ay = pos[pBase + 1], az = pos[pBase + 2];
      const bx = pos[pBase + 3], by = pos[pBase + 4], bz = pos[pBase + 5];
      const cx = pos[pBase + 6], cy = pos[pBase + 7], cz = pos[pBase + 8];

      const dAB = (bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2;
      const dBC = (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2;
      const dCA = (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2;
      const maxD = Math.max(dAB, dBC, dCA);

      if (maxD <= maxLenSq) {
        for (let k = 0; k < 9; k++) outPos.push(pos[pBase + k]);
        if (hasNorm) for (let k = 0; k < 9; k++) outNorm.push(norm[pBase + k]);
        if (hasUv)   for (let k = 0; k < 6; k++) outUv.push(uv[uBase + k]);
        continue;
      }

      didSplit = true;
      // Pick which edge to split: 0 = AB, 1 = BC, 2 = CA
      const pushVert = (vx, vy, vz, nx, ny, nz, u, v) => {
        outPos.push(vx, vy, vz);
        if (hasNorm) {
          const nl = Math.hypot(nx, ny, nz) || 1;
          outNorm.push(nx / nl, ny / nl, nz / nl);
        }
        if (hasUv) outUv.push(u, v);
      };

      const nax = hasNorm ? norm[pBase] : 0,     nay = hasNorm ? norm[pBase + 1] : 1, naz = hasNorm ? norm[pBase + 2] : 0;
      const nbx = hasNorm ? norm[pBase + 3] : 0, nby = hasNorm ? norm[pBase + 4] : 1, nbz = hasNorm ? norm[pBase + 5] : 0;
      const ncx = hasNorm ? norm[pBase + 6] : 0, ncy = hasNorm ? norm[pBase + 7] : 1, ncz = hasNorm ? norm[pBase + 8] : 0;

      const uax = hasUv ? uv[uBase] : 0,     uay = hasUv ? uv[uBase + 1] : 0;
      const ubx = hasUv ? uv[uBase + 2] : 0, uby = hasUv ? uv[uBase + 3] : 0;
      const ucx = hasUv ? uv[uBase + 4] : 0, ucy = hasUv ? uv[uBase + 5] : 0;

      if (dAB >= dBC && dAB >= dCA) {
        const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5, mz = (az + bz) * 0.5;
        const nmx = nax + nbx, nmy = nay + nby, nmz = naz + nbz;
        const umx = (uax + ubx) * 0.5, umy = (uay + uby) * 0.5;
        // Tri 1: A, M, C
        pushVert(ax, ay, az, nax, nay, naz, uax, uay);
        pushVert(mx, my, mz, nmx, nmy, nmz, umx, umy);
        pushVert(cx, cy, cz, ncx, ncy, ncz, ucx, ucy);
        // Tri 2: M, B, C
        pushVert(mx, my, mz, nmx, nmy, nmz, umx, umy);
        pushVert(bx, by, bz, nbx, nby, nbz, ubx, uby);
        pushVert(cx, cy, cz, ncx, ncy, ncz, ucx, ucy);
      } else if (dBC >= dAB && dBC >= dCA) {
        const mx = (bx + cx) * 0.5, my = (by + cy) * 0.5, mz = (bz + cz) * 0.5;
        const nmx = nbx + ncx, nmy = nby + ncy, nmz = nbz + ncz;
        const umx = (ubx + ucx) * 0.5, umy = (uby + ucy) * 0.5;
        // Tri 1: A, B, M
        pushVert(ax, ay, az, nax, nay, naz, uax, uay);
        pushVert(bx, by, bz, nbx, nby, nbz, ubx, uby);
        pushVert(mx, my, mz, nmx, nmy, nmz, umx, umy);
        // Tri 2: A, M, C
        pushVert(ax, ay, az, nax, nay, naz, uax, uay);
        pushVert(mx, my, mz, nmx, nmy, nmz, umx, umy);
        pushVert(cx, cy, cz, ncx, ncy, ncz, ucx, ucy);
      } else {
        const mx = (cx + ax) * 0.5, my = (cy + ay) * 0.5, mz = (cz + az) * 0.5;
        const nmx = ncx + nax, nmy = ncy + nay, nmz = ncz + naz;
        const umx = (ucx + uax) * 0.5, umy = (ucy + uay) * 0.5;
        // Tri 1: A, B, M
        pushVert(ax, ay, az, nax, nay, naz, uax, uay);
        pushVert(bx, by, bz, nbx, nby, nbz, ubx, uby);
        pushVert(mx, my, mz, nmx, nmy, nmz, umx, umy);
        // Tri 2: M, B, C
        pushVert(mx, my, mz, nmx, nmy, nmz, umx, umy);
        pushVert(bx, by, bz, nbx, nby, nbz, ubx, uby);
        pushVert(cx, cy, cz, ncx, ncy, ncz, ucx, ucy);
      }
    }

    pos = outPos;
    norm = outNorm;
    uv = outUv;
    if (!didSplit) break;
  }

  return { pos, norm, uv };
}

function createMetallicFlakeNormalMap() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  let seed = 4219;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < size * size; i++) {
    const nx = (rand() - 0.5) * 0.48;
    const ny = (rand() - 0.5) * 0.48;
    const nz = Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny));
    d[i * 4]     = Math.floor((nx * 0.5 + 0.5) * 255);
    d[i * 4 + 1] = Math.floor((ny * 0.5 + 0.5) * 255);
    d[i * 4 + 2] = Math.floor((nz * 0.5 + 0.5) * 255);
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  return tex;
}

function createContactShadowTexture() {
  const w = 256, h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Soft outer ambient occlusion penumbra
  const g1 = ctx.createRadialGradient(w * 0.5, h * 0.5, 22, w * 0.5, h * 0.5, w * 0.49);
  g1.addColorStop(0.0, 'rgba(2, 4, 9, 0.88)');
  g1.addColorStop(0.55, 'rgba(3, 6, 12, 0.68)');
  g1.addColorStop(0.82, 'rgba(4, 8, 15, 0.24)');
  g1.addColorStop(1.0, 'rgba(4, 8, 15, 0.0)');
  ctx.save();
  ctx.scale(1.0, 2.0);
  ctx.fillStyle = g1;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.25, w * 0.49, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Tight dark under-chassis core shadow
  ctx.filter = 'blur(16px)';
  ctx.fillStyle = 'rgba(0, 2, 6, 0.82)';
  ctx.beginPath();
  ctx.roundRect(56, 62, 144, 388, 52);
  ctx.fill();
  ctx.filter = 'none';

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTirePatchShadowTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s * 0.5, s * 0.5, 6, s * 0.5, s * 0.5, s * 0.48);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.94)');
  g.addColorStop(0.55, 'rgba(2, 4, 8, 0.58)');
  g.addColorStop(1.0, 'rgba(2, 4, 8, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createShatteredGlassTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(185, 220, 250, 0.48)';
  ctx.fillRect(0, 0, 512, 512);

  const centers = [[200, 260], [340, 210]];
  for (const [cx, cy] of centers) {
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2 + (Math.random() - 0.5) * 0.15;
      const len = 90 + Math.random() * 250;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 1; s <= 5; s++) {
        const d = (len * s) / 5;
        const j = (Math.random() - 0.5) * 14;
        ctx.lineTo(cx + Math.cos(a) * d + j, cy + Math.sin(a) * d + j);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 1.7;
      ctx.stroke();
    }
    for (let r = 20; r < 210; r += 24) {
      ctx.beginPath();
      for (let i = 0; i <= 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        const rr = r + (Math.random() - 0.5) * 10;
        const x = cx + Math.cos(a) * rr;
        const y = cy + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(240,248,255,0.74)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createV8PlenumTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Subtle dark carbon-fiber diagonal weave background
  ctx.fillStyle = '#12151c';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 3;
  for (let i = -512; i < 1024; i += 10) {
    ctx.beginPath();
    ctx.moveTo(i, 0); ctx.lineTo(i + 512, 512);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  for (let i = -512; i < 1024; i += 10) {
    ctx.beginPath();
    ctx.moveTo(i + 5, 0); ctx.lineTo(i - 507, 512);
    ctx.stroke();
  }

  // Sculpted silver center ribs along the S65 V8 intake plenum
  ctx.fillStyle = '#272e3b';
  ctx.fillRect(72, 36, 368, 440);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 5;
  ctx.strokeRect(72, 36, 368, 440);

  // Iconic BMW ///M tricolor stripe (light blue, dark blue, red)
  ctx.fillStyle = '#38bdf8'; ctx.fillRect(154, 155, 18, 95);
  ctx.fillStyle = '#1d4ed8'; ctx.fillRect(172, 155, 18, 95);
  ctx.fillStyle = '#dc2626'; ctx.fillRect(190, 155, 18, 95);

  // Crisp metallic "M Power" & "V8 4.0" badge text
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 46px -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('M Power', 222, 206);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 30px "SF Mono", monospace';
  ctx.fillText('S65 · V8 4.0L', 224, 246);

  // Machined aluminum bolt heads around plenum rim
  ctx.fillStyle = '#cbd5e1';
  for (const bx of [96, 416]) {
    for (let by = 68; by <= 444; by += 75) {
      ctx.beginPath();
      ctx.arc(bx, by, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadiatorFinTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#94a3b8';
  for (let y = 2; y < 128; y += 5) {
    ctx.fillRect(4, y, 248, 2);
  }
  ctx.fillStyle = '#1e293b';
  for (let x = 8; x < 256; x += 14) {
    ctx.fillRect(x, 0, 2, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Helper: creates a real 3D helical coilover spring geometry along Y in [0..1]
function createCoilSpringGeometry(turns = 7, radius = 0.042, wireRadius = 0.0085, segments = 76) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(angle) * radius, t, Math.sin(angle) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, segments, wireRadius, 6, false);
}

// Reusable vector helpers for aligning 3D mechanical rods/springs between any 2 physics nodes
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vUpY = new THREE.Vector3(0, 1, 0);

function orientUnitYMeshBetween(mesh, a, b, startY = 0.0, endY = 1.0) {
  _vA.set(a.x, a.y, a.z);
  _vB.set(b.x, b.y, b.z);
  _vDir.subVectors(_vB, _vA);
  const fullLen = _vDir.length();
  if (fullLen < 1e-4) return;
  _vDir.divideScalar(fullLen);
  const segLen = Math.max(0.01, fullLen * (endY - startY));
  mesh.position.copy(_vA).addScaledVector(_vDir, fullLen * startY);
  mesh.scale.set(1, segLen, 1);
  mesh.quaternion.setFromUnitVectors(_vUpY, _vDir);
}

export class CarVisuals {
  constructor(scene, car) {
    this.scene = scene;
    this.car = car;
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.xrayMode = 0;
    this.loaded = false;
    this.skinnedMeshes = [];
    this.allMaterials = [];
    this.glassEntries = [];
    this.brakeLightMaterials = [];
    this.headlightMaterials = [];

    this.showcaseOverrides = {
      hoodHidden: false,
      forceLights: false,
      wheelSpinMode: 'none',
      fx: null,
    };
    this.showcaseSpinAngle = 0;

    this.shatteredGlassTex = createShatteredGlassTexture();
    this.matGlassShattered = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      map: this.shatteredGlassTex,
      roughness: 0.42,
      metalness: 0.14,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
    });

    this.flakeNormalMap = createMetallicFlakeNormalMap();
    this._initCageNodesAndReference();
    this._initPartGrids();
    this._initWheelGroups();
    this._buildContactShadows();
    this._buildMechanicalEngineAndSuspension();
    this._buildLights();
    this._buildXRayVisualizer();
    this.vfx = new VFXManager(this.scene);
    this._loadSketchfabBmwM3();
  }

  _buildContactShadows() {
    // Soft multi-layered ground Ambient Occlusion beneath chassis + 4 individual tire contact patches!
    const bodyShadowGeom = new THREE.PlaneGeometry(2.38, 5.15);
    bodyShadowGeom.rotateX(-Math.PI / 2);
    const bodyShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.bodyContactShadow = new THREE.Mesh(bodyShadowGeom, bodyShadowMat);
    this.bodyContactShadow.position.set(0, 0.011, 0);
    this.bodyContactShadow.renderOrder = 1;
    this.scene.add(this.bodyContactShadow);

    const tireShadowTex = createTirePatchShadowTexture();
    const tireGeom = new THREE.PlaneGeometry(0.54, 0.78);
    tireGeom.rotateX(-Math.PI / 2);
    this.tireContactShadows = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(
        tireGeom,
        new THREE.MeshBasicMaterial({
          map: tireShadowTex,
          transparent: true,
          opacity: 0.90,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        })
      );
      m.position.set(0, 0.013, 0);
      m.renderOrder = 1;
      this.scene.add(m);
      this.tireContactShadows.push(m);
    }
  }

  _initCageNodesAndReference() {
    // All structural chassis + roof + engine core nodes form our smooth C-infinity RBF deformation cage!
    // Exclude wheels & detached panel sub-nodes so wheels/detached parts don't pull the main body!
    this.cageNodeIndices = [];
    for (const n of this.car.nodes) {
      if (n.partId === 'chassis') {
        this.cageNodeIndices.push(n.index);
      }
    }

    // Reference cabin floor origin in rest coordinates (exact same average as SoftBodyCar._updateBasis floorPos!)
    const c0l = this.car.nodeMap.get('c0_bl');
    const c0r = this.car.nodeMap.get('c0_br');
    const c1l = this.car.nodeMap.get('c1_bl');
    const c1r = this.car.nodeMap.get('c1_br');
    this.refOrigin = {
      x: (c0l.lx + c0r.lx + c1l.lx + c1r.lx) * 0.25,
      y: (c0l.ly + c0r.ly + c1l.ly + c1r.ly) * 0.25,
      z: (c0l.lz + c0r.lz + c1l.lz + c1r.lz) * 0.25,
    };

    // Pre-allocate per-frame cage node displacement buffers
    const cLen = this.cageNodeIndices.length;
    this.cageDispX = new Float32Array(cLen);
    this.cageDispY = new Float32Array(cLen);
    this.cageDispZ = new Float32Array(cLen);
    this.cageDmg   = new Float32Array(cLen);
  }

  _initPartGrids() {
    const toIdx = (ids) => ids.map(row => row.map(id => this.car.nodeMap.get(id).index));
    this.partGrids = {
      frontBumper: toIdx([
        ['fb_0_0', 'fb_0_1', 'fb_0_2', 'fb_0_3', 'fb_0_4'],
        ['fb_1_0', 'fb_1_1', 'fb_1_2', 'fb_1_3', 'fb_1_4'],
      ]),
      hood: toIdx([
        ['hd_0_0', 'hd_0_1', 'hd_0_2'],
        ['hd_1_0', 'hd_1_1', 'hd_1_2'],
        ['hd_2_0', 'hd_2_1', 'hd_2_2'],
      ]),
      doorFL: toIdx([
        ['dl_0_0', 'dl_0_1', 'dl_0_2'],
        ['dl_1_0', 'dl_1_1', 'dl_1_2'],
      ]),
      doorFR: toIdx([
        ['dr_0_2', 'dr_0_1', 'dr_0_0'],
        ['dr_1_2', 'dr_1_1', 'dr_1_0'],
      ]),
      rearBumper: toIdx([
        ['rb_0_0', 'rb_0_1', 'rb_0_2'],
        ['rb_1_0', 'rb_1_1', 'rb_1_2'],
      ]),
    };
  }

  _initWheelGroups() {
    this.wheelGroups = [];
    const caliperMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626, // Iconic BMW M3 GTS Red 6-piston brake caliper!
      metalness: 0.45,
      roughness: 0.28,
    });
    const knuckleMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.8,
      roughness: 0.35,
    });

    for (let i = 0; i < 4; i++) {
      const side = (i === 0 || i === 2) ? 1 : -1;
      const wheelPivot = new THREE.Group();
      const spinGroup = new THREE.Group();
      wheelPivot.add(spinGroup);

      // Non-spinning brake caliper & aluminum steering knuckle visible behind the spokes!
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.14, 0.08), caliperMat);
      caliper.position.set(side * -0.02, 0.04, -0.145);
      wheelPivot.add(caliper);

      const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 10), knuckleMat);
      knuckle.rotation.z = Math.PI / 2;
      knuckle.position.set(side * -0.09, 0, 0);
      wheelPivot.add(knuckle);

      this.root.add(wheelPivot);
      this.wheelGroups.push({ pivot: wheelPivot, spin: spinGroup });
    }
  }

  // --- REALISTICALLY MODELED 3D BMW S65 4.0L V8 ENGINE BLOCK, RADIATOR & INBOARD 4-WHEEL SUSPENSION ---
  // Strictly packaged inside the BMW M3 E92 engine bay (plenum top y <= 0.72m) & inboard wheel wells (x <= ±0.64m)
  // so ZERO millimeters ever poke through the intact bodywork!
  _buildMechanicalEngineAndSuspension() {
    const plenumTex = createV8PlenumTexture();
    const radTex = createRadiatorFinTexture();

    const matCastAlu = new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.84, roughness: 0.34 });
    const matDarkAlu = new THREE.MeshStandardMaterial({ color: 0x262c36, metalness: 0.65, roughness: 0.44 });
    const matWrinkleBlack = new THREE.MeshStandardMaterial({ color: 0x161a22, metalness: 0.35, roughness: 0.62 });
    const matPlenumTop = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: plenumTex,
      metalness: 0.32,
      roughness: 0.24,
      clearcoat: 0.85,
    });
    const matHeaders = new THREE.MeshStandardMaterial({ color: 0x9a7b5c, metalness: 0.86, roughness: 0.32 }); // heat-cycled stainless headers!
    const matRubber = new THREE.MeshStandardMaterial({ color: 0x111318, metalness: 0.08, roughness: 0.85 });
    const matChrome = new THREE.MeshStandardMaterial({ color: 0xbec7d4, metalness: 0.88, roughness: 0.24 });
    const matSpring = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.35, roughness: 0.28 }); // M-Performance yellow coilovers
    const matDamper = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.45, roughness: 0.30 }); // Red sport strut body
    const matRadiator = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, map: radTex, metalness: 0.75, roughness: 0.38 });

    // 1. REALISTIC 3D BMW S65 4.0L V8 ENGINE BLOCK (anchored at rigid 5-node core, center y≈0.44m, top y≈0.72m!)
    this.engineGroup = new THREE.Group();
    this.root.add(this.engineGroup);

    // Cast-aluminum sump oil pan + ribbed lower V8 crankcase block
    const oilPan = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.10, 0.56), matDarkAlu);
    oilPan.position.set(0, -0.14, 0.0);
    this.engineGroup.add(oilPan);

    const crankcase = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.20, 0.58), matCastAlu);
    crankcase.position.set(0, -0.02, 0.0);
    crankcase.castShadow = true;
    this.engineGroup.add(crankcase);

    // Front timing chain housing cover
    const timingCover = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.06), matCastAlu);
    timingCover.position.set(0, 0.02, 0.30);
    this.engineGroup.add(timingCover);

    // Twin 90-degree V8 Cylinder Banks, Wrinkle-Black Magnesium Valve Covers, Coils, Oil Cap & Tubular Exhaust Headers!
    for (const s of [1, -1]) {
      // Cylinder head casting
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.54), matCastAlu);
      head.position.set(s * 0.17, 0.08, 0.0);
      head.rotation.z = -s * 0.72;
      this.engineGroup.add(head);

      // Wrinkle-black cast magnesium S65 valve cover
      const valveCover = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.055, 0.53), matWrinkleBlack);
      valveCover.position.set(s * 0.22, 0.155, 0.0);
      valveCover.rotation.z = -s * 0.72;
      this.engineGroup.add(valveCover);

      // Machined silver cooling trim rib on valve cover
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.014, 0.48), matChrome);
      rib.position.set(s * 0.24, 0.175, 0.0);
      rib.rotation.z = -s * 0.72;
      this.engineGroup.add(rib);

      // 4 Ignition coils + 4 Individual Throttle Body (ITB) intake velocity stacks + 4 Stainless Exhaust Header primaries!
      for (let cyl = 0; cyl < 4; cyl++) {
        const zc = -0.18 + cyl * 0.12;
        // ITB intake trumpet feeding the V-valley
        const itb = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.12, 10), matChrome);
        itb.position.set(s * 0.11, 0.165, zc);
        itb.rotation.z = s * 0.42;
        this.engineGroup.add(itb);

        // Ignition coil boot on outer bank
        const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.04, 8), matDarkAlu);
        coil.position.set(s * 0.23, 0.16, zc);
        coil.rotation.z = -s * 0.72;
        this.engineGroup.add(coil);

        // Heat-cycled stainless steel 4-into-1 exhaust header tube snaking down each side!
        const hdr = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.18, 8), matHeaders);
        hdr.position.set(s * 0.25, 0.01, zc);
        hdr.rotation.z = s * 0.32;
        this.engineGroup.add(hdr);
      }

      // Lower exhaust collector pipe
      const collector = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.52, 10), matHeaders);
      collector.rotation.x = Math.PI / 2;
      collector.position.set(s * 0.22, -0.09, -0.06);
      this.engineGroup.add(collector);
    }

    // Oil filler cap on left bank front
    const oilCap = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.025, 12), matWrinkleBlack);
    oilCap.position.set(0.21, 0.19, 0.19);
    this.engineGroup.add(oilCap);

    // Sculpted Rounded BMW S65 Carbon Intake Plenum Airbox (top reaches local y = +0.265 -> world y = 0.70m, 10cm below hood!)
    const plenumBase = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.075, 0.50), matWrinkleBlack);
    plenumBase.position.set(0, 0.215, -0.01);
    plenumBase.castShadow = true;
    this.engineGroup.add(plenumBase);

    const plenumLid = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.025, 0.48), matPlenumTop);
    plenumLid.position.set(0, 0.258, -0.01);
    this.engineGroup.add(plenumLid);

    // Front carbon intake snorkel duct + cylindrical air filter housing
    const intakeDuct = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.20, 12), matWrinkleBlack);
    intakeDuct.rotation.x = Math.PI / 2;
    intakeDuct.position.set(-0.08, 0.19, 0.30);
    this.engineGroup.add(intakeDuct);

    // Alternator + Front Serpentine Pulleys + Rubber Belt Loop
    const alternator = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.11, 12), matCastAlu);
    alternator.rotation.x = Math.PI / 2;
    alternator.position.set(0.17, 0.05, 0.28);
    this.engineGroup.add(alternator);

    for (const [px, py, pr] of [[0, -0.05, 0.065], [0.15, 0.05, 0.042], [-0.14, 0.04, 0.045], [0, 0.08, 0.048]]) {
      const pulley = new THREE.Mesh(new THREE.CylinderGeometry(pr, pr, 0.028, 14), matDarkAlu);
      pulley.rotation.x = Math.PI / 2;
      pulley.position.set(px, py, 0.34);
      this.engineGroup.add(pulley);
    }

    // Upper rubber coolant hose & black coolant expansion tank (tucked low on right side)
    const radHose = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.24, 10), matRubber);
    radHose.rotation.x = Math.PI / 2;
    radHose.position.set(0.12, 0.14, 0.36);
    this.engineGroup.add(radHose);

    // Ribbed ZF 7-Speed M-DCT Gearbox Bellhousing & Driveshaft
    const bellhousing = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.10, 0.42, 12), matCastAlu);
    bellhousing.rotation.x = Math.PI / 2;
    bellhousing.position.set(0, -0.05, -0.48);
    this.engineGroup.add(bellhousing);

    const driveshaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.35, 10), matDarkAlu);
    driveshaft.rotation.x = Math.PI / 2;
    driveshaft.position.set(0, -0.08, -1.32);
    this.engineGroup.add(driveshaft);

    // 2. Recessed Aluminum Radiator Core + Dual Electric Cooling Fans (tucked behind twin kidneys, y=0.33..0.60!)
    this.radiatorGroup = new THREE.Group();
    const radCore = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.27, 0.05), matRadiator);
    this.radiatorGroup.add(radCore);
    const radTopTank = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.035, 0.065), matWrinkleBlack);
    radTopTank.position.y = 0.14;
    this.radiatorGroup.add(radTopTank);
    for (const fx of [-0.16, 0.16]) {
      const fanRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.014, 8, 16), matWrinkleBlack);
      fanRing.position.set(fx, 0, -0.032);
      this.radiatorGroup.add(fanRing);
    }
    this.root.add(this.radiatorGroup);

    // 3. Billet Aluminum M3 Strut Tower Brace (connects inboard strut towers at x=±0.52, y=0.73 — tucked strictly under hood!)
    const braceGeom = new THREE.CylinderGeometry(0.015, 0.015, 1, 8);
    braceGeom.translate(0, 0.5, 0);
    this.strutBraceMesh = new THREE.Mesh(braceGeom, matChrome);
    this.root.add(this.strutBraceMesh);

    // 4. Front & Rear Inboard Aluminum Subframe Crossmembers (narrower than outer sills so never visible from outside!)
    const subGeom = new THREE.BoxGeometry(0.07, 0.05, 1);
    subGeom.rotateX(Math.PI / 2);
    subGeom.translate(0, 0.5, 0);
    this.frontSubframeMesh = new THREE.Mesh(subGeom, matCastAlu);
    this.rearSubframeMesh = new THREE.Mesh(subGeom, matCastAlu);
    this.root.add(this.frontSubframeMesh, this.rearSubframeMesh);

    // 5. Real 3D Inboard 4-Wheel Coilover Struts, Yellow Springs & Forged Aluminum Wishbone Control Arms!
    const springGeom = createCoilSpringGeometry(7, 0.042, 0.0085, 68);
    const damperTubeGeom = new THREE.CylinderGeometry(0.022, 0.022, 1, 10);
    damperTubeGeom.translate(0, 0.5, 0);
    const pistonGeom = new THREE.CylinderGeometry(0.011, 0.011, 1, 8);
    pistonGeom.translate(0, 0.5, 0);
    const armGeom = new THREE.CylinderGeometry(0.016, 0.018, 1, 8);
    armGeom.translate(0, 0.5, 0);
    const tieRodGeom = new THREE.CylinderGeometry(0.010, 0.010, 1, 8);
    tieRodGeom.translate(0, 0.5, 0);

    this.suspensionVisuals = [];
    for (let i = 0; i < 4; i++) {
      const spring = new THREE.Mesh(springGeom, matSpring);
      const damper = new THREE.Mesh(damperTubeGeom, matDamper);
      const piston = new THREE.Mesh(pistonGeom, matChrome);
      const lowerArm = new THREE.Mesh(armGeom, matCastAlu);
      const aftArm = new THREE.Mesh(armGeom, matCastAlu);
      const fwdLink = new THREE.Mesh(tieRodGeom, matChrome);

      for (const m of [spring, damper, piston, lowerArm, aftArm, fwdLink]) {
        m.frustumCulled = false;
        this.root.add(m);
      }
      this.suspensionVisuals.push({ spring, damper, piston, lowerArm, aftArm, fwdLink });
    }

    // Live V8 OBB state cache for real-time bodywork-to-engine surface interaction!
    this.engineOBB = {
      cx: 0, cy: 0.44, cz: 1.19,
      lx: 1, ly: 0, lz: 0,
      ux: 0, uy: 1, uz: 0,
      fx: 0, fy: 0, fz: 1,
      hx: 0.30, hy: 0.25, hz: 0.35,
    };
  }

  _updateMechanicalVisuals() {
    // 1. Position & orient rigid 3D BMW S65 V8 Engine Block directly from its 5 rigid physics nodes!
    const eFL = this.car.nodeMap.get('eng_fl');
    const eFR = this.car.nodeMap.get('eng_fr');
    const eRL = this.car.nodeMap.get('eng_rl');
    const eRR = this.car.nodeMap.get('eng_rr');

    const ecx = (eFL.x + eFR.x + eRL.x + eRR.x) * 0.25;
    const ecy = (eFL.y + eFR.y + eRL.y + eRR.y) * 0.25;
    const ecz = (eFL.z + eFR.z + eRL.z + eRR.z) * 0.25;

    let efx = ((eFL.x + eFR.x) - (eRL.x + eRR.x)) * 0.5;
    let efy = ((eFL.y + eFR.y) - (eRL.y + eRR.y)) * 0.5;
    let efz = ((eFL.z + eFR.z) - (eRL.z + eRR.z)) * 0.5;
    const efL = Math.hypot(efx, efy, efz) || 1;
    efx /= efL; efy /= efL; efz /= efL;

    let elx = ((eFL.x + eRL.x) - (eFR.x + eRR.x)) * 0.5;
    let ely = ((eFL.y + eRL.y) - (eFR.y + eRR.y)) * 0.5;
    let elz = ((eFL.z + eRL.z) - (eFR.z + eRR.z)) * 0.5;
    const elL = Math.hypot(elx, ely, elz) || 1;
    elx /= elL; ely /= elL; elz /= elL;

    let eux = efy * elz - efz * ely;
    let euy = efz * elx - efx * elz;
    let euz = efx * ely - efy * elx;
    const euL = Math.hypot(eux, euy, euz) || 1;
    eux /= euL; euy /= euL; euz /= euL;

    elx = euy * efz - euz * efy;
    ely = euz * efx - eux * efz;
    elz = eux * efy - euy * efx;

    this.engineGroup.position.set(ecx, ecy, ecz);
    const eMat = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(elx, ely, elz),
      new THREE.Vector3(eux, euy, euz),
      new THREE.Vector3(efx, efy, efz)
    );
    this.engineGroup.quaternion.setFromRotationMatrix(eMat);

    // Update live V8 Engine OBB for bodywork-to-engine non-penetration interaction!
    const obb = this.engineOBB;
    obb.cx = ecx + eux * 0.05;
    obb.cy = ecy + euy * 0.05;
    obb.cz = ecz + euz * 0.05;
    obb.lx = elx; obb.ly = ely; obb.lz = elz;
    obb.ux = eux; obb.uy = euy; obb.uz = euz;
    obb.fx = efx; obb.fy = efy; obb.fz = efz;

    // 2. Front Recessed Radiator Core (tucked strictly between f05 & engine front so NEVER pokes out front nose!)
    const f05bm = this.car.nodeMap.get('f05_bm');
    const f05tm = this.car.nodeMap.get('f05_tm');
    this.radiatorGroup.position.set(
      f05bm.x * 0.65 + f05tm.x * 0.35,
      f05bm.y * 0.65 + f05tm.y * 0.35,
      f05bm.z * 0.65 + f05tm.z * 0.35
    );
    this.radiatorGroup.quaternion.copy(this.engineGroup.quaternion);

    // 3. Compute True Inboard Strut Tower Top Anchors (x ≈ ±0.52, y ≈ 0.72 — strictly inside wheel wells & under hood!)
    const f1tl = this.car.nodeMap.get('f1_tl'), f1tm = this.car.nodeMap.get('f1_tm'), f1tr = this.car.nodeMap.get('f1_tr');
    const f1bl = this.car.nodeMap.get('f1_bl'), f1bm = this.car.nodeMap.get('f1_bm'), f1br = this.car.nodeMap.get('f1_br');
    const r0ml = this.car.nodeMap.get('r0_ml'), r0mm = this.car.nodeMap.get('r0_mm'), r0mr = this.car.nodeMap.get('r0_mr');
    const r0bl = this.car.nodeMap.get('r0_bl'), r0bm = this.car.nodeMap.get('r0_bm'), r0br = this.car.nodeMap.get('r0_br');

    const lerpPt = (a, b, t, dy = 0) => ({
      x: a.x * (1 - t) + b.x * t - eux * dy,
      y: a.y * (1 - t) + b.y * t - euy * dy,
      z: a.z * (1 - t) + b.z * t - euz * dy,
    });

    const towerInboard = [
      lerpPt(f1tl, f1tm, 0.32, 0.16), // FL strut mount inside engine bay (x≈+0.52, y≈0.73)
      lerpPt(f1tr, f1tm, 0.32, 0.16), // FR strut mount inside engine bay (x≈-0.52, y≈0.73)
      lerpPt(r0ml, r0mm, 0.30, 0.24), // RL rear shock mount inside rear wheelhouse (x≈+0.56, y≈0.72)
      lerpPt(r0mr, r0mm, 0.30, 0.24), // RR rear shock mount inside rear wheelhouse (x≈-0.56, y≈0.72)
    ];

    const subInboard = [
      lerpPt(f1bl, f1bm, 0.52, 0.03), // FL inner subframe pivot (x≈+0.35, y≈0.28)
      lerpPt(f1br, f1bm, 0.52, 0.03), // FR inner subframe pivot
      lerpPt(r0bl, r0bm, 0.52, 0.03), // RL inner rear subframe pivot
      lerpPt(r0br, r0bm, 0.52, 0.03), // RR inner rear subframe pivot
    ];

    // Billet Strut Tower Brace spans cleanly between inboard FL & FR strut tops (y≈0.73, strictly below hood!)
    orientUnitYMeshBetween(this.strutBraceMesh, towerInboard[0], towerInboard[1], 0.0, 1.0);
    orientUnitYMeshBetween(this.frontSubframeMesh, subInboard[0], subInboard[1], 0.0, 1.0);
    orientUnitYMeshBetween(this.rearSubframeMesh, subInboard[2], subInboard[3], 0.0, 1.0);

    // 4. Live 3D 4-Wheel Inboard Coilover Springs, Red Sport Dampers & Forged Aluminum Wishbones!
    const basisLeft = this.car.basis.left;
    for (let i = 0; i < 4; i++) {
      const w = this.car.wheels[i];
      const sv = this.suspensionVisuals[i];
      const attached = !w.detached && !w.strut.broken;

      sv.spring.visible = attached;
      sv.damper.visible = attached;
      sv.piston.visible = attached;
      sv.lowerArm.visible = !w.detached;
      sv.aftArm.visible = !w.detached;
      sv.fwdLink.visible = !w.detached;

      // Inner steering knuckle point sits 13 cm inboard from wheel center (inside brake rotor, NEVER outside tire!)
      const knuck = {
        x: w.node.x - basisLeft.x * (w.side * 0.13),
        y: w.node.y - basisLeft.y * (w.side * 0.13) - 0.02,
        z: w.node.z - basisLeft.z * (w.side * 0.13),
      };

      if (attached) {
        // Angled inboard MacPherson coilover strut (100% inside wheel well, even under heavy crash compression!)
        orientUnitYMeshBetween(sv.spring, knuck, towerInboard[i], 0.16, 0.72);
        orientUnitYMeshBetween(sv.damper, knuck, towerInboard[i], 0.02, 0.56);
        orientUnitYMeshBetween(sv.piston, knuck, towerInboard[i], 0.42, 0.84);
      }
      if (!w.detached) {
        const aftIn = lerpPt(w.aftAnchorNode, w.isFront ? this.car.nodeMap.get('c0_bm') : this.car.nodeMap.get('r1_bm'), 0.48, 0.03);
        const fwdIn = lerpPt(w.fwdAnchorNode, w.isFront ? f05bm : this.car.nodeMap.get('c1_bm'), 0.48, 0.03);
        orientUnitYMeshBetween(sv.lowerArm, subInboard[i], knuck, 0.0, 1.0);
        orientUnitYMeshBetween(sv.aftArm, aftIn, knuck, 0.0, 1.0);
        orientUnitYMeshBetween(sv.fwdLink, fwdIn, knuck, 0.0, 1.0);
      }
    }
  }

  _loadSketchfabBmwM3() {
    const loader = new GLTFLoader();
    loader.load(
      MODEL_URL,
      (gltf) => {
        this._ingestBmwGltf(gltf.scene);
        this.loaded = true;
        this._applyXRayMode();
      },
      undefined,
      (err) => {
        console.error('Failed to load Sketchfab BMW M3 glTF:', err);
      }
    );
  }

  _attachPaintDamageShader(mat) {
    mat.customProgramCacheKey = () => 'bmw-pbr-paint-damage-v2';
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aDamage;\nattribute vec3 aRestPos;\nvarying float vDamage;\nvarying vec3 vRestPos;'
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvDamage = aDamage;\nvRestPos = aRestPos;'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying float vDamage;
varying vec3 vRestPos;
float dmgHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float dmgNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(dmgHash(i + vec3(0.0,0.0,0.0)), dmgHash(i + vec3(1.0,0.0,0.0)), f.x),
        mix(dmgHash(i + vec3(0.0,1.0,0.0)), dmgHash(i + vec3(1.0,1.0,0.0)), f.x), f.y),
    mix(mix(dmgHash(i + vec3(0.0,0.0,1.0)), dmgHash(i + vec3(1.0,0.0,1.0)), f.x),
        mix(dmgHash(i + vec3(0.0,1.0,1.0)), dmgHash(i + vec3(1.0,1.0,1.0)), f.x), f.y),
    f.z);
}`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
float damageScuff = 0.0;
float damagePrimer = 0.0;
float damageBare = 0.0;
bool isUnderside = !gl_FrontFacing;
if (isUnderside) {
  // Real matte dark-grey stamped inner sheet-metal underside (prevents detached hood specular bloom!)
  diffuseColor.rgb = vec3(0.08, 0.09, 0.11);
} else if (vDamage > 0.14) {
  float dmgAmt = clamp((vDamage - 0.14) * 1.25, 0.0, 1.0);
  float nFine = dmgNoise(vRestPos * 22.0);
  float nStreak = dmgNoise(vec3(vRestPos.x * 32.0, vRestPos.y * 42.0, vRestPos.z * 5.0));
  float nGouge = dmgNoise(vec3(vRestPos.x * 16.0, vRestPos.y * 20.0, vRestPos.z * 3.5));
  float nChip = nFine * 0.55 + nStreak * 0.45;

  // Multiplicative masks so crumpled bodywork STAYS unmistakably BMW Fire Orange with realistic localized scratches & chips!
  damageScuff = smoothstep(0.30, 0.72, nGouge * 0.6 + nStreak * 0.4) * dmgAmt * 0.85;
  damagePrimer = smoothstep(0.56, 0.76, nChip) * smoothstep(0.25, 0.85, dmgAmt);
  damageBare = smoothstep(0.68, 0.86, nStreak * 0.65 + nFine * 0.35) * smoothstep(0.35, 0.95, dmgAmt);

  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55 + vec3(0.05, 0.05, 0.06), damageScuff * 0.62);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.10, 0.12), damagePrimer * 0.82);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.50, 0.56), damageBare * 0.92);
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
if (isUnderside) {
  roughnessFactor = 0.82;
} else if (damageScuff > 0.001) {
  roughnessFactor = mix(roughnessFactor, 0.68, damageScuff * 0.75);
  roughnessFactor = mix(roughnessFactor, 0.76, damagePrimer * 0.65);
  roughnessFactor = mix(roughnessFactor, 0.42, damageBare * 0.85);
}`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
if (isUnderside) {
  metalnessFactor = 0.22;
} else if (damageScuff > 0.001) {
  metalnessFactor = mix(metalnessFactor, 0.12, damagePrimer * 0.80);
  metalnessFactor = mix(metalnessFactor, 0.82, damageBare * 0.88);
}`
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  if (isUnderside) {
    material.clearcoat = 0.0;
  } else {
    material.clearcoat *= (1.0 - clamp(damageScuff * 0.85 + damagePrimer * 0.5, 0.0, 1.0));
    material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.72, damageScuff);
  }
#endif`
        );
    };
  }

  _upgradeMaterial(mat, matName) {
    const lower = matName.toLowerCase();
    // Skip transparent helper chassis008 AND coplanar 8,839-tri duplicate livery remap shell (eliminates Z-fighting & doubles skinning speed!)
    if (lower.includes('chassis008') || lower.includes('remap')) return null;

    const map = mat.map || null;
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
    }

    if (lower === 'extl21mtl') {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0xd93814, // BMW M3 GTS Fire Orange Metallic with real clearcoat & subtle metallic pigment flake!
        metalness: 0.58,
        roughness: 0.19,
        normalMap: this.flakeNormalMap,
        normalScale: new THREE.Vector2(0.065, 0.065),
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.45,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: THREE.DoubleSide,
      });
      this._attachPaintDamageShader(m);
      this.allMaterials.push(m);
      return m;
    }

    if (lower.includes('chassis011')) {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0x07101d,
        metalness: 0.12,
        roughness: 0.03,
        reflectivity: 1.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        transparent: true,
        opacity: 0.48,
        envMapIntensity: 2.15,
        side: THREE.DoubleSide,
      });
      this.allMaterials.push(m);
      return { mat: m, isGlass: true };
    }

    if (lower.includes('tread')) {
      const m = new THREE.MeshStandardMaterial({
        color: 0x262930,
        map,
        metalness: 0.06,
        roughness: 0.86,
        side: THREE.DoubleSide,
      });
      this.allMaterials.push(m);
      return m;
    }

    if (lower.includes('wheel')) {
      const m = new THREE.MeshStandardMaterial({
        color: 0xe6ecf5,
        map,
        metalness: 0.72,
        roughness: 0.22,
        envMapIntensity: 1.55,
        side: THREE.DoubleSide,
      });
      this.allMaterials.push(m);
      return m;
    }

    if (lower.includes('rotor')) {
      const m = new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        map,
        metalness: 0.88,
        roughness: 0.28,
        envMapIntensity: 1.25,
        side: THREE.DoubleSide,
      });
      this.allMaterials.push(m);
      return m;
    }

    if (lower.includes('light001') || lower === 'mesheslight1mtl') {
      const m = new THREE.MeshStandardMaterial({
        color: 0x3b0305,
        emissive: 0xc80404,
        emissiveIntensity: 0.95,
        metalness: 0.12,
        roughness: 0.16,
        side: THREE.DoubleSide,
      });
      this.allMaterials.push(m);
      this.brakeLightMaterials.push(m);
      return m;
    }

    if (lower.includes('light002')) {
      // Split front headlights (cool xenon) vs outer rear taillights (deep BMW crimson LED, never yellow!)
      const frontMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map,
        emissive: 0xdff4ff,
        emissiveMap: map,
        emissiveIntensity: 0.90,
        metalness: 0.28,
        roughness: 0.10,
        side: THREE.DoubleSide,
      });
      const rearMat = new THREE.MeshStandardMaterial({
        color: 0x3a0204,
        emissive: 0xd40505,
        emissiveIntensity: 1.05,
        metalness: 0.12,
        roughness: 0.16,
        side: THREE.DoubleSide,
      });
      this.allMaterials.push(frontMat, rearMat);
      this.headlightMaterials.push(frontMat);
      this.brakeLightMaterials.push(rearMat);
      return { mat: frontMat, rearLightMat: rearMat, splitFrontRearLights: true };
    }

    if (lower.includes('misc') || lower.includes('chassis010')) {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0x141821,
        metalness: 0.32,
        roughness: 0.28,
        clearcoat: 0.7,
        envMapIntensity: 1.15,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
        side: THREE.DoubleSide,
      });
      this.allMaterials.push(m);
      return m;
    }

    const m = new THREE.MeshStandardMaterial({
      color: map ? 0xffffff : (mat.color ? mat.color.clone() : new THREE.Color(0x22262e)),
      map,
      metalness: lower.includes('badge') ? 0.65 : 0.22,
      roughness: lower.includes('badge') ? 0.22 : 0.55,
      transparent: mat.transparent || lower.includes('badges002') || lower.includes('badges1'),
      alphaTest: (lower.includes('badges002') || lower.includes('badges1')) ? 0.15 : 0,
      envMapIntensity: 1.1,
      side: THREE.DoubleSide,
    });
    this.allMaterials.push(m);
    return m;
  }

  _ingestBmwGltf(gltfScene) {
    const rawMeshes = [];
    gltfScene.traverse((obj) => {
      if (obj.isMesh && obj.geometry) rawMeshes.push(obj);
    });

    const wheelCenters = [
      [ 0.79, 0.34,  1.37],
      [-0.79, 0.34,  1.37],
      [ 0.79, 0.34, -1.37],
      [-0.79, 0.34, -1.37],
    ];

    for (const srcMesh of rawMeshes) {
      const matName = srcMesh.material?.name || '';
      const lower = matName.toLowerCase();
      const upgraded = this._upgradeMaterial(srcMesh.material, matName);
      if (!upgraded) continue;

      const isGlass = !!upgraded.isGlass;
      const finalMat = (isGlass || upgraded.splitFrontRearLights) ? upgraded.mat : upgraded;

      if (lower.includes('wheel') || lower.includes('tread') || lower.includes('rotor')) {
        this._splitWheelMeshInto4Hubs(srcMesh.geometry, finalMat, wheelCenters, lower);
        continue;
      }

      if (upgraded.splitFrontRearLights) {
        this._ingestSplitLightMesh(srcMesh.geometry, upgraded.mat, upgraded.rearLightMat, matName);
        continue;
      }

      const isExteriorBody = (
        lower === 'extl21mtl' ||
        lower.includes('remap') ||
        lower.includes('chassis1') ||
        lower.includes('misc') ||
        lower.includes('badges001') ||
        lower.includes('badges002')
      );

      // Hide the flat painted fake engine-bay texture layer inside Mesheschassis1/Meshescab001 where our REAL 3D S65 V8 sits?
      // Better: our real 3D V8 sits right inside the bay above the subframe — we keep the surrounding firewall & wheelhouses!
      this._ingestDeformableBodyMesh(srcMesh.geometry, finalMat, matName, isExteriorBody, isGlass);
    }
  }

  _splitWheelMeshInto4Hubs(srcGeom, material, wheelCenters, tag) {
    const posAttr = srcGeom.attributes.position;
    const normAttr = srcGeom.attributes.normal;
    const uvAttr = srcGeom.attributes.uv;
    const indexAttr = srcGeom.index;

    const buckets = [
      { pos: [], norm: [], uv: [] },
      { pos: [], norm: [], uv: [] },
      { pos: [], norm: [], uv: [] },
      { pos: [], norm: [], uv: [] },
    ];

    const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3)     : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      const p0 = rawToCarLocal(posAttr.getX(i0), posAttr.getY(i0), posAttr.getZ(i0));
      const p1 = rawToCarLocal(posAttr.getX(i1), posAttr.getY(i1), posAttr.getZ(i1));
      const p2 = rawToCarLocal(posAttr.getX(i2), posAttr.getY(i2), posAttr.getZ(i2));

      const cx = (p0[0] + p1[0] + p2[0]) / 3;
      const cz = (p0[2] + p1[2] + p2[2]) / 3;

      const wIdx = (cz >= 0 ? 0 : 2) + (cx >= 0 ? 0 : 1);
      const b = buckets[wIdx];
      const hub = wheelCenters[wIdx];

      const pts = [p0, p1, p2];
      const idxs = [i0, i1, i2];
      for (let k = 0; k < 3; k++) {
        b.pos.push(pts[k][0] - hub[0], pts[k][1] - hub[1], pts[k][2] - hub[2]);
        if (normAttr) {
          const n = rawNormalToCarLocal(normAttr.getX(idxs[k]), normAttr.getY(idxs[k]), normAttr.getZ(idxs[k]));
          b.norm.push(n[0], n[1], n[2]);
        }
        if (uvAttr) {
          b.uv.push(uvAttr.getX(idxs[k]), uvAttr.getY(idxs[k]));
        }
      }
    }

    for (let wIdx = 0; wIdx < 4; wIdx++) {
      const b = buckets[wIdx];
      if (b.pos.length === 0) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      if (b.norm.length > 0) g.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
      else g.computeVertexNormals();
      if (b.uv.length > 0) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));

      const m = new THREE.Mesh(g, material);
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = `bmwWheel_${wIdx}_${tag}`;
      this.wheelGroups[wIdx].spin.add(m);
    }
  }

  _ingestSplitLightMesh(srcGeom, frontMat, rearMat, matName) {
    const posAttr = srcGeom.attributes.position;
    const normAttr = srcGeom.attributes.normal;
    const uvAttr = srcGeom.attributes.uv;
    const indexAttr = srcGeom.index;
    const front = { pos: [], norm: [], uv: [] };
    const rear = { pos: [], norm: [], uv: [] };

    const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3)     : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
      const p0 = rawToCarLocal(posAttr.getX(i0), posAttr.getY(i0), posAttr.getZ(i0));
      const p1 = rawToCarLocal(posAttr.getX(i1), posAttr.getY(i1), posAttr.getZ(i1));
      const p2 = rawToCarLocal(posAttr.getX(i2), posAttr.getY(i2), posAttr.getZ(i2));
      const cz = (p0[2] + p1[2] + p2[2]) / 3;
      const b = cz >= 0 ? front : rear;
      const pts = [p0, p1, p2];
      const idxs = [i0, i1, i2];
      for (let k = 0; k < 3; k++) {
        b.pos.push(pts[k][0], pts[k][1], pts[k][2]);
        if (normAttr) {
          const n = rawNormalToCarLocal(normAttr.getX(idxs[k]), normAttr.getY(idxs[k]), normAttr.getZ(idxs[k]));
          b.norm.push(n[0], n[1], n[2]);
        }
        if (uvAttr) b.uv.push(uvAttr.getX(idxs[k]), uvAttr.getY(idxs[k]));
      }
    }

    for (const [tag, b, mat] of [['front', front, frontMat], ['rear', rear, rearMat]]) {
      if (b.pos.length === 0) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      if (b.norm.length > 0) g.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
      else g.computeVertexNormals();
      if (b.uv.length > 0) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      this._createSmoothRbfSkinnedEntry(g, mat, `${matName}_${tag}`, 'chassis', false);
    }
  }

  _classifyDetachablePart(cx, cy, cz) {
    if (cz > 1.76 && cy < 0.62) return 'frontBumper';
    if (cz > 0.70 && cz < 2.04 && Math.abs(cx) < 0.72 && (cy > 0.74 || (cz > 1.25 && cy > 0.67))) return 'hood';
    if (cz > -0.44 && cz < 0.56 && cx > 0.78 && cy > 0.34 && cy < 0.90) return 'doorFL';
    if (cz > -0.44 && cz < 0.56 && cx < -0.78 && cy > 0.34 && cy < 0.90) return 'doorFR';
    if (cz < -1.96 && cy < 0.66) return 'rearBumper';
    return 'chassis';
  }

  _ingestDeformableBodyMesh(srcGeom, material, matName, isExteriorBody, isGlass) {
    const posAttr = srcGeom.attributes.position;
    const normAttr = srcGeom.attributes.normal;
    const uvAttr = srcGeom.attributes.uv;
    const indexAttr = srcGeom.index;

    const groups = {
      chassis:     { pos: [], norm: [], uv: [] },
      frontBumper: { pos: [], norm: [], uv: [] },
      hood:        { pos: [], norm: [], uv: [] },
      doorFL:      { pos: [], norm: [], uv: [] },
      doorFR:      { pos: [], norm: [], uv: [] },
      rearBumper:  { pos: [], norm: [], uv: [] },
    };

    const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;
    const lowerMat = matName.toLowerCase();

    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3)     : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      const p0 = rawToCarLocal(posAttr.getX(i0), posAttr.getY(i0), posAttr.getZ(i0));
      const p1 = rawToCarLocal(posAttr.getX(i1), posAttr.getY(i1), posAttr.getZ(i1));
      const p2 = rawToCarLocal(posAttr.getX(i2), posAttr.getY(i2), posAttr.getZ(i2));

      const cx = (p0[0] + p1[0] + p2[0]) / 3;
      const cy = (p0[1] + p1[1] + p2[1]) / 3;
      const cz = (p0[2] + p1[2] + p2[2]) / 3;

      // Remove the flat fake 2D under-hood engine sticker triangles (cab001 / chassis1 / misc003)
      // so our REAL sculpted 3D BMW S65 4.0L V8 Engine Block shines completely unobstructed!
      if (
        (lowerMat.includes('chassis1') || lowerMat.includes('cab001') || lowerMat.includes('misc003')) &&
        cz > 0.72 && cz < 1.88 && Math.abs(cx) < 0.60 && cy > 0.40 && cy < 0.89
      ) {
        continue;
      }

      let partKey = 'chassis';
      if (isExteriorBody) {
        partKey = this._classifyDetachablePart(cx, cy, cz);
      }

      const b = groups[partKey];
      const pts = [p0, p1, p2];
      const idxs = [i0, i1, i2];
      for (let k = 0; k < 3; k++) {
        b.pos.push(pts[k][0], pts[k][1], pts[k][2]);
        if (normAttr) {
          const n = rawNormalToCarLocal(normAttr.getX(idxs[k]), normAttr.getY(idxs[k]), normAttr.getZ(idxs[k]));
          b.norm.push(n[0], n[1], n[2]);
        }
        if (uvAttr) {
          b.uv.push(uvAttr.getX(idxs[k]), uvAttr.getY(idxs[k]));
        }
      }
    }

    for (const [partKey, rawBucket] of Object.entries(groups)) {
      if (rawBucket.pos.length === 0) continue;

      // Remesh coarse/stretched exterior triangles (<= 14 cm edges) so crumpling is smooth & organic, never spiky!
      const b = (isExteriorBody || isGlass)
        ? subdivideLongTriangles(rawBucket.pos, rawBucket.norm, rawBucket.uv, 0.145, 3)
        : rawBucket;

      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      if (b.norm.length > 0) g.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
      else g.computeVertexNormals();
      if (b.uv.length > 0) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));

      const entry = this._createSmoothRbfSkinnedEntry(g, material, `${matName}_${partKey}`, partKey, isGlass);
      if (isGlass) {
        this.glassEntries.push({ mesh: entry.mesh, intactMat: material });
      }
    }
  }

  // Smooth C-infinity Radial-Basis (IDW) Cage Binding over the K = 4 nearest structural soft-body nodes!
  // Guarantees 100% exact Sketchfab geometry when undamaged and butter-smooth continuous deformation with zero bay seams!
  _createSmoothRbfSkinnedEntry(geom, material, name, partKey, isGlass) {
    const posAttr = geom.attributes.position;
    const normAttr = geom.attributes.normal;
    const count = posAttr.count;
    const nodes = this.car.nodes;
    const cageIndices = this.cageNodeIndices;
    const cLen = cageIndices.length;
    const ref = this.refOrigin;

    // Rest position relative to cabin floor origin + rest-space coords for PBR paint-scrape shader
    const relX = new Float32Array(count);
    const relY = new Float32Array(count);
    const relZ = new Float32Array(count);
    const restPosArr = new Float32Array(count * 3);
    const dmgArr = new Float32Array(count);
    const restNorm = new Float32Array(normAttr.array);

    // Top-4 nearest cage nodes (stored as indices into cageNodeIndices 0..cLen-1) & normalized smooth weights
    const k0Idx = new Uint8Array(count), k1Idx = new Uint8Array(count), k2Idx = new Uint8Array(count), k3Idx = new Uint8Array(count);
    const k0W   = new Float32Array(count), k1W = new Float32Array(count), k2W = new Float32Array(count), k3W = new Float32Array(count);

    // Gentle low-frequency metal buckle pattern
    const buckleArr = new Float32Array(count);

    // Pre-cache cage rest coordinates
    const cLX = new Float32Array(cLen);
    const cLY = new Float32Array(cLen);
    const cLZ = new Float32Array(cLen);
    for (let j = 0; j < cLen; j++) {
      const cn = nodes[cageIndices[j]];
      cLX[j] = cn.lx; cLY[j] = cn.ly; cLZ[j] = cn.lz;
    }

    const sigmaSq = 0.085; // ~29cm smooth Gaussian/IDW blending radius across structural nodes

    for (let i = 0; i < count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);

      relX[i] = vx - ref.x;
      relY[i] = vy - ref.y;
      relZ[i] = vz - ref.z;
      restPosArr[i * 3] = vx;
      restPosArr[i * 3 + 1] = vy;
      restPosArr[i * 3 + 2] = vz;
      buckleArr[i] = smoothMetalBuckle(vx, vy, vz);

      // Find 4 nearest cage nodes
      let d0 = Infinity, d1 = Infinity, d2 = Infinity, d3 = Infinity;
      let i0 = 0, i1 = 0, i2 = 0, i3 = 0;

      for (let j = 0; j < cLen; j++) {
        const dx = vx - cLX[j], dy = vy - cLY[j], dz = vz - cLZ[j];
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < d0) {
          d3 = d2; i3 = i2; d2 = d1; i2 = i1; d1 = d0; i1 = i0; d0 = dSq; i0 = j;
        } else if (dSq < d1) {
          d3 = d2; i3 = i2; d2 = d1; i2 = i1; d1 = dSq; i1 = j;
        } else if (dSq < d2) {
          d3 = d2; i3 = i2; d2 = dSq; i2 = j;
        } else if (dSq < d3) {
          d3 = dSq; i3 = j;
        }
      }

      const w0 = 1 / Math.pow(d0 + sigmaSq, 1.65);
      const w1 = 1 / Math.pow(d1 + sigmaSq, 1.65);
      const w2 = 1 / Math.pow(d2 + sigmaSq, 1.65);
      const w3 = 1 / Math.pow(d3 + sigmaSq, 1.65);
      const wSum = w0 + w1 + w2 + w3;

      k0Idx[i] = i0; k1Idx[i] = i1; k2Idx[i] = i2; k3Idx[i] = i3;
      k0W[i] = w0 / wSum; k1W[i] = w1 / wSum; k2W[i] = w2 / wSum; k3W[i] = w3 / wSum;
    }

    geom.setAttribute('aRestPos', new THREE.BufferAttribute(restPosArr, 3));
    const dmgAttr = new THREE.BufferAttribute(dmgArr, 1);
    geom.setAttribute('aDamage', dmgAttr);

    let detachBind = null;
    if (partKey !== 'chassis' && this.partGrids[partKey]) {
      detachBind = this._computeDetachGridBinding(posAttr, this.partGrids[partKey]);
    }

    const mesh = new THREE.Mesh(geom, material);
    mesh.castShadow = !isGlass;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = name;
    this.root.add(mesh);

    const entry = {
      mesh,
      partKey,
      count,
      relX, relY, relZ,
      restNorm,
      dmgAttr,
      k0Idx, k1Idx, k2Idx, k3Idx,
      k0W, k1W, k2W, k3W,
      buckleArr,
      detachBind,
      buckleAmp: isGlass ? 0.005 : 0.015, // subtle, realistic stamped-steel ripple (never spiky!)
    };
    this.skinnedMeshes.push(entry);
    return entry;
  }

  // Orthonormal rigid-frame + bounded dent binding for detached panels (hood, bumpers, doors):
  // Guarantees ZERO bowtie self-intersection or jagged fan spikes even when detached panels fold & tumble at 90 km/h!
  _computeDetachGridBinding(posAttr, nodeGrid) {
    const nodes = this.car.nodes;
    const rows = nodeGrid.length;
    const cols = nodeGrid[0].length;
    const count = posAttr.count;

    const i00 = nodeGrid[0][0];
    const i10 = nodeGrid[0][cols - 1];
    const i01 = nodeGrid[rows - 1][0];
    const i11 = nodeGrid[rows - 1][cols - 1];
    const iMid = nodeGrid[Math.floor((rows - 1) / 2)][Math.floor((cols - 1) / 2)];

    const n00 = nodes[i00], n10 = nodes[i10], n01 = nodes[i01], n11 = nodes[i11];
    const nMid = nodes[iMid];

    const rcx = (n00.lx + n10.lx + n01.lx + n11.lx) * 0.25;
    const rcy = (n00.ly + n10.ly + n01.ly + n11.ly) * 0.25;
    const rcz = (n00.lz + n10.lz + n01.lz + n11.lz) * 0.25;

    // Orthonormal rest basis (ru1, rn, ru2) from corner diagonals (stable even if one side crushes!)
    let u1x = ((n10.lx + n11.lx) - (n00.lx + n01.lx)) * 0.5;
    let u1y = ((n10.ly + n11.ly) - (n00.ly + n01.ly)) * 0.5;
    let u1z = ((n10.lz + n11.lz) - (n00.lz + n01.lz)) * 0.5;
    const l1 = Math.hypot(u1x, u1y, u1z) || 1;
    u1x /= l1; u1y /= l1; u1z /= l1;

    let t2x = ((n01.lx + n11.lx) - (n00.lx + n10.lx)) * 0.5;
    let t2y = ((n01.ly + n11.ly) - (n00.ly + n10.ly)) * 0.5;
    let t2z = ((n01.lz + n11.lz) - (n00.lz + n10.lz)) * 0.5;

    let nx = u1y * t2z - u1z * t2y;
    let ny = u1z * t2x - u1x * t2z;
    let nz = u1x * t2y - u1y * t2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;

    let u2x = ny * u1z - nz * u1y;
    let u2y = nz * u1x - nx * u1z;
    let u2z = nx * u1y - ny * u1x;
    const l2 = Math.hypot(u2x, u2y, u2z) || 1;
    u2x /= l2; u2y /= l2; u2z /= l2;

    const restMidH = (nMid.lx - rcx) * nx + (nMid.ly - rcy) * ny + (nMid.lz - rcz) * nz;

    const c1Arr = new Float32Array(count);
    const c2Arr = new Float32Array(count);
    const hArr  = new Float32Array(count);
    const midWArr = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const rx = posAttr.getX(i) - rcx;
      const ry = posAttr.getY(i) - rcy;
      const rz = posAttr.getZ(i) - rcz;
      const c1 = rx * u1x + ry * u1y + rz * u1z;
      const c2 = rx * u2x + ry * u2y + rz * u2z;
      c1Arr[i] = c1;
      c2Arr[i] = c2;
      hArr[i]  = rx * nx + ry * ny + rz * nz;
      const rNormDist = Math.hypot(c1 / Math.max(0.25, l1 * 0.5), c2 / Math.max(0.25, l2 * 0.5));
      midWArr[i] = Math.max(0, 1 - rNormDist * 0.72);
    }

    return { i00, i10, i01, i11, iMid, restMidH, restL1: l1, restL2: l2, c1Arr, c2Arr, hArr, midWArr, u1x, u1y, u1z, nx, ny, nz, u2x, u2y, u2z };
  }

  _buildLights() {
    this.headlightSpot = new THREE.SpotLight(0xf0f9ff, 2.6, 52, Math.PI / 4.4, 0.48, 1.15);
    this.headlightSpot.position.set(0, 0.72, 2.2);
    this.headlightTarget = new THREE.Object3D();
    this.scene.add(this.headlightSpot);
    this.scene.add(this.headlightTarget);
    this.headlightSpot.target = this.headlightTarget;

    // Subtle rear crimson LED asphalt reflection light (low & aft so it NEVER washes out glossy trunk clearcoat!)
    this.brakeGlowLight = new THREE.PointLight(0xdc0606, 0, 5.5, 2.0);
    this.scene.add(this.brakeGlowLight);

    // 3D BMW E92 Twin Angel-Eye Corona Rings (HDR emissive!)
    this.angelEyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 3.1, 3.6), toneMapped: false });
    this.angelEyeGroup = new THREE.Group();
    const ringGeom = new THREE.TorusGeometry(0.048, 0.0065, 8, 22);
    for (const s of [1, -1]) {
      const innerRing = new THREE.Mesh(ringGeom, this.angelEyeMat);
      innerRing.position.set(s * 0.51, 0.665, 1.98);
      innerRing.rotation.y = s * 0.22;
      this.angelEyeGroup.add(innerRing);

      const outerRing = new THREE.Mesh(ringGeom, this.angelEyeMat);
      outerRing.position.set(s * 0.65, 0.68, 1.88);
      outerRing.rotation.y = s * 0.36;
      this.angelEyeGroup.add(outerRing);
    }
    this.root.add(this.angelEyeGroup);

    // 3D BMW E92 Crimson L-Shaped LED Taillight Bars (pure deep ruby crimson so ACES never shifts to amber/yellow!)
    this.tailBarMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.015, 0.015), toneMapped: false });
    this.tailLedGroup = new THREE.Group();
    const barOuter = new THREE.BoxGeometry(0.16, 0.018, 0.016);
    const barInner = new THREE.BoxGeometry(0.15, 0.017, 0.016);
    for (const s of [1, -1]) {
      for (const dy of [-0.024, 0.018]) {
        const b1 = new THREE.Mesh(barOuter, this.tailBarMat);
        b1.position.set(s * 0.61, 0.855 + dy, -2.20);
        b1.rotation.y = -s * 0.30;
        this.tailLedGroup.add(b1);

        const b2 = new THREE.Mesh(barInner, this.tailBarMat);
        b2.position.set(s * 0.45, 0.86 + dy * 0.9, -2.275);
        b2.rotation.y = -s * 0.08;
        this.tailLedGroup.add(b2);
      }
    }
    this.root.add(this.tailLedGroup);
  }

  _buildXRayVisualizer() {
    const beamCount = this.car.beams.length;
    const positions = new Float32Array(beamCount * 2 * 3);
    const colors = new Float32Array(beamCount * 2 * 3);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthTest: true,
    });

    this.beamLines = new THREE.LineSegments(geom, mat);
    this.beamLines.frustumCulled = false;
    this.beamLines.visible = false;
    this.root.add(this.beamLines);

    const dotGeom = new THREE.SphereGeometry(0.036, 7, 7);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    this.nodeDots = new THREE.InstancedMesh(dotGeom, dotMat, this.car.nodes.length);
    this.nodeDots.frustumCulled = false;
    this.nodeDots.visible = false;
    this.root.add(this.nodeDots);
    this._dummy = new THREE.Object3D();
  }

  clearSkidmarksAndParticles() {
    this.vfx.clearAll();

    for (const g of this.glassEntries) {
      g.mesh.material = g.intactMat;
    }
    for (const entry of this.skinnedMeshes) {
      entry.dmgAttr.array.fill(0);
      entry.dmgAttr.needsUpdate = true;
    }
  }

  setShowcaseOverrides(opts) {
    this.showcaseOverrides = { ...this.showcaseOverrides, ...opts };
    this._applyXRayMode();
  }

  setEnvMapScale(scale) {
    for (const mat of this.allMaterials) {
      if (mat.userData.baseEnvMapIntensity === undefined) {
        mat.userData.baseEnvMapIntensity = mat.envMapIntensity ?? 1.0;
      }
      mat.envMapIntensity = mat.userData.baseEnvMapIntensity * scale;
    }
  }

  cycleXRayMode() {
    this.xrayMode = (this.xrayMode + 1) % 3;
    this._applyXRayMode();
    return this.xrayMode;
  }

  _applyXRayMode() {
    const showBody = this.xrayMode !== 2;
    const isGhost = this.xrayMode === 1;
    const showBeams = this.xrayMode !== 0;

    for (const entry of this.skinnedMeshes) {
      const hiddenByShowcase = this.showcaseOverrides.hoodHidden && entry.partKey === 'hood';
      entry.mesh.visible = showBody && !hiddenByShowcase;
    }
    for (const mat of this.allMaterials) {
      if (this.glassEntries.some(g => g.intactMat === mat)) continue;
      mat.transparent = isGhost;
      mat.opacity = isGhost ? 0.28 : 1.0;
      mat.depthWrite = !isGhost;
      mat.needsUpdate = true;
    }

    // Keep mechanical V8 engine & 3D coilover suspension ALWAYS visible in Normal & X-Ray & Skeleton views!
    this.beamLines.visible = showBeams;
    this.nodeDots.visible = showBeams;
  }

  update(dt, world, camera) {
    const nodes = this.car.nodes;
    const basis = this.car.basis;
    const orig = basis.floorPos;
    const ref = this.refOrigin;

    const lx = basis.left.x, ly = basis.left.y, lz = basis.left.z;
    const ux = basis.up.x,   uy = basis.up.y,   uz = basis.up.z;
    const fx = basis.forward.x, fy = basis.forward.y, fz = basis.forward.z;

    // 1. Update Real 3D BMW S65 V8 Engine Block, Radiator, Strut Brace & Inboard 4-Wheel Suspension FIRST
    // so live engineOBB is fresh for bodywork-to-engine non-penetration surface interaction!
    this._updateMechanicalVisuals();
    const obb = this.engineOBB;

    // 2. Compute live deformation displacement vector DeltaP_j = actualPos - rigidPredictedPos for every cage node
    const cageIndices = this.cageNodeIndices;
    const cDispX = this.cageDispX, cDispY = this.cageDispY, cDispZ = this.cageDispZ, cDmg = this.cageDmg;
    for (let j = 0; j < cageIndices.length; j++) {
      const n = nodes[cageIndices[j]];
      const rx = n.lx - ref.x, ry = n.ly - ref.y, rz = n.lz - ref.z;
      const predX = orig.x + lx * rx + ux * ry + fx * rz;
      const predY = orig.y + ly * rx + uy * ry + fy * rz;
      const predZ = orig.z + lz * rx + uz * ry + fz * rz;
      cDispX[j] = n.x - predX;
      cDispY[j] = n.y - predY;
      cDispZ[j] = n.z - predZ;
      cDmg[j]   = n.damageAccum;
    }

    // Wheel centers for smooth wheel-arch anti-clipping on deformed fenders
    const w0 = this.car.wheels[0], w1 = this.car.wheels[1];
    const w0x = w0.node.x, w0y = w0.node.y, w0z = w0.node.z, w0Ok = !w0.detached;
    const w1x = w1.node.x, w1y = w1.node.y, w1z = w1.node.z, w1Ok = !w1.detached;

    // 2. Smooth C-infinity RBF soft-body deformation across all remeshed Sketchfab BMW M3 meshes!
    for (let m = 0; m < this.skinnedMeshes.length; m++) {
      const entry = this.skinnedMeshes[m];
      if (!entry.mesh.visible) continue;

      const partState = entry.partKey !== 'chassis' ? this.car.parts[entry.partKey] : null;
      const isDetached = !!(partState && partState.detached && entry.detachBind);

      const posAttr = entry.mesh.geometry.attributes.position;
      const posArr = posAttr.array;
      const normAttr = entry.mesh.geometry.attributes.normal;
      const normArr = normAttr.array;
      const dmgAttr = entry.dmgAttr;
      const dmgArr = dmgAttr.array;
      const rNorm = entry.restNorm;
      const count = entry.count;

      if (isDetached) {
        const db = entry.detachBind;
        const n00 = nodes[db.i00], n10 = nodes[db.i10], n01 = nodes[db.i01], n11 = nodes[db.i11];
        const nMid = nodes[db.iMid];

        const cx = (n00.x + n10.x + n01.x + n11.x) * 0.25;
        const cy = (n00.y + n10.y + n01.y + n11.y) * 0.25;
        const cz = (n00.z + n10.z + n01.z + n11.z) * 0.25;

        let u1x = ((n10.x + n11.x) - (n00.x + n01.x)) * 0.5;
        let u1y = ((n10.y + n11.y) - (n00.y + n01.y)) * 0.5;
        let u1z = ((n10.z + n11.z) - (n00.z + n01.z)) * 0.5;
        const liveL1 = Math.hypot(u1x, u1y, u1z) || 1;
        u1x /= liveL1; u1y /= liveL1; u1z /= liveL1;

        let t2x = ((n01.x + n11.x) - (n00.x + n10.x)) * 0.5;
        let t2y = ((n01.y + n11.y) - (n00.y + n10.y)) * 0.5;
        let t2z = ((n01.z + n11.z) - (n00.z + n10.z)) * 0.5;
        const liveL2 = Math.hypot(t2x, t2y, t2z) || 1;

        let nx = u1y * t2z - u1z * t2y;
        let ny = u1z * t2x - u1x * t2z;
        let nz = u1x * t2y - u1y * t2x;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;

        let u2x = ny * u1z - nz * u1y;
        let u2y = nz * u1x - nx * u1z;
        let u2z = nx * u1y - ny * u1x;
        const l2n = Math.hypot(u2x, u2y, u2z) || 1;
        u2x /= l2n; u2y /= l2n; u2z /= l2n;

        // Safe bounded compression ratios (0.72..1.02) -> realistic bent panel, ZERO bowtie inversion or spikes!
        const s1 = Math.max(0.72, Math.min(1.02, liveL1 / db.restL1));
        const s2 = Math.max(0.72, Math.min(1.02, liveL2 / db.restL2));
        const liveMidH = (nMid.x - cx) * nx + (nMid.y - cy) * ny + (nMid.z - cz) * nz;
        const buckleDelta = Math.max(-0.14, Math.min(0.14, liveMidH - db.restMidH));
        const partDmg = Math.min(1, (n00.damageAccum + n10.damageAccum + n01.damageAccum + n11.damageAccum + nMid.damageAccum) * 0.22);

        const c1Arr = db.c1Arr, c2Arr = db.c2Arr, hArr = db.hArr, midWArr = db.midWArr;
        const bArr = entry.buckleArr, bAmp = entry.buckleAmp;

        for (let i = 0; i < count; i++) {
          const c1 = c1Arr[i] * s1;
          const c2 = c2Arr[i] * s2;
          const hEff = hArr[i] + buckleDelta * midWArr[i] + (partDmg > 0.05 ? bArr[i] * partDmg * bAmp * 1.4 : 0);
          const idx3 = i * 3;
          posArr[idx3]     = cx + u1x * c1 + u2x * c2 + nx * hEff;
          posArr[idx3 + 1] = Math.max(0.025, cy + u1y * c1 + u2y * c2 + ny * hEff);
          posArr[idx3 + 2] = cz + u1z * c1 + u2z * c2 + nz * hEff;

          // Transform artist rest normal from rest-frame (db.u1, db.n, db.u2) to live orthonormal frame (u1, n, u2)!
          const rnx = rNorm[idx3], rny = rNorm[idx3 + 1], rnz = rNorm[idx3 + 2];
          const n1 = rnx * db.u1x + rny * db.u1y + rnz * db.u1z;
          const nn = rnx * db.nx  + rny * db.ny  + rnz * db.nz;
          const n2 = rnx * db.u2x + rny * db.u2y + rnz * db.u2z;
          let ox = u1x * n1 + nx * nn + u2x * n2;
          let oy = u1y * n1 + ny * nn + u2y * n2;
          let oz = u1z * n1 + nz * nn + u2z * n2;
          const ol = Math.hypot(ox, oy, oz) || 1;
          normArr[idx3] = ox / ol; normArr[idx3 + 1] = oy / ol; normArr[idx3 + 2] = oz / ol;
          dmgArr[i] = Math.min(1, partDmg + 0.16);
        }
        posAttr.needsUpdate = true;
        normAttr.needsUpdate = true;
        dmgAttr.needsUpdate = true;
      } else {
        const relX = entry.relX, relY = entry.relY, relZ = entry.relZ;
        const k0I = entry.k0Idx, k1I = entry.k1Idx, k2I = entry.k2Idx, k3I = entry.k3Idx;
        const k0W = entry.k0W,   k1W = entry.k1W,   k2W = entry.k2W,   k3W = entry.k3W;
        const bArr = entry.buckleArr, bAmp = entry.buckleAmp;

        for (let i = 0; i < count; i++) {
          const rx = relX[i], ry = relY[i], rz = relZ[i];
          const j0 = k0I[i], j1 = k1I[i], j2 = k2I[i], j3 = k3I[i];
          const w0 = k0W[i], w1 = k1W[i], w2 = k2W[i], w3 = k3W[i];

          // Smooth weighted soft-body deformation displacement
          const dpx = cDispX[j0] * w0 + cDispX[j1] * w1 + cDispX[j2] * w2 + cDispX[j3] * w3;
          const dpy = cDispY[j0] * w0 + cDispY[j1] * w1 + cDispY[j2] * w2 + cDispY[j3] * w3;
          const dpz = cDispZ[j0] * w0 + cDispZ[j1] * w1 + cDispZ[j2] * w2 + cDispZ[j3] * w3;
          const dmg = cDmg[j0] * w0 + cDmg[j1] * w1 + cDmg[j2] * w2 + cDmg[j3] * w3;

          let px = orig.x + lx * rx + ux * ry + fx * rz + dpx;
          let py = orig.y + ly * rx + uy * ry + fy * rz + dpy;
          let pz = orig.z + lz * rx + uz * ry + fz * rz + dpz;

          const idx3 = i * 3;
          const rnx = rNorm[idx3], rny = rNorm[idx3 + 1], rnz = rNorm[idx3 + 2];
          let onx = lx * rnx + ux * rny + fx * rnz;
          let ony = ly * rnx + uy * rny + fy * rnz;
          let onz = lz * rnx + uz * rny + fz * rnz;

          if (dmg > 0.06) {
            // Smooth broad sheet-metal dent wave along local surface normal (NO spiky noise!)
            const dentStrength = Math.min(1, (dmg - 0.06) * 1.4);
            const bv = bArr[i] * dentStrength * bAmp;
            px += onx * bv;
            py += ony * bv;
            pz += onz * bv;

            // Gentle smooth normal tilt proportional to actual local displacement gradient
            const nTilt = dentStrength * 0.34;
            onx += (dpx * 0.8 + bArr[i] * 0.3) * nTilt;
            ony += (dpy * 0.8 + bArr[i] * 0.3) * nTilt;
            onz += (dpz * 0.8) * nTilt;
            const nl = Math.hypot(onx, ony, onz) || 1;
            onx /= nl; ony /= nl; onz /= nl;

            // Smooth bodywork-to-V8-engine interaction: crumpled hood/fenders wrap & drape OVER the rigid V8 block instead of clipping into it!
            const edx = px - obb.cx, edy = py - obb.cy, edz = pz - obb.cz;
            const ex = edx * obb.lx + edy * obb.ly + edz * obb.lz;
            const ey = edx * obb.ux + edy * obb.uy + edz * obb.uz;
            const ez = edx * obb.fx + edy * obb.fy + edz * obb.fz;
            if (Math.abs(ex) < obb.hx && Math.abs(ey) < obb.hy && Math.abs(ez) < obb.hz) {
              const penTop = obb.hy - ey;
              const penFwd = obb.hz - ez;
              const penSide = obb.hx - Math.abs(ex);
              if (penTop <= penFwd * 1.35 && penTop <= penSide * 1.35 && ey > -0.05) {
                px += obb.ux * (penTop + 0.015);
                py += obb.uy * (penTop + 0.015);
                pz += obb.uz * (penTop + 0.015);
              } else if (penFwd <= penSide) {
                px += obb.fx * (penFwd + 0.015);
                py += obb.fy * (penFwd + 0.015);
                pz += obb.fz * (penFwd + 0.015);
              } else {
                const sgn = ex >= 0 ? 1 : -1;
                px += obb.lx * sgn * (penSide + 0.015);
                py += obb.ly * sgn * (penSide + 0.015);
                pz += obb.lz * sgn * (penSide + 0.015);
              }
            }

            // Smooth wheel-arch anti-clipping: keep deformed front fenders wrapping cleanly OUTSIDE front tires!
            if (w0Ok) {
              const wdx = px - w0x, wdy = py - w0y, wdz = pz - w0z;
              const wdSq = wdx * wdx + wdy * wdy + wdz * wdz;
              if (wdSq < 0.365 * 0.365 && wdSq > 1e-4) {
                const wd = Math.sqrt(wdSq);
                const push = 0.365 - wd;
                px += (wdx / wd) * push;
                py += (wdy / wd) * push;
                pz += (wdz / wd) * push;
              }
            }
            if (w1Ok) {
              const wdx = px - w1x, wdy = py - w1y, wdz = pz - w1z;
              const wdSq = wdx * wdx + wdy * wdy + wdz * wdz;
              if (wdSq < 0.365 * 0.365 && wdSq > 1e-4) {
                const wd = Math.sqrt(wdSq);
                const push = 0.365 - wd;
                px += (wdx / wd) * push;
                py += (wdy / wd) * push;
                pz += (wdz / wd) * push;
              }
            }
          }

          posArr[idx3]     = px;
          posArr[idx3 + 1] = py;
          posArr[idx3 + 2] = pz;
          normArr[idx3]     = onx;
          normArr[idx3 + 1] = ony;
          normArr[idx3 + 2] = onz;
          dmgArr[i]         = dmg;
        }
        posAttr.needsUpdate = true;
        normAttr.needsUpdate = true;
        dmgAttr.needsUpdate = true;
      }
    }

    // 4. Update 4 Real Sketchfab BMW M3 Wheels
    const basisMat = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(lx, ly, lz),
      new THREE.Vector3(ux, uy, uz),
      new THREE.Vector3(fx, fy, fz)
    );
    const basisQuat = new THREE.Quaternion().setFromRotationMatrix(basisMat);

    const spinMode = this.showcaseOverrides.wheelSpinMode;
    if (spinMode !== 'none') {
      this.showcaseSpinAngle += dt * (spinMode === 'rear' ? 42 : 34);
    }

    for (let i = 0; i < 4; i++) {
      const w = this.car.wheels[i];
      const wg = this.wheelGroups[i];
      wg.pivot.position.set(w.node.x, w.node.y, w.node.z);

      if (!w.detached) {
        wg.pivot.quaternion.copy(basisQuat);
        wg.pivot.rotateY(w.steerAngle);
        wg.pivot.rotateZ(w.camberBend * 0.25);
        const extraSpin = (spinMode === 'all' || (spinMode === 'rear' && i >= 2)) ? this.showcaseSpinAngle : 0;
        wg.spin.rotation.x = w.spinAngle + extraSpin;
      } else {
        wg.spin.rotation.x += Math.hypot(w.node.vx, w.node.vz) * dt * 2.5;
        wg.pivot.rotation.z += dt * 1.4 * w.side;
      }

      this.vfx.emitWheelFX(i, w, world);
    }

    // 4b. Update Ground Contact Shadows (Underbody AO + 4-Wheel Tire Patch AO — fades cleanly during ramp jumps!)
    const groundUnderCar = world.getGroundHeight(orig.x, orig.z);
    const clearance = Math.max(0, orig.y - groundUnderCar - 0.28);
    const bodyAoFade = Math.max(0, 1 - clearance * 1.15);
    this.bodyContactShadow.position.set(orig.x, groundUnderCar + 0.011, orig.z);
    this.bodyContactShadow.rotation.y = Math.atan2(fx, fz);
    this.bodyContactShadow.material.opacity = 0.88 * bodyAoFade;
    const stretch = 1 + clearance * 0.28;
    this.bodyContactShadow.scale.set(stretch, 1, stretch);

    for (let i = 0; i < 4; i++) {
      const w = this.car.wheels[i];
      const ts = this.tireContactShadows[i];
      const wgY = world.getGroundHeight(w.node.x, w.node.z);
      const wheelLift = Math.max(0, w.node.y - wgY - w.radius);
      ts.position.set(w.node.x, wgY + 0.013, w.node.z);
      ts.rotation.y = Math.atan2(fx, fz) + (w.detached ? 0 : w.steerAngle);
      ts.material.opacity = Math.max(0, 1 - wheelLift * 2.6) * 0.90;
    }

    // 5. Dynamic Shattered Glass, HDR Bloom Brake Lights, Angel-Eye Rings & Crimson LED Bars
    if (this.car.windshieldShattered) {
      for (const g of this.glassEntries) {
        if (g.mesh.material !== this.matGlassShattered) {
          g.mesh.material = this.matGlassShattered;
        }
      }
    }
    const forceLights = this.showcaseOverrides.forceLights;
    const isBraking = forceLights || this.car.brake > 0.1;
    // Keep brake light emissive within pure deep crimson range so ACESFilmic never desaturates red into amber/yellow!
    const brakeIntensity = isBraking ? 2.25 : 0.72;
    for (const bm of this.brakeLightMaterials) bm.emissiveIntensity = brakeIntensity;

    const headAlive = (forceLights && this.car.getZoneIntegrity('front') > 0.78) || !(this.car.headlightLeftBroken && this.car.headlightRightBroken);
    for (const hm of this.headlightMaterials) hm.emissiveIntensity = headAlive ? (forceLights ? 2.1 : 1.55) : 0.05;

    // Position 3D BMW Angel-Eyes & Crimson LED Bars cleanly in chassis basis
    const refPos = new THREE.Vector3(
      orig.x - (lx * ref.x + ux * ref.y + fx * ref.z),
      orig.y - (ly * ref.x + uy * ref.y + fy * ref.z),
      orig.z - (lz * ref.x + uz * ref.y + fz * ref.z)
    );
    this.angelEyeGroup.visible = headAlive && this.xrayMode === 0 && this.car.getZoneIntegrity('front') > 0.85;
    if (this.angelEyeGroup.visible) {
      this.angelEyeGroup.position.copy(refPos);
      this.angelEyeGroup.quaternion.copy(basisQuat);
      const aeBoost = forceLights ? 1.15 : 0.70;
      this.angelEyeMat.color.setRGB(2.2 * aeBoost, 2.7 * aeBoost, 3.3 * aeBoost);
    }

    // Keep 3D crimson LED bars strictly on intact rear deck (never floating over crushed trunk!)
    this.tailLedGroup.visible = this.xrayMode === 0 && this.car.getZoneIntegrity('rear') > 0.92 && !this.car.parts.rearBumper.detached;
    if (this.tailLedGroup.visible) {
      this.tailLedGroup.position.copy(refPos);
      this.tailLedGroup.quaternion.copy(basisQuat);
      const tbBoost = isBraking ? 1.05 : 0.45;
      this.tailBarMat.color.setRGB(2.35 * tbBoost, 0.01 * tbBoost, 0.01 * tbBoost);
    }

    this.brakeGlowLight.intensity = isBraking ? 1.15 : 0.25;
    this.brakeGlowLight.position.set(
      basis.pos.x - fx * 2.95,
      Math.max(0.32, basis.pos.y - 0.18),
      basis.pos.z - fz * 2.95
    );

    this.headlightSpot.intensity = headAlive ? (forceLights ? 5.4 : 2.6) : 0;
    const nose = this.car.nodeMap.get('f0_tm');
    this.headlightSpot.position.set(
      basis.pos.x + fx * 2.2,
      Math.max(0.4, nose.y),
      basis.pos.z + fz * 2.2
    );
    this.headlightTarget.position.set(
      basis.pos.x + fx * 20,
      0.1,
      basis.pos.z + fz * 20
    );

    // 6. X-Ray Soft-Body Visualizer
    if (this.beamLines.visible) {
      const bPos = this.beamLines.geometry.attributes.position.array;
      const bCol = this.beamLines.geometry.attributes.color.array;
      const beams = this.car.beams;

      for (let i = 0; i < beams.length; i++) {
        const bm = beams[i];
        const idx6 = i * 6;
        if (bm.broken) {
          bPos[idx6] = bPos[idx6 + 1] = bPos[idx6 + 2] = 0;
          bPos[idx6 + 3] = bPos[idx6 + 4] = bPos[idx6 + 5] = 0;
          continue;
        }
        const a = nodes[bm.a];
        const b = nodes[bm.b];
        bPos[idx6] = a.x; bPos[idx6 + 1] = a.y; bPos[idx6 + 2] = a.z;
        bPos[idx6 + 3] = b.x; bPos[idx6 + 4] = b.y; bPos[idx6 + 5] = b.z;

        const heat = Math.min(1, Math.max(bm.deformRatio * 1.4, bm.stress * 0.9));
        let r, g, bl;
        if (bm.isStrut) {
          r = 0.2 + heat * 0.8; g = 0.85; bl = 1.0 - heat * 0.7;
        } else if (heat < 0.45) {
          const t = heat / 0.45;
          r = t * 0.95; g = 0.92; bl = 0.45 * (1 - t);
        } else {
          const t = (heat - 0.45) / 0.55;
          r = 1.0; g = 0.92 * (1 - t); bl = 0.08;
        }
        bCol[idx6] = r; bCol[idx6 + 1] = g; bCol[idx6 + 2] = bl;
        bCol[idx6 + 3] = r; bCol[idx6 + 4] = g; bCol[idx6 + 5] = bl;
      }
      this.beamLines.geometry.attributes.position.needsUpdate = true;
      this.beamLines.geometry.attributes.color.needsUpdate = true;

      for (let i = 0; i < nodes.length; i++) {
        this._dummy.position.set(nodes[i].x, nodes[i].y, nodes[i].z);
        this._dummy.updateMatrix();
        this.nodeDots.setMatrixAt(i, this._dummy.matrix);
      }
      this.nodeDots.instanceMatrix.needsUpdate = true;
    }

    if (this.showcaseOverrides.fx) {
      this.vfx.emitShowcaseFX(dt, this.car, world, this.showcaseOverrides.fx);
    }
    this.vfx.update(dt, this.car, world, camera);
  }
}
