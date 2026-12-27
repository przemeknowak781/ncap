import { createCoolingPack, updateCoolingPack } from './CoolingPack.js';
import { updateFoldField, foldAt } from './PanelFolds.js';
import { updateShell, shellMaterials } from './PanelShell.js';
import * as THREE from 'three';
import { CAMERA_GLASS, REFLECTED_GLASS } from '../renderLayers.js';
import { RoundedBoxGeometry } from '../../vendor/jsm/geometries/RoundedBoxGeometry.js';
import { detailEngine, updateIntake, detailBay, detailCabin, doorCore } from './MechanicalDetail.js';
import { dentRim, flattenTire, tireGeometry, tireMaterial, caliperGeometry, caliperBolts } from './WheelDetail.js?v=29';
import { updateFractures } from './Fractures.js';
import { wheelEnvelope, clearWheel, classifyPanels, shadeFolds, gridBinding, interpolateGrid, supportLoosePanels } from './BodyPanels.js?v=29';
import { createHeadlamps, updateHeadlamps, bindLampCovers } from './Headlamps.js?v=25';
import { createPanelMask, createClearcoatTexture, clearcoatFragment, doorZY } from './PaintFinish.js?v=25';
import { subdivideLongTriangles } from './subdivide.js';
import { mergeVertices } from '../../vendor/BufferGeometryUtils.js';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { VFXManager } from '../fx/VFXManager.js?v=23';

// Sketchfab BMW M3 E92 GTS (CC BY 4.0, WARENTERTAINMENT™).
// Vehicle coordinates are in metres, with +X left, +Y up, +Z forward.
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

function smoothMetalBuckle(x, y, z) {
  return (
    Math.sin(x * 7.8 + z * 6.8 + y * 3.4) * 0.58 +
    Math.cos(x * 13.2 - z * 10.6 + y * 5.6) * 0.42
  );
}

// Clips a list of flat triangles {pos, norm, uv} against plane (nx*x + ny*y + nz*z - offset = 0),
// returning { posSide, negSide } for the bumper cut planes.
function splitTrianglesByPlane(bucket, nx, ny, nz, offset) {
  const posSide = { pos: [], norm: [], uv: [] };
  const negSide = { pos: [], norm: [], uv: [] };
  const { pos, norm, uv } = bucket;
  const hasNorm = norm.length > 0;
  const hasUv = uv.length > 0;
  const triCount = pos.length / 9;

  const pushTri = (dst, a, b, c) => {
    dst.pos.push(a.px, a.py, a.pz, b.px, b.py, b.pz, c.px, c.py, c.pz);
    if (hasNorm) dst.norm.push(a.nx, a.ny, a.nz, b.nx, b.ny, b.nz, c.nx, c.ny, c.nz);
    if (hasUv) dst.uv.push(a.u, a.v, b.u, b.v, c.u, c.v);
  };

  const interp = (v1, v2, t) => {
    let inx = v1.nx + (v2.nx - v1.nx) * t;
    let iny = v1.ny + (v2.ny - v1.ny) * t;
    let inz = v1.nz + (v2.nz - v1.nz) * t;
    const nl = Math.hypot(inx, iny, inz) || 1;
    return {
      px: v1.px + (v2.px - v1.px) * t,
      py: v1.py + (v2.py - v1.py) * t,
      pz: v1.pz + (v2.pz - v1.pz) * t,
      nx: inx / nl, ny: iny / nl, nz: inz / nl,
      u: v1.u + (v2.u - v1.u) * t,
      v: v1.v + (v2.v - v1.v) * t,
    };
  };

  for (let t = 0; t < triCount; t++) {
    const pb = t * 9, ub = t * 6;
    const verts = [0, 1, 2].map((k) => {
      const px = pos[pb + k * 3], py = pos[pb + k * 3 + 1], pz = pos[pb + k * 3 + 2];
      return {
        px, py, pz,
        nx: hasNorm ? norm[pb + k * 3] : 0,
        ny: hasNorm ? norm[pb + k * 3 + 1] : 1,
        nz: hasNorm ? norm[pb + k * 3 + 2] : 0,
        u: hasUv ? uv[ub + k * 2] : 0,
        v: hasUv ? uv[ub + k * 2 + 1] : 0,
        d: px * nx + py * ny + pz * nz - offset,
      };
    });

    const d0 = verts[0].d >= 0, d1 = verts[1].d >= 0, d2 = verts[2].d >= 0;
    if (d0 && d1 && d2) {
      pushTri(posSide, verts[0], verts[1], verts[2]);
      continue;
    }
    if (!d0 && !d1 && !d2) {
      pushTri(negSide, verts[0], verts[1], verts[2]);
      continue;
    }

    // Rotate vertex order so verts[0] is the lone vertex on its side of the plane
    let vA = verts[0], vB = verts[1], vC = verts[2];
    let lonePos = d0;
    if (d0 === d1) {
      vA = verts[2]; vB = verts[0]; vC = verts[1]; lonePos = d2;
    } else if (d0 === d2) {
      vA = verts[1]; vB = verts[2]; vC = verts[0]; lonePos = d1;
    }

    const tAB = vA.d / (vA.d - vB.d);
    const tAC = vA.d / (vA.d - vC.d);
    const mAB = interp(vA, vB, tAB);
    const mAC = interp(vA, vC, tAC);

    const loneBucket = lonePos ? posSide : negSide;
    const pairBucket = lonePos ? negSide : posSide;
    pushTri(loneBucket, vA, mAB, mAC);
    pushTri(pairBucket, mAB, vB, vC);
    pushTri(pairBucket, mAB, vC, mAC);
  }

  return { posSide, negSide };
}

function appendBucket(dst, src) {
  for (let i = 0; i < src.pos.length; i++) dst.pos.push(src.pos[i]);
  for (let i = 0; i < src.norm.length; i++) dst.norm.push(src.norm[i]);
  for (let i = 0; i < src.uv.length; i++) dst.uv.push(src.uv[i]);
}

// Extracts triangles strictly inside an AABB [xMin..xMax, yMin..yMax, zMin..zMax] with exact plane cuts!
function extractCleanBoxRegion(bucket, xMin, xMax, yMin, yMax, zMin, zMax) {
  const outside = { pos: [], norm: [], uv: [] };
  let cur = bucket;

  const cuts = [
    [ 1,  0,  0,  xMin], // keep >= xMin
    [-1,  0,  0, -xMax], // keep <= xMax
    [ 0,  1,  0,  yMin], // keep >= yMin
    [ 0, -1,  0, -yMax], // keep <= yMax
    [ 0,  0,  1,  zMin], // keep >= zMin
    [ 0,  0, -1, -zMax], // keep <= zMax
  ];

  for (const [nx, ny, nz, off] of cuts) {
    if (cur.pos.length === 0) break;
    const { posSide, negSide } = splitTrianglesByPlane(cur, nx, ny, nz, off);
    appendBucket(outside, negSide);
    cur = posSide;
  }

  return { inside: cur, outside };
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
    const nx = (rand() - 0.5) * 0.42;
    const ny = (rand() - 0.5) * 0.42;
    const nz = Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny));
    d[i * 4]     = Math.floor((nx * 0.5 + 0.5) * 255);
    d[i * 4 + 1] = Math.floor((ny * 0.5 + 0.5) * 255);
    d[i * 4 + 2] = Math.floor((nz * 0.5 + 0.5) * 255);
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  return tex;
}

