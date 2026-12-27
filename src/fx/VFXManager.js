import * as THREE from 'three';

// KINETIC IMPACT — VFX 2.0 Photorealistic Automotive Effects Engine (v21)
// 1. Camera-Aligned Velocity-Stretched HDR Spark Ribbons (white-hot core -> amber plasma tail,
//    low rooster-tail scrape physics + secondary micro-spark splitting on asphalt bounce!)
// 2. Sun-Lit Normal-Mapped Multi-Octave FBM Volumetric Cloud Billboards (radiator steam, V8 smoke, tire smoke, mist)
// 3. Water Splash Velocity-Stretched Droplet Arcs for wet roads & aquaplaning
// 4. Dual-Pool 3D Crash Debris: Irregular Twisted Bumper/Paint/Metal Shards + High-Specular Tempered Glass Crystals!
// 5. Spreading Glossy Iridescent BMW Glycol Coolant / Motor Oil Puddle beneath ruptured radiator
// 6. Persistent Wide-Tire Asphalt Skidmarks

function createSparkRibbonTexture() {
  const w = 128;
  const h = 32;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;

  // X = 0 is tail, X = 1 is leading incandescent head
  for (let y = 0; y < h; y++) {
    const ny = (y / (h - 1)) * 2.0 - 1.0; // -1..1 across ribbon width
    const absY = Math.abs(ny);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1); // 0 (tail) -> 1 (head)
      const headTaper = u < 0.86 ? Math.pow(u / 0.86, 0.55) : Math.cos(((u - 0.86) / 0.14) * Math.PI * 0.5);
      const widthEnv = Math.max(0.001, headTaper);
      const radial = Math.max(0, 1.0 - absY / widthEnv);

      // Hot sharp core + soft bloom halo
      const core = Math.pow(radial, 3.2) * Math.pow(Math.sin(Math.min(1, u * 1.08) * Math.PI * 0.5), 0.7);
      const halo = Math.pow(radial, 1.35) * 0.55 * headTaper;
      const intensity = Math.min(1.0, core + halo);

      const idx = (y * w + x) * 4;
      d[idx]     = Math.min(255, Math.floor(255 * Math.min(1.0, intensity * 1.15)));
      d[idx + 1] = Math.min(255, Math.floor(255 * Math.min(1.0, core * 0.96 + halo * 0.52)));
      d[idx + 2] = Math.min(255, Math.floor(255 * Math.min(1.0, Math.pow(core, 1.5) * 0.88 + halo * 0.12)));
      d[idx + 3] = Math.min(255, Math.floor(255 * intensity));
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

function createFbmCloudTextures() {
  const size = 256;
  // Deterministic 2D value noise + 5-octave turbulent FBM for realistic cauliflower steam/smoke billows
  const hash = (ix, iy) => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const vnoise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3.0 - 2.0 * fx);
    const uy = fy * fy * (3.0 - 2.0 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const fbm = (x, y) => {
    let val = 0, amp = 0.52, freq = 1.0;
    for (let o = 0; o < 5; o++) {
      // Billowy ridge-softened octave
      const n = vnoise(x * freq + o * 7.3, y * freq - o * 5.1);
      const billow = 1.0 - Math.abs(n * 2.0 - 1.0) * 0.55;
      val += amp * (0.55 * n + 0.45 * billow);
      freq *= 2.08;
      amp *= 0.5;
    }
    return val;
  };

  const density = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const ny = (y / (size - 1)) * 2.0 - 1.0;
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2.0 - 1.0;
      const r = Math.hypot(nx, ny);
      // Organic warped radial envelope (zero square corners!)
      const nWarp = fbm(nx * 2.4 + 3.1, ny * 2.4 + 1.7);
      const env = Math.max(0, 1.0 - Math.pow(Math.min(1.25, r + (nWarp - 0.52) * 0.42), 1.85));
      const detail = fbm(nx * 4.2 + 8.4, ny * 4.2 + 4.9);
      density[y * size + x] = Math.min(1.0, Math.pow(env, 1.15) * (0.45 + 0.72 * detail));
    }
  }

  const cMap = document.createElement('canvas');
  cMap.width = size; cMap.height = size;
  const ctxM = cMap.getContext('2d');
  const imgM = ctxM.createImageData(size, size);
  const dM = imgM.data;

  const cNorm = document.createElement('canvas');
  cNorm.width = size; cNorm.height = size;
  const ctxN = cNorm.getContext('2d');
  const imgN = ctxN.createImageData(size, size);
  const dN = imgN.data;

  for (let y = 0; y < size; y++) {
    const ym = Math.max(0, y - 1), yp = Math.min(size - 1, y + 1);
    const ny = (y / (size - 1)) * 2.0 - 1.0;
    for (let x = 0; x < size; x++) {
      const xm = Math.max(0, x - 1), xp = Math.min(size - 1, x + 1);
      const nx = (x / (size - 1)) * 2.0 - 1.0;
      const dens = density[y * size + x];
      const idx = (y * size + x) * 4;

      // Crisp soft alpha density map
      dM[idx] = 255;
      dM[idx + 1] = 255;
      dM[idx + 2] = 255;
      dM[idx + 3] = Math.min(255, Math.floor(dens * 235));

      // Combine overall spherical puff curvature with fine FBM billow normal derivatives!
      const ddx = (density[y * size + xp] - density[y * size + xm]) * 2.8;
      const ddy = (density[yp * size + x] - density[ym * size + x]) * 2.8;
      let vx = -nx * 0.65 - ddx;
      let vy = ny * 0.65 + ddy; // +Y up in UV space
      let vz = 0.78;
      const len = Math.hypot(vx, vy, vz) || 1;
      vx /= len; vy /= len; vz /= len;

      dN[idx]     = Math.floor((vx * 0.5 + 0.5) * 255);
      dN[idx + 1] = Math.floor((vy * 0.5 + 0.5) * 255);
      dN[idx + 2] = Math.floor((vz * 0.5 + 0.5) * 255);
      dN[idx + 3] = 255;
    }
  }

  ctxM.putImageData(imgM, 0, 0);
  ctxN.putImageData(imgN, 0, 0);

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(cNorm);
  return { map, normalMap };
}

function createIrregularAutomotiveShardGeometry() {
  // Asymmetric curved/bent sheet-metal & bumper-trim splinter (replaces uniform diamond octahedron!)
  const geom = new THREE.BoxGeometry(1.0, 0.24, 0.68, 2, 1, 2);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Taper one end into a jagged broken splinter tip & add slight sheet-metal curl
    const taper = 0.55 + 0.45 * (x + 0.5);
    z *= taper;
    y += 0.16 * Math.sin(x * 2.6) + 0.08 * z * x;
    x += 0.12 * Math.sin(z * 4.1);
    pos.setXYZ(i, x, y, z);
  }
  geom.computeVertexNormals();
  return geom;
}

