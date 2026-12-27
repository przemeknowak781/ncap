import * as THREE from 'three';
import { RoundedBoxGeometry } from '../../vendor/jsm/geometries/RoundedBoxGeometry.js';
import { createWetReflector } from './WetReflector.js?v=22';

// Photorealistic PBR Test Track & Scenario World Builder
// Uses real CC0 Poly Haven PBR Asphalt (asphalt_02) and Concrete (concrete_floor_02) Diffuse/Normal/Roughness maps,
// mirror-like HDR-reflective wet/aquaplaning surfaces with animated ripples, Euro NCAP barriers & dynamic cones.

function loadPbrSet(basePath, repeatX, repeatY) {
  const loader = new THREE.TextureLoader();
  const setup = (tex, isSRGB) => {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 16;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  return {
    map: setup(loader.load(`${basePath}/diffuse.jpg`), true),
    normalMap: setup(loader.load(`${basePath}/normal.jpg`), false),
    roughnessMap: setup(loader.load(`${basePath}/roughness.jpg`), false),
  };
}

function createWaterRippleNormalMap() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const dx = Math.cos(u * 4 + v * 2) * 0.4 + Math.cos(u * 9 - v * 5) * 0.25;
      const dy = Math.sin(v * 5 + u * 3) * 0.4 + Math.sin(v * 10 + u * 4) * 0.25;
      const idx = (y * size + x) * 4;
      d[idx]     = Math.floor((dx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.floor((dy * 0.5 + 0.5) * 255);
      d[idx + 2] = 255;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 22);
  return tex;
}

function createHazardBarrierTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Weathered poured concrete upper face + crisp Euro NCAP yellow/black lower hazard skirt
  ctx.fillStyle = '#adb5c2';
  ctx.fillRect(0, 0, 512, 256);

  // Subtle concrete formwork panel joints & rain streaks
  ctx.strokeStyle = 'rgba(55, 65, 81, 0.32)';
  ctx.lineWidth = 2;
  for (let x = 128; x < 512; x += 128) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 200); ctx.stroke();
  }
  for (let i = 0; i < 3200; i++) {
    const v = 135 + Math.floor(Math.random() * 55);
    ctx.fillStyle = `rgba(${v}, ${v + 3}, ${v + 7}, ${Math.random() * 0.18})`;
    ctx.fillRect(Math.random() * 512, Math.random() * 204, 3, 3);
  }
  // Dark rubber tire-scuff marks near mid/lower impact zone
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = `rgba(24, 28, 36, ${0.08 + Math.random() * 0.16})`;
    ctx.fillRect(Math.random() * 480, 118 + Math.random() * 75, 20 + Math.random() * 46, 3 + Math.random() * 6);
  }

  // Lower 22% hazard chevron skirt
  ctx.fillStyle = '#d99b08';
  ctx.fillRect(0, 198, 512, 58);
  ctx.fillStyle = '#141923';
  for (let i = -128; i < 640; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 198);
    ctx.lineTo(i + 24, 198);
    ctx.lineTo(i + 24 + 44, 256);
    ctx.lineTo(i + 44, 256);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOdbHoneycombTextures() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  const nc = document.createElement('canvas');
  nc.width = 512;
  nc.height = 256;
  const nctx = nc.getContext('2d');

  // Brushed raw aluminum honeycomb matrix (#cbd5e1)
  ctx.fillStyle = '#c4cedb';
  ctx.fillRect(0, 0, 512, 256);
  nctx.fillStyle = 'rgb(128,128,255)';
  nctx.fillRect(0, 0, 512, 256);

  // Fine hexagonal aluminum honeycomb cell mesh
  const dx = 10;
  const dy = 9;
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.4;
  nctx.strokeStyle = 'rgb(92,92,220)';
  nctx.lineWidth = 1.8;
  for (let y = 16; y < 240; y += dy) {
    const off = (Math.floor(y / dy) % 2) * (dx * 0.5);
    for (let x = 16 + off; x < 496; x += dx) {
      ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
      nctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
    }
  }

  // Outer yellow/black Euro NCAP calibration frame + 4 black/yellow fiducial crash-test targets
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 498, 242);
  ctx.strokeStyle = '#111827';
  ctx.setLineDash([22, 22]);
  ctx.strokeRect(7, 7, 498, 242);
  ctx.setLineDash([]);

  const drawFiducial = (fx, fy) => {
    ctx.beginPath(); ctx.arc(fx, fy, 15, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15'; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#0f172a'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.arc(fx, fy, 15, 0, Math.PI * 0.5); ctx.closePath();
    ctx.fillStyle = '#0f172a'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.arc(fx, fy, 15, Math.PI, Math.PI * 1.5); ctx.closePath();
    ctx.fill();
  };
  drawFiducial(44, 44);
  drawFiducial(468, 44);
  drawFiducial(44, 212);
  drawFiducial(468, 212);

  // Subtle stencil label on ODB face
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.font = 'bold 20px "SF Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('EURO NCAP · ODB AL-HONEYCOMB 650 kPa', 256, 134);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normalMap = new THREE.CanvasTexture(nc);
  normalMap.anisotropy = 8;
  return { map, normalMap };
}

function createRollupDoorTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#262f3d';
  ctx.fillRect(0, 0, 256, 256);
  // Horizontal corrugated steel slats
  for (let y = 0; y < 244; y += 12) {
    ctx.fillStyle = '#323d4f';
    ctx.fillRect(4, y + 1, 248, 5);
    ctx.fillStyle = '#141a24';
    ctx.fillRect(4, y + 9, 248, 3);
  }
  // Vision window strip at eye level
  ctx.fillStyle = '#0c1624';
  ctx.fillRect(18, 92, 220, 32);
  for (let x = 24; x < 228; x += 52) {
    const g = ctx.createLinearGradient(x, 94, x + 42, 122);
    g.addColorStop(0, '#3b526b');
    g.addColorStop(1, '#172536');
    ctx.fillStyle = g;
    ctx.fillRect(x, 96, 42, 24);
  }
  // Bottom yellow/black threshold seal
  ctx.fillStyle = '#d99b08';
  ctx.fillRect(0, 244, 256, 12);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createSpruceFoliageTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  // Layered organic spruce/pine needle clusters with feathered alpha edges
  let s = 4242;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };

  for (let i = 0; i < 420; i++) {
    const cx = 16 + rnd() * 224;
    const cy = 12 + rnd() * 218;
    // Feathered irregular skirt along bottom edge for real conifer branch droop!
    const maxY = 196 + Math.sin(cx * 0.14) * 26 + Math.cos(cx * 0.37) * 18;
    if (cy > maxY) continue;

    const shade = 0.65 + rnd() * 0.55;
    const r = Math.floor(26 * shade);
    const g = Math.floor(54 * shade);
    const b = Math.floor(30 * shade);
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.94)`;
    ctx.lineWidth = 2.4;

    // Radiating pine needle fan
    const twigs = 7;
    const baseAng = Math.PI * 0.5 + (rnd() - 0.5) * 1.1;
    for (let t = 0; t < twigs; t++) {
      const a = baseAng + (t / (twigs - 1) - 0.5) * 1.45;
      const len = 10 + rnd() * 14;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createSteelPoleTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Brushed galvanized structural steel upper column
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0.0, '#9aa5b4');
  grad.addColorStop(0.5, '#cbd5e1');
  grad.addColorStop(1.0, '#9aa5b4');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);

  // Fine horizontal lathe brushing lines (NO boxy grey scuff rectangles!)
  for (let y = 0; y < 390; y += 2) {
    ctx.fillStyle = `rgba(51, 65, 85, ${0.03 + Math.random() * 0.05})`;
    ctx.fillRect(0, y, 256, 1);
  }

  // Lower 24% Euro NCAP high-visibility yellow/black diagonal hazard sleeve
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 390, 256, 122);
  ctx.fillStyle = '#111827';
  for (let i = -128; i < 384; i += 36) {
    ctx.beginPath();
    ctx.moveTo(i, 390);
    ctx.lineTo(i + 18, 390);
    ctx.lineTo(i + 18 + 72, 512);
    ctx.lineTo(i + 72, 512);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 386, 256, 5);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSignTexture(text, bg = '#0f172a', fg = '#f8fafc', accent = '#38bdf8') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 116);
  ctx.fillStyle = fg;
  ctx.font = 'bold 50px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WorldBuilder {
  constructor(scene) {
    this.scene = scene;
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    // Load real CC0 Poly Haven PBR texture sets
    this.asphaltPbr = loadPbrSet('./assets/pbr/asphalt', 64, 64);
    this.concretePbr = loadPbrSet('./assets/pbr/concrete', 4, 2);
    this.waterNormalTex = createWaterRippleNormalMap();
    this.hazardTex = createHazardBarrierTexture();
    this.odbTex = createOdbHoneycombTextures();
    this.steelPoleTex = createSteelPoleTexture();

    this.surfaceZones = [];
    this.boxes = [];
    this.cylinders = [];
    this.bumps = [];
    this.ramps = [];
    this.cones = [];
    this.animatedWaterMats = [];
    this.wetReflectors = [];
    this.floodlightLampMat = null;
    this.simClock = 0;

    this._buildBaseGround();
  }

  _buildBaseGround() {
    // High-detail CC0 PBR Asphalt proving ground!
    const groundGeom = new THREE.PlaneGeometry(520, 520);
    groundGeom.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.asphaltPbr.map,
      normalMap: this.asphaltPbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.asphaltPbr.roughnessMap,
      roughness: 0.92,
      metalness: 0.04,
      color: 0xb8bec8, // natural weathered asphalt tone under daylight HDRI
    });
    const ground = new THREE.Mesh(groundGeom, groundMat);
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Sunlit European countryside grass apron around proving ground
    const grassGeom = new THREE.RingGeometry(175, 720, 64);
    grassGeom.rotateX(-Math.PI / 2);
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x324b2e, roughness: 0.96, metalness: 0.0 });
    const grass = new THREE.Mesh(grassGeom, grassMat);
    grass.position.y = -0.05;
    this.scene.add(grass);

    this._buildProvingGroundEnvironment();
  }

  _buildProvingGroundEnvironment() {
    const envGroup = new THREE.Group();
    this.scene.add(envGroup);

    // 1. Modern Euro NCAP Telemetry & Crash-Lab Pavilion (background right-rear, framing shots naturally!)
    const wallMat = new THREE.MeshStandardMaterial({
      map: this.concretePbr.map,
      normalMap: this.concretePbr.normalMap,
      roughness: 0.85,
      metalness: 0.05,
      color: 0xcbd5e1,
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x181e28, metalness: 0.55, roughness: 0.35 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0e1d30,
      metalness: 0.25,
      roughness: 0.06,
      clearcoat: 1.0,
      envMapIntensity: 1.8,
    });
    const accentOrangeMat = new THREE.MeshStandardMaterial({ color: 0xd94816, roughness: 0.4, metalness: 0.15 });

    const garage = new THREE.Group();
    garage.position.set(-44, 0, 26);
    const mainHall = new THREE.Mesh(new THREE.BoxGeometry(22, 8.2, 54), wallMat);
    mainHall.position.set(0, 4.1, 0);
    mainHall.receiveShadow = true;
    garage.add(mainHall);

    const roofCanopy = new THREE.Mesh(new THREE.BoxGeometry(27, 0.7, 56), darkTrimMat);
    roofCanopy.position.set(2.2, 8.4, 0);
    garage.add(roofCanopy);

    const orangeStripe = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.55, 55.6), accentOrangeMat);
    orangeStripe.position.set(15.65, 8.4, 0);
    garage.add(orangeStripe);

    const windowBand = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.0, 46), glassMat);
    windowBand.position.set(11.12, 5.4, 0);
    garage.add(windowBand);

    // Warm subtly lit Crash-Lab Telemetry Interior visible behind the glass curtain wall
    const interiorGlowMat = new THREE.MeshStandardMaterial({
      color: 0x2c241b,
      emissive: 0xffcf96,
      emissiveIntensity: 0.28,
      roughness: 0.9,
    });
    const interiorBackdrop = new THREE.Mesh(new THREE.PlaneGeometry(45.2, 2.8), interiorGlowMat);
    interiorBackdrop.rotation.y = Math.PI / 2;
    interiorBackdrop.position.set(10.65, 5.4, 0);
    garage.add(interiorBackdrop);

    // Vertical aluminum window mullions & structural steel H-beam columns
    const mullionGeom = new THREE.BoxGeometry(0.36, 3.1, 0.12);
    for (let mz = -22; mz <= 22; mz += 2.75) {
      const mul = new THREE.Mesh(mullionGeom, darkTrimMat);
      mul.position.set(11.15, 5.4, mz);
      garage.add(mul);
    }
    const colGeom = new THREE.BoxGeometry(0.55, 8.3, 0.55);
    for (let cz = -24; cz <= 24; cz += 12) {
      const col = new THREE.Mesh(colGeom, darkTrimMat);
      col.position.set(11.18, 4.15, cz);
      col.castShadow = true;
      garage.add(col);
    }

    // 4 Sectional Ribbed Steel Roll-Up Crash-Lab Garage Bays (never flat #000000 boxes!)
    const bayDoorMat = new THREE.MeshStandardMaterial({
      map: createRollupDoorTexture(),
      metalness: 0.48,
      roughness: 0.44,
    });
    for (let b = -18; b <= 18; b += 12) {
      const bayDoor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 3.6, 6.4), bayDoorMat);
      bayDoor.position.set(11.08, 1.8, b);
      bayDoor.receiveShadow = true;
      garage.add(bayDoor);
    }
    envGroup.add(garage);

    // 2. Motorsport Timing / Observation Tower on far right (+X)
    const tower = new THREE.Group();
    tower.position.set(46, 0, 32);
    const towerCore = new THREE.Mesh(new THREE.BoxGeometry(11, 12, 16), wallMat);
    towerCore.position.y = 6;
    tower.add(towerCore);
    const obsDeck = new THREE.Mesh(new THREE.BoxGeometry(13, 3.2, 18), glassMat);
    obsDeck.position.y = 11.4;
    tower.add(obsDeck);
    const obsRoof = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.6, 19.5), darkTrimMat);
    obsRoof.position.y = 13.3;
    tower.add(obsRoof);
    envGroup.add(tower);

    // 3. 8 Tall Motorsport Floodlight Gantry Towers with HDR Emissive Lamp Banks
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.32 });
    this.floodlightLampMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.0, 0.96, 0.90),
      toneMapped: false,
    });
    const poleGeom = new THREE.CylinderGeometry(0.18, 0.34, 18.5, 8);
    const headGeom = new THREE.BoxGeometry(3.2, 0.95, 0.55);
    const lampGeom = new THREE.PlaneGeometry(2.8, 0.68);
    const towerCoords = [
      [-26, -24], [26, -24],
      [-26,  14], [26,  14],
      [-26,  54], [26,  54],
      [-26,  94], [26,  94],
    ];
    for (const [tx, tz] of towerCoords) {
      const g = new THREE.Group();
      g.position.set(tx, 0, tz);
      const pole = new THREE.Mesh(poleGeom, poleMat);
      pole.position.y = 9.25;
      g.add(pole);
      const head = new THREE.Mesh(headGeom, darkTrimMat);
      head.position.set(0, 18.4, 0);
      head.rotation.y = tx < 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
      g.add(head);
      const lamp = new THREE.Mesh(lampGeom, this.floodlightLampMat);
      lamp.position.set(0, 0, 0.29);
      head.add(lamp);
      envGroup.add(g);
    }

    // 4. Instanced Multi-Tiered Organic European Conifer Treeline (Alpha-Tested Spruce Needle Foliage!)
    const treeCount = 185;
    const trunkGeom = new THREE.CylinderGeometry(0.24, 0.42, 4.6, 6);
    trunkGeom.translate(0, 2.3, 0);

    const makeOrganicSpruceTier = (radius, height, yOffset) => {
      const g = new THREE.ConeGeometry(radius, height, 11, 2, true);
      const pos = g.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        const vx = pos.getX(vi);
        const vy = pos.getY(vi);
        const vz = pos.getZ(vi);
        const r = Math.hypot(vx, vz);
        if (r > 0.15) {
          const ang = Math.atan2(vz, vx);
          const wave = 1.0 + 0.16 * Math.sin(ang * 5.0 + vy) + 0.09 * Math.cos(ang * 8.0);
          pos.setX(vi, vx * wave);
          pos.setZ(vi, vz * wave);
          pos.setY(vi, vy - 0.25 * Math.sin(ang * 5.0) * (r / radius));
        }
      }
      g.computeVertexNormals();
      g.translate(0, yOffset, 0);
      return g;
    };

    const tier1Geom = makeOrganicSpruceTier(4.3, 6.8, 5.8);
    const tier2Geom = makeOrganicSpruceTier(3.4, 6.0, 9.0);
    const tier3Geom = makeOrganicSpruceTier(2.3, 5.2, 11.9);
    const tier4Geom = makeOrganicSpruceTier(1.3, 4.0, 14.3);

    const spruceTex = createSpruceFoliageTexture();
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2e2118, roughness: 0.96 });
    const crownMat = new THREE.MeshStandardMaterial({
      map: spruceTex,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.0,
    });

    const trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, treeCount);
    const tier1 = new THREE.InstancedMesh(tier1Geom, crownMat, treeCount);
    const tier2 = new THREE.InstancedMesh(tier2Geom, crownMat, treeCount);
    const tier3 = new THREE.InstancedMesh(tier3Geom, crownMat, treeCount);
    const tier4 = new THREE.InstancedMesh(tier4Geom, crownMat, treeCount);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let seed = 1337;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    for (let i = 0; i < treeCount; i++) {
      const angle = (i / treeCount) * Math.PI * 2 + (rand() - 0.5) * 0.04;
      const dist = 152 + rand() * 68;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist + 25;
      const sc = 0.85 + rand() * 0.92;
      dummy.position.set(x, -0.05, z);
      dummy.rotation.set((rand() - 0.5) * 0.04, rand() * Math.PI * 2, (rand() - 0.5) * 0.04);
      dummy.scale.set(sc, sc * (0.85 + rand() * 0.35), sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      tier1.setMatrixAt(i, dummy.matrix);
      dummy.rotation.y += 0.55;
      dummy.updateMatrix();
      tier2.setMatrixAt(i, dummy.matrix);
      dummy.rotation.y += 0.65;
      dummy.updateMatrix();
      tier3.setMatrixAt(i, dummy.matrix);
      dummy.rotation.y += 0.55;
      dummy.updateMatrix();
      tier4.setMatrixAt(i, dummy.matrix);

      // Rich natural dark European pine/spruce variation (never neon mint!)
      const gBase = 0.42 + rand() * 0.24;
      col.setRGB(gBase * 0.52, gBase * 0.76, gBase * 0.50);
      tier1.setColorAt(i, col);
      col.setRGB(gBase * 0.58, gBase * 0.86, gBase * 0.55);
      tier2.setColorAt(i, col);
      col.setRGB(gBase * 0.64, gBase * 0.95, gBase * 0.60);
      tier3.setColorAt(i, col);
      col.setRGB(gBase * 0.70, gBase * 1.02, gBase * 0.64);
      tier4.setColorAt(i, col);
    }
    for (const m of [trunks, tier1, tier2, tier3, tier4]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    envGroup.add(trunks, tier1, tier2, tier3, tier4);

    // 5. Distant Rolling Countryside Hills Ring (subtle natural horizon silhouette)
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x2a3b2c, roughness: 0.98, metalness: 0.0 });
    const hillGeom = new THREE.ConeGeometry(46, 16, 8);
    const hills = new THREE.InstancedMesh(hillGeom, hillMat, 28);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = 240 + rand() * 55;
      dummy.position.set(Math.cos(a) * r, 5.5, Math.sin(a) * r + 20);
      dummy.rotation.set(0, rand() * 3, 0);
      dummy.scale.set(1.4 + rand() * 1.4, 0.65 + rand() * 0.85, 1.0 + rand() * 0.8);
      dummy.updateMatrix();
      hills.setMatrixAt(i, dummy.matrix);
    }
    hills.instanceMatrix.needsUpdate = true;
    envGroup.add(hills);
  }

  setNightFloodlights(intensity) {
    if (!this.floodlightLampMat) return;
    const v = 0.85 + intensity * 3.8;
    this.floodlightLampMat.color.setRGB(v * 1.0, v * 0.94, v * 0.82);
  }

  clearScenario() {
    while (this.worldGroup.children.length > 0) {
      const ch = this.worldGroup.children.pop();
      if (ch.isReflector && ch.dispose) ch.dispose();
      if (ch.geometry) ch.geometry.dispose();
    }
    this.surfaceZones = [];
    this.boxes = [];
    this.cylinders = [];
    this.bumps = [];
    this.ramps = [];
    this.cones = [];
    this.animatedWaterMats = [];
    this.wetReflectors = [];
  }

  addSurfaceZone(xMin, xMax, zMin, zMax, type, mu, label, visualColor, opacity = 0.72, roughness = 0.15) {
    this.surfaceZones.push({ xMin, xMax, zMin, zMax, type, mu, label });

    const w = xMax - xMin;
    const l = zMax - zMin;

    // Real-time rippled planar HDR reflection modulated by underlying PBR asphalt aggregate!
    if (type === 'water') {
      const refl = createWetReflector(w, l, {
        textureWidth: 640,
        textureHeight: 640,
        color: 0x091624,
        wetness: 0.90,
        rippleStrength: 0.012,
        edgeFade: 0.11,
        asphaltNormal: this.asphaltPbr.normalMap,
        asphaltRough: this.asphaltPbr.roughnessMap,
      });
      refl.position.set((xMin + xMax) * 0.5, 0.017, (zMin + zMax) * 0.5);
      this.worldGroup.add(refl);
      this.wetReflectors.push(refl);
      return;
    }

    const geom = new THREE.PlaneGeometry(w, l);
    geom.rotateX(-Math.PI / 2);

    let mat;
    if (type === 'wet') {
      // Mirror-like HDR-reflective wet road reflecting the real Poly Haven sky!
      mat = new THREE.MeshPhysicalMaterial({
        color: 0x182230,
        roughness: 0.14,
        metalness: 0.10,
        clearcoat: 1.0,
        clearcoatRoughness: 0.07,
        normalMap: this.waterNormalTex,
        normalScale: new THREE.Vector2(0.09, 0.09),
        envMapIntensity: 1.85,
        transparent: true,
        opacity: 0.54,
      });
      this.animatedWaterMats.push(mat);
    } else if (type === 'ice') {
      mat = new THREE.MeshPhysicalMaterial({
        color: 0xd8f3ff,
        roughness: 0.08,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 2.0,
        transparent: true,
        opacity: 0.56,
      });
    } else {
      mat = new THREE.MeshStandardMaterial({
        color: visualColor,
        roughness,
        metalness: 0.05,
        transparent: true,
        opacity,
      });
    }

    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set((xMin + xMax) * 0.5, 0.015, (zMin + zMax) * 0.5);
    mesh.receiveShadow = true;
    this.worldGroup.add(mesh);
  }

  addRoadMarkings(xCenter, zStart, zEnd, width = 9.0, includeCenterDash = true) {
    const len = zEnd - zStart;
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65, metalness: 0.0 });

    for (const side of [-1, 1]) {
      const g = new THREE.PlaneGeometry(0.18, len);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, lineMat);
      m.position.set(xCenter + side * (width * 0.5), 0.022, (zStart + zEnd) * 0.5);
      m.receiveShadow = true;
      this.worldGroup.add(m);
    }

    if (includeCenterDash) {
      for (let z = zStart + 2; z < zEnd - 2; z += 6) {
        const g = new THREE.PlaneGeometry(0.16, 3.0);
        g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, lineMat);
        m.position.set(xCenter, 0.022, z + 1.5);
        m.receiveShadow = true;
        this.worldGroup.add(m);
      }
    }
  }

  addBrakingLine(xMin, xMax, z, text = 'HAMUJ!') {
    const w = xMax - xMin;
    const g = new THREE.PlaneGeometry(w, 0.7);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    m.position.set((xMin + xMax) * 0.5, 0.026, z);
    this.worldGroup.add(m);

    this.addSignboard(xMax + 1.6, z, text, '#7f1d1d', '#ffffff', '#ef4444');
    this.addSignboard(xMin - 1.6, z, text, '#7f1d1d', '#ffffff', '#ef4444');
  }

  addSignboard(x, z, label, bg = '#0f172a', fg = '#f8fafc', accent = '#38bdf8') {
    const group = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 2.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.35 })
    );
    pole.position.y = 1.1;
    pole.castShadow = true;
    group.add(pole);

    const board = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.0, 0.08),
      new THREE.MeshStandardMaterial({ map: createSignTexture(label, bg, fg, accent), roughness: 0.38, metalness: 0.1 })
    );
    board.position.y = 2.15;
    board.castShadow = true;
    group.add(board);

    group.position.set(x, 0, z);
    this.worldGroup.add(group);
  }

  addConcreteBarrier(cx, cz, sx, sy, sz, isHazard = true, kind = 'wall') {
    this.boxes.push({
      xMin: cx - sx * 0.5,
      xMax: cx + sx * 0.5,
      yMin: 0,
      yMax: sy,
      zMin: cz - sz * 0.5,
      zMax: cz + sz * 0.5,
      kind,
      restitution: 0.08,
    });

    const group = new THREE.Group();
    group.position.set(cx, 0, cz);

    // 1. Beveled Reinforced Concrete Reaction Block (catches real specular chamfer highlights!)
    const bevelRadius = Math.min(0.065, sx * 0.08, sy * 0.08, sz * 0.08);
    const geom = new RoundedBoxGeometry(sx, sy, sz, 2, bevelRadius);
    const mat = isHazard
      ? new THREE.MeshStandardMaterial({
          map: this.hazardTex,
          normalMap: this.concretePbr.normalMap,
          normalScale: new THREE.Vector2(0.65, 0.65),
          roughnessMap: this.concretePbr.roughnessMap,
          roughness: 0.80,
          metalness: 0.05,
        })
      : new THREE.MeshStandardMaterial({
          map: this.concretePbr.map,
          normalMap: this.concretePbr.normalMap,
          normalScale: new THREE.Vector2(0.75, 0.75),
          roughnessMap: this.concretePbr.roughnessMap,
          roughness: 0.88,
          metalness: 0.04,
          color: 0xdbe2ec,
        });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.y = sy * 0.5;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // 2. Ground Contact Ambient-Occlusion Strip anchoring barrier cleanly to the asphalt
    const aoGeom = new THREE.PlaneGeometry(sx + 0.55, sz + 0.55);
    aoGeom.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      color: 0x05080f,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const aoStrip = new THREE.Mesh(aoGeom, aoMat);
    aoStrip.position.y = 0.018;
    group.add(aoStrip);

    // 3. Euro NCAP Deformable Aluminum Honeycomb ODB Face Element on frontal/offset test walls
    if (isHazard && kind === 'wall' && sz <= 4.0) {
      const odbWidth = Math.min(sx * 0.88, 3.6);
      const odbHeight = Math.min(sy * 0.62, 1.05);
      const odbDepth = 0.24;
      const odbGeom = new RoundedBoxGeometry(odbWidth, odbHeight, odbDepth, 2, 0.025);
      const odbMat = new THREE.MeshStandardMaterial({
        map: this.odbTex.map,
        normalMap: this.odbTex.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        metalness: 0.72,
        roughness: 0.34,
      });
      const odbBlock = new THREE.Mesh(odbGeom, odbMat);
      odbBlock.position.set(0, odbHeight * 0.5 + 0.14, -sz * 0.5 - odbDepth * 0.35);
      odbBlock.castShadow = true;
      odbBlock.receiveShadow = true;
      group.add(odbBlock);

      // Steel backing mounting plate between concrete block and honeycomb ODB element
      const plateGeom = new THREE.BoxGeometry(odbWidth + 0.16, odbHeight + 0.16, 0.06);
      const plateMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.32 });
      const plate = new THREE.Mesh(plateGeom, plateMat);
      plate.position.set(0, odbHeight * 0.5 + 0.14, -sz * 0.5 - 0.02);
      group.add(plate);
    }

    this.worldGroup.add(group);
    return group;
  }

  addSteelPole(x, z, radius = 0.24, height = 3.2) {
    this.cylinders.push({ x, z, radius, yMax: height, kind: 'pole' });
    const geom = new THREE.CylinderGeometry(radius, radius, height, 28);
    const mat = new THREE.MeshStandardMaterial({
      map: this.steelPoleTex,
      metalness: 0.78,
      roughness: 0.24,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(x, height * 0.5, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.worldGroup.add(mesh);
  }

  addSpeedBump(xMin, xMax, zCenter, halfLen = 0.65, height = 0.16) {
    this.bumps.push({ xMin, xMax, zCenter, halfLen, height });
    const w = xMax - xMin;
    const geom = new THREE.CylinderGeometry(height, height, w, 14, 1, false, 0, Math.PI);
    geom.rotateZ(Math.PI / 2);
    geom.scale(1, 1, halfLen / height);
    const mat = new THREE.MeshStandardMaterial({ map: this.hazardTex, roughness: 0.72 });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set((xMin + xMax) * 0.5, 0, zCenter);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.worldGroup.add(mesh);
  }

  addRamp(xMin, xMax, zStart, zEnd, height = 1.25) {
    this.ramps.push({ xMin, xMax, zStart, zEnd, height });
    const w = xMax - xMin;
    const l = zEnd - zStart;

    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(l, 0);
    shape.lineTo(l, height);
    shape.closePath();

    const extrude = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
    extrude.rotateY(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      map: this.concretePbr.map,
      normalMap: this.concretePbr.normalMap,
      roughness: 0.82,
      metalness: 0.08,
    });
    const mesh = new THREE.Mesh(extrude, mat);
    mesh.position.set(xMax, 0, zStart);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.worldGroup.add(mesh);

    const lip = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.12, 0.35),
      new THREE.MeshStandardMaterial({ map: this.hazardTex })
    );
    lip.position.set((xMin + xMax) * 0.5, height - 0.04, zEnd - 0.17);
    this.worldGroup.add(lip);
  }

  addCone(x, z) {
    const group = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.06, 0.38),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 })
    );
    base.position.y = 0.03;
    group.add(base);

    const body = new THREE.Mesh(
      new THREE.ConeGeometry(0.16, 0.68, 14),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42 })
    );
    body.position.y = 0.38;
    body.castShadow = true;
    group.add(body);

    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.125, 0.15, 14),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x334155, roughness: 0.25 })
    );
    stripe.position.y = 0.42;
    group.add(stripe);

    group.position.set(x, 0, z);
    this.worldGroup.add(group);

    this.cones.push({
      mesh: group,
      x, y: 0, z,
      vx: 0, vy: 0, vz: 0,
      rx: 0, rz: 0,
      vrx: 0, vrz: 0,
      knocked: false,
    });
  }

  // --- PHYSICS QUERIES ---

  getGroundHeight(x, z) {
    let h = 0;

    for (let i = 0; i < this.bumps.length; i++) {
      const b = this.bumps[i];
      if (x >= b.xMin && x <= b.xMax) {
        const dz = Math.abs(z - b.zCenter);
        if (dz < b.halfLen) {
          const bh = b.height * Math.cos((dz / b.halfLen) * Math.PI * 0.5);
          if (bh > h) h = bh;
        }
      }
    }

    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      if (x >= r.xMin && x <= r.xMax && z >= r.zStart && z <= r.zEnd) {
        const t = (z - r.zStart) / (r.zEnd - r.zStart);
        const rh = t * r.height;
        if (rh > h) h = rh;
      }
    }

    return h;
  }

  getGroundNormal(x, z) {
    const eps = 0.08;
    const hL = this.getGroundHeight(x - eps, z);
    const hR = this.getGroundHeight(x + eps, z);
    const hD = this.getGroundHeight(x, z - eps);
    const hU = this.getGroundHeight(x, z + eps);
    let nx = hL - hR;
    let ny = 2 * eps;
    let nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  getSurfaceAt(x, z) {
    for (let i = this.surfaceZones.length - 1; i >= 0; i--) {
      const s = this.surfaceZones[i];
      if (x >= s.xMin && x <= s.xMax && z >= s.zMin && z <= s.zMax) {
        return s;
      }
    }
    return { type: 'dry', mu: 1.02, label: 'SUCHY ASFALT' };
  }

  resolveNodeCollision(n) {
    let hit = null;

    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      const cx = Math.max(b.xMin, Math.min(n.x, b.xMax));
      const cy = Math.max(b.yMin, Math.min(n.y, b.yMax));
      const cz = Math.max(b.zMin, Math.min(n.z, b.zMax));

      const dx = n.x - cx;
      const dy = n.y - cy;
      const dz = n.z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < n.radius * n.radius) {
        let nx = 0, ny = 0, nz = 0, pen = 0;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          nx = dx / dist; ny = dy / dist; nz = dz / dist;
          pen = n.radius - dist;
        } else {
          const dXMin = Math.abs(n.x - b.xMin);
          const dXMax = Math.abs(b.xMax - n.x);
          const dZMin = Math.abs(n.z - b.zMin);
          const dZMax = Math.abs(b.zMax - n.z);
          const dYMax = Math.abs(b.yMax - n.y);
          const m = Math.min(dXMin, dXMax, dZMin, dZMax, dYMax);
          if (m === dZMin) { nz = -1; pen = dZMin + n.radius; }
          else if (m === dZMax) { nz = 1; pen = dZMax + n.radius; }
          else if (m === dXMin) { nx = -1; pen = dXMin + n.radius; }
          else if (m === dXMax) { nx = 1; pen = dXMax + n.radius; }
          else { ny = 1; pen = dYMax + n.radius; }
        }

        n.x += nx * pen;
        n.y += ny * pen;
        n.z += nz * pen;

        const vn = n.vx * nx + n.vy * ny + n.vz * nz;
        if (vn < 0) {
          const impactSpeed = -vn;
          const e = b.restitution ?? 0.08;
          n.vx -= (1 + e) * vn * nx;
          n.vy -= (1 + e) * vn * ny;
          n.vz -= (1 + e) * vn * nz;
          const tx = n.vx - (n.vx * nx + n.vy * ny + n.vz * nz) * nx;
          const ty = n.vy - (n.vx * nx + n.vy * ny + n.vz * nz) * ny;
          const tz = n.vz - (n.vx * nx + n.vy * ny + n.vz * nz) * nz;
          n.vx -= tx * 0.25; n.vy -= ty * 0.25; n.vz -= tz * 0.25;
          hit = { x: cx, y: cy, z: cz, impactSpeed, kind: b.kind };
        }
      }
    }

    for (let i = 0; i < this.cylinders.length; i++) {
      const c = this.cylinders[i];
      if (n.y - n.radius > c.yMax) continue;
      const dx = n.x - c.x;
      const dz = n.z - c.z;
      const minDist = c.radius + n.radius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist && dSq > 1e-8) {
        const dist = Math.sqrt(dSq);
        const nx = dx / dist;
        const nz = dz / dist;
        const pen = minDist - dist;
        n.x += nx * pen;
        n.z += nz * pen;
        const vn = n.vx * nx + n.vz * nz;
        if (vn < 0) {
          const impactSpeed = -vn;
          n.vx -= 1.06 * vn * nx;
          n.vz -= 1.06 * vn * nz;
          hit = { x: c.x + nx * c.radius, y: n.y, z: c.z + nz * c.radius, impactSpeed, kind: c.kind };
        }
      }
    }

    for (let i = 0; i < this.cones.length; i++) {
      const cn = this.cones[i];
      if (n.y > 0.9) continue;
      const dx = cn.x - n.x;
      const dz = cn.z - n.z;
      const dSq = dx * dx + dz * dz;
      const rSum = n.radius + 0.22;
      if (dSq < rSum * rSum && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        const spd = Math.hypot(n.vx, n.vz);
        cn.vx = n.vx * 1.15 + nx * (3 + spd * 0.35);
        cn.vy = 2.0 + spd * 0.22;
        cn.vz = n.vz * 1.15 + nz * (3 + spd * 0.35);
        cn.vrx = (Math.random() - 0.5) * 14;
        cn.vrz = (Math.random() - 0.5) * 14;
        cn.knocked = true;
      }
    }

    return hit;
  }

  updateCones(dt) {
    this.simClock += dt;
    // Animate real-time planar wet reflectors & water normal ripples
    for (let i = 0; i < this.wetReflectors.length; i++) {
      const r = this.wetReflectors[i];
      if (r.material?.uniforms?.uTime) {
        r.material.uniforms.uTime.value = this.simClock;
      }
    }
    if (this.animatedWaterMats.length > 0) {
      this.waterNormalTex.offset.x += dt * 0.04;
      this.waterNormalTex.offset.y += dt * 0.06;
    }

    for (let i = 0; i < this.cones.length; i++) {
      const cn = this.cones[i];
      if (!cn.knocked) continue;
      cn.vy -= 9.81 * dt;
      cn.x += cn.vx * dt;
      cn.y += cn.vy * dt;
      cn.z += cn.vz * dt;
      cn.rx += cn.vrx * dt;
      cn.rz += cn.vrz * dt;
      if (cn.y < 0.14) {
        cn.y = 0.14;
        cn.vy *= -0.35;
        cn.vx *= 0.85;
        cn.vz *= 0.85;
        cn.vrx *= 0.82;
        cn.vrz *= 0.82;
      }
      cn.mesh.position.set(cn.x, cn.y, cn.z);
      cn.mesh.rotation.set(cn.rx, 0, cn.rz);
    }
  }

  getKnockedConesCount() {
    let c = 0;
    for (const cn of this.cones) if (cn.knocked) c++;
    return c;
  }
}