function createContactShadowTexture() {
  const w = 256, h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Soft tucked underbody Ambient Occlusion (strictly inside bumper projection so it NEVER sticks out ahead of splitter!)
  ctx.filter = 'blur(18px)';
  ctx.fillStyle = 'rgba(1, 3, 8, 0.88)';
  ctx.beginPath();
  ctx.roundRect(42, 54, 172, 404, 58);
  ctx.fill();

  ctx.filter = 'blur(9px)';
  ctx.fillStyle = 'rgba(0, 1, 4, 0.72)';
  ctx.beginPath();
  ctx.roundRect(58, 74, 140, 364, 46);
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
  const g = ctx.createRadialGradient(s * 0.5, s * 0.5, 5, s * 0.5, s * 0.5, s * 0.46);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.94)');
  g.addColorStop(0.50, 'rgba(2, 4, 8, 0.52)');
  g.addColorStop(1.0, 'rgba(2, 4, 8, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  ctx.filter = 'blur(3px)';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.98)';
  ctx.beginPath();
  ctx.roundRect(32, 48, 64, 32, 8);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrossDrilledRotorTextures() {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const ctx = c.getContext('2d');

  // Machined radial brushed cast-iron disc
  ctx.fillStyle = '#adb7c4';
  ctx.fillRect(0, 0, s, s);
  const cx = s * 0.5, cy = s * 0.5;
  for (let r = 70; r < 246; r += 2) {
    const shade = 165 + Math.sin(r * 0.7) * 22 + (Math.random() - 0.5) * 14;
    ctx.strokeStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Dark anodized aluminum center rotor hat
  ctx.fillStyle = '#1e232c';
  ctx.beginPath();
  ctx.arc(cx, cy, 88, 0, Math.PI * 2);
  ctx.fill();

  // Floating rotor pins around hat
  ctx.fillStyle = '#cbd5e1';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 86, cy + Math.sin(a) * 86, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // BMW M Compound Cross-Drilled Spiral Ventilation Holes!
  ctx.fillStyle = '#11141a';
  for (let arm = 0; arm < 24; arm++) {
    const baseA = (arm / 24) * Math.PI * 2;
    for (let k = 0; k < 5; k++) {
      const rr = 112 + k * 28;
      const aa = baseA + k * 0.048;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

function createV8PlenumTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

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

  ctx.fillStyle = '#272e3b';
  ctx.fillRect(72, 36, 368, 440);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 5;
  ctx.strokeRect(72, 36, 368, 440);

  ctx.fillStyle = '#38bdf8'; ctx.fillRect(154, 155, 18, 95);
  ctx.fillStyle = '#1d4ed8'; ctx.fillRect(172, 155, 18, 95);
  ctx.fillStyle = '#dc2626'; ctx.fillRect(190, 155, 18, 95);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 46px -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('M Power', 222, 206);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 30px "SF Mono", monospace';
  ctx.fillText('S65 · V8 4.0L', 224, 246);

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
    this.motionBlurEnabled = true;
    this.skinnedMeshes = [];
    this.sheetMaterials = shellMaterials();
    this.allMaterials = Object.values(this.sheetMaterials);
    this.preXRay = new WeakMap();
    this.brakeLightMaterials = [];
    this.glazing = [];
    this.ultraGlass = true;
    this.wheelBlurUniforms = [];
    this.rotorMaterials = [];

    // Zone-separated automotive glass (Laminated Front/Rear vs Shattering Tempered Side Windows)
    this.windshieldEntry = null;
    this.rearGlassEntry = null;
    this.sideGlassLeftEntries = [];
    this.sideGlassRightEntries = [];
    this.windshieldUniforms = {
      uFracture: { value: 0.0 },
      uImpactCenter: { value: new THREE.Vector3(0.18, 0.96, 0.72) },
    };
    this.rearGlassUniforms = {
      uFracture: { value: 0.0 },
      uImpactCenter: { value: new THREE.Vector3(0.0, 0.96, -1.35) },
    };

    this.showcaseOverrides = {
      hoodHidden: false,
      forceLights: false,
      wheelSpinMode: 'none',
      fx: null,
    };
    this.showcaseSpinAngle = 0;

    this.flakeNormalMap = createMetallicFlakeNormalMap();
    this.crossDrilledRotorTex = createCrossDrilledRotorTextures();

    this._initCageNodesAndReference();
    this._initPartGrids();
    this._initWheelGroups();
    this._buildContactShadows();
    this._buildMechanicalEngineAndSuspension();
    this._buildUndercarriageCabinAndAirbags();
    this._buildLights();
    this._buildXRayVisualizer();
    this.vfx = new VFXManager(this.scene);
    this._loadSketchfabBmwM3();
  }

  _buildContactShadows() {
    // Strictly fitted to BMW E92 bumper-to-bumper footprint (1.86m x 4.34m) so ZERO black oval pokes out ahead of splitter!
    const bodyShadowGeom = new THREE.PlaneGeometry(1.88, 4.36);
    bodyShadowGeom.rotateX(-Math.PI / 2);
    const bodyShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.bodyContactShadow = new THREE.Mesh(bodyShadowGeom, bodyShadowMat);
    this.bodyContactShadow.position.set(0, 0.011, 0);
    this.bodyContactShadow.renderOrder = 1;
    this.scene.add(this.bodyContactShadow);

    const tireShadowTex = createTirePatchShadowTexture();
    const tireGeom = new THREE.PlaneGeometry(0.46, 0.68);
    tireGeom.rotateX(-Math.PI / 2);
    this.groundUp = new THREE.Vector3(0, 1, 0);
    this.contactNormal = new THREE.Vector3();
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
    this.cageNodeIndices = [];
    for (const n of this.car.nodes) {
      if (n.partId === 'chassis') {
        this.cageNodeIndices.push(n.index);
      }
    }

    const c0l = this.car.nodeMap.get('c0_bl');
    const c0r = this.car.nodeMap.get('c0_br');
    const c1l = this.car.nodeMap.get('c1_bl');
    const c1r = this.car.nodeMap.get('c1_br');
    this.refOrigin = {
      x: (c0l.lx + c0r.lx + c1l.lx + c1r.lx) * 0.25,
      y: (c0l.ly + c0r.ly + c1l.ly + c1r.ly) * 0.25,
      z: (c0l.lz + c0r.lz + c1l.lz + c1r.lz) * 0.25,
    };

    const cLen = this.cageNodeIndices.length;
    this.cageDispX  = new Float32Array(cLen);
    this.cageDispY  = new Float32Array(cLen);
    this.cageDispZ  = new Float32Array(cLen);
    this.cageDmg    = new Float32Array(cLen);
    this.cageScrape = new Float32Array(cLen);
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
    this.tireSets = [false, true].map(worn => {
      const material = tireMaterial(worn);
      this._attachWheelSpinBlurShader(material, 'tread');
      this.allMaterials.push(material);
      return { geometry: [tireGeometry(1, worn), tireGeometry(-1, worn)], material };
    });
    const casting = caliperGeometry(), bolts = caliperBolts();
    const caliperMat = new THREE.MeshPhysicalMaterial({
      color: 0xd91e1e, // Glossy BMW M Red 6-piston brake caliper
      metalness: 0.38,
      roughness: 0.22,
      clearcoat: 0.9,
    });
    const knuckleMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.82,
      roughness: 0.34,
    });

    this.allMaterials.push(caliperMat, knuckleMat);
    for (let i = 0; i < 4; i++) {
      const side = (i === 0 || i === 2) ? 1 : -1;
      const wheelPivot = new THREE.Group();
      const squashGroup = new THREE.Group();
      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(this.tireSets[0].geometry[i % 2], this.tireSets[0].material);
      tire.castShadow = tire.receiveShadow = true;
      squashGroup.add(tire);
      wheelPivot.add(spinGroup, squashGroup);

      const caliper = new THREE.Group();
      caliper.add(new THREE.Mesh(casting, caliperMat), new THREE.Mesh(bolts, knuckleMat));
      caliper.position.set(0, 0.036, i < 2 ? -0.153 : 0.153);
      caliper.scale.set(side, 1, i < 2 ? 1 : -1);
      caliper.rotation.x = i < 2 ? 0.23 : -0.23;
      wheelPivot.add(caliper);

      const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 10), knuckleMat);
      knuckle.rotation.z = Math.PI / 2;
      knuckle.position.set(side * -0.09, 0, 0);
      wheelPivot.add(knuckle);

      this.root.add(wheelPivot);
      this.wheelGroups.push({ pivot: wheelPivot, squash: squashGroup, spin: spinGroup, tire });
    }
  }

  // --- 3D UNDERCARRIAGE, WHEELHOUSE LINERS, TWIN EXHAUST, B-PILLARS & DEPLOYING SRS AIRBAGS ---
  // Note: Wheelhouse liners, front duct shroud, underbody floor pan, exhaust, and B-pillars/sills are
  // soft-body RBF-skinned via _createSmoothRbfSkinnedEntry so they crumple backward 1:1 with the fenders
  // and NEVER stick out as rigid black boxes in front of a crushed wreck!
  _buildUndercarriageCabinAndAirbags() {
    this.chassisDetailGroup = new THREE.Group();
    this.root.add(this.chassisDetailGroup);

    const matLiner = new THREE.MeshStandardMaterial({ color: 0x0d0f14, roughness: 0.94, metalness: 0.03, side: THREE.DoubleSide });
    const matFloor = new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.84, metalness: 0.22 });
    const matExhaust = new THREE.MeshStandardMaterial({ color: 0xa89f91, roughness: 0.34, metalness: 0.86 });
    const matDiff = new THREE.MeshStandardMaterial({ color: 0x646e7d, roughness: 0.42, metalness: 0.78 });
    const matPillar = new THREE.MeshStandardMaterial({ color: 0x12151c, roughness: 0.55, metalness: 0.25 });
    this.exhaustMaterial = matExhaust;
    this.allMaterials.push(matLiner, matFloor, matExhaust, matDiff, matPillar);

    const bindPartGeom = (geom, mat, tag) => {
      if (!geom.attributes.normal) geom.computeVertexNormals();
      const entry = this._createSmoothRbfSkinnedEntry(geom, mat, `underbody_${tag}`, 'chassis', false);
      entry.buckleAmp = 0.006;
      return entry;
    };

    const towerPaint = new THREE.MeshStandardMaterial({ color: 0xb63b12, roughness: 0.39, metalness: 0.26 });
    const fabric = new THREE.MeshStandardMaterial({ color: 0x292a30, roughness: 0.96 });
    const harness = new THREE.MeshStandardMaterial({ color: 0xad3217, roughness: 0.74, side: THREE.DoubleSide });
    this.allMaterials.push(towerPaint, fabric, harness);
    detailCabin(bindPartGeom, fabric, matPillar, harness, matDiff);
    detailBay(bindPartGeom, matPillar, matDiff, towerPaint);

    for (const side of [-1, 1]) {
      const door = side > 0 ? 'doorFL' : 'doorFR';
      this._createSmoothRbfSkinnedEntry(doorCore(side, doorZY), matPillar, 'inner_' + door, door, false);
    }

    // 1. 4 Molded 3D Wheelhouse Tub Liners + Front Bumper Duct Shroud (deformable with front/rear crumple zones!)
    for (const [idx, [wx, wz]] of [[0.67, 1.37], [-0.67, 1.37], [0.67, -1.37], [-0.67, -1.37]].entries()) {
      const archGeom = new THREE.CylinderGeometry(0.365, 0.365, 0.29, 26, 2, true, 0, Math.PI * 1.06);
      archGeom.rotateZ(Math.PI / 2);
      archGeom.rotateX(-Math.PI * 0.53);
      archGeom.translate(wx, 0.35, wz);
      bindPartGeom(archGeom, matLiner, `arch_${idx}`);

      const innerWall = new THREE.PlaneGeometry(0.68, 0.48, 2, 2);
      innerWall.rotateY(Math.PI / 2);
      innerWall.translate(Math.sign(wx) * 0.52, 0.42, wz);
      bindPartGeom(innerWall, matLiner, `splash_${idx}`);
    }

    // Front bumper lower air-intake backing shroud (tucked cleanly inside front bumper ducts, crumples with nose!)
    const shroudGeom = new THREE.BoxGeometry(1.38, 0.24, 0.06, 4, 1, 1);
    shroudGeom.translate(0, 0.34, 1.82);
    bindPartGeom(shroudGeom, matLiner, 'frontShroud');

    // Front undertray skidplate + sculpted main underbody floor pan (tucked above y=0.22 so it never pokes below sills!)
    const trayGeom = new THREE.BoxGeometry(1.26, 0.025, 0.84, 3, 1, 3);
    trayGeom.translate(0, 0.235, 1.48);
    bindPartGeom(trayGeom, matFloor, 'frontTray');

    const floorGeom = new THREE.BoxGeometry(1.36, 0.03, 2.20, 3, 1, 5);
    floorGeom.translate(0, 0.24, -0.10);
    bindPartGeom(floorGeom, matFloor, 'mainFloor');

    // 2. Twin Stainless BMW M3 Exhaust System + Catalytic Resonators + Rear M-Differential + Transverse Muffler
    for (const [pi, sx] of [-0.14, 0.14].entries()) {
      const pipeGeom = new THREE.CylinderGeometry(0.026, 0.026, 2.55, 8, 6);
      pipeGeom.rotateX(Math.PI / 2);
      pipeGeom.translate(sx, 0.21, -0.56);
      bindPartGeom(pipeGeom, matExhaust, `pipe_${pi}`);

      const catGeom = new THREE.CylinderGeometry(0.044, 0.044, 0.34, 8, 1);
      catGeom.rotateX(Math.PI / 2);
      catGeom.translate(sx, 0.21, 0.35);
      bindPartGeom(catGeom, matExhaust, `cat_${pi}`);
    }

    const diffGeom = new THREE.BoxGeometry(0.25, 0.18, 0.26);
    diffGeom.translate(0, 0.29, -1.37);
    bindPartGeom(diffGeom, matDiff, 'mDiff');

    for (const [ai, sx] of [-0.38, 0.38].entries()) {
      const axleGeom = new THREE.CylinderGeometry(0.017, 0.017, 0.58, 8);
      axleGeom.rotateZ(Math.PI / 2);
      axleGeom.translate(sx, 0.31, -1.37);
      bindPartGeom(axleGeom, matFloor, `axle_${ai}`);
    }

    // Tuck the oval silencer up behind the valance. Its front and rear walls
    // overlap the twin pipes and the four glTF tips respectively.
    const mufflerGeom = new THREE.CylinderGeometry(1, 1, 0.79, 24, 5);
    mufflerGeom.scale(0.083, 1, 0.208);
    mufflerGeom.rotateZ(Math.PI / 2);
    mufflerGeom.translate(0, 0.286, -2.02);
    bindPartGeom(mufflerGeom, matDiff, 'muffler');

    // 3. Structural 3D B-Pillars & Inner Door Rocker Sills (tucked cleanly at |x|=0.70 so they never poke through closed doors!)
    for (const [si, s] of [1, -1].entries()) {
      const bpGeom = new THREE.BoxGeometry(0.08, 0.80, 0.13, 1, 3, 1);
      bpGeom.rotateZ(s * 0.14);
      bpGeom.translate(s * 0.70, 0.73, -0.43);
      bindPartGeom(bpGeom, matPillar, `bPillar_${si}`);

      const sillGeom = new THREE.BoxGeometry(0.10, 0.10, 1.12, 1, 1, 3);
      sillGeom.translate(s * 0.70, 0.29, 0.06);
      bindPartGeom(sillGeom, matPillar, `sill_${si}`);
    }

    // 4. Sculpted Woven-Nylon 3D SRS Airbags (Driver Steering Pillow, Passenger Dash Cushion & Quilted Roof-Rail Curtains!)
    const airbagMat = new THREE.MeshStandardMaterial({
      color: 0xa9a9a2,
      roughness: 0.94,
      metalness: 0.01,
    });
    this.allMaterials.push(airbagMat);
    this.airbagGroup = new THREE.Group();
    this.airbagGroup.visible = false;

    const makeCushionGeom = (rx, ry, rz) => {
      const g = new THREE.SphereGeometry(1.0, 18, 14);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        // Subtle fabric seam pinch around perimeter
        const seam = 1.0 - 0.07 * Math.exp(-z * z * 8.0) + 0.03 * Math.sin(Math.atan2(y, x) * 6.0);
        p.setXYZ(i, x * rx * seam, y * ry * seam, z * rz);
      }
      g.computeVertexNormals();
      return g;
    };

    const drvBag = new THREE.Mesh(makeCushionGeom(0.20, 0.19, 0.13), airbagMat);
    drvBag.position.set(0.36, 0.85, 0.32);
    drvBag.rotation.x = -0.28;

    const paxBag = new THREE.Mesh(makeCushionGeom(0.25, 0.21, 0.17), airbagMat);
    paxBag.position.set(-0.35, 0.88, 0.40);
    paxBag.rotation.x = -0.22;

    // Multi-chambered quilted roof-rail side curtain airbag (follows raked E92 coupe roof arch — never a straight pipe!)
    const makeQuiltedCurtainGeom = () => {
      const g = new THREE.BoxGeometry(0.072, 0.29, 1.05, 2, 16, 60);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const cell = Math.abs(Math.cos(z * 17.8 + y * 1.2));
        const hem = Math.sqrt(Math.max(0.025, 1 - (y / 0.145) ** 2));
        const end = Math.sqrt(Math.max(0.035, 1 - (z / 0.525) ** 6));
        const crease = Math.sin(z * 89 + y * 14) + 0.42 * Math.sin(z * 169 - y * 32);
        x *= (0.25 + 0.83 * cell + 0.06 * crease) * hem * end;
        y *= (0.93 + 0.07 * cell) * (0.58 + 0.42 * end);
        y += 0.004 * crease - 0.36 * z * z - 0.15 * z;
        p.setXYZ(i, x, y, z);
      }
      g.computeVertexNormals();
      return g;
    };
    const curtainGeom = makeQuiltedCurtainGeom();
    const curL = new THREE.Mesh(curtainGeom, airbagMat);
    curL.position.set(0.60, 1.155, -0.035);
    curL.rotation.z = 0.22;

    const curR = new THREE.Mesh(curtainGeom, airbagMat);
    curR.position.set(-0.60, 1.155, -0.035);
    curR.rotation.z = -0.22;

    this.airbagMeshes = [drvBag, paxBag, curL, curR];
    this.airbagBaseScales = this.airbagMeshes.map(m => m.scale.clone());
    this.airbagGroup.add(drvBag, paxBag, curL, curR);
    this.chassisDetailGroup.add(this.airbagGroup);
  }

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
    const matHeaders = new THREE.MeshStandardMaterial({ color: 0x9a7b5c, metalness: 0.86, roughness: 0.32 });
    const matRubber = new THREE.MeshStandardMaterial({ color: 0x111318, metalness: 0.08, roughness: 0.85 });
    const matChrome = new THREE.MeshStandardMaterial({ color: 0xbec7d4, metalness: 0.88, roughness: 0.24 });
    const matSpring = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.35, roughness: 0.28 });
    const matDamper = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.45, roughness: 0.30 });
    const matRadiator = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, map: radTex, metalness: 0.75, roughness: 0.38 });

    this.engineGroup = new THREE.Group();
    this.root.add(this.engineGroup);

    const oilPan = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.10, 0.56), matDarkAlu);
    oilPan.position.set(0, -0.14, 0.0);
    this.engineGroup.add(oilPan);

    const crankcase = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.20, 0.58), matCastAlu);
    crankcase.position.set(0, -0.02, 0.0);
    crankcase.castShadow = true;
    this.engineGroup.add(crankcase);

    const timingCover = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.06), matCastAlu);
    timingCover.position.set(0, 0.02, 0.30);
    this.engineGroup.add(timingCover);

    for (const s of [1, -1]) {
      const head = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.16, 0.54, 2, 0.018), matCastAlu);
      head.position.set(s * 0.17, 0.08, 0.0);
      head.rotation.z = -s * 0.72;
      this.engineGroup.add(head);

      const valveCover = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.055, 0.53, 2, 0.018), matWrinkleBlack);
      valveCover.position.set(s * 0.22, 0.155, 0.0);
      valveCover.rotation.z = -s * 0.72;
      this.engineGroup.add(valveCover);

      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.014, 0.48), matChrome);
      rib.position.set(s * 0.24, 0.175, 0.0);
      rib.rotation.z = -s * 0.72;
      this.engineGroup.add(rib);

      for (let cyl = 0; cyl < 4; cyl++) {
        const zc = -0.18 + cyl * 0.12;
        const itb = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.12, 10), matChrome);
        itb.position.set(s * 0.11, 0.165, zc);
        itb.rotation.z = s * 0.42;
        this.engineGroup.add(itb);

        const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.04, 8), matDarkAlu);
        coil.position.set(s * 0.23, 0.16, zc);
        coil.rotation.z = -s * 0.72;
        this.engineGroup.add(coil);

        const hdr = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.18, 8), matHeaders);
        hdr.position.set(s * 0.25, 0.01, zc);
        hdr.rotation.z = s * 0.32;
        this.engineGroup.add(hdr);
      }

      const collector = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.52, 10), matHeaders);
      collector.rotation.x = Math.PI / 2;
      collector.position.set(s * 0.22, -0.09, -0.06);
      this.engineGroup.add(collector);
    }

    const oilCap = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.025, 12), matWrinkleBlack);
    oilCap.position.set(0.21, 0.19, 0.19);
    this.engineGroup.add(oilCap);

    const plenumBase = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.075, 0.50, 2, 0.018), matWrinkleBlack);
    plenumBase.position.set(0, 0.215, -0.01);
    plenumBase.castShadow = true;
    this.engineGroup.add(plenumBase);

    const plenumLid = new THREE.Mesh(new RoundedBoxGeometry(0.27, 0.025, 0.48, 2, 0.018), matPlenumTop);
    plenumLid.position.set(0, 0.258, -0.01);
    this.engineGroup.add(plenumLid);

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

    const bellhousing = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.10, 0.42, 12), matCastAlu);
    bellhousing.rotation.x = Math.PI / 2;
    bellhousing.position.set(0, -0.05, -0.48);
    this.engineGroup.add(bellhousing);

    const driveshaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.35, 10), matDarkAlu);
    driveshaft.rotation.x = Math.PI / 2;
    driveshaft.position.set(0, -0.08, -1.32);
    this.engineGroup.add(driveshaft);

    this.intake = detailEngine(this.engineGroup, matRubber, matCastAlu, matChrome, matWrinkleBlack);
    this.cooling = createCoolingPack(this.root,matRadiator,matWrinkleBlack,matCastAlu,matRubber);

    const subGeom = new THREE.BoxGeometry(0.07, 0.05, 1);
    subGeom.rotateX(Math.PI / 2);
    subGeom.translate(0, 0.5, 0);
    this.frontSubframeMesh = new THREE.Mesh(subGeom, matCastAlu);
    this.rearSubframeMesh = new THREE.Mesh(subGeom, matCastAlu);
    this.root.add(this.frontSubframeMesh, this.rearSubframeMesh);

    const springGeom = createCoilSpringGeometry(7, 0.042, 0.0085, 68);
    const damperTubeGeom = new THREE.CylinderGeometry(0.028, 0.028, 1, 10);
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

    this.engineOBB = {
      cx: 0, cy: 0.44, cz: 1.19,
      lx: 1, ly: 0, lz: 0,
      ux: 0, uy: 1, uz: 0,
      fx: 0, fy: 0, fz: 1,
      hx: 0.30, hy: 0.25, hz: 0.35,
    };
  }

  _updateMechanicalVisuals() {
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

    const obb = this.engineOBB;
    obb.cx = ecx + eux * 0.05;
    obb.cy = ecy + euy * 0.05;
    obb.cz = ecz + euz * 0.05;
    obb.lx = elx; obb.ly = ely; obb.lz = elz;
    obb.ux = eux; obb.uy = euy; obb.uz = euz;
    obb.fx = efx; obb.fy = efy; obb.fz = efz;

    const f05bm = this.car.nodeMap.get('f05_bm');
    const f1tl = this.car.nodeMap.get('f1_tl'), f1tm = this.car.nodeMap.get('f1_tm'), f1tr = this.car.nodeMap.get('f1_tr');
    const f1bl = this.car.nodeMap.get('f1_bl'), f1bm = this.car.nodeMap.get('f1_bm'), f1br = this.car.nodeMap.get('f1_br');
    const r0ml = this.car.nodeMap.get('r0_ml'), r0mm = this.car.nodeMap.get('r0_mm'), r0mr = this.car.nodeMap.get('r0_mr');
    const r0bl = this.car.nodeMap.get('r0_bl'), r0bm = this.car.nodeMap.get('r0_bm'), r0br = this.car.nodeMap.get('r0_br');

    const lerpPt = (a, b, t, dy = 0) => ({
      x: a.x * (1 - t) + b.x * t - eux * dy,
      y: a.y * (1 - t) + b.y * t - euy * dy,
      z: a.z * (1 - t) + b.z * t - euz * dy,
    });

    // Recessed slightly lower (dy = 0.22) so yellow coilover top never peeks over torn front fender!
    const towerInboard = [
      lerpPt(f1tl, f1tm, 0.35, 0.22),
      lerpPt(f1tr, f1tm, 0.35, 0.22),
      lerpPt(r0ml, r0mm, 0.32, 0.26),
      lerpPt(r0mr, r0mm, 0.32, 0.26),
    ];

    const subInboard = [
      lerpPt(f1bl, f1bm, 0.52, 0.03),
      lerpPt(f1br, f1bm, 0.52, 0.03),
      lerpPt(r0bl, r0bm, 0.52, 0.03),
      lerpPt(r0br, r0bm, 0.52, 0.03),
    ];

    const braceL = lerpPt(f1tl, f1tm, 0.32, 0.16);
    const braceR = lerpPt(f1tr, f1tm, 0.32, 0.16);
    // The thin transverse brace yields toward the firewall under hood contact.
    const forward = this.car.basis.forward;
    if (!this.car.parts.hood.detached) {
      for (const [end, side] of [[braceL, 'hd_0_2'], [braceR, 'hd_0_0']]) {
        const lip = this.car.nodeMap.get(side);
        const mid = this.car.nodeMap.get('hd_0_1');
        const clearance = n => (end.x - n.x)*forward.x + (end.y - n.y)*forward.y + (end.z - n.z)*forward.z;
        const setback = Math.max(0, clearance(lip) + 0.235, clearance(mid) + 0.235);
        end.x -= setback * forward.x;
        end.y -= setback * forward.y;
        end.z -= setback * forward.z;
      }
    }
    updateCoolingPack(this.cooling, this.car, this.engineGroup, braceL, braceR);
    updateIntake(this.intake, this.cooling.pressure[0]);
    orientUnitYMeshBetween(this.frontSubframeMesh, subInboard[0], subInboard[1], 0.0, 1.0);
    orientUnitYMeshBetween(this.rearSubframeMesh, subInboard[2], subInboard[3], 0.0, 1.0);

    const basisLeft = this.car.basis.left;
    for (let i = 0; i < 4; i++) {
      const w = this.car.wheels[i];
      const sv = this.suspensionVisuals[i];
      const attached = !w.detached && !w.strut.broken;

      sv.spring.visible = attached;
      sv.damper.visible = attached;
      sv.piston.visible = attached;
      sv.lowerArm.visible = !w.detached && !w.lateralArm.broken;
      sv.aftArm.visible = !w.detached && !w.rearArm.broken;
      sv.fwdLink.visible = !w.detached && !w.frontArm.broken;

      const knuck = {
        x: w.node.x - basisLeft.x * (w.side * 0.13),
        y: w.node.y - basisLeft.y * (w.side * 0.13) - 0.02,
        z: w.node.z - basisLeft.z * (w.side * 0.13),
      };

      if (attached) {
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

  // --- CUSTOM GPU SHADERS FOR PHOTOREALISTIC PAINT SCRAPES, LAMINATED GLASS, LCI LEDS & WHEEL BLUR ---

  // 1. Dual-Mechanism PBR Paint Damage:
  //    - aScrape (ONLY where metal physically rubbed concrete/pole/asphalt): razor-sharp longitudinal steel gouges + white concrete dust!
  //    - aDamage (sheet-metal buckling strain): valley crease shading & fine fold-crest cracking (ZERO cow-spot blotches on A-pillars!)
  _attachPaintDamageShader(mat) {
    const panels = createPanelMask();
    mat.customProgramCacheKey = () => 'bmw-paint-finish-v24';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPanels = { value: panels };
      shader.fragmentShader = shader.fragmentShader.replace('#include <clearcoat_normal_fragment_maps>', clearcoatFragment);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aFold;\nvarying float vFold;\nattribute float aDamage;\nattribute float aScrape;\nattribute vec3 aRestPos;\nvarying float vDamage;\nvarying float vScrape;\nvarying vec3 vRestPos;'
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvFold = aFold;\nvDamage = aDamage;\nvScrape = aScrape;\nvRestPos = aRestPos;'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying float vFold;
varying float vDamage;
varying float vScrape;
varying vec3 vRestPos;
uniform sampler2D uPanels;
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
float door = texture2D(uPanels, vec2((vRestPos.z + 1.0) * 0.5, vRestPos.y)).r;
float hood = texture2D(uPanels, vec2((vRestPos.z - 0.5) * 0.5, abs(vRestPos.x))).g;
float seam = max(door * smoothstep(0.78, 0.81, abs(vRestPos.x)), hood * smoothstep(0.69, 0.72, vRestPos.y));
float damageScuff = 0.0;
float damagePrimer = 0.0;
float damageBare = 0.0;
bool isUnderside = !gl_FrontFacing;
if (isUnderside) {
  diffuseColor.rgb = vec3(0.07, 0.08, 0.10);
} else {
  // Localised loss of finish follows the curvature of an actual fold.
  float crest = smoothstep(0.35, 0.94, vFold);
  diffuseColor.rgb *= 1.0 - 0.38 * clamp(-vFold,0.0,1.0);
  float chip = smoothstep(0.42, 0.71, dmgNoise(vRestPos*105.0));
  damagePrimer = crest * (0.32 + 0.62*chip);
  damageBare = crest * smoothstep(0.58,0.89,vDamage) * chip;

  // B) Direct Physical Contact Abrasion (ONLY where node actually scraped barrier/pole/asphalt!)
  if (vScrape > 0.08) {
    float scr = pow(clamp((vScrape - 0.08) * 1.45, 0.0, 1.0), 1.35);
    // Ultra-fine hairline directional steel scratches (ZERO wide zebra bands, ZERO polka-dot grey dust speckles!)
    float groove1 = dmgNoise(vec3(vRestPos.x * 165.0, vRestPos.y * 195.0, vRestPos.z * 6.5));
    float groove2 = dmgNoise(vec3(vRestPos.x * 320.0 + 4.1, vRestPos.y * 360.0, vRestPos.z * 11.0));
    float maskZone = dmgNoise(vRestPos * 9.5 + vec3(2.3, 1.1, 4.7));
    float activeZone = smoothstep(0.38, 0.76, maskZone + scr * 0.35) * scr;

    float fineScratch = smoothstep(0.70, 0.90, mix(groove1, groove2, 0.5)) * activeZone;
    float deepGouge   = smoothstep(0.78, 0.92, groove1 * 0.42 + groove2 * 0.58) * smoothstep(0.35, 0.95, activeZone);

    damageScuff = clamp(activeZone * 0.72, 0.0, 1.0);
    damagePrimer = max(damagePrimer, fineScratch * 0.54);
    damageBare = max(damageBare, deepGouge * 0.72);
  }

  if (damagePrimer > 0.001 || damageBare > 0.001) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.10, 0.12), damagePrimer * 0.85);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.54, 0.60), damageBare * 0.94);
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.005), seam);
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
if (isUnderside) {
  roughnessFactor = 0.84;
} else if (damageScuff > 0.001 || damagePrimer > 0.001) {
  roughnessFactor = mix(roughnessFactor, 0.72, damageScuff * 0.80);
  roughnessFactor = mix(roughnessFactor, 0.78, damagePrimer * 0.70);
  roughnessFactor = mix(roughnessFactor, 0.34, damageBare * 0.90);
}
roughnessFactor = mix(roughnessFactor, 0.88, seam);`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
if (isUnderside) {
  metalnessFactor = 0.22;
} else if (damagePrimer > 0.001 || damageBare > 0.001) {
  metalnessFactor = mix(metalnessFactor, 0.12, damagePrimer * 0.80);
  metalnessFactor = mix(metalnessFactor, 0.90, damageBare * 0.92);
}`
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  if (isUnderside) {
    material.clearcoat = 0.0;
  } else {
    material.clearcoat *= (1.0 - seam) * (1.0 - clamp(damageScuff * 0.90 + damagePrimer * 0.75, 0.0, 1.0));
    material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.76, damageScuff);
  }