function createTemperedGlassCrystalGeometry() {
  // Faceted irregular safety-glass dicing cube / polycarbonate prism
  const geom = new THREE.DodecahedronGeometry(0.65, 0);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(
      i,
      pos.getX(i) * (0.95 + 0.15 * Math.sin(i * 2.1)),
      pos.getY(i) * 0.42,
      pos.getZ(i) * (0.95 + 0.15 * Math.cos(i * 1.7))
    );
  }
  geom.computeVertexNormals();
  return geom;
}

function createPuddleTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const coolantLobes = [
    [128, 128, 108],
    [92,  112, 74],
    [164, 140, 78],
    [120, 168, 66],
    [144, 88,  62],
  ];
  for (const [x, y, r] of coolantLobes) {
    const g = ctx.createRadialGradient(x, y, r * 0.12, x, y, r);
    g.addColorStop(0.0, 'rgba(14, 96, 94, 0.72)');
    g.addColorStop(0.55, 'rgba(20, 122, 116, 0.52)');
    g.addColorStop(0.84, 'rgba(28, 144, 136, 0.22)');
    g.addColorStop(1.0, 'rgba(28, 144, 136, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const [x, y, r] of [[126, 124, 58], [142, 134, 42]]) {
    const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    g.addColorStop(0.0, 'rgba(8, 14, 22, 0.95)');
    g.addColorStop(0.65, 'rgba(16, 28, 42, 0.72)');
    g.addColorStop(1.0, 'rgba(16, 28, 42, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class VFXManager {
  constructor(scene) {
    this.scene = scene;
    const fbmClouds = createFbmCloudTextures();
    this.cloudTex = fbmClouds.map;
    this.cloudNormalTex = fbmClouds.normalMap;
    this.sparkTex = createSparkRibbonTexture();

    this._initSparks();
    this._initVolumetricClouds();
    this._initWaterDrops();
    this._init3DDebris();
    this._initCoolantPuddle();
    this._initSkidmarks();

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._camQuat = new THREE.Quaternion();
    this._rotQuat = new THREE.Quaternion();
    this._zAxis = new THREE.Vector3(0, 0, 1);
    this._yAxis = new THREE.Vector3(0, 1, 0);
    this._velDir = new THREE.Vector3();
    this._toCam = new THREE.Vector3();
    this._sideVec = new THREE.Vector3();
    this._normVec = new THREE.Vector3();
    this._sparkMat4 = new THREE.Matrix4();
  }

  // 1. CAMERA-ALIGNED VELOCITY-STRETCHED HDR SPARK QUADS (white-hot core + plasma tail + bounce split!)
  _initSparks() {
    this.maxSparks = 340;
    this.sparks = [];
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks.push({
        active: false,
        x: 0, y: -50, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 0.4,
        thickness: 0.022,
        hasSplit: false,
      });
    }

    // Shift quad X from [-0.5..0.5] to [-1.0..0.0] so position is the leading incandescent spark head!
    const quadGeom = new THREE.PlaneGeometry(1.0, 1.0);
    quadGeom.translate(-0.5, 0, 0);

    const mat = new THREE.MeshBasicMaterial({
      map: this.sparkTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false, // Drives UnrealBloomPass HDR halo naturally!
    });

    this.sparkMesh = new THREE.InstancedMesh(quadGeom, mat, this.maxSparks);
    this.sparkMesh.frustumCulled = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparkMesh.setMatrixAt(i, zero);
      this.sparkMesh.setColorAt(i, white);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.sparkMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.sparkMesh);
  }

  // 2. SUN-LIT NORMAL-MAPPED FBM VOLUMETRIC CLOUDS (radiator steam, V8 oil smoke, tire smoke, mist)
  _initVolumetricClouds() {
    this.maxClouds = 240;
    this.clouds = [];
    for (let i = 0; i < this.maxClouds; i++) {
      this.clouds.push({
        active: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1.5,
        sizeStart: 0.25, sizeEnd: 1.4,
        rot: 0, vRot: 0,
        r: 1, g: 1, b: 1,
        maxOpacity: 0.45,
        buoyancy: 0.6,
        drag: 1.4,
      });
    }

    const quadGeom = new THREE.PlaneGeometry(1, 1);
    const instOpacity = new Float32Array(this.maxClouds);
    const instRot = new Float32Array(this.maxClouds);
    quadGeom.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(instOpacity, 1));
    quadGeom.setAttribute('aRot', new THREE.InstancedBufferAttribute(instRot, 1));

    this.cloudSunUniform = { value: new THREE.Vector3(0.45, 0.82, 0.35).normalize() };
    const cloudNormalUniform = { value: this.cloudNormalTex };

    const cloudMat = new THREE.MeshBasicMaterial({
      map: this.cloudTex,
      transparent: true,
      depthWrite: false,
      opacity: 1.0,
    });
    cloudMat.customProgramCacheKey = () => 'vfx-volumetric-fbm-cloud-v21';
    cloudMat.onBeforeCompile = (shader) => {
      shader.uniforms.tCloudNormal = cloudNormalUniform;
      shader.uniforms.uSunViewDir = this.cloudSunUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aOpacity;
          attribute float aRot;
          varying float vOpacity;
          varying float vRot;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vOpacity = aOpacity;
          vRot = aRot;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D tCloudNormal;
          uniform vec3 uSunViewDir;
          varying float vOpacity;
          varying float vRot;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          // Sample 3D FBM billow normal and rotate by puff spin angle in camera billboard plane
          vec3 cn = texture2D(tCloudNormal, vMapUv).xyz * 2.0 - 1.0;
          float cR = cos(vRot);
          float sR = sin(vRot);
          vec3 viewN = normalize(vec3(cn.x * cR - cn.y * sR, cn.x * sR + cn.y * cR, cn.z));
          float halfLambert = dot(viewN, uSunViewDir) * 0.5 + 0.5;
          // Rich 3D sunlit top + self-shadowed underside + thin edge silver-lining forward scatter!
          float silverEdge = pow(clamp(1.0 - diffuseColor.a, 0.0, 1.0), 2.2) * 0.22;
          float lit = mix(0.56, 1.18, pow(halfLambert, 1.35)) + silverEdge;
          diffuseColor.rgb *= lit;
          diffuseColor.a *= vOpacity;`
        );
    };

    this.cloudMesh = new THREE.InstancedMesh(quadGeom, cloudMat, this.maxClouds);
    this.cloudMesh.frustumCulled = false;
    this.cloudOpacityAttr = quadGeom.attributes.aOpacity;
    this.cloudRotAttr = quadGeom.attributes.aRot;

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < this.maxClouds; i++) {
      this.cloudMesh.setMatrixAt(i, zeroMat);
      this.cloudMesh.setColorAt(i, white);
      instOpacity[i] = 0;
      instRot[i] = 0;
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
    this.cloudMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.cloudMesh);
  }

  // 3. WATER DROPLET SPLASH ARCS (for wet asphalt & aquaplaning)
  _initWaterDrops() {
    this.maxDrops = 180;
    this.drops = [];
    for (let i = 0; i < this.maxDrops; i++) {
      this.drops.push({ active: false, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5, scale: 0.06 });
    }
    const dropGeom = new THREE.SphereGeometry(0.014, 5, 4);
    const dropMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      roughness: 0.04,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.0,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
    });
    this.dropMesh = new THREE.InstancedMesh(dropGeom, dropMat, this.maxDrops);
    this.dropMesh.frustumCulled = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.maxDrops; i++) this.dropMesh.setMatrixAt(i, zero);
    this.dropMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.dropMesh);
  }

  // 4. DUAL-POOL 3D TUMBLING CRASH DEBRIS:
  //    Pool A: Irregular twisted automotive paint/bumper/metal splinters
  //    Pool B: High-specular translucent tempered-glass cubes & polycarbonate lens crystals
  _init3DDebris() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(1, 1, 1);

    // Pool A: Structural / Paint / Bumper Plastic Shards
    this.maxDebris = 240;
    this.debris = [];
    for (let i = 0; i < this.maxDebris; i++) {
      this.debris.push({
        active: false, x: 0, y: -50, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        vrx: 0, vry: 0, vrz: 0,
        sx: 0.06, sy: 0.015, sz: 0.05,
        settled: false,
      });
    }
    const shardGeom = createIrregularAutomotiveShardGeometry();
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.30,
      metalness: 0.42,
    });
    this.debrisMesh = new THREE.InstancedMesh(shardGeom, shardMat, this.maxDebris);
    this.debrisMesh.castShadow = true;
    this.debrisMesh.receiveShadow = true;
    this.debrisMesh.frustumCulled = false;
    for (let i = 0; i < this.maxDebris; i++) {
      this.debrisMesh.setMatrixAt(i, zero);
      this.debrisMesh.setColorAt(i, white);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    this.debrisMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.debrisMesh);
    this.debrisCursor = 0;

    // Pool B: Translucent Specular Tempered Glass & Polycarbonate Lens Shards
    this.maxGlassDebris = 180;
    this.glassDebris = [];
    for (let i = 0; i < this.maxGlassDebris; i++) {
      this.glassDebris.push({
        active: false, x: 0, y: -50, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        vrx: 0, vry: 0, vrz: 0,
        sx: 0.02, sy: 0.012, sz: 0.02,
        settled: false,
      });
    }
    const glassGeom = createTemperedGlassCrystalGeometry();
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdff2ff,
      metalness: 0.12,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      reflectivity: 1.0,
      envMapIntensity: 2.8,
      transparent: true,
      opacity: 0.72,
    });
    this.glassDebrisMesh = new THREE.InstancedMesh(glassGeom, glassMat, this.maxGlassDebris);
    this.glassDebrisMesh.frustumCulled = false;
    for (let i = 0; i < this.maxGlassDebris; i++) {
      this.glassDebrisMesh.setMatrixAt(i, zero);
      this.glassDebrisMesh.setColorAt(i, white);
    }
    this.glassDebrisMesh.instanceMatrix.needsUpdate = true;
    this.glassDebrisMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.glassDebrisMesh);
    this.glassDebrisCursor = 0;
  }

  // 5. SPREADING GLOSSY COOLANT / OIL PUDDLE UNDER RUPTURED RADIATOR
  _initCoolantPuddle() {
    const geom = new THREE.PlaneGeometry(3.2, 3.2);
    geom.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshPhysicalMaterial({
      map: createPuddleTexture(),
      color: 0xffffff,
      roughness: 0.02,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.8,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    this.puddleMesh = new THREE.Mesh(geom, mat);
    this.puddleMesh.visible = false;
    this.puddleMesh.position.set(0, 0.021, 0);
    this.puddleMesh.scale.set(0.01, 1, 0.01);
    this.puddleMesh.renderOrder = 2;
    this.scene.add(this.puddleMesh);
    this.puddleRadius = 0;
    this.puddleAnchored = false;
  }

  // 6. PERSISTENT TIRE SKIDMARKS
  _initSkidmarks() {
    this.maxSkidQuads = 650;
    this.skidCursor = 0;
    const skidPos = new Float32Array(this.maxSkidQuads * 6 * 3);
    const skidGeom = new THREE.BufferGeometry();
    skidGeom.setAttribute('position', new THREE.BufferAttribute(skidPos, 3));
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x090b0f,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.skidMesh = new THREE.Mesh(skidGeom, skidMat);
    this.skidMesh.frustumCulled = false;
    this.scene.add(this.skidMesh);
    this.prevWheelGroundPos = [null, null, null, null];
  }

  clearAll() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);

    // Clear skidmarks
    this.skidMesh.geometry.attributes.position.array.fill(0);
    this.skidMesh.geometry.attributes.position.needsUpdate = true;
    this.skidCursor = 0;
    this.prevWheelGroundPos = [null, null, null, null];

    // Clear HDR spark ribbons
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks[i].active = false;
      this.sparkMesh.setMatrixAt(i, zero);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;

    // Clear volumetric clouds
    for (let i = 0; i < this.maxClouds; i++) {
      this.clouds[i].active = false;
      this.cloudMesh.setMatrixAt(i, zero);
      this.cloudOpacityAttr.array[i] = 0;
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
    this.cloudOpacityAttr.needsUpdate = true;

    // Clear water drops
    for (let i = 0; i < this.maxDrops; i++) {
      this.drops[i].active = false;
      this.dropMesh.setMatrixAt(i, zero);
    }
    this.dropMesh.instanceMatrix.needsUpdate = true;

    // Clear 3D structural & glass debris
    for (let i = 0; i < this.maxDebris; i++) {
      this.debris[i].active = false;
      this.debrisMesh.setMatrixAt(i, zero);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.maxGlassDebris; i++) {
      this.glassDebris[i].active = false;
      this.glassDebrisMesh.setMatrixAt(i, zero);
    }
    this.glassDebrisMesh.instanceMatrix.needsUpdate = true;

    // Reset coolant puddle
    this.puddleMesh.visible = false;
    this.puddleRadius = 0;
    this.puddleAnchored = false;
  }

  // --- EMITTERS ---

  emitSparkBurst(x, y, z, intensity = 0.8, count = 16, baseVx = 0, baseVz = 0, mode = 'impact') {
    let spawned = 0;
    const isScrape = mode === 'scrape';
    const baseSpd = Math.hypot(baseVx, baseVz);

    for (let i = 0; i < this.maxSparks && spawned < count; i++) {
      const s = this.sparks[i];
      if (s.active) continue;
      s.active = true;
      s.hasSplit = false;
      s.x = x + (Math.random() - 0.5) * 0.22;
      s.y = Math.max(0.035, y + Math.random() * (isScrape ? 0.06 : 0.14));
      s.z = z + (Math.random() - 0.5) * 0.22;

      if (isScrape) {
        // Low horizontal grinding rooster-tail hugging the asphalt (< 0.65m elevation — never floating 4m high!)
        const backX = baseSpd > 0.8 ? -baseVx / baseSpd : (Math.random() - 0.5);
        const backZ = baseSpd > 0.8 ? -baseVz / baseSpd : (Math.random() - 0.5);
        const ejectSpd = (5.5 + Math.random() * 11.0) * (0.55 + intensity * 0.6);
        const spread = (Math.random() - 0.5) * 0.72;
        const dirX = backX * Math.cos(spread) - backZ * Math.sin(spread);
        const dirZ = backX * Math.sin(spread) + backZ * Math.cos(spread);
        s.vx = baseVx * 0.22 + dirX * ejectSpd;
        s.vy = 0.22 + Math.random() * 1.35 * Math.min(1.1, intensity);
        s.vz = baseVz * 0.22 + dirZ * ejectSpd;
        s.maxLife = 0.22 + Math.random() * 0.30;
        s.thickness = 0.015 + Math.random() * 0.012;
      } else {
        // Hard metallic barrier/pole impact burst
        const spd = (4.8 + Math.random() * 13.5) * (0.5 + intensity * 0.65);
        const ang = Math.random() * Math.PI * 2;
        s.vx = baseVx * 0.25 + Math.cos(ang) * spd;
        s.vy = 1.1 + Math.random() * 4.8 * intensity;
        s.vz = baseVz * 0.25 + Math.sin(ang) * spd;
        s.maxLife = 0.26 + Math.random() * 0.38;
        s.thickness = 0.018 + Math.random() * 0.015;
      }
      s.life = s.maxLife;
      spawned++;
    }
  }

  _spawnSecondaryBounceSpark(x, y, z, vx, vy, vz) {
    for (let i = 0; i < this.maxSparks; i++) {
      const s = this.sparks[i];
      if (s.active) continue;
      s.active = true;
      s.hasSplit = true;
      s.x = x; s.y = y; s.z = z;
      s.vx = vx * (0.55 + Math.random() * 0.35) + (Math.random() - 0.5) * 3.2;
      s.vy = Math.abs(vy) * (0.35 + Math.random() * 0.45) + 0.35;
      s.vz = vz * (0.55 + Math.random() * 0.35) + (Math.random() - 0.5) * 3.2;
      s.maxLife = 0.12 + Math.random() * 0.14;
      s.life = s.maxLife;
      s.thickness = 0.011;
      return;
    }
  }

  emitCloud(opts) {
    for (let i = 0; i < this.maxClouds; i++) {
      const c = this.clouds[i];
      if (c.active) continue;
      c.active = true;
      c.x = opts.x; c.y = opts.y; c.z = opts.z;
      c.vx = opts.vx ?? 0; c.vy = opts.vy ?? 1.0; c.vz = opts.vz ?? 0;
      c.maxLife = opts.life ?? 1.4;
      c.life = c.maxLife;
      c.sizeStart = opts.sizeStart ?? 0.25;
      c.sizeEnd = opts.sizeEnd ?? 1.35;
      c.rot = Math.random() * Math.PI * 2;
      c.vRot = (Math.random() - 0.5) * 1.6;
      c.r = opts.r ?? 0.95; c.g = opts.g ?? 0.97; c.b = opts.b ?? 1.0;
      c.maxOpacity = opts.opacity ?? 0.42;
      c.buoyancy = opts.buoyancy ?? 0.65;
      c.drag = opts.drag ?? 1.6;
      return;
    }
  }

  emitWaterSplash(x, y, z, vx, vy, vz, count = 3) {
    let spawned = 0;
    for (let i = 0; i < this.maxDrops && spawned < count; i++) {
      const d = this.drops[i];
      if (d.active) continue;
      d.active = true;
      d.x = x + (Math.random() - 0.5) * 0.22;
      d.y = y + 0.08;
      d.z = z + (Math.random() - 0.5) * 0.22;
      d.vx = vx * 0.35 + (Math.random() - 0.5) * 4.2;
      d.vy = vy + Math.random() * 2.8;
      d.vz = vz * 0.35 + (Math.random() - 0.5) * 4.2;
      d.maxLife = 0.38 + Math.random() * 0.32;
      d.life = d.maxLife;
      d.scale = 0.7 + Math.random() * 0.9;
      spawned++;
    }
  }

  emitDebrisBurst(x, y, z, intensity = 0.8, kind = 'crash', baseVx = 0, baseVz = 0) {
    // Tempered side-window shatter & headlight glass splinters go into the translucent specular crystal pool!
    if (kind === 'temperedGlass' || kind === 'glass') {
      const isTempered = kind === 'temperedGlass';
      const count = isTempered ? 64 : 26;
      for (let k = 0; k < count; k++) {
        const idx = this.glassDebrisCursor;
        this.glassDebrisCursor = (this.glassDebrisCursor + 1) % this.maxGlassDebris;
        const d = this.glassDebris[idx];
        d.active = true;
        d.settled = false;
        d.x = x + (Math.random() - 0.5) * (isTempered ? 0.18 : 0.55);
        d.y = y + (Math.random() - 0.5) * (isTempered ? 0.36 : 0.28);
        d.z = z + (Math.random() - 0.5) * (isTempered ? 0.72 : 0.45);

        const spd = isTempered ? (2.2 + Math.random() * 5.8) : (3.2 + Math.random() * 8.2);
        const ang = Math.random() * Math.PI * 2;
        d.vx = baseVx * 0.42 + Math.cos(ang) * spd;
        d.vy = 0.8 + Math.random() * (isTempered ? 3.2 : 4.6);
        d.vz = baseVz * 0.42 + Math.sin(ang) * spd;

        d.rx = Math.random() * 6; d.ry = Math.random() * 6; d.rz = Math.random() * 6;
        d.vrx = (Math.random() - 0.5) * 22;
        d.vry = (Math.random() - 0.5) * 22;
        d.vrz = (Math.random() - 0.5) * 22;

        if (isTempered) {
          // Small diced tempered safety-glass cubes (12-24 mm)
          const s = 0.014 + Math.random() * 0.013;
          d.sx = s; d.sy = s * 0.65; d.sz = s * (0.85 + Math.random() * 0.3);
          this._color.setHex(Math.random() < 0.6 ? 0xe0f2fe : 0xbae6fd);
        } else {
          // Elongated sharp polycarbonate headlight lens splinters
          d.sx = 0.025 + Math.random() * 0.048;
          d.sy = 0.008;
          d.sz = 0.016 + Math.random() * 0.028;
          this._color.setHex(0xf0f9ff);
        }
        this.glassDebrisMesh.setColorAt(idx, this._color);
      }
      this.glassDebrisMesh.instanceColor.needsUpdate = true;
      return;
    }

    // Structural crash debris: twisted bumper trim strips, curved BMW Fire Orange paint flakes & steel bolts
    const count = Math.ceil(13 * intensity);
    for (let k = 0; k < count; k++) {
      const idx = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % this.maxDebris;
      const d = this.debris[idx];
      d.active = true;
      d.settled = false;
      d.x = x + (Math.random() - 0.5) * 0.7;
      d.y = y + Math.random() * 0.45;
      d.z = z + (Math.random() - 0.5) * 0.6;

      const spd = (3.5 + Math.random() * 9.0) * Math.max(0.4, intensity);
      const ang = Math.random() * Math.PI * 2;
      d.vx = baseVx * 0.32 + Math.cos(ang) * spd;
      d.vy = 1.8 + Math.random() * 5.2 * intensity;
      d.vz = baseVz * 0.32 + Math.sin(ang) * spd;

      d.rx = Math.random() * 6; d.ry = Math.random() * 6; d.rz = Math.random() * 6;
      d.vrx = (Math.random() - 0.5) * 18;
      d.vry = (Math.random() - 0.5) * 18;
      d.vrz = (Math.random() - 0.5) * 18;

      const roll = Math.random();
      if (roll < 0.38) {
        // Curved BMW Fire Orange clearcoat paint flake
        d.sx = 0.035 + Math.random() * 0.085;
        d.sy = 0.012;
        d.sz = 0.025 + Math.random() * 0.055;
        this._color.setHex(0xd93814);
      } else if (roll < 0.78) {
        // Elongated black ABS bumper / grille plastic strip
        d.sx = 0.055 + Math.random() * 0.13;
        d.sy = 0.018;
        d.sz = 0.020 + Math.random() * 0.042;
        this._color.setHex(0x141820);
      } else {
        // Compact brushed aluminum bracket / bolt fragment
        d.sx = 0.022 + Math.random() * 0.035;
        d.sy = 0.020;
        d.sz = 0.018 + Math.random() * 0.028;
        this._color.setHex(0xcbd5e1);
      }
      this.debrisMesh.setColorAt(idx, this._color);
    }
    this.debrisMesh.instanceColor.needsUpdate = true;
  }

  emitWheelFX(idx, w, world) {
    const wn = w.node;
    const groundY = world.getGroundHeight(wn.x, wn.z) + 0.024;

    // 1. Skidmarks & Sun-Lit Volumetric Tire Smoke on dry/gravel asphalt
    if (w.grounded && !w.detached && w.skidIntensity > 0.22) {
      const prev = this.prevWheelGroundPos[idx];
      const cur = { x: wn.x, y: groundY, z: wn.z };
      if (prev) {
        const dx = cur.x - prev.x;
        const dz = cur.z - prev.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen > 0.13 && segLen < 2.2) {
          const nx = (-dz / segLen) * 0.135;
          const nz = (dx / segLen) * 0.135;
          const arr = this.skidMesh.geometry.attributes.position.array;
          const base = this.skidCursor * 18;
          arr[base + 0] = prev.x - nx; arr[base + 1] = prev.y; arr[base + 2] = prev.z - nz;
          arr[base + 3] = prev.x + nx; arr[base + 4] = prev.y; arr[base + 5] = prev.z + nz;
          arr[base + 6] = cur.x + nx;  arr[base + 7] = cur.y;  arr[base + 8] = cur.z + nz;

          arr[base + 9] = prev.x - nx;  arr[base + 10] = prev.y; arr[base + 11] = prev.z - nz;
          arr[base + 12] = cur.x + nx;  arr[base + 13] = cur.y;  arr[base + 14] = cur.z + nz;
          arr[base + 15] = cur.x - nx;  arr[base + 16] = cur.y;  arr[base + 17] = cur.z - nz;

          this.skidCursor = (this.skidCursor + 1) % this.maxSkidQuads;
          this.skidMesh.geometry.attributes.position.needsUpdate = true;
          this.prevWheelGroundPos[idx] = cur;
        }
      } else {
        this.prevWheelGroundPos[idx] = cur;
      }

      if (Math.random() < w.skidIntensity * 0.65) {
        const isGravel = w.surface.type === 'gravel';
        this.emitCloud({
          x: wn.x + (Math.random() - 0.5) * 0.18,
          y: groundY + 0.12,
          z: wn.z + (Math.random() - 0.5) * 0.18,
          vx: wn.vx * 0.15 + (Math.random() - 0.5) * 1.1,
          vy: 0.55 + Math.random() * 0.6,
          vz: wn.vz * 0.15 + (Math.random() - 0.5) * 1.1,
          life: 1.0 + Math.random() * 0.6,
          sizeStart: 0.24,
          sizeEnd: 1.25,
          r: isGravel ? 0.68 : 0.88,
          g: isGravel ? 0.62 : 0.90,
          b: isGravel ? 0.52 : 0.93,
          opacity: 0.36 * w.skidIntensity,
          buoyancy: 0.45,
          drag: 1.8,
        });
      }
    } else {
      this.prevWheelGroundPos[idx] = null;
    }

    // 2. Water Spray Mist + Droplet Splash Arcs on Wet Asphalt & Aquaplaning
    if (w.grounded && !w.detached && w.waterIntensity > 0.14) {
      const aqua = w.aquaplaning;
      if (Math.random() < w.waterIntensity * (aqua ? 0.95 : 0.55)) {
        this.emitCloud({
          x: wn.x + (Math.random() - 0.5) * 0.22,
          y: groundY + 0.16,
          z: wn.z + (Math.random() - 0.5) * 0.22,
          vx: wn.vx * 0.22 + (Math.random() - 0.5) * 2.2,
          vy: 0.9 + Math.random() * (aqua ? 1.8 : 1.0),
          vz: wn.vz * 0.22 + (Math.random() - 0.5) * 2.2,
          life: 0.65 + Math.random() * 0.45,
          sizeStart: 0.28,
          sizeEnd: aqua ? 1.55 : 0.95,
          r: 0.82, g: 0.91, b: 0.98,
          opacity: aqua ? 0.38 : 0.24,
          buoyancy: -0.5,
          drag: 2.2,
        });
      }
      if (Math.random() < w.waterIntensity * (aqua ? 0.9 : 0.45)) {
        this.emitWaterSplash(wn.x, groundY, wn.z, wn.vx, aqua ? 2.4 : 1.3, wn.vz, aqua ? 4 : 2);
      }
    }
  }

  // --- SHOWCASE / LOOKDEV CONTINUOUS FX HELPERS ---
  seedShowcaseDebris(car) {
    const b = car.basis;
    const fx = b.forward.x, fz = b.forward.z;
    const lx = b.left.x, lz = b.left.z;
    const cx = b.pos.x + fx * 1.45;
    const cz = b.pos.z + fz * 1.45;

    for (let k = 0; k < 52; k++) {
      const idx = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % this.maxDebris;
      const d = this.debris[idx];
      const ang = (k / 52) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const rad = 0.75 + Math.random() * 2.55;
      d.active = true;
      d.settled = true;
      d.x = cx + Math.cos(ang) * rad;
      d.y = 0.022;
      d.z = cz + Math.sin(ang) * rad;
      d.vx = d.vy = d.vz = 0;
      d.rx = 0; d.ry = Math.random() * Math.PI * 2; d.rz = 0;
      d.vrx = d.vry = d.vrz = 0;

      const roll = Math.random();
      if (roll < 0.42) {
        d.sx = 0.035 + Math.random() * 0.08; d.sy = 0.012; d.sz = 0.025 + Math.random() * 0.055;
        this._color.setHex(0xd93814);
      } else if (roll < 0.80) {
        d.sx = 0.055 + Math.random() * 0.12; d.sy = 0.018; d.sz = 0.020 + Math.random() * 0.04;
        this._color.setHex(0x141820);
      } else {
        d.sx = 0.025 + Math.random() * 0.038; d.sy = 0.018; d.sz = 0.02 + Math.random() * 0.03;
        this._color.setHex(0xcbd5e1);
      }
      this._dummy.position.set(d.x, d.y, d.z);
      this._dummy.rotation.set(d.rx, d.ry, d.rz);
      this._dummy.scale.set(d.sx, d.sy, d.sz);
      this._dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(idx, this._dummy.matrix);
      this.debrisMesh.setColorAt(idx, this._color);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    this.debrisMesh.instanceColor.needsUpdate = true;

    // Scatter glittering 3D glass & headlight lens crystals
    for (let k = 0; k < 28; k++) {
      const idx = this.glassDebrisCursor;
      this.glassDebrisCursor = (this.glassDebrisCursor + 1) % this.maxGlassDebris;
      const g = this.glassDebris[idx];
      const ang = (k / 28) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const rad = 0.65 + Math.random() * 2.2;
      g.active = true;
      g.settled = true;
      g.x = cx + Math.cos(ang) * rad;
      g.y = 0.018;
      g.z = cz + Math.sin(ang) * rad;
      g.vx = g.vy = g.vz = 0;
      g.rx = 0; g.ry = Math.random() * Math.PI * 2; g.rz = 0;
      g.sx = 0.016 + Math.random() * 0.022;
      g.sy = 0.010;
      g.sz = 0.015 + Math.random() * 0.020;
      this._dummy.position.set(g.x, g.y, g.z);
      this._dummy.rotation.set(g.rx, g.ry, g.rz);
      this._dummy.scale.set(g.sx, g.sy, g.sz);
      this._dummy.updateMatrix();
      this.glassDebrisMesh.setMatrixAt(idx, this._dummy.matrix);
      this._color.setHex(0xe0f2fe);
      this.glassDebrisMesh.setColorAt(idx, this._color);
    }
    this.glassDebrisMesh.instanceMatrix.needsUpdate = true;
    this.glassDebrisMesh.instanceColor.needsUpdate = true;

    this.puddleAnchored = true;
    this.puddleMesh.visible = true;
    this.puddleMesh.position.set(cx + lx * 0.12, 0.021, cz + lz * 0.12);
    this.puddleRadius = 0.88;
    const s = 0.25 + this.puddleRadius * 0.85;
    this.puddleMesh.scale.set(s * 1.15, 1, s * 1.25);
  }

  emitShowcaseFX(dt, car, world, fx) {
    if (!fx || dt <= 0) return;
    const b = car.basis;

    if (fx.sparks && Math.random() < Math.min(1.0, dt * 44)) {
      const sx = b.pos.x + b.left.x * 0.86 + b.forward.x * 0.72;
      const sy = 0.14;
      const sz = b.pos.z + b.left.z * 0.86 + b.forward.z * 0.72;
      this.emitSparkBurst(sx, sy, sz, 0.92, 5, b.forward.x * 16.0, b.forward.z * 16.0, 'scrape');
    }

    if (fx.steam) {
      const rad = car.nodeMap.get('f05_tm');
      const eng = car.nodeMap.get('engine');
      const rx = (rad.x + eng.x) * 0.5;
      const ry = Math.max(rad.y, eng.y) + 0.12;
      const rz = (rad.z + eng.z) * 0.5;

      if (Math.random() < Math.min(0.95, dt * 36)) {
        this.emitCloud({
          x: rx + (Math.random() - 0.5) * 0.48,
          y: ry,
          z: rz + (Math.random() - 0.5) * 0.40,
          vx: 0.45 + (Math.random() - 0.5) * 0.8,
          vy: 1.35 + Math.random() * 0.95,
          vz: (Math.random() - 0.5) * 0.75,
          life: 1.7 + Math.random() * 0.95,
          sizeStart: 0.30,
          sizeEnd: 1.85,
          r: 0.95, g: 0.97, b: 1.0,
          opacity: 0.54,
          buoyancy: 0.95,
          drag: 1.30,
        });
      }
      if (Math.random() < Math.min(0.65, dt * 18)) {
        this.emitCloud({
          x: eng.x + (Math.random() - 0.5) * 0.35,
          y: eng.y + 0.18,
          z: eng.z + (Math.random() - 0.5) * 0.35,
          vx: 0.55 + (Math.random() - 0.5) * 0.6,
          vy: 1.15 + Math.random() * 0.85,
          vz: (Math.random() - 0.5) * 0.6,
          life: 2.0 + Math.random() * 0.9,
          sizeStart: 0.28,
          sizeEnd: 1.95,
          r: 0.18, g: 0.20, b: 0.24,
          opacity: 0.48,
          buoyancy: 0.85,
          drag: 1.22,
        });
      }
    }

    if (fx.water) {
      for (let i = 0; i < 4; i++) {
        const w = car.wheels[i];
        if (w.detached) continue;
        const wn = w.node;
        const groundY = world.getGroundHeight(wn.x, wn.z) + 0.03;
        if (Math.random() < Math.min(0.9, dt * 28)) {
          this.emitCloud({
            x: wn.x - b.forward.x * 0.32 + (Math.random() - 0.5) * 0.18,
            y: groundY + 0.16,
            z: wn.z - b.forward.z * 0.32 + (Math.random() - 0.5) * 0.18,
            vx: -b.forward.x * 5.2 + (Math.random() - 0.5) * 1.4,
            vy: 0.95 + Math.random() * 1.35,
            vz: -b.forward.z * 5.2 + (Math.random() - 0.5) * 1.4,
            life: 0.68 + Math.random() * 0.40,
            sizeStart: 0.28,
            sizeEnd: 1.55,
            r: 0.82, g: 0.91, b: 0.98,
            opacity: 0.36,
            buoyancy: -0.4,
            drag: 2.1,
          });
        }
        if (Math.random() < Math.min(0.95, dt * 36)) {
          this.emitWaterSplash(
            wn.x - b.forward.x * 0.28,
            groundY,
            wn.z - b.forward.z * 0.28,
            -b.forward.x * 11.5,
            2.4,
            -b.forward.z * 11.5,
            3
          );
        }
      }
    }

    if (fx.smoke) {
      for (const i of [2, 3]) {
        const w = car.wheels[i];
        if (w.detached) continue;
        const wn = w.node;
        const groundY = world.getGroundHeight(wn.x, wn.z) + 0.04;
        if (Math.random() < Math.min(0.92, dt * 32)) {
          this.emitCloud({
            x: wn.x - b.forward.x * 0.24 + (Math.random() - 0.5) * 0.24,
            y: groundY + 0.14,
            z: wn.z - b.forward.z * 0.24 + (Math.random() - 0.5) * 0.24,
            vx: -b.forward.x * 2.4 + (Math.random() - 0.5) * 1.2,
            vy: 0.75 + Math.random() * 0.9,
            vz: -b.forward.z * 2.4 + (Math.random() - 0.5) * 1.2,
            life: 1.3 + Math.random() * 0.75,
            sizeStart: 0.26,
            sizeEnd: 1.65,
            r: 0.88, g: 0.90, b: 0.94,
            opacity: 0.46,
            buoyancy: 0.65,
            drag: 1.65,
          });
        }
      }
    }

    if (fx.debrisPuddle && this.puddleMesh.visible) {
      this.puddleRadius = Math.min(1.0, this.puddleRadius + dt * 0.25);
      const s = 0.25 + this.puddleRadius * 0.85;
      this.puddleMesh.scale.set(s * 1.15, 1, s * 1.25);
    }
  }

  // --- MAIN PER-FRAME UPDATE ---
  update(dt, car, world, camera) {
    if (dt <= 0) return;

    // 1. Consume live crash, glass, temperedGlass & scrape impactEvents from SoftBodyCar
    const cv = car.basis.vel;
    for (let i = 0; i < car.impactEvents.length; i++) {
      const ev = car.impactEvents[i];
      if (ev.kind === 'temperedGlass') {
        this.emitDebrisBurst(ev.x, ev.y, ev.z, ev.intensity ?? 1.0, 'temperedGlass', cv.x, cv.z);
      } else if (ev.kind === 'glass') {
        this.emitDebrisBurst(ev.x, ev.y, ev.z, 0.95, 'glass', cv.x, cv.z);
      } else if (ev.kind === 'scrape') {
        // Low horizontal grinding rooster-tail sparks!
        this.emitSparkBurst(ev.x, ev.y, ev.z, ev.intensity, Math.ceil(4 + ev.intensity * 7), cv.x, cv.z, 'scrape');
      } else {
        this.emitSparkBurst(ev.x, ev.y, ev.z, ev.intensity, Math.ceil(10 + ev.intensity * 20), cv.x, cv.z, 'impact');
        this.emitDebrisBurst(ev.x, ev.y, ev.z, ev.intensity, 'crash', cv.x, cv.z);
        if (ev.intensity > 0.35) {
          for (let d = 0; d < 3; d++) {
            this.emitCloud({
              x: ev.x + (Math.random() - 0.5) * 0.8,
              y: ev.y + Math.random() * 0.4,
              z: ev.z + (Math.random() - 0.5) * 0.6,
              vx: (Math.random() - 0.5) * 3.0,
              vy: 0.8 + Math.random() * 1.4,
              vz: (Math.random() - 0.5) * 3.0,
              life: 1.5 + Math.random() * 0.8,
              sizeStart: 0.45,
              sizeEnd: 2.1,
              r: 0.78, g: 0.76, b: 0.72,
              opacity: 0.32,
              buoyancy: 0.3,
              drag: 2.0,
            });
          }
        }
      }
    }

    // 2. Smoking / Steaming Ruptured Radiator & Spreading Coolant Puddle
    if (car.radiatorDamaged) {
      const rad = car.nodeMap.get('f05_tm');
      const eng = car.nodeMap.get('engine');
      const rx = (rad.x + eng.x) * 0.5;
      const ry = Math.max(rad.y, eng.y) + 0.08;
      const rz = (rad.z + eng.z) * 0.5;

      if (Math.random() < Math.min(0.95, dt * 38)) {
        this.emitCloud({
          x: rx + (Math.random() - 0.5) * 0.48,
          y: ry + 0.04,
          z: rz + (Math.random() - 0.5) * 0.40,
          vx: 0.45 + (Math.random() - 0.5) * 0.8,
          vy: 1.35 + Math.random() * 0.95,
          vz: (Math.random() - 0.5) * 0.75,
          life: 1.7 + Math.random() * 0.95,
          sizeStart: 0.30,
          sizeEnd: 1.85,
          r: 0.95, g: 0.97, b: 1.0,
          opacity: 0.55,
          buoyancy: 0.95,
          drag: 1.30,
        });
      }

      if (!car.engineAlive && Math.random() < Math.min(0.65, dt * 20)) {
        this.emitCloud({
          x: eng.x + (Math.random() - 0.5) * 0.35,
          y: eng.y + 0.18,
          z: eng.z + (Math.random() - 0.5) * 0.35,
          vx: 0.55 + (Math.random() - 0.5) * 0.6,
          vy: 1.15 + Math.random() * 0.85,
          vz: (Math.random() - 0.5) * 0.6,
          life: 2.1 + Math.random() * 0.9,
          sizeStart: 0.28,
          sizeEnd: 1.95,
          r: 0.18, g: 0.20, b: 0.24,
          opacity: 0.48,
          buoyancy: 0.85,
          drag: 1.22,
        });
      }

      if (car.speedKmh < 12) {
        if (!this.puddleAnchored) {
          this.puddleAnchored = true;
          this.puddleMesh.visible = true;
          const px = rx + car.basis.forward.x * 0.38;
          const pz = rz + car.basis.forward.z * 0.38;
          const gh = world.getGroundHeight(px, pz);
          this.puddleMesh.position.set(px, gh + 0.021, pz);
        }
        this.puddleRadius = Math.min(1.0, this.puddleRadius + dt * 0.30);
        const s = 0.25 + this.puddleRadius * 0.85;
        this.puddleMesh.scale.set(s * 1.1, 1, s * 1.2);
      }
    }

    // 3. Step Camera-Aligned Velocity-Stretched HDR Spark Quads + Asphalt Bounce Splitting!
    const camPos = camera ? camera.position : null;
    let sparksDirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      sparksDirty = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      // Gravity + realistic aerodynamic drag + slight convective curl turbulence
      s.vy -= 13.8 * dt;
      const drag = Math.exp(-2.1 * dt);
      s.vx *= drag;
      s.vz *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const gh = world ? world.getGroundHeight(s.x, s.z) : 0;
      if (s.y < gh + 0.022) {
        const preVy = s.vy;
        s.y = gh + 0.022;
        s.vy = Math.abs(preVy) * 0.42;
        s.vx *= 0.80;
        s.vz *= 0.80;
        // Split off secondary micro-spark on brisk asphalt bounce!
        if (!s.hasSplit && Math.hypot(s.vx, preVy, s.vz) > 4.5) {
          s.hasSplit = true;
          this._spawnSecondaryBounceSpark(s.x, s.y, s.z, s.vx, preVy, s.vz);
        }
      }

      // Build camera-facing velocity-aligned basis matrix (X = velocity streak, Y = ribbon width, Z = camera normal)
      const spd = Math.hypot(s.vx, s.vy, s.vz);
      if (spd > 0.08) {
        this._velDir.set(s.vx / spd, s.vy / spd, s.vz / spd);
      } else {
        this._velDir.set(0, 1, 0);
      }
      if (camPos) {
        this._toCam.set(camPos.x - s.x, camPos.y - s.y, camPos.z - s.z).normalize();
      } else {
        this._toCam.set(0, 0, 1);
      }
      this._sideVec.crossVectors(this._toCam, this._velDir);
      if (this._sideVec.lengthSq() < 1e-5) {
        this._sideVec.set(0, 1, 0);
      } else {
        this._sideVec.normalize();
      }
      this._normVec.crossVectors(this._velDir, this._sideVec).normalize();

      const t = s.life / s.maxLife; // 1.0 (hot birth) -> 0.0 (cool ember)
      const streakLen = Math.max(0.055, Math.min(0.85, spd * 0.038)) * (0.45 + 0.55 * t);
      const thick = s.thickness * (0.65 + 0.35 * t);

      this._velDir.multiplyScalar(streakLen);
      this._sideVec.multiplyScalar(thick);
      this._sparkMat4.makeBasis(this._velDir, this._sideVec, this._normVec);
      this._sparkMat4.setPosition(s.x, s.y, s.z);
      this.sparkMesh.setMatrixAt(i, this._sparkMat4);

      // Blackbody thermal cooling: brilliant white-gold (t=1) -> hot amber -> cherry red ember (t=0)
      const lum = 1.4 + Math.pow(t, 0.75) * 6.2;
      this._color.setRGB(
        lum * 1.25,
        lum * (0.24 + 0.72 * Math.pow(t, 1.15)),
        lum * (0.03 + 0.48 * Math.pow(t, 2.2))
      );
      this.sparkMesh.setColorAt(i, this._color);
    }
    if (sparksDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      this.sparkMesh.instanceColor.needsUpdate = true;
    }

    // 4. Step Sun-Lit Normal-Mapped Volumetric FBM Clouds
    if (camera) {
      this._camQuat.copy(camera.quaternion);
      // Transform world sun vector into camera view space so billboard normals shade consistently from any orbit angle!
      this.cloudSunUniform.value.set(0.48, 0.80, 0.36).normalize().transformDirection(camera.matrixWorldInverse).normalize();
    }
    const opArr = this.cloudOpacityAttr.array;
    const rotArr = this.cloudRotAttr.array;
    let cloudsDirty = false;
    for (let i = 0; i < this.maxClouds; i++) {
      const c = this.clouds[i];
      if (!c.active) continue;
      cloudsDirty = true;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        this._dummy.position.set(0, -100, 0);
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.cloudMesh.setMatrixAt(i, this._dummy.matrix);
        opArr[i] = 0;
        continue;
      }
      const age = 1 - c.life / c.maxLife;
      c.vy += c.buoyancy * dt;
      const d = Math.exp(-c.drag * dt);
      c.vx *= d; c.vz *= d;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rot += c.vRot * dt;

      const size = c.sizeStart + (c.sizeEnd - c.sizeStart) * Math.pow(age, 0.72);
      const fadeIn = Math.min(1, age * 5.5);
      const fadeOut = Math.pow(1 - age, 1.45);
      opArr[i] = c.maxOpacity * fadeIn * fadeOut;
      rotArr[i] = c.rot;

      this._dummy.position.set(c.x, c.y, c.z);
      this._rotQuat.setFromAxisAngle(this._zAxis, c.rot);
      this._dummy.quaternion.copy(this._camQuat).multiply(this._rotQuat);
      this._dummy.scale.set(size, size, 1);
      this._dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, this._dummy.matrix);
      this._color.setRGB(c.r, c.g, c.b);
      this.cloudMesh.setColorAt(i, this._color);
    }
    if (cloudsDirty) {
      this.cloudMesh.instanceMatrix.needsUpdate = true;
      this.cloudMesh.instanceColor.needsUpdate = true;
      this.cloudOpacityAttr.needsUpdate = true;
      this.cloudRotAttr.needsUpdate = true;
    }

    // 5. Step Water Splash Droplets
    let dropsDirty = false;
    for (let i = 0; i < this.maxDrops; i++) {
      const d = this.drops[i];
      if (!d.active) continue;
      dropsDirty = true;
      d.life -= dt;
      d.vy -= 11.5 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.life <= 0 || d.y < 0.02) {
        d.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.dropMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      const s = d.scale * (0.45 + 0.55 * (d.life / d.maxLife));
      this._dummy.position.set(d.x, d.y, d.z);
      const spd = Math.hypot(d.vx, d.vy, d.vz);
      if (spd > 0.2) {
        this._velDir.set(d.vx / spd, d.vy / spd, d.vz / spd);
        this._dummy.quaternion.setFromUnitVectors(this._yAxis, this._velDir);
      }
      this._dummy.scale.set(s * 0.65, s * Math.min(4.8, 1.8 + spd * 0.28), s * 0.65);
      this._dummy.updateMatrix();
      this.dropMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (dropsDirty) this.dropMesh.instanceMatrix.needsUpdate = true;

    // 6. Step Both 3D Debris Pools (Structural Shards + Tempered Glass Crystals)
    this._stepDebrisPool(this.debris, this.maxDebris, this.debrisMesh, dt, 0.022);
    this._stepDebrisPool(this.glassDebris, this.maxGlassDebris, this.glassDebrisMesh, dt, 0.016);
  }

  _stepDebrisPool(pool, maxCount, instMesh, dt, restY) {
    let dirty = false;
    for (let i = 0; i < maxCount; i++) {
      const d = pool[i];
      if (!d.active || d.settled) continue;
      dirty = true;
      d.vy -= 11.8 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;

      if (d.y < restY) {
        d.y = restY;
        d.vy = Math.abs(d.vy) * 0.34;
        d.vx *= 0.70; d.vz *= 0.70;
        d.vrx *= 0.65; d.vry *= 0.65; d.vrz *= 0.65;
        if (Math.abs(d.vy) < 0.18 && Math.hypot(d.vx, d.vz) < 0.25) {
          d.settled = true;
          d.rx = 0; d.rz = 0;
        }
      }
      this._dummy.position.set(d.x, d.y, d.z);
      this._dummy.rotation.set(d.rx, d.ry, d.rz);
      this._dummy.scale.set(d.sx, d.sy, d.sz);
      this._dummy.updateMatrix();
      instMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (dirty) instMesh.instanceMatrix.needsUpdate = true;
  }
}
