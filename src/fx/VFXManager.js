import * as THREE from 'three';

// Dedicated AAA Automotive VFX Engine for KINETIC IMPACT:
// 1. Velocity-stretched HDR Spark Streaks (overdriven RGB > 1.0 -> UnrealBloomPass glow!) with asphalt bounces
// 2. Soft Multi-Octave Volumetric Cloud Billboards (radiator steam, tire smoke, wet mist, impact concrete dust)
// 3. Water Splash Droplet Arcs for wet roads & aquaplaning
// 4. 3D Tumbling Crash Debris Shards (BMW Fire Orange paint chips, glass shards, carbon/plastic chunks, metal bits)
// 5. Spreading Glossy Iridescent Coolant / Oil Puddle beneath ruptured radiator
// 6. Persistent Wide-Tire Asphalt Skidmarks

function createSoftCloudTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Layer multiple offset radial puffs to form a realistic organic volumetric cloud sprite (NEVER a hard square!)
  const puffs = [
    [128, 128, 112, 0.36],
    [104, 116, 78,  0.28],
    [154, 122, 74,  0.26],
    [126, 152, 72,  0.24],
    [122, 96,  66,  0.24],
    [94,  144, 54,  0.18],
    [162, 146, 52,  0.18],
  ];

  for (const [x, y, r, a] of puffs) {
    const g = ctx.createRadialGradient(x, y, r * 0.08, x, y, r);
    g.addColorStop(0.0, `rgba(255, 255, 255, ${a})`);
    g.addColorStop(0.45, `rgba(242, 246, 252, ${a * 0.55})`);
    g.addColorStop(0.78, `rgba(220, 228, 240, ${a * 0.14})`);
    g.addColorStop(1.0, 'rgba(220, 228, 240, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPuddleTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Organic multi-lobed BMW G48 blue-teal glycol coolant + glossy dark oil spill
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
  // Dark iridescent motor oil inner core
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
    this.cloudTex = createSoftCloudTexture();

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
  }

  // 1. VELOCITY-STRETCHED HDR SPARK STREAKS (triggers UnrealBloomPass!)
  _initSparks() {
    this.maxSparks = 280;
    this.sparks = [];
    const pos = new Float32Array(this.maxSparks * 2 * 3);
    const col = new Float32Array(this.maxSparks * 2 * 3);

    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks.push({ active: false, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4 });
      pos[i * 6 + 1] = -50;
      pos[i * 6 + 4] = -50;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));

    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false, // Allow HDR luminance > 1.0 to drive UnrealBloomPass directly!
    });

    this.sparkLines = new THREE.LineSegments(geom, mat);
    this.sparkLines.frustumCulled = false;
    this.scene.add(this.sparkLines);
  }

  // 2. VOLUMETRIC SOFT-CLOUD BILLBOARDS (radiator steam, tire smoke, wet mist, dust)
  _initVolumetricClouds() {
    this.maxClouds = 220;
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

    // Use individual Sprites in a Group? Even faster & cleaner per-particle opacity:
    // Custom ShaderMaterial InstancedMesh with per-instance opacity + color + camera billboard!
    const quadGeom = new THREE.PlaneGeometry(1, 1);
    const instOpacity = new Float32Array(this.maxClouds);
    quadGeom.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(instOpacity, 1));

    const cloudMat = new THREE.MeshBasicMaterial({
      map: this.cloudTex,
      transparent: true,
      depthWrite: false,
      opacity: 1.0,
    });
    cloudMat.customProgramCacheKey = () => 'vfx-volumetric-cloud-v1';
    cloudMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aOpacity;\nvarying float vOpacity;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpacity = aOpacity;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vOpacity;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vOpacity;');
    };

    this.cloudMesh = new THREE.InstancedMesh(quadGeom, cloudMat, this.maxClouds);
    this.cloudMesh.frustumCulled = false;
    this.cloudOpacityAttr = quadGeom.attributes.aOpacity;

    // Initialize hidden offscreen
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < this.maxClouds; i++) {
      this.cloudMesh.setMatrixAt(i, zeroMat);
      this.cloudMesh.setColorAt(i, white);
      instOpacity[i] = 0;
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

  // 4. 3D TUMBLING CRASH DEBRIS SHARDS (paint chips, glass shards, carbon plastic, steel bolts)
  _init3DDebris() {
    this.maxDebris = 260;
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

    // Angular irregular shard geometry (flattened octahedron/diamond chip)
    const shardGeom = new THREE.OctahedronGeometry(1.0, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.45,
    });
    this.debrisMesh = new THREE.InstancedMesh(shardGeom, shardMat, this.maxDebris);
    this.debrisMesh.castShadow = true;
    this.debrisMesh.receiveShadow = true;
    this.debrisMesh.frustumCulled = false;

    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < this.maxDebris; i++) {
      this.debrisMesh.setMatrixAt(i, zero);
      this.debrisMesh.setColorAt(i, white);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    this.debrisMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.debrisMesh);
    this.debrisCursor = 0;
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
    // Clear skidmarks
    this.skidMesh.geometry.attributes.position.array.fill(0);
    this.skidMesh.geometry.attributes.position.needsUpdate = true;
    this.skidCursor = 0;
    this.prevWheelGroundPos = [null, null, null, null];

    // Clear sparks
    const sPos = this.sparkLines.geometry.attributes.position.array;
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks[i].active = false;
      sPos[i * 6 + 1] = -50;
      sPos[i * 6 + 4] = -50;
    }
    this.sparkLines.geometry.attributes.position.needsUpdate = true;

    // Clear volumetric clouds
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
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

    // Clear 3D debris
    for (let i = 0; i < this.maxDebris; i++) {
      this.debris[i].active = false;
      this.debrisMesh.setMatrixAt(i, zero);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;

    // Reset coolant puddle
    this.puddleMesh.visible = false;
    this.puddleRadius = 0;
    this.puddleAnchored = false;
  }

  // --- EMITTERS ---

  emitSparkBurst(x, y, z, intensity = 0.8, count = 16, baseVx = 0, baseVz = 0) {
    let spawned = 0;
    for (let i = 0; i < this.maxSparks && spawned < count; i++) {
      const s = this.sparks[i];
      if (s.active) continue;
      s.active = true;
      s.x = x + (Math.random() - 0.5) * 0.25;
      s.y = y + Math.random() * 0.15;
      s.z = z + (Math.random() - 0.5) * 0.25;
      const spd = (5 + Math.random() * 14) * (0.5 + intensity * 0.7);
      const ang = Math.random() * Math.PI * 2;
      s.vx = baseVx * 0.3 + Math.cos(ang) * spd;
      s.vy = 2.0 + Math.random() * 7.5 * intensity;
      s.vz = baseVz * 0.3 + Math.sin(ang) * spd;
      s.maxLife = 0.28 + Math.random() * 0.42;
      s.life = s.maxLife;
      spawned++;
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
      c.vRot = (Math.random() - 0.5) * 1.8;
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
    const count = kind === 'glass' ? 28 : Math.ceil(12 * intensity);
    for (let k = 0; k < count; k++) {
      const idx = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % this.maxDebris;
      const d = this.debris[idx];
      d.active = true;
      d.settled = false;
      d.x = x + (Math.random() - 0.5) * 0.7;
      d.y = y + Math.random() * 0.45;
      d.z = z + (Math.random() - 0.5) * 0.6;

      const spd = (3.5 + Math.random() * 9.5) * Math.max(0.4, intensity);
      const ang = Math.random() * Math.PI * 2;
      d.vx = baseVx * 0.35 + Math.cos(ang) * spd;
      d.vy = 2.2 + Math.random() * 6.0 * intensity;
      d.vz = baseVz * 0.35 + Math.sin(ang) * spd;

      d.rx = Math.random() * 6; d.ry = Math.random() * 6; d.rz = Math.random() * 6;
      d.vrx = (Math.random() - 0.5) * 18;
      d.vry = (Math.random() - 0.5) * 18;
      d.vrz = (Math.random() - 0.5) * 18;

      if (kind === 'glass') {
        d.sx = 0.02 + Math.random() * 0.035;
        d.sy = 0.006;
        d.sz = 0.02 + Math.random() * 0.035;
        this._color.setHex(Math.random() < 0.5 ? 0xdbeafe : 0x93c5fd);
      } else {
        const roll = Math.random();
        if (roll < 0.42) {
          // BMW Fire Orange paint chip!
          d.sx = 0.03 + Math.random() * 0.075;
          d.sy = 0.009;
          d.sz = 0.025 + Math.random() * 0.065;
          this._color.setHex(0xd93814);
        } else if (roll < 0.78) {
          // Carbon / matte black bumper plastic fragment
          d.sx = 0.035 + Math.random() * 0.08;
          d.sy = 0.015;
          d.sz = 0.03 + Math.random() * 0.07;
          this._color.setHex(0x161a22);
        } else {
          // Bare brushed aluminum / bolt bit
          d.sx = 0.025 + Math.random() * 0.04;
          d.sy = 0.014;
          d.sz = 0.02 + Math.random() * 0.035;
          this._color.setHex(0xcbd5e1);
        }
      }
      this.debrisMesh.setColorAt(idx, this._color);
    }
    this.debrisMesh.instanceColor.needsUpdate = true;
  }

  emitWheelFX(idx, w, world) {
    const wn = w.node;
    const groundY = world.getGroundHeight(wn.x, wn.z) + 0.024;

    // 1. Skidmarks & Volumetric Tire Smoke on dry/gravel asphalt
    if (w.grounded && !w.detached && w.skidIntensity > 0.22) {
      const prev = this.prevWheelGroundPos[idx];
      const cur = { x: wn.x, y: groundY, z: wn.z };
      if (prev) {
        const dx = cur.x - prev.x;
        const dz = cur.z - prev.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen > 0.13 && segLen < 2.2) {
          const nx = -dz / segLen * 0.135;
          const nz = dx / segLen * 0.135;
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
          opacity: 0.34 * w.skidIntensity,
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
          opacity: aqua ? 0.36 : 0.22,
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

    // Scatter 64 realistic settled 3D paint chips, carbon bits & shattered glass shards around front nose
    for (let k = 0; k < 64; k++) {
      const idx = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % this.maxDebris;
      const d = this.debris[idx];
      const ang = (k / 64) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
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
      if (roll < 0.36) {
        d.sx = 0.03 + Math.random() * 0.075; d.sy = 0.009; d.sz = 0.025 + Math.random() * 0.065;
        this._color.setHex(0xd93814); // BMW Fire Orange paint chip
      } else if (roll < 0.68) {
        d.sx = 0.035 + Math.random() * 0.085; d.sy = 0.015; d.sz = 0.03 + Math.random() * 0.075;
        this._color.setHex(0x161a22); // Carbon/plastic chunk
      } else if (roll < 0.88) {
        d.sx = 0.02 + Math.random() * 0.032; d.sy = 0.006; d.sz = 0.02 + Math.random() * 0.032;
        this._color.setHex(0xbfdbfe); // Glass shard
      } else {
        d.sx = 0.025 + Math.random() * 0.04; d.sy = 0.014; d.sz = 0.02 + Math.random() * 0.035;
        this._color.setHex(0xcbd5e1); // Bare brushed metal fragment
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

    // Immediately anchor glossy BMW glycol coolant & oil puddle beneath front nose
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

    // 1. Continuous HDR metallic spark fountain bouncing off asphalt (left sill / front-left scrape point)
    if (fx.sparks && Math.random() < Math.min(1.0, dt * 42)) {
      const sx = b.pos.x + b.left.x * 0.86 + b.forward.x * 0.72;
      const sy = 0.22;
      const sz = b.pos.z + b.left.z * 0.86 + b.forward.z * 0.72;
      this.emitSparkBurst(sx, sy, sz, 0.92, 4, -b.forward.x * 9.5 + b.left.x * 3.2, -b.forward.z * 9.5 + b.left.z * 3.2);
    }

    // 2. Continuous radiator steam & dark charcoal V8 engine smoke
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
          opacity: 0.52,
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
          r: 0.16, g: 0.18, b: 0.21,
          opacity: 0.46,
          buoyancy: 0.85,
          drag: 1.22,
        });
      }
    }

    // 3. Continuous wheel water spray mist & velocity-stretched spray streaks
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

    // 4. Continuous RWD rear tire burnout smoke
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
            opacity: 0.44,
            buoyancy: 0.65,
            drag: 1.65,
          });
        }
      }
    }

    // 5. Keep glossy coolant puddle visible when toggled on
    if (fx.debrisPuddle && this.puddleMesh.visible) {
      this.puddleRadius = Math.min(1.0, this.puddleRadius + dt * 0.25);
      const s = 0.25 + this.puddleRadius * 0.85;
      this.puddleMesh.scale.set(s * 1.15, 1, s * 1.25);
    }
  }

  // --- MAIN PER-FRAME UPDATE ---
  update(dt, car, world, camera) {
    if (dt <= 0) return;

    // 1. Consume live crash & scrape impactEvents from SoftBodyCar
    const cv = car.basis.vel;
    for (let i = 0; i < car.impactEvents.length; i++) {
      const ev = car.impactEvents[i];
      if (ev.kind === 'glass') {
        this.emitDebrisBurst(ev.x, ev.y, ev.z, 0.95, 'glass', cv.x, cv.z);
      } else if (ev.kind === 'scrape') {
        this.emitSparkBurst(ev.x, ev.y, ev.z, ev.intensity, Math.ceil(3 + ev.intensity * 6), cv.x, cv.z);
      } else {
        // Hard barrier/pole impact: sparks + 3D paint/plastic debris + concrete dust cloud!
        this.emitSparkBurst(ev.x, ev.y, ev.z, ev.intensity, Math.ceil(8 + ev.intensity * 18), cv.x, cv.z);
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
              opacity: 0.30,
              buoyancy: 0.3,
              drag: 2.0,
            });
          }
        }
      }
    }

    // 2. Smoking / Steaming Ruptured Radiator & Spreading Coolant Puddle!
    if (car.radiatorDamaged) {
      const rad = car.nodeMap.get('f05_tm');
      const eng = car.nodeMap.get('engine');
      const rx = (rad.x + eng.x) * 0.5;
      const ry = Math.max(rad.y, eng.y) + 0.08;
      const rz = (rad.z + eng.z) * 0.5;

      // Billowing soft pressurized white-steam plume from smashed radiator & hood gap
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
          opacity: 0.54,
          buoyancy: 0.95,
          drag: 1.30,
        });
      }

      // Thick dark charcoal oil/engine smoke plume when V8 engine is killed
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
          r: 0.16, g: 0.18, b: 0.21,
          opacity: 0.48,
          buoyancy: 0.85,
          drag: 1.22,
        });
      }

      // Expanding glossy BMW glycol coolant & oil puddle flowing forward from under crushed radiator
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

    // 3. Step HDR Spark Streaks
    const sPos = this.sparkLines.geometry.attributes.position.array;
    const sCol = this.sparkLines.geometry.attributes.color.array;
    let sparksDirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      sparksDirty = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        sPos[i * 6 + 1] = -50;
        sPos[i * 6 + 4] = -50;
        continue;
      }
      s.vy -= 14.5 * dt;
      const drag = Math.exp(-1.2 * dt);
      s.vx *= drag; s.vz *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      if (s.y < 0.03) {
        s.y = 0.03;
        s.vy = Math.abs(s.vy) * 0.45;
        s.vx *= 0.78; s.vz *= 0.78;
      }

      const t = s.life / s.maxLife;
      const tailDt = 0.034; // velocity-stretched streak!
      const b = i * 6;
      sPos[b]     = s.x;
      sPos[b + 1] = s.y;
      sPos[b + 2] = s.z;
      sPos[b + 3] = s.x - s.vx * tailDt;
      sPos[b + 4] = Math.max(0.02, s.y - s.vy * tailDt);
      sPos[b + 5] = s.z - s.vz * tailDt;

      // HDR overdriven glowing white-gold head -> deep orange tail!
      const lum = 1.6 + t * 5.2;
      sCol[b]     = lum * 1.35;
      sCol[b + 1] = lum * (0.42 + t * 0.55);
      sCol[b + 2] = lum * (0.06 + t * 0.25);

      sCol[b + 3] = lum * 0.65;
      sCol[b + 4] = lum * 0.16;
      sCol[b + 5] = 0.02;
    }
    if (sparksDirty) {
      this.sparkLines.geometry.attributes.position.needsUpdate = true;
      this.sparkLines.geometry.attributes.color.needsUpdate = true;
    }

    // 4. Step Volumetric Soft-Cloud Billboards (camera-facing!)
    if (camera) this._camQuat.copy(camera.quaternion);
    const opArr = this.cloudOpacityAttr.array;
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
      const age = 1 - (c.life / c.maxLife); // 0 -> 1
      c.vy += c.buoyancy * dt;
      const d = Math.exp(-c.drag * dt);
      c.vx *= d; c.vz *= d;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rot += c.vRot * dt;

      const size = c.sizeStart + (c.sizeEnd - c.sizeStart) * Math.pow(age, 0.72);
      // Smooth bell alpha envelope (gentle fade-in then long feathery fade-out)
      const fadeIn = Math.min(1, age * 5.5);
      const fadeOut = Math.pow(1 - age, 1.45);
      opArr[i] = c.maxOpacity * fadeIn * fadeOut;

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
      // Fine velocity-stretched spray streak instead of a big round sphere!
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

    // 6. Step 3D Tumbling Crash Debris Shards
    let debrisDirty = false;
    for (let i = 0; i < this.maxDebris; i++) {
      const d = this.debris[i];
      if (!d.active || d.settled) continue;
      debrisDirty = true;
      d.vy -= 11.8 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;

      if (d.y < 0.022) {
        d.y = 0.022;
        d.vy = Math.abs(d.vy) * 0.32;
        d.vx *= 0.68; d.vz *= 0.68;
        d.vrx *= 0.65; d.vry *= 0.65; d.vrz *= 0.65;
        if (Math.abs(d.vy) < 0.18 && Math.hypot(d.vx, d.vz) < 0.25) {
          d.settled = true;
          d.rx = 0; d.rz = 0; // lie flat on asphalt!
        }
      }
      this._dummy.position.set(d.x, d.y, d.z);
      this._dummy.rotation.set(d.rx, d.ry, d.rz);
      this._dummy.scale.set(d.sx, d.sy, d.sz);
      this._dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (debrisDirty) this.debrisMesh.instanceMatrix.needsUpdate = true;
  }
}