#endif`
        );
    };
  }

  // 2. Curved 3D BMW E92 LCI Taillight Optics (3 horizontal glowing LED lightguide tubes + honeycomb reflector under glossy ruby lens!)
  //    Zero external protruding boxes — conforms 100% to the curved glTF taillight silhouette & deforms with trunk!
  _attachBmwTaillightShader(mat) {
    mat.customProgramCacheKey = () => 'bmw-e92-lci-taillight-v24';
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aRestPos;\nvarying vec3 vRestPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestPos = aRestPos;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRestPos;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
// Light guides follow the rising shoulder. Filter the fine prisms at distance.
float x = abs(vRestPos.x);
float h = vRestPos.y - 0.023 * smoothstep(0.47, 0.76, x);
float aa = max(fwidth(h), 0.0002);
float dist = min(abs(abs(h - 0.837) - 0.026), abs(h - 0.837));
float tube = 1.0 - smoothstep(0.003, 0.0065 + aa, dist);
float endMask = smoothstep(0.36, 0.385, x) * (1.0 - smoothstep(0.72, 0.76, x));
float reverse = smoothstep(0.888, 0.892, h) * (1.0 - smoothstep(0.54, 0.56, x));
float facets = sin(x * 860.0) * cos(h * 920.0) * (1.0 - smoothstep(0.001, 0.004, aa));
diffuseColor.rgb = mix(vec3(0.16, 0.002, 0.004), vec3(0.41, 0.43, 0.46), reverse)
                 * (0.82 + 0.18 * facets);
totalEmissiveRadiance *= (0.12 + tube * endMask * (1.35 + 0.16 * facets)) * (1.0 - reverse);`
        );
    };
  }

  _createGlazing(thickness, isCover = false) {
    const mat = new THREE.MeshPhysicalMaterial({
      ior: isCover ? 1.58 : 1.52, thickness, roughness: isCover ? 0.009 : 0.015,
      attenuationColor: isCover ? 0xf2f9ff : 0x628086,
      attenuationDistance: isCover ? 0.03 : 0.005,
      envMapIntensity: 1.2,
    });
    this.glazing.push({ mat, isCover });
    this.allMaterials.push(mat);
    return mat;
  }

  setGlassQuality(ultra) {
    this.ultraGlass = ultra;
    for (const { mat, isCover } of this.glazing) {
      const ghost = this.xrayMode === 1;
      mat.transmission = ultra && !ghost ? 0.98 : 0;
      const tint = isCover ? 0xf3f7ff : 0xc3d3df;
      mat.color.setHex(ultra && !ghost ? tint : isCover ? 0x8594a1 : 0x10212a);
      mat.transparent = ghost || !ultra;
      mat.opacity = ghost ? 0.28 : ultra ? 1 : isCover ? 0.15 : 0.46;
      mat.depthWrite = !ghost && (ultra || !isCover);
      mat.needsUpdate = true;
    }
  }

  _createLaminatedGlassMaterial(uniforms, keySuffix) {
    const m = this._createGlazing(0.005);
    m.customProgramCacheKey = () => `bmw-laminated-glass-v24-${keySuffix}`;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uFracture = uniforms.uFracture;
      shader.uniforms.uImpactCenter = uniforms.uImpactCenter;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aRestPos;\nvarying vec3 vRestPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestPos = aRestPos;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uFracture;
uniform vec3 uImpactCenter;
varying vec3 vRestPos;
float glHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float glNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(glHash(i), glHash(i + vec2(1.0, 0.0)), f.x),
             mix(glHash(i + vec2(0.0, 1.0)), glHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
float crackMask = 0.0;
if (uFracture > 0.01) {
  vec3 dv = vRestPos - uImpactCenter;
  // Project onto windshield/backlight plane
  vec2 gp = vec2(dv.x * 1.15, (dv.y * 0.72 - dv.z * 0.68));
  float dist = length(gp);
  float reach = uFracture * 0.92;
  if (dist < reach) {
    float ang = atan(gp.y, gp.x);
    float jitter = glNoise(gp * 16.0) * 0.22;
    // Crisp radial rays + concentric tension rings concentrated near impact point
    float rays1 = abs(sin((ang + jitter * 0.35) * 19.0));
    float rays2 = abs(sin((ang * 37.0 - jitter * 0.8)));
    float radialLine = (1.0 - smoothstep(0.0, 0.085, rays1)) + (1.0 - smoothstep(0.0, 0.055, rays2)) * 0.65;

    float ringWave = abs(sin(dist * 38.0 + jitter * 5.2));
    float ringLine = (1.0 - smoothstep(0.0, 0.11, ringWave));

    float coreCrush = (1.0 - smoothstep(0.02, 0.24, dist)) * 0.55;
    float falloff = 1.0 - smoothstep(reach * 0.12, reach, dist);
    crackMask = clamp((radialLine * 0.75 + ringLine * 0.65 + coreCrush) * falloff * uFracture, 0.0, 1.0);

    // Glinting crystalline white-ice crack lines over dark reflective safety glass (NEVER opaque milky white!)
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.86, 0.94), crackMask * 0.85);
    diffuseColor.a = clamp(diffuseColor.a + crackMask * 0.42, 0.0, 0.94);
  }
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.48, crackMask);`
        )
        .replace('#include <transmission_fragment>', THREE.ShaderChunk.transmission_fragment.replace(
          'material.transmission = transmission;', 'material.transmission = transmission * (1.0 - crackMask);'
        ));
    };
    return m;
  }

  // 4. GPU Radial Wheel-Spin Motion-Blur Shader (cinematic 1/120s shutter spoke & tread blur at speed!)
  _attachWheelSpinBlurShader(mat, keyTag) {
    const uBlur = { value: 0.0 };
    this.wheelBlurUniforms.push(uBlur);
    mat.customProgramCacheKey = () => `bmw-wheel-radial-blur-v21-${keyTag}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSpinBlur = uBlur;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocalWheelPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalWheelPos = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSpinBlur;\nvarying vec3 vLocalWheelPos;')
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
  if (uSpinBlur > 0.02) {
    // Multi-tap rotational UV/shading blur around hub spin axis X
    vec4 acc = vec4(0.0);
    float blurAng = uSpinBlur * 0.16;
    for (int s = -3; s <= 3; s++) {
      float off = float(s) * blurAng * 0.33;
      vec2 duv = vec2(cos(off) - 1.0, sin(off)) * 0.045 * uSpinBlur;
      acc += texture2D(map, vMapUv + duv);
    }
    diffuseColor *= (acc / 7.0);
  } else {
    vec4 sampledDiffuseColor = texture2D(map, vMapUv);
    diffuseColor *= sampledDiffuseColor;
  }
#endif
if (uSpinBlur > 0.02) {
  // Smooth radial spoke streak modulation so spokes blend into silky motion ring at 80+ km/h
  float rHub = length(vLocalWheelPos.yz);
  float ringBand = smoothstep(0.07, 0.24, rHub) * smoothstep(0.31, 0.25, rHub);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.78 + vec3(0.09, 0.10, 0.12), ringBand * uSpinBlur * 0.55);
}`
        );
    };
  }

  _upgradeMaterial(mat, matName) {
    const lower = matName.toLowerCase();
    if (lower.includes('chassis008') || lower.includes('remap')) return null;

    const map = mat.map || null;
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
    }

    if (lower === 'extl21mtl') {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0xd73d09, // Fire Orange base under a dielectric clear coat
        metalness: 0.42,
        roughness: 0.23,
        normalMap: this.flakeNormalMap,
        normalScale: new THREE.Vector2(0.055, 0.055),
        clearcoat: 1.0,
        clearcoatRoughness: 0.085,
        clearcoatNormalMap: createClearcoatTexture(),
        clearcoatNormalScale: new THREE.Vector2(0.028, 0.028),
        envMapIntensity: this.scene.environmentIntensity,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: THREE.DoubleSide,
      });
      this._attachPaintDamageShader(m);
      this.paintMaterial = m;
      this.allMaterials.push(m);
      return m;
    }

    if (lower.includes('chassis011')) {
      return { isGlass: true };
    }

    // The profiled tyre is already attached to the hub in _initWheelGroups.
    if (lower.includes('tread')) return null;

    if (lower.includes('wheel')) {
      // Satin Anthracite/Gunmetal Forged M3 GTS Alloy (lifted from crushed black so spokes catch sky speculars!)
      const m = new THREE.MeshPhysicalMaterial({
        color: 0x79808c,
        map,
        metalness: 0.78,
        roughness: 0.25,
        clearcoat: 0.65,
        clearcoatRoughness: 0.14,
        envMapIntensity: 2.05,
        side: THREE.DoubleSide,
      });
      this._attachWheelSpinBlurShader(m, 'rim');
      this.allMaterials.push(m);
      return m;
    }

    if (lower.includes('rotor')) {
      const m = new THREE.MeshStandardMaterial({
        color: 0xdbe3ee,
        map: this.crossDrilledRotorTex,
        emissive: new THREE.Color(0xff3b08),
        emissiveIntensity: 0.0,
        metalness: 0.88,
        roughness: 0.24,
        envMapIntensity: 1.55,
        side: THREE.DoubleSide,
      });
      this.allMaterials.push(m);
      return { mat: m, isRotor: true };
    }

    if (lower.includes('light001') || lower === 'mesheslight1mtl') {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0x2c0204,
        emissive: new THREE.Color(0xd40606),
        emissiveIntensity: 0.95,
        metalness: 0.10,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 2.1,
        side: THREE.DoubleSide,
      });
      if (lower.includes('light001')) this._attachBmwTaillightShader(m);
      else this.centerStop = m;
      this.allMaterials.push(m);
      this.brakeLightMaterials.push(m);
      return m;
    }

    if (lower.includes('light002')) {
      // Front: Dark projector inner bowl + Clear Polycarbonate Glass Cover!
      // Rear: Curved BMW E92 LCI 3-bar LED Taillight under Glossy Ruby Clearcoat!
      const frontInnerMat = new THREE.MeshStandardMaterial({
        color: 0x444b54, map, metalness: 0.8, roughness: 0.23, side: THREE.DoubleSide,
      });
      const rearLciMat = new THREE.MeshPhysicalMaterial({
        color: 0x2c0204,
        emissive: new THREE.Color(0xd80606),
        emissiveIntensity: 1.05,
        metalness: 0.10,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 2.15,
        side: THREE.DoubleSide,
      });
      this._attachBmwTaillightShader(rearLciMat);
      this.allMaterials.push(frontInnerMat, rearLciMat);
      this.brakeLightMaterials.push(rearLciMat);
      return {
        mat: frontInnerMat,
        rearLightMat: rearLciMat,
        splitFrontRearLights: true,
      };
    }

    if (lower.includes('misc') || lower.includes('chassis010')) {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0x141821,
        metalness: 0.32,
        roughness: 0.28,
        clearcoat: 0.7,
        envMapIntensity: 1.25,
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
      roughness: lower.includes('badge') ? 0.22 : 0.58,
      transparent: mat.transparent || lower.includes('badges002') || lower.includes('badges1'),
      alphaTest: (lower.includes('badges002') || lower.includes('badges1')) ? 0.15 : 0,
      envMapIntensity: 1.1,
      polygonOffset: lower.includes('chassis1') || lower.includes('cab001'),
      polygonOffsetFactor: (lower.includes('chassis1') || lower.includes('cab001')) ? 3 : 0,
      polygonOffsetUnits: (lower.includes('chassis1') || lower.includes('cab001')) ? 3 : 0,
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

      if (upgraded.isGlass) {
        this._ingestZoneSeparatedGlass(srcMesh.geometry, matName);
        continue;
      }

      if (lower.includes('wheel') || lower.includes('rotor')) {
        const baseMat = upgraded.isRotor ? upgraded.mat : upgraded;
        this._splitWheelMeshInto4Hubs(srcMesh.geometry, baseMat, wheelCenters, lower, !!upgraded.isRotor);
        continue;
      }

      if (upgraded.splitFrontRearLights) {
        this._ingestSplitLightMesh(srcMesh.geometry, upgraded.mat, upgraded.rearLightMat, matName);
        continue;
      }

      const isExteriorBody = (
        lower === 'extl21mtl' ||
        lower.includes('misc') ||
        lower.includes('badges001') ||
        lower.includes('badges002')
      );

      this._ingestDeformableBodyMesh(srcMesh.geometry, upgraded, matName, isExteriorBody);
    }
  }

  _splitWheelMeshInto4Hubs(srcGeom, material, wheelCenters, tag, clonePerWheelRotor = false) {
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
        const lx = pts[k][0] - hub[0];
        const ly = pts[k][1] - hub[1];
        const lz = pts[k][2] - hub[2];
        b.pos.push(lx, ly, lz);
        if (normAttr) {
          const n = rawNormalToCarLocal(normAttr.getX(idxs[k]), normAttr.getY(idxs[k]), normAttr.getZ(idxs[k]));
          b.norm.push(n[0], n[1], n[2]);
        }
        if (clonePerWheelRotor) {
          // Planar circular UV projection on brake rotor disc YZ plane so cross-drilled holes map crisply!
          b.uv.push(0.5 + lz / 0.36, 0.5 + ly / 0.36);
        } else if (uvAttr) {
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

      let useMat = material;
      if (clonePerWheelRotor) {
        useMat = material.clone();
        this.allMaterials.push(useMat);
        this.rotorMaterials[wIdx] = useMat;
      }

      const m = new THREE.Mesh(g, useMat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = `bmwWheel_${wIdx}_${tag}`;
      m.userData.isRim = tag.includes('wheel') && !clonePerWheelRotor;
      this.wheelGroups[wIdx].spin.add(m);
    }
  }

  _ingestZoneSeparatedGlass(srcGeom, matName) {
    const posAttr = srcGeom.attributes.position;
    const normAttr = srcGeom.attributes.normal;
    const uvAttr = srcGeom.attributes.uv;
    const indexAttr = srcGeom.index;

    const buckets = {
      lenses:     { pos: [], norm: [], uv: [] },
      windshield: { pos: [], norm: [], uv: [] },
      rearGlass:  { pos: [], norm: [], uv: [] },
      sideL:      { pos: [], norm: [], uv: [] },
      sideR:      { pos: [], norm: [], uv: [] },
    };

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

      let key = 'windshield';
      if (cz > 1.5) {
        key = 'lenses';
      } else if (Math.abs(cx) > 0.56 && cz < 0.72 && cz > -1.25) {
        key = cx > 0 ? 'sideL' : 'sideR';
      } else if (cz < -0.35) {
        key = 'rearGlass';
      }

      const b = buckets[key];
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

    const matWindshield = this._createLaminatedGlassMaterial(this.windshieldUniforms, 'front');
    const matRearGlass  = this._createLaminatedGlassMaterial(this.rearGlassUniforms, 'rear');
    const matTemperedSide = this._createGlazing(0.004);
    const cover = this._createGlazing(0.003, true);

    const buildGlassEntry = (rawB, mat, tag) => {
      if (rawB.pos.length === 0) return null;
      const sub = subdivideLongTriangles(rawB.pos, rawB.norm, rawB.uv, 0.135, 3);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(sub.pos, 3));
      if (sub.norm.length > 0) g.setAttribute('normal', new THREE.Float32BufferAttribute(sub.norm, 3));
      else g.computeVertexNormals();
      if (sub.uv.length > 0) g.setAttribute('uv', new THREE.Float32BufferAttribute(sub.uv, 2));
      const entry = this._createSmoothRbfSkinnedEntry(g, mat, `${matName}_${tag}`, 'chassis', true);
      entry.mesh.layers.set(CAMERA_GLASS);
      // A child sharing the animated geometry follows breakage and X-Ray
      // visibility without a second skinning or refraction pass in water.
      const reflection = new THREE.Mesh(entry.mesh.geometry, new THREE.MeshStandardMaterial({
        color: 0x152436, roughness: 0.09, transparent: true,
        opacity: mat === cover ? 0.12 : 0.45, depthWrite: false,
      }));
      reflection.frustumCulled = false;
      reflection.layers.set(REFLECTED_GLASS);
      entry.mesh.add(reflection);
      return entry;
    };

    const lenses = buildGlassEntry(buckets.lenses, cover, 'lenses');
    if (lenses) bindLampCovers(this.headlamps, lenses.mesh.geometry);
    this.windshieldEntry = buildGlassEntry(buckets.windshield, matWindshield, 'windshield');
    this.rearGlassEntry  = buildGlassEntry(buckets.rearGlass, matRearGlass, 'rearGlass');
    const sL = buildGlassEntry(buckets.sideL, matTemperedSide, 'sideGlassL');
    const sR = buildGlassEntry(buckets.sideR, matTemperedSide, 'sideGlassR');
    if (sL) this.sideGlassLeftEntries.push(sL);
    if (sR) this.sideGlassRightEntries.push(sR);
  }

  _ingestSplitLightMesh(srcGeom, frontInnerMat, rearMat, matName) {
    const posAttr = srcGeom.attributes.position;
    const normAttr = srcGeom.attributes.normal;
    const uvAttr = srcGeom.attributes.uv;
    const indexAttr = srcGeom.index;
    const frontInner = { pos: [], norm: [], uv: [] };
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
      const isFront = cz >= 0;
      const b = isFront ? frontInner : rear;
      const pts = [p0, p1, p2];
      const idxs = [i0, i1, i2];
      for (let k = 0; k < 3; k++) {
        b.pos.push(pts[k][0], pts[k][1], pts[k][2]);
        if (normAttr) {
          b.norm.push(...rawNormalToCarLocal(normAttr.getX(idxs[k]), normAttr.getY(idxs[k]), normAttr.getZ(idxs[k])));
        }
        if (uvAttr) b.uv.push(uvAttr.getX(idxs[k]), uvAttr.getY(idxs[k]));
      }
    }

    for (const [tag, b, mat, glassFlag] of [
      ['frontInner', frontInner, frontInnerMat, false],
      ['rearLci', rear, rearMat, false],
    ]) {
      if (b.pos.length === 0) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      if (b.norm.length > 0) g.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
      else g.computeVertexNormals();
      if (b.uv.length > 0) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      this._createSmoothRbfSkinnedEntry(g, mat, `${matName}_${tag}`, 'chassis', glassFlag);
    }
  }

  _ingestDeformableBodyMesh(srcGeom, material, matName, isExteriorBody) {
    const posAttr = srcGeom.attributes.position;
    const normAttr = srcGeom.attributes.normal;
    const uvAttr = srcGeom.attributes.uv;
    const indexAttr = srcGeom.index;

    const lowerMat = matName.toLowerCase();
    const isInnerTrim = lowerMat.includes('chassis1') || lowerMat.includes('cab');

    const localPositions = new Float64Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      localPositions.set(rawToCarLocal(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)), i * 3);
    }
    const parts = classifyPanels(localPositions, indexAttr?.array, lowerMat);
    const panels = {};
    const rawAll = { pos: [], norm: [], uv: [] };
    const tips = { pos: [], norm: [], uv: [] };
    // This glTF packs the four disconnected exhaust tips into the paint mesh.
    // Test whole faces in rest space to leave the adjacent bumper intact.
    const insideTip = ([x, y, z]) => Math.abs(x) >= 0.203 && Math.abs(x) <= 0.365
      && y >= 0.270 && y <= 0.349 && z >= -2.390 && z <= -2.206;
    const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;

    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3)     : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      const p0 = localPositions.subarray(i0 * 3, i0 * 3 + 3);
      const p1 = localPositions.subarray(i1 * 3, i1 * 3 + 3);
      const p2 = localPositions.subarray(i2 * 3, i2 * 3 + 3);

      const cx = (p0[0] + p1[0] + p2[0]) / 3;
      const cy = (p0[1] + p1[1] + p2[1]) / 3;
      const cz = (p0[2] + p1[2] + p2[2]) / 3;

      // Remove flat 2D under-hood engine sticker triangles so our real 3D S65 V8 block shines unobstructed
      if (
        !parts[t] && (isInnerTrim || lowerMat.includes('misc003')) &&
        cz > 0.72 && cz < 1.88 && Math.abs(cx) < 0.60 && cy > 0.40 && cy < 0.89
      ) {
        continue;
      }

      const pts = [p0, p1, p2];
      const idxs = [i0, i1, i2];
      const panel = parts[t];
      // The cab mesh uses a flat photograph of the engine bay spanning the
      // underside of the hood. Its chords pierce the deformed exterior.
      if (panel === 'seat' || (panel === 'hood' && isInnerTrim)) continue;
      if (panel && !panels[panel]) panels[panel] = { pos: [], norm: [], uv: [] };
      const bucket = panel ? panels[panel] : lowerMat === 'extl21mtl' && pts.every(insideTip) ? tips : rawAll;
      for (let k = 0; k < 3; k++) {
        let vx = pts[k][0], vy = pts[k][1], vz = pts[k][2];
        // Inset dark inner door cards & quarter inner panels deeply (to |x| <= 0.695) so giant inner chord triangles
        // NEVER poke through the BMW M3's deeply sculpted concave door waist & lower rocker creases!
        if (isInnerTrim && !panel && Math.abs(vx) > 0.66 && vy > 0.20 && vy < 0.98 && vz > -1.35 && vz < 1.10) {
          vx = Math.sign(vx) * Math.min(Math.abs(vx) - 0.085, 0.695);
        }
        bucket.pos.push(vx, vy, vz);
        if (normAttr) {
          const n = rawNormalToCarLocal(normAttr.getX(idxs[k]), normAttr.getY(idxs[k]), normAttr.getZ(idxs[k]));
          bucket.norm.push(n[0], n[1], n[2]);
        }
        if (uvAttr) {
          bucket.uv.push(uvAttr.getX(idxs[k]), uvAttr.getY(idxs[k]));
        }
      }
    }

    let groups;
    if (isExteriorBody) {
      // Bumpers are part of the continuous body mesh. The hood and doors
      // already have their full factory outlines, including trim and badges.
      const front = extractCleanBoxRegion(rawAll, -1.05, 1.05, -0.10, 0.62, 1.76, 2.50);
      const rear = extractCleanBoxRegion(front.outside, -1.05, 1.05, -0.10, 0.66, -2.55, -1.96);
      groups = { chassis: rear.outside, frontBumper: front.inside, rearBumper: rear.inside, ...panels };
    } else {
      groups = { chassis: rawAll, ...panels };
    }

    if (tips.pos.length) groups.exhaustTips = tips;
    for (const [partKey, rawBucket] of Object.entries(groups)) {
      if (!rawBucket || rawBucket.pos.length === 0) continue;

      // The hood needs smaller triangles for its two longitudinal spans.
      const b = (isExteriorBody || isInnerTrim)
        ? subdivideLongTriangles(rawBucket.pos, rawBucket.norm, rawBucket.uv, partKey === 'hood' ? 0.046 : partKey === 'frontBumper' ? 0.055 : 0.14, 3)
        : rawBucket;

      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      if (b.norm.length > 0) g.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
      else g.computeVertexNormals();
      if (b.uv.length > 0) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));

      if (rawBucket === tips) {
        this._createSmoothRbfSkinnedEntry(g, this.exhaustMaterial, 'exhaustTips', 'chassis', false);
      } else {
        this._createSmoothRbfSkinnedEntry(g, material, `${matName}_${partKey}`, partKey, false);
      }
    }
  }

  _createSmoothRbfSkinnedEntry(geom, material, name, partKey, isGlass) {
    // Index once before binding. Merge only coincident positions with matching
    // normals and UVs, keeping sharp edges and texture seams independent.
    if (!geom.index) geom = mergeVertices(geom, 1e-6);
    const posAttr = geom.attributes.position;
    const normAttr = geom.attributes.normal;
    const count = posAttr.count;
    const nodes = this.car.nodes;
    const cageIndices = this.cageNodeIndices;
    const cLen = cageIndices.length;
    const ref = this.refOrigin;

    const relX = new Float32Array(count);
    const relY = new Float32Array(count);
    const relZ = new Float32Array(count);
    const restPosArr = new Float32Array(count * 3);
    const dmgArr = new Float32Array(count);
    const scrArr = new Float32Array(count);
    const restNorm = new Float32Array(normAttr.array);

    const k0Idx = new Uint8Array(count), k1Idx = new Uint8Array(count), k2Idx = new Uint8Array(count), k3Idx = new Uint8Array(count);
    const k0W   = new Float32Array(count), k1W = new Float32Array(count), k2W = new Float32Array(count), k3W = new Float32Array(count);
    const buckleArr = new Float32Array(count);
    const crease = material === this.paintMaterial ? new THREE.BufferAttribute(new Float32Array(count),1) : null;

    const cLX = new Float32Array(cLen);
    const cLY = new Float32Array(cLen);
    const cLZ = new Float32Array(cLen);
    for (let j = 0; j < cLen; j++) {
      const cn = nodes[cageIndices[j]];
      cLX[j] = cn.lx; cLY[j] = cn.ly; cLZ[j] = cn.lz;
    }

    const sigmaSq = 0.085;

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

      let d0 = Infinity, d1 = Infinity, d2 = Infinity, d3 = Infinity, d4 = Infinity;
      let i0 = 0, i1 = 0, i2 = 0, i3 = 0;

      for (let j = 0; j < cLen; j++) {
        const dx = vx - cLX[j], dy = vy - cLY[j], dz = vz - cLZ[j];
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < d4) d4 = Math.max(dSq, d3);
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

      // Fade to zero at the fifth neighbour. Swapping the fourth
      // influence no longer tears a continuous sheet at a Voronoi seam.
      const cutoff = THREE.MathUtils.clamp((vz - 0.4) * 2, 0, 1) / Math.pow(d4 + sigmaSq + 1e-7, 1.65);
      const w0 = 1 / Math.pow(d0 + sigmaSq, 1.65) - cutoff;
      const w1 = 1 / Math.pow(d1 + sigmaSq, 1.65) - cutoff;
      const w2 = 1 / Math.pow(d2 + sigmaSq, 1.65) - cutoff;
      const w3 = 1 / Math.pow(d3 + sigmaSq, 1.65) - cutoff;
      const wSum = w0 + w1 + w2 + w3;

      k0Idx[i] = i0; k1Idx[i] = i1; k2Idx[i] = i2; k3Idx[i] = i3;
      k0W[i] = w0 / wSum; k1W[i] = w1 / wSum; k2W[i] = w2 / wSum; k3W[i] = w3 / wSum;
    }

    geom.setAttribute('aRestPos', new THREE.BufferAttribute(restPosArr, 3));
    const dmgAttr = new THREE.BufferAttribute(dmgArr, 1);
    const scrAttr = new THREE.BufferAttribute(scrArr, 1);
    geom.setAttribute('aDamage', dmgAttr);
    if (crease) geom.setAttribute('aFold', crease);
    geom.setAttribute('aScrape', scrAttr);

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
      isGlass,
      count,
      relX, relY, relZ,
      restNorm,
      dmgAttr,
      scrAttr,
      k0Idx, k1Idx, k2Idx, k3Idx,
      k0W, k1W, k2W, k3W,
      buckleArr, crease, base: geom,
      detachBind,
      buckleAmp: isGlass ? 0.004 : 0.016,
    };
    this.skinnedMeshes.push(entry);
    return entry;
  }

  _computeDetachGridBinding(posAttr, nodeGrid) {
    const nodes = this.car.nodes;
    const rows = nodeGrid.length;
    const cols = nodeGrid[0].length;
    const count = posAttr.count;

    const i00 = nodeGrid[0][0];
    const i10 = nodeGrid[0][cols - 1];
    const i01 = nodeGrid[rows - 1][0];
    const i11 = nodeGrid[rows - 1][cols - 1];
    const grid = nodeGrid.flat();
    const n00 = nodes[i00], n10 = nodes[i10], n01 = nodes[i01], n11 = nodes[i11];

    const rcx = (n00.lx + n10.lx + n01.lx + n11.lx) * 0.25;
    const rcy = (n00.ly + n10.ly + n01.ly + n11.ly) * 0.25;
    const rcz = (n00.lz + n10.lz + n01.lz + n11.lz) * 0.25;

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

    const restHeight = grid.map(i => {
      const n = nodes[i];
      return (n.lx - rcx) * nx + (n.ly - rcy) * ny + (n.lz - rcz) * nz;
    });

    const c1Arr = new Float32Array(count);
    const c2Arr = new Float32Array(count);
    const hArr  = new Float32Array(count);
    const cell = new Uint8Array(count);
    const u = new Float32Array(count), v = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const rx = posAttr.getX(i) - rcx;
      const ry = posAttr.getY(i) - rcy;
      const rz = posAttr.getZ(i) - rcz;
      const c1 = rx * u1x + ry * u1y + rz * u1z;
      const c2 = rx * u2x + ry * u2y + rz * u2z;
      c1Arr[i] = c1;
      c2Arr[i] = c2;
      hArr[i]  = rx * nx + ry * ny + rz * nz;
      [cell[i], u[i], v[i]] = gridBinding(c1, c2, l1, l2, rows, cols);
    }

    return {
      i00, i10, i01, i11, grid, cols, cell, u, v, restHeight,
      dx: new Float32Array(grid.length), dy: new Float32Array(grid.length), dz: new Float32Array(grid.length),
      height: new Float32Array(grid.length), damage: new Float32Array(grid.length),
      scrape: new Float32Array(grid.length), restL1: l1, restL2: l2,
      c1Arr, c2Arr, hArr, u1x, u1y, u1z, nx, ny, nz, u2x, u2y, u2z,
    };
  }

  _buildLights() {
    this.headlamps = createHeadlamps(this.chassisDetailGroup);
    this.brakeGlowLight = new THREE.PointLight(0xdc0606, 0, 5.2, 2.0);
    this.scene.add(this.brakeGlowLight);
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

    this.windshieldUniforms.uFracture.value = 0.0;
    this.rearGlassUniforms.uFracture.value = 0.0;
    this.airbagGroup.visible = false;

    for (const s of this.sideGlassLeftEntries) s.mesh.visible = this.xrayMode !== 2;
    for (const s of this.sideGlassRightEntries) s.mesh.visible = this.xrayMode !== 2;

    for (const entry of this.skinnedMeshes) {
      entry.dmgAttr.array.fill(0);
      entry.dmgAttr.needsUpdate = true;
      entry.scrAttr.array.fill(0);
      entry.scrAttr.needsUpdate = true;
    }
  }

  setShowcaseOverrides(opts) {
    this.showcaseOverrides = { ...this.showcaseOverrides, ...opts };
    this._applyXRayMode();
  }

  // Three r170 uses scene.environmentIntensity for materials without an explicit envMap.
  setEnvMapScale(scale) {
    this.scene.environmentIntensity = scale;
    if (this.paintMaterial) this.paintMaterial.envMapIntensity = scale;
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
      const hiddenSideL = this.car.sideGlassLeftShattered && this.sideGlassLeftEntries.includes(entry);
      const hiddenSideR = this.car.sideGlassRightShattered && this.sideGlassRightEntries.includes(entry);
      entry.mesh.visible = showBody && !hiddenByShowcase && !hiddenSideL && !hiddenSideR;
    }
    if (this.chassisDetailGroup) this.chassisDetailGroup.visible = showBody;

    for (const mat of this.allMaterials) {
      // Preserve the actual glass, lens and decal settings across repeated toggles.
      const saved = this.preXRay.get(mat);
      if (isGhost && !saved) {
        const { transparent, opacity, depthWrite } = mat;
        this.preXRay.set(mat, { transparent, opacity, depthWrite });
        mat.transparent = true;
        mat.opacity = 0.28;
        mat.depthWrite = false;
      } else if (!isGhost && saved) {
        Object.assign(mat, saved);
        this.preXRay.delete(mat);
      } else {
        continue;
      }
      mat.needsUpdate = true;
    }

    this.setGlassQuality(this.ultraGlass);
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

    this._updateMechanicalVisuals();
    const obb = this.engineOBB;

    const cageIndices = this.cageNodeIndices;
    const cDispX = this.cageDispX, cDispY = this.cageDispY, cDispZ = this.cageDispZ;
    const cDmg = this.cageDmg, cScr = this.cageScrape;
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
      cScr[j]   = n.scrapeAccum;
    }

    const w0 = this.car.wheels[0], w1 = this.car.wheels[1];
    const wheelL = w0.detached ? null : wheelEnvelope(w0, basis);
    const wheelR = w1.detached ? null : wheelEnvelope(w1, basis);
    const point = {x: 0, y: 0, z: 0}, fold = {};

    // 2. Smooth C-infinity RBF soft-body deformation + dual Scrape/Crease vertex attributes!
    for (let m = 0; m < this.skinnedMeshes.length; m++) {
      const entry = this.skinnedMeshes[m];
      if (!entry.mesh.visible) continue;

      const partState = entry.partKey !== 'chassis' ? this.car.parts[entry.partKey] : null;
      const isDetached = !!(partState && partState.detached && entry.detachBind);

      const posAttr = entry.base.attributes.position;
      const posArr = posAttr.array;
      const normAttr = entry.base.attributes.normal;
      const normArr = normAttr.array;
      const dmgAttr = entry.dmgAttr;
      const dmgArr = dmgAttr.array;
      const scrAttr = entry.scrAttr;
      const scrArr = scrAttr.array;
      const rNorm = entry.restNorm;
      const count = entry.count;
      let maxDamage = 0;

      if (entry.detachBind) updateFoldField(entry.detachBind, nodes);
      entry.crease?.array.fill(0);
      if (isDetached) {
        const db = entry.detachBind;
        const n00 = nodes[db.i00], n10 = nodes[db.i10], n01 = nodes[db.i01], n11 = nodes[db.i11];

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

        const s1 = Math.max(0.74, Math.min(1.02, liveL1 / db.restL1));
        const s2 = Math.max(0.74, Math.min(1.02, liveL2 / db.restL2));
        for (let j = 0; j < db.grid.length; j++) {
          const n = nodes[db.grid[j]];
          const h = (n.x - cx) * nx + (n.y - cy) * ny + (n.z - cz) * nz;
          db.height[j] = Math.max(-0.25, Math.min(0.25, h - db.restHeight[j]));
          db.damage[j] = n.damageAccum;
          db.scrape[j] = n.scrapeAccum;
          maxDamage = Math.max(maxDamage, n.damageAccum);
        }
        const { c1Arr, c2Arr, hArr, cell, cols, u, v } = db;
        const bArr = entry.buckleArr, bAmp = entry.buckleAmp;

        for (let i = 0; i < count; i++) {
          const c1 = c1Arr[i] * s1;
          const c2 = c2Arr[i] * s2;
          const partDmg = interpolateGrid(db.damage, cell[i], cols, u[i], v[i]);
          const partScr = interpolateGrid(db.scrape, cell[i], cols, u[i], v[i]);
          const flex = interpolateGrid(db.height, cell[i], cols, u[i], v[i]);
          foldAt(db,i,entry.partKey,fold);
          if (entry.crease) entry.crease.array[i] = fold.crease;
          const hEff = hArr[i] + flex + bArr[i] * partDmg * bAmp + fold.height;
          const idx3 = i * 3;
          posArr[idx3]     = cx + u1x * c1 + u2x * c2 + nx * hEff;
          posArr[idx3 + 1] = cy + u1y * c1 + u2y * c2 + ny * hEff;
          posArr[idx3 + 2] = cz + u1z * c1 + u2z * c2 + nz * hEff;

          const rnx = rNorm[idx3], rny = rNorm[idx3 + 1], rnz = rNorm[idx3 + 2];
          const n1 = rnx * db.u1x + rny * db.u1y + rnz * db.u1z;
          const nn = rnx * db.nx  + rny * db.ny  + rnz * db.nz;
          const n2 = rnx * db.u2x + rny * db.u2y + rnz * db.u2z;
          let ox = u1x * n1 + nx * nn + u2x * n2;
          let oy = u1y * n1 + ny * nn + u2y * n2;
          let oz = u1z * n1 + nz * nn + u2z * n2;
          const ol = Math.hypot(ox, oy, oz) || 1;
          normArr[idx3] = ox / ol; normArr[idx3 + 1] = oy / ol; normArr[idx3 + 2] = oz / ol;
          dmgArr[i] = partDmg;
          scrArr[i] = partScr;
        }
        posAttr.needsUpdate = true;
        normAttr.needsUpdate = true;
        dmgAttr.needsUpdate = true;
        scrAttr.needsUpdate = true;
      } else {
        // Intact paint follows the cage. A buckled or unlatched panel
        // increasingly follows its own grid, including the surviving hinges.
        const db = entry.detachBind;
        let blend = db && partState ? Math.min(1, partState.damage * 4) : 0;
        if (db && partState) {
          for (let j = 0; j < db.grid.length; j++) {
            const n = nodes[db.grid[j]];
            const x = n.lx - ref.x, y = n.ly - ref.y, z = n.lz - ref.z;
            db.dx[j] = n.x - (orig.x + lx*x + ux*y + fx*z);
            db.dy[j] = n.y - (orig.y + ly*x + uy*y + fy*z);
            db.dz[j] = n.z - (orig.z + lz*x + uz*y + fz*z);
            db.damage[j] = n.damageAccum;
            db.scrape[j] = n.scrapeAccum;
            blend = Math.max(blend, Math.min(1, n.damageAccum * 3));
          }
        } else {
          blend = 0;
        }
        const relX = entry.relX, relY = entry.relY, relZ = entry.relZ;
        const k0I = entry.k0Idx, k1I = entry.k1Idx, k2I = entry.k2Idx, k3I = entry.k3Idx;
        const k0W = entry.k0W,   k1W = entry.k1W,   k2W = entry.k2W,   k3W = entry.k3W;
        const bArr = entry.buckleArr, bAmp = entry.buckleAmp;

        for (let i = 0; i < count; i++) {
          const rx = relX[i], ry = relY[i], rz = relZ[i];
          const j0 = k0I[i], j1 = k1I[i], j2 = k2I[i], j3 = k3I[i];
          const w0 = k0W[i], w1 = k1W[i], w2 = k2W[i], w3 = k3W[i];

          const dpx = cDispX[j0] * w0 + cDispX[j1] * w1 + cDispX[j2] * w2 + cDispX[j3] * w3;
          const dpy = cDispY[j0] * w0 + cDispY[j1] * w1 + cDispY[j2] * w2 + cDispY[j3] * w3;
          const dpz = cDispZ[j0] * w0 + cDispZ[j1] * w1 + cDispZ[j2] * w2 + cDispZ[j3] * w3;
          let dmg = cDmg[j0] * w0 + cDmg[j1] * w1 + cDmg[j2] * w2 + cDmg[j3] * w3;
          let scr = cScr[j0] * w0 + cScr[j1] * w1 + cScr[j2] * w2 + cScr[j3] * w3;

          let px = orig.x + lx * rx + ux * ry + fx * rz + dpx;
          let py = orig.y + ly * rx + uy * ry + fy * rz + dpy;
          let pz = orig.z + lz * rx + uz * ry + fz * rz + dpz;
          if (blend) {
            const j = db.cell[i], u = db.u[i], v = db.v[i], stride = db.cols;
            // Let the nose follow the contacting bumper grid. Its returns
            // fade into the chassis binding around the wheel arch.
            const mix = entry.partKey === 'frontBumper'
              ? blend * Math.max(0, Math.min(1, (rz + ref.z - 1.65) / 0.48)) : blend;
            px += mix * (interpolateGrid(db.dx, j, stride, u, v) - dpx);
            py += mix * (interpolateGrid(db.dy, j, stride, u, v) - dpy);
            pz += mix * (interpolateGrid(db.dz, j, stride, u, v) - dpz);
            dmg = Math.max(dmg, interpolateGrid(db.damage, j, stride, u, v));
            scr = Math.max(scr, interpolateGrid(db.scrape, j, stride, u, v));
            foldAt(db,i,entry.partKey,fold);
            if (entry.crease) entry.crease.array[i] = mix * fold.crease;
            // Rotate the factory profile with the deformed patch. Keep the
            // raised centre stamping, grille and emblem on the same skin.
            const hood = entry.partKey === 'hood';
            const profile = hood ? db.hArr[i] - interpolateGrid(db.restHeight, j, stride, u, v) : 0;
            const relief = mix * (fold.height + profile);
            px += fold.x*relief - ux*mix*profile;
            py += fold.y*relief - uy*mix*profile;
            pz += fold.z*relief - uz*mix*profile;
          }

          const idx3 = i * 3;
          const rnx = rNorm[idx3], rny = rNorm[idx3 + 1], rnz = rNorm[idx3 + 2];
          let onx = lx * rnx + ux * rny + fx * rnz;
          let ony = ly * rnx + uy * rny + fy * rnz;
          let onz = lz * rnx + uz * rny + fz * rnz;

          if (dmg > maxDamage) maxDamage = dmg;
          if (dmg > 0.06) {
            const dentStrength = Math.min(1, (dmg - 0.06) * 1.4);
            const bv = bArr[i] * dentStrength * bAmp * (db ? 0.32 : 1);
            px += onx * bv;
            py += ony * bv;
            pz += onz * bv;

            const edx = px - obb.cx, edy = py - obb.cy, edz = pz - obb.cz;
            const ex = edx * obb.lx + edy * obb.ly + edz * obb.lz;
            const ey = edx * obb.ux + edy * obb.uy + edz * obb.uz;
            const ez = edx * obb.fx + edy * obb.fy + edz * obb.fz;
            if (entry.partKey === 'hood') {
              // Wrap the lip around the upper front corner of the engine.
              // A continuous tangent avoids flipping between box faces.
              const angle = THREE.MathUtils.smoothstep(rz + ref.z, 1.21, 2.04) * Math.PI / 2;
              const top = Math.cos(angle), nose = Math.sin(angle);
              // Retain some depth between adjacent rows of sheet metal.
              const ripple = blend ? fold.height * 0.65 : 0;
              const inset = (0.277 - ey)*top + (0.465 - ez)*nose - 0.075*(top + nose - 1) + ripple;
              const contact = 1 - THREE.MathUtils.smoothstep(Math.abs(ex), 0.45, 0.68);
              const push = 0.84 * Math.max(0, inset) * contact * Math.min(1, dentStrength * 6);
              px += push * (obb.ux * top + obb.fx * nose);
              py += push * (obb.uy * top + obb.fy * nose);
              pz += push * (obb.uz * top + obb.fz * nose);
            } else if (Math.abs(ex) < obb.hx && Math.abs(ey) < obb.hy && Math.abs(ez) < obb.hz) {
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

            point.x = px; point.y = py; point.z = pz;
            const overTread = entry.partKey === 'frontBumper' || (rz+ref.z > 1.67 && ry+ref.y < 0.66);
            if (wheelL) clearWheel(point, wheelL, overTread);
            if (wheelR) clearWheel(point, wheelR, overTread);
            px = point.x; py = point.y; pz = point.z;
          }

          posArr[idx3]     = px;
          posArr[idx3 + 1] = py;
          posArr[idx3 + 2] = pz;
          normArr[idx3]     = onx;
          normArr[idx3 + 1] = ony;
          normArr[idx3 + 2] = onz;
          dmgArr[i]         = dmg;
          scrArr[i]         = scr;
        }
        posAttr.needsUpdate = true;
        normAttr.needsUpdate = true;
        dmgAttr.needsUpdate = true;
        scrAttr.needsUpdate = true;
      }
      if (maxDamage > 0.04 && !entry.isGlass) {
        entry.normalScratch ??= new Float32Array(normArr.length);
        shadeFolds(entry.base, dmgArr, entry.normalScratch);
      }
      if (partState && entry.mesh.material === this.paintMaterial) {
        entry.crease.needsUpdate = true;
        updateFractures(entry, partState.fractures, this.car);
        updateShell(entry, this.sheetMaterials);
      }
    }

    supportLoosePanels(this.skinnedMeshes, this.car.parts, world);

    // 3. Update Undercarriage, Wheelhouse Liners, B-Pillars & Deploying SRS Airbags
    const basisMat = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(lx, ly, lz),
      new THREE.Vector3(ux, uy, uz),
      new THREE.Vector3(fx, fy, fz)
    );
    const basisQuat = new THREE.Quaternion().setFromRotationMatrix(basisMat);
    const refPos = new THREE.Vector3(
      orig.x - (lx * ref.x + ux * ref.y + fx * ref.z),
      orig.y - (ly * ref.x + uy * ref.y + fy * ref.z),
      orig.z - (lz * ref.x + uz * ref.y + fz * ref.z)
    );
    this.chassisDetailGroup.position.copy(refPos);
    this.chassisDetailGroup.quaternion.copy(basisQuat);

    if (this.car.airbagsDeployed && this.xrayMode === 0) {
      this.airbagGroup.visible = true;
      const age = Math.max(0, this.car.elapsedTime - this.car.airbagDeployTime);
      const inflate = age < 0.065 ? (age / 0.065) * 1.08 : Math.max(0.88, 1.08 - (age - 0.065) * 0.14);
      for (let k = 0; k < this.airbagMeshes.length; k++) {
        const bs = this.airbagBaseScales[k];
        this.airbagMeshes[k].scale.set(bs.x * inflate, bs.y * inflate, bs.z * inflate);
      }
    } else {
      this.airbagGroup.visible = false;
    }

    // 4. Update 4 Wheels, Tire Load Squash / Deflation, Thermal Brake Glow & Radial Spin Motion Blur
    const spinMode = this.showcaseOverrides.wheelSpinMode;
    if (spinMode !== 'none') {
      this.showcaseSpinAngle += dt * (spinMode === 'rear' ? 42 : 34);
    }

    const tires = this.tireSets[this.car.wornTires ? 1 : 0];
    let maxWheelAngVel = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.car.wheels[i];
      const wg = this.wheelGroups[i];
      wg.tire.material = tires.material;

      const load = w.grounded && !w.detached ? w.compression * 0.045 : 0;
      wg.pivot.position.set(w.node.x, w.node.y - load * 0.28, w.node.z);
      wg.squash.scale.set(1, 1 - load, 1);
      for (const mesh of wg.spin.children) if (mesh.userData.isRim) dentRim(mesh, w);

      if (!w.detached) {
        wg.pivot.quaternion.copy(basisQuat);
        wg.pivot.rotateY(w.steerAngle);
        wg.pivot.rotateZ(w.camberBend);
        const extraSpin = (spinMode === 'all' || (spinMode === 'rear' && i >= 2)) ? this.showcaseSpinAngle : 0;
        wg.spin.rotation.x = w.spinAngle + extraSpin;
      } else {
        wg.spin.rotation.x += Math.hypot(w.node.vx, w.node.vz) * dt * 2.5;
        wg.pivot.rotation.z += dt * 1.4 * w.side;
      }

      wg.tire.rotation.x = wg.spin.rotation.x;
      flattenTire(wg.tire, tires.geometry[i % 2], w);
      const effAngVel = spinMode !== 'none' ? 45 : Math.abs(w.angularVel || 0);
      if (effAngVel > maxWheelAngVel) maxWheelAngVel = effAngVel;

      if (this.rotorMaterials[i]) {
        this.rotorMaterials[i].emissiveIntensity = Math.pow(w.brakeHeat || 0, 1.8) * 3.2;
      }

      this.vfx.emitWheelFX(i, w, world);
    }

    const blurAmt = this.motionBlurEnabled ? Math.min(1.0, Math.max(0, (maxWheelAngVel - 16) / 58)) : 0.0;
    for (const u of this.wheelBlurUniforms) u.value = blurAmt;

    // 4b. Ground Contact Shadows (tucked strictly inside splitter & diffuser footprint!)
    const groundUnderCar = world.getGroundHeight(orig.x, orig.z);
    const clearance = Math.max(0, orig.y - groundUnderCar - 0.28);
    const bodyAoFade = Math.max(0, 1 - clearance * 1.25);
    this.bodyContactShadow.position.set(
      orig.x - fx * 0.08,
      groundUnderCar + 0.011,
      orig.z - fz * 0.08
    );
    this.contactNormal.copy(world.getGroundNormal(orig.x, orig.z));
    this.bodyContactShadow.quaternion.setFromUnitVectors(this.groundUp, this.contactNormal);
    this.bodyContactShadow.rotateY(Math.atan2(fx, fz));
    this.bodyContactShadow.material.opacity = 0.86 * bodyAoFade;
    const stretch = 1 + clearance * 0.22;
    this.bodyContactShadow.scale.set(stretch, 1, stretch);

    for (let i = 0; i < 4; i++) {
      const w = this.car.wheels[i];
      const ts = this.tireContactShadows[i];
      const wgY = world.getGroundHeight(w.node.x, w.node.z);
      const wheelLift = Math.max(0, w.node.y - wgY - w.radius);
      ts.position.set(w.node.x, wgY + 0.013, w.node.z);
      this.contactNormal.copy(world.getGroundNormal(w.node.x, w.node.z));
      ts.quaternion.setFromUnitVectors(this.groundUp, this.contactNormal);
      ts.rotateY(Math.atan2(fx, fz) + (w.detached ? 0 : w.steerAngle));
      const lift = Math.min(1, wheelLift / 0.26);
      ts.scale.set(1 + lift, 1, 1 + lift);
      ts.material.opacity = 0.96 * (1 - lift) ** 2;
    }

    // 5. Zone-Separated Laminated vs Tempered Glass & Dual-Layer Lighting (always restore visibility cleanly on car.reset!)
    if (this.car.windshieldShattered) {
      this.windshieldUniforms.uFracture.value = Math.min(1.0, this.windshieldUniforms.uFracture.value + dt * 8.0);
      const imp = this.car.windshieldImpactLocal;
      this.windshieldUniforms.uImpactCenter.value.set(imp.x, imp.y, imp.z);
    } else {
      this.windshieldUniforms.uFracture.value = 0.0;
    }
    if (this.car.rearGlassShattered) {
      this.rearGlassUniforms.uFracture.value = Math.min(1.0, this.rearGlassUniforms.uFracture.value + dt * 8.0);
    } else {
      this.rearGlassUniforms.uFracture.value = 0.0;
    }
    const showGlass = this.xrayMode !== 2;
    for (const s of this.sideGlassLeftEntries) s.mesh.visible = showGlass && !this.car.sideGlassLeftShattered;
    for (const s of this.sideGlassRightEntries) s.mesh.visible = showGlass && !this.car.sideGlassRightShattered;

    const forceLights = this.showcaseOverrides.forceLights;
    const isBraking = this.car.brake > 0.1;
    for (const bm of this.brakeLightMaterials) {
      bm.emissiveIntensity = isBraking ? 3.5 : bm === this.centerStop ? 0 : (forceLights ? 1.2 : 0.32);
    }
    updateHeadlamps(this.headlamps, this.car, forceLights, this.xrayMode);

    this.brakeGlowLight.intensity = isBraking ? 1.15 : (forceLights ? 0.18 : 0);
    this.brakeGlowLight.position.set(
      basis.pos.x - fx * 2.95,
      Math.max(0.32, basis.pos.y - 0.18),
      basis.pos.z - fz * 2.95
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
