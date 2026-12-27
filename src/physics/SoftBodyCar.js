import { panelAxis, recordShortening } from './PanelStock.js';
import { CrashPulse } from './CrashPulse.js';
import { contactEdges, resolveEdges, correctEdges } from './SelfContact.js';
import { Energy, kinetic, stored, beamEnergy } from './Energy.js';
import { strikeWheel, updateWheel } from './WheelDamage.js';
import { applyJoint, compressRail, crushStages, panelPairs, resolvePanels, shortening } from './CrashMechanics.js';

const TICK = 1 / 240;
const GRAVITY = 9.81;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class SoftBodyCar {
  constructor() {
    this.nodes = [];
    this.nodeMap = new Map();
    this.beams = [];
    this.wheels = [];
    this.parts = {};

    this.absEnabled = true;
    this.espEnabled = true;
    this.wornTires = false;

    this.throttle = 0;
    this.brake = 0;
    this.steerInput = 0;
    this.steerAngle = 0;
    this.handbrake = false;
    this.cruiseTargetSpeed = null;

    this.speedMs = 0;
    this.speedKmh = 0;
    this.rpm = 850;
    this.gear = 'N';
    this.rollDeg = 0;
    this.pitchDeg = 0;
    this.liveG = 0;
    this.latG = 0;
    this.longG = 0;
    this.peakG = 0;
    this.prevCabinVel = { x: 0, y: 0, z: 0 };
    this.filteredAccel = { x: 0, y: 0, z: 0 };

    this.windshieldShattered = false;
    this.windshieldImpactLocal = { x: 0.25, y: 0.92, z: 0.85 };
    this.rearGlassShattered = false;
    this.sideGlassLeftShattered = false;
    this.sideGlassRightShattered = false;
    this.airbagsDeployed = false;
    this.airbagDeployTime = -1;
    this.radiatorDamaged = false;
    this.engineAlive = true;
    this.headlightLeftBroken = false;
    this.headlightRightBroken = false;
    this.aquaplaningActive = false;
    this.absActive = false;
    this.espActive = false;

    this.currentSurface = { type: 'dry', mu: 1.02, label: 'SUCHY ASFALT' };

    this.impactEvents = [];
    this.majorCrashDetected = false;
    this.majorCrashSpeedKmh = 0;
    this.majorCrashTime = 0;
    this.elapsedTime = 0;

    this.brakingMeasure = {
      active: false,
      startPos: null,
      startSpeedKmh: 0,
      distance: 0,
      completed: false,
      finalDistance: null,
      surfaceType: 'dry',
    };

    this.basis = {
      pos: { x: 0, y: 0.7, z: 0 },
      right: { x: -1, y: 0, z: 0 },
      left: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 },
      forward: { x: 0, y: 0, z: 1 },
      vel: { x: 0, y: 0, z: 0 },
      yawRate: 0,
    };

    this.totalMass = 0;
    this.spawnPos = { x: 0, y: 0.03, z: 0 };
    this.spawnYaw = 0;

    this.reset({ x: 0, y: 0.03, z: 0 }, 0);
  }

  reset(pos = this.spawnPos, yaw = this.spawnYaw) {
    this.spawnPos = { ...pos };
    this.spawnYaw = yaw;

    this.nodes = [];
    this.nodeMap.clear();
    this.beams = [];
    this.beamPairSet = new Set();
    this.wheels = [];
    this.parts = {
      frontBumper: { label: 'Zderzak przedni M', mountBeams: [], nodeIds: [], detached: false, damage: 0 },
      hood: { label: 'Maska silnika', mountBeams: [], nodeIds: [], detached: false, damage: 0 },
      doorFL: { label: 'Drzwi przednie L', mountBeams: [], nodeIds: [], detached: false, damage: 0 },
      doorFR: { label: 'Drzwi przednie P', mountBeams: [], nodeIds: [], detached: false, damage: 0 },
      rearBumper: { label: 'Zderzak tylny M', mountBeams: [], nodeIds: [], detached: false, damage: 0 },
      wheelFL: { label: 'Koło przednie L', mountBeams: [], nodeIds: [], detached: false, damage: 0 },
      wheelFR: { label: 'Koło przednie P', mountBeams: [], nodeIds: [], detached: false, damage: 0 },
      wheelRL: { label: 'Koło tylne L', mountBeams: [], nodeIds: [], detached: false, damage: 0 },
      wheelRR: { label: 'Koło tylne P', mountBeams: [], nodeIds: [], detached: false, damage: 0 },
    };

    this.throttle = 0;
    this.brake = 0;
    this.steerInput = 0;
    this.steerAngle = 0;
    this.handbrake = false;
    this.cruiseTargetSpeed = null;

    this.speedMs = 0;
    this.speedKmh = 0;
    this.rpm = 850;
    this.gear = 'N';
    this.rollDeg = 0;
    this.pitchDeg = 0;
    this.liveG = 0;
    this.latG = 0;
    this.longG = 0;
    this.peakG = 0;
    this.prevCabinVel = { x: 0, y: 0, z: 0 };
    this.filteredAccel = { x: 0, y: 0, z: 0 };

    this.windshieldShattered = false;
    this.windshieldImpactLocal = { x: 0.25, y: 0.92, z: 0.85 };
    this.rearGlassShattered = false;
    this.sideGlassLeftShattered = false;
    this.sideGlassRightShattered = false;
    this.airbagsDeployed = false;
    this.airbagDeployTime = -1;
    this.radiatorDamaged = false;
    this.engineAlive = true;
    this.headlightLeftBroken = false;
    this.headlightRightBroken = false;
    this.aquaplaningActive = false;
    this.absActive = false;
    this.espActive = false;

    this.impactEvents = [];
    this.majorCrashDetected = false;
    this.majorCrashSpeedKmh = 0;
    this.majorCrashTime = 0;
    this.elapsedTime = 0;
    this.brakingMeasure = {
      active: false,
      startPos: null,
      startSpeedKmh: 0,
      distance: 0,
      completed: false,
      finalDistance: null,
      surfaceType: 'dry',
    };

    this._buildTopology();
    for (const part of Object.values(this.parts)) part.fractures = [];
    this.selfContact = contactEdges(this.nodes, this.beams);
    this.contactPairs = panelPairs(this.nodes, this.beams);
    this.pendingTime = 0;
    this.firstContact = null;
    this.pulse = null;
    this.energy = null;
    this.crashMetrics = {
      selfContacts: 0, maxPenetrationM: 0, skinPenetrationM: 0,
      railWorkJ: 0, peakContacts: 0, peakCrushM: 0, peakSectionsM: [],
      peakFolded: false, pillarLeftM: 0, pillarRightM: 0,
    };
    this._updateBasis(0.016);
  }

  _addNode(id, lx, ly, lz, mass, opts = {}) {
    const cosY = Math.cos(this.spawnYaw);
    const sinY = Math.sin(this.spawnYaw);
    const wx = this.spawnPos.x + lx * cosY + lz * sinY;
    const wy = this.spawnPos.y + ly;
    const wz = this.spawnPos.z - lx * sinY + lz * cosY;

    const node = {
      index: this.nodes.length,
      id,
      x: wx,
      y: wy,
      z: wz,
      vx: 0,
      vy: 0,
      vz: 0,
      fx: 0,
      fy: 0,
      fz: 0,
      lx,
      ly,
      lz,
      mass,
      invMass: 1 / mass,
      radius: opts.radius ?? 0.13,
      partId: opts.partId ?? 'chassis',
      foldU: 0, foldV: 0,
      zone: opts.zone ?? 'cabin',
      isWheel: !!opts.isWheel,
      wheelIndex: opts.wheelIndex ?? -1,
      groundContact: false,
      contactIntensity: 0,
      damageAccum: 0,
      scrapeAccum: 0,
    };

    this.nodes.push(node);
    this.nodeMap.set(id, node);
    if (this.parts[node.partId]) {
      this.parts[node.partId].nodeIds.push(node.index);
    }
    return node;
  }

  _addBeam(idA, idB, cfg) {
    const a = this.nodeMap.get(idA);
    const b = this.nodeMap.get(idB);
    if (!a || !b) throw new Error(`Missing node for beam ${idA}-${idB}`);

    const key = a.index < b.index ? `${a.index}:${b.index}` : `${b.index}:${a.index}`;
    if (!cfg.isStrut && this.beamPairSet.has(key)) return null;
    this.beamPairSet.add(key);

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-4) return null;

    const dtRef = 1 / 960;
    const mEff = (a.mass * b.mass) / (a.mass + b.mass);
    const kMax = (0.19 * mEff) / (dtRef * dtRef);
    const k = Math.min(cfg.k ?? 120000, kMax);
    const dCrit = 2 * Math.sqrt(k * mEff);
    const dDefault = dCrit * (cfg.zeta ?? 0.30);
    const d = Math.min(cfg.d ?? dDefault, dCrit * 0.65);

    const beam = {
      a: a.index,
      b: b.index,
      origLen: cfg.restLen ?? dist,
      restLen: cfg.restLen ?? dist,
      k,
      d,
      panelAxis: cfg.type === 'panel' ? panelAxis(a, b) : null,
      type: cfg.type ?? 'frame',
      zone: cfg.zone ?? 'cabin',
      deformThreshold: cfg.deformThreshold ?? 0.08,
      plasticRate: cfg.plasticRate ?? 0.48,
      minLenRatio: cfg.minLenRatio ?? 0.26,
      maxLenRatio: cfg.maxLenRatio ?? 1.45,
      breakThreshold: cfg.breakThreshold ?? 0.45,
      joint: cfg.joint,
      releaseM: cfg.releaseM,
      overload: 0,
      yieldM: cfg.yieldM,
      broken: false,
      stress: 0,
      deformRatio: 0,
      partMount: cfg.partMount ?? null,
      isStrut: !!cfg.isStrut,
      bumpStopLen: cfg.bumpStopLen ?? 0,
      droopStopLen: cfg.droopStopLen ?? 0,
    };

    this.beams.push(beam);
    if (beam.partMount && this.parts[beam.partMount]) {
      this.parts[beam.partMount].mountBeams.push(beam);
    }
    return beam;
  }

  _linkWideSlice(s, cfg) {
    const [bl, bm, br, tl, tm, tr] = s;
    this._addBeam(bl, bm, cfg); this._addBeam(tl, tm, cfg);
    this._addBeam(bl, tl, cfg); this._addBeam(bm, tm, cfg);
    this._addBeam(bl, tm, cfg); this._addBeam(bm, tl, cfg);
    this._addBeam(bm, br, cfg); this._addBeam(tm, tr, cfg);
    this._addBeam(br, tr, cfg);
    this._addBeam(bm, tr, cfg); this._addBeam(br, tm, cfg);
    this._addBeam(bl, br, { ...cfg, k: (cfg.k ?? 100000) * 0.45 });
    this._addBeam(tl, tr, { ...cfg, k: (cfg.k ?? 100000) * 0.45 });
  }

  _linkWideSlicePair(sA, sB, cfg) {
    for (let i = 0; i < 6; i++) {
      const stage = cfg.railStage;
      this._addBeam(sA[i], sB[i], stage ? { ...cfg, ...stage } : cfg);
    }
    for (const [c0, c1, c2, c3] of [[0, 1, 3, 4], [1, 2, 4, 5]]) {
      this._addBeam(sA[c0], sB[c2], cfg);
      this._addBeam(sA[c2], sB[c0], cfg);
      this._addBeam(sA[c1], sB[c3], cfg);
      this._addBeam(sA[c3], sB[c1], cfg);
      this._addBeam(sA[c0], sB[c1], cfg);
      this._addBeam(sA[c1], sB[c0], cfg);
      this._addBeam(sA[c2], sB[c3], cfg);
      this._addBeam(sA[c3], sB[c2], cfg);
      this._addBeam(sA[c0], sB[c3], cfg);
      this._addBeam(sA[c1], sB[c2], cfg);
    }
  }

  _linkPanelGrid(gridIds, cfg) {
    const rows = gridIds.length;
    const cols = gridIds[0].length;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (c + 1 < cols) this._addBeam(gridIds[r][c], gridIds[r][c + 1], cfg);
        if (r + 1 < rows) this._addBeam(gridIds[r][c], gridIds[r + 1][c], cfg);
        if (r + 1 < rows && c + 1 < cols) {
          this._addBeam(gridIds[r][c], gridIds[r + 1][c + 1], cfg);
          this._addBeam(gridIds[r][c + 1], gridIds[r + 1][c], cfg);
        }
        if (c + 2 < cols) {
          this._addBeam(gridIds[r][c], gridIds[r][c + 2], {
            ...cfg,
            k: (cfg.k ?? 45000) * 0.42,
            deformThreshold: (cfg.deformThreshold ?? 0.025) * 0.75,
          });
        }
        if (r + 2 < rows) {
          this._addBeam(gridIds[r][c], gridIds[r + 2][c], {
            ...cfg,
            k: (cfg.k ?? 45000) * 0.42,
            deformThreshold: (cfg.deformThreshold ?? 0.025) * 0.75,
          });
        }
      }
    }
  }

  // Add intermediate web nodes at the half-width of each front bay.
  // Transfer mass from the adjacent nodes to preserve both mass and CG.
  _refineFront() {
    const web = { type: 'web', zone: 'front', k: 64000, zeta: 0.32,
      deformThreshold: 0.044, plasticRate: 0.55, breakThreshold: 0.62, minLenRatio: 0.24 };
    for (const side of ['l', 'r']) {
      let previous;
      for (const [level, slice] of ['f0', 'f05', 'f1'].entries()) {
        const pair = [];
        for (const row of ['b', 't']) {
          const a = this.nodeMap.get(slice + '_' + row + side);
          const b = this.nodeMap.get(slice + '_' + row + 'm');
          const mass = 4 + level;
          for (const donor of [a, b]) {
            donor.mass -= mass / 2;
            donor.invMass = 1 / donor.mass;
          }
          const id = slice + '_web_' + row + side;
          this._addNode(id, (a.lx+b.lx)/2, (a.ly+b.ly)/2, (a.lz+b.lz)/2,
            mass, {zone: 'front', radius: 0.115});
          pair.push(id);
          for (const end of [a.id, b.id, slice + '_' + (row === 'b' ? 't' : 'b') + side]) {
            this._addBeam(id, end, web);
          }
          if (previous) {
            const j = row === 'b' ? 0 : 1;
            this._addBeam(previous[j], id, { ...web, k: 90000 + level * 18000,
              yieldM: crushStages[level-1].yieldM });
            this._addBeam(previous[1-j], id, web);
          }
        }
        this._addBeam(pair[0], pair[1], web);
        previous = pair;
      }
    }
  }

  _buildTopology() {
    // --- 1. BMW 3 SERIES (G20) 3-WIDE SEDAN CHASSIS & 3-STAGE FRONT CRUMPLE CAGE ---
    // Wheelbase: +1.42 to -1.42 (2.84m). Total length: +2.34 to -2.30 (4.64m). Width: 1.84m. Roof: 1.43m.

    // Slice F0: Front Radiator Core / Twin-Kidney Support (z = +2.18)
    this._addNode('f0_bl',  0.74, 0.30,  2.14, 14, { zone: 'front', radius: 0.085 });
    this._addNode('f0_bm',  0.00, 0.30,  2.20, 14, { zone: 'front', radius: 0.085 });
    this._addNode('f0_br', -0.74, 0.30,  2.14, 14, { zone: 'front', radius: 0.085 });
    this._addNode('f0_tl',  0.72, 0.76,  2.10, 12, { zone: 'front', radius: 0.13 });
    this._addNode('f0_tm',  0.00, 0.78,  2.16, 12, { zone: 'front', radius: 0.13 });
    this._addNode('f0_tr', -0.72, 0.76,  2.10, 12, { zone: 'front', radius: 0.13 });

    // Slice F05: Mid Front Crumple Bay (z = +1.78)
    this._addNode('f05_bl',  0.76, 0.30,  1.78, 18, { zone: 'front', radius: 0.09 });
    this._addNode('f05_bm',  0.00, 0.30,  1.80, 18, { zone: 'front', radius: 0.09 });
    this._addNode('f05_br', -0.76, 0.30,  1.78, 18, { zone: 'front', radius: 0.09 });
    this._addNode('f05_tl',  0.76, 0.84,  1.76, 14, { zone: 'front', radius: 0.13 });
    this._addNode('f05_tm',  0.00, 0.86,  1.78, 14, { zone: 'front', radius: 0.13 });
    this._addNode('f05_tr', -0.76, 0.84,  1.76, 14, { zone: 'front', radius: 0.13 });

    // Slice F1: Front Axle / Shock Towers / Engine Bay (z = +1.37 — exact BMW M3 E92 GTS front axle!)
    this._addNode('f1_bl',  0.74, 0.30,  1.37, 34, { zone: 'front', radius: 0.15 });
    this._addNode('f1_bm',  0.00, 0.32,  1.37, 42, { zone: 'front', radius: 0.17 });
    this._addNode('f1_br', -0.74, 0.30,  1.37, 34, { zone: 'front', radius: 0.15 });
    this._addNode('f1_tl',  0.76, 0.89,  1.37, 26, { zone: 'front', radius: 0.13 });
    this._addNode('f1_tm',  0.00, 0.88,  1.37, 22, { zone: 'front', radius: 0.13 });
    this._addNode('f1_tr', -0.76, 0.89,  1.37, 26, { zone: 'front', radius: 0.13 });
    // Rigid BMW S65 4.0L V8 Engine Block & Transmission Core (5 rigid high-stiffness nodes, ~190 kg, low CG)
    // Positioned strictly inside the real BMW M3 E92 engine bay (y=0.43..0.66, z=0.88..1.52) so it NEVER pokes through the hood!
    this._addNode('eng_fl',  0.22, 0.44,  1.48, 48, { zone: 'front', radius: 0.20 });
    this._addNode('eng_fr', -0.22, 0.44,  1.48, 48, { zone: 'front', radius: 0.20 });
    this._addNode('eng_rl',  0.22, 0.43,  0.90, 48, { zone: 'front', radius: 0.20 });
    this._addNode('eng_rr', -0.22, 0.43,  0.90, 48, { zone: 'front', radius: 0.20 });
    this._addNode('engine',  0.00, 0.65,  1.20, 36, { zone: 'front', radius: 0.19 }); // top V8 carbon plenum apex

    // Slice C0: Firewall / A-Pillar Base (z = +0.62)
    this._addNode('c0_bl',  0.80, 0.28,  0.62, 44, { zone: 'cabin', radius: 0.15 });
    this._addNode('c0_bm',  0.00, 0.28,  0.62, 38, { zone: 'cabin', radius: 0.15 });
    this._addNode('c0_br', -0.80, 0.28,  0.62, 44, { zone: 'cabin', radius: 0.15 });
    this._addNode('c0_ml',  0.84, 0.94,  0.62, 28, { zone: 'cabin', radius: 0.13 });
    this._addNode('c0_mm',  0.00, 0.95,  0.64, 22, { zone: 'cabin', radius: 0.13 });
    this._addNode('c0_mr', -0.84, 0.94,  0.62, 28, { zone: 'cabin', radius: 0.13 });
    // Sleek Raked Windshield Top / A-Pillar Roof (z = +0.02)
    this._addNode('c0_rl',  0.60, 1.40,  0.02, 16, { zone: 'cabin', radius: 0.12 });
    this._addNode('c0_rm',  0.00, 1.43,  0.05, 14, { zone: 'cabin', radius: 0.12 });
    this._addNode('c0_rr', -0.60, 1.40,  0.02, 16, { zone: 'cabin', radius: 0.12 });

    // Slice C1: B-Pillar / Driver Safety Cell (z = -0.36)
    this._addNode('c1_bl',  0.80, 0.28, -0.36, 50, { zone: 'cabin', radius: 0.15 });
    this._addNode('c1_bm',  0.00, 0.28, -0.36, 44, { zone: 'cabin', radius: 0.15 });
    this._addNode('c1_br', -0.80, 0.28, -0.36, 50, { zone: 'cabin', radius: 0.15 });
    this._addNode('c1_ml',  0.84, 0.95, -0.36, 26, { zone: 'cabin', radius: 0.13 });
    this._addNode('c1_mm',  0.00, 0.95, -0.36, 22, { zone: 'cabin', radius: 0.13 });
    this._addNode('c1_mr', -0.84, 0.95, -0.36, 26, { zone: 'cabin', radius: 0.13 });
    // Roof Mid Arch (z = -0.46)
    this._addNode('c1_rl',  0.60, 1.42, -0.46, 16, { zone: 'cabin', radius: 0.12 });
    this._addNode('c1_rm',  0.00, 1.45, -0.46, 14, { zone: 'cabin', radius: 0.12 });
    this._addNode('c1_rr', -0.60, 1.42, -0.46, 16, { zone: 'cabin', radius: 0.12 });

    // Slice R0: Rear Axle / Rear Shock Towers / C-Pillar Base (z = -1.37 — exact BMW M3 E92 GTS rear axle!)
    this._addNode('r0_bl',  0.76, 0.30, -1.37, 46, { zone: 'rear', radius: 0.15 });
    this._addNode('r0_bm',  0.00, 0.30, -1.37, 44, { zone: 'rear', radius: 0.15 });
    this._addNode('r0_br', -0.76, 0.30, -1.37, 46, { zone: 'rear', radius: 0.15 });
    this._addNode('r0_ml',  0.80, 0.96, -1.37, 28, { zone: 'rear', radius: 0.13 });
    this._addNode('r0_mm',  0.00, 0.97, -1.37, 22, { zone: 'rear', radius: 0.13 });
    this._addNode('r0_mr', -0.80, 0.96, -1.37, 28, { zone: 'rear', radius: 0.13 });
    // Sleek Sedan C-Pillar Roof Rear (z = -1.04 -> distinct trunk behind!)
    this._addNode('r0_rl',  0.58, 1.36, -1.04, 15, { zone: 'cabin', radius: 0.12 });
    this._addNode('r0_rm',  0.00, 1.39, -1.04, 13, { zone: 'cabin', radius: 0.12 });
    this._addNode('r0_rr', -0.58, 1.36, -1.04, 15, { zone: 'cabin', radius: 0.12 });

    // Slice R1: Sedan Trunk Tail / Rear Crumple Zone (z = -2.22)
    this._addNode('r1_bl',  0.74, 0.34, -2.18, 22, { zone: 'rear', radius: 0.14 });
    this._addNode('r1_bm',  0.00, 0.34, -2.22, 22, { zone: 'rear', radius: 0.14 });
    this._addNode('r1_br', -0.74, 0.34, -2.18, 22, { zone: 'rear', radius: 0.14 });
    this._addNode('r1_tl',  0.74, 0.92, -2.16, 16, { zone: 'rear', radius: 0.13 });
    this._addNode('r1_tm',  0.00, 0.94, -2.20, 16, { zone: 'rear', radius: 0.13 });
    this._addNode('r1_tr', -0.74, 0.92, -2.16, 16, { zone: 'rear', radius: 0.13 });

    const sF0  = ['f0_bl',  'f0_bm',  'f0_br',  'f0_tl',  'f0_tm',  'f0_tr'];
    const sF05 = ['f05_bl', 'f05_bm', 'f05_br', 'f05_tl', 'f05_tm', 'f05_tr'];
    const sF1  = ['f1_bl',  'f1_bm',  'f1_br',  'f1_tl',  'f1_tm',  'f1_tr'];
    const sC0  = ['c0_bl',  'c0_bm',  'c0_br',  'c0_ml',  'c0_mm',  'c0_mr'];
    const sC1  = ['c1_bl',  'c1_bm',  'c1_br',  'c1_ml',  'c1_mm',  'c1_mr'];
    const sR0  = ['r0_bl',  'r0_bm',  'r0_br',  'r0_ml',  'r0_mm',  'r0_mr'];
    const sR1  = ['r1_bl',  'r1_bm',  'r1_br',  'r1_tl',  'r1_tm',  'r1_tr'];

    const frontStage1Cfg = {
      type: 'crumple', zone: 'front',
      k: 64000, zeta: 0.36, deformThreshold: 0.018, plasticRate: 0.78, minLenRatio: 0.22, breakThreshold: 0.78,
    };
    const frontStage2Cfg = {
      type: 'crumple', zone: 'front',
      k: 90000, zeta: 0.35, deformThreshold: 0.024, plasticRate: 0.70, minLenRatio: 0.26, breakThreshold: 0.74,
    };
    const frontStage3Cfg = {
      type: 'crumple', zone: 'front',
      k: 136000, zeta: 0.33, deformThreshold: 0.032, plasticRate: 0.62, minLenRatio: 0.34, breakThreshold: 0.68,
    };
    const cabinCfg = {
      type: 'cabin', zone: 'cabin',
      k: 425500, zeta: 0.31, deformThreshold: 0.052, plasticRate: 0.56, minLenRatio: 0.42, breakThreshold: 0.54,
    };
    const roofCfg = {
      type: 'cabin', zone: 'cabin',
      k: 244200, zeta: 0.31, deformThreshold: 0.044, plasticRate: 0.58, minLenRatio: 0.38, breakThreshold: 0.48,
    };
    const rearCrumpleCfg = {
      type: 'crumple', zone: 'rear',
      k: 96000, zeta: 0.35, deformThreshold: 0.026, plasticRate: 0.66, minLenRatio: 0.28, breakThreshold: 0.70,
    };

    this._refineFront();
    this._linkWideSlice(sF0, frontStage1Cfg);
    this._linkWideSlice(sF05, frontStage2Cfg);
    this._linkWideSlice(sF1, frontStage3Cfg);
    this._linkWideSlice(sC0, cabinCfg);
    this._linkWideSlice(sC1, cabinCfg);
    this._linkWideSlice(sR0, cabinCfg);
    this._linkWideSlice(sR1, rearCrumpleCfg);

    this._linkWideSlicePair(sF0, sF05, { ...frontStage1Cfg, railStage: crushStages[0] });
    this._linkWideSlicePair(sF05, sF1, { ...frontStage2Cfg, railStage: crushStages[1] });
    this._linkWideSlicePair(sF1, sC0, { ...frontStage3Cfg, railStage: crushStages[2] });
    this._linkWideSlicePair(sC0, sC1, cabinCfg);
    this._linkWideSlicePair(sC1, sR0, cabinCfg);
    this._linkWideSlicePair(sR0, sR1, rearCrumpleCfg);

    // Internal rigid V8 engine block tetrahedron/box (non-deforming solid cast aluminum block!)
    const rigidEngineCfg = {
      type: 'frame', zone: 'engine',
      k: 340000, zeta: 0.34, deformThreshold: 0.35, plasticRate: 0.08, minLenRatio: 0.88, breakThreshold: 0.95,
    };
    const engNodes = ['eng_fl', 'eng_fr', 'eng_rl', 'eng_rr', 'engine'];
    for (let i = 0; i < engNodes.length; i++) {
      for (let j = i + 1; j < engNodes.length; j++) {
        this._addBeam(engNodes[i], engNodes[j], rigidEngineCfg);
      }
    }

    // Engine rubber/aluminum mounts linking rigid V8 block to front subframe & firewall (can shear on extreme 90+ km/h hit!)
    const engMountCfg = {
      type: 'crumple', zone: 'front',
      k: 135000, zeta: 0.36, deformThreshold: 0.055, plasticRate: 0.52, minLenRatio: 0.45, breakThreshold: 0.58,
    };
    this._addBeam('eng_fl', 'f1_bl', engMountCfg);
    this._addBeam('eng_fr', 'f1_br', engMountCfg);
    this._addBeam('eng_fl', 'f1_bm', engMountCfg);
    this._addBeam('eng_fr', 'f1_bm', engMountCfg);
    this._addBeam('eng_fl', 'f05_bm', { ...engMountCfg, k: 95000 });
    this._addBeam('eng_fr', 'f05_bm', { ...engMountCfg, k: 95000 });
    this._addBeam('eng_rl', 'c0_bl', engMountCfg);
    this._addBeam('eng_rr', 'c0_br', engMountCfg);
    this._addBeam('eng_rl', 'c0_bm', engMountCfg);
    this._addBeam('eng_rr', 'c0_bm', engMountCfg);
    this._addBeam('engine', 'f1_tl', { ...engMountCfg, k: 85000 });
    this._addBeam('engine', 'f1_tr', { ...engMountCfg, k: 85000 });
    this._addBeam('engine', 'c0_mm', { ...engMountCfg, k: 110000 });

    const sRoof0 = ['c0_ml', 'c0_mm', 'c0_mr', 'c0_rl', 'c0_rm', 'c0_rr'];
    const sRoof1 = ['c1_ml', 'c1_mm', 'c1_mr', 'c1_rl', 'c1_rm', 'c1_rr'];
    const sRoof2 = ['r0_ml', 'r0_mm', 'r0_mr', 'r0_rl', 'r0_rm', 'r0_rr'];
    this._linkWideSlice(sRoof0, roofCfg);
    this._linkWideSlice(sRoof1, roofCfg);
    this._linkWideSlice(sRoof2, roofCfg);
    this._linkWideSlicePair(sRoof0, sRoof1, roofCfg);
    this._linkWideSlicePair(sRoof1, sRoof2, roofCfg);

    for (const [top, bot] of [
      ['c0_rl', 'c0_bl'], ['c0_rr', 'c0_br'], ['c0_rm', 'c0_bm'],
      ['c1_rl', 'c1_bl'], ['c1_rr', 'c1_br'],
      ['r0_rl', 'r0_bl'], ['r0_rr', 'r0_br'], ['r0_rm', 'r0_bm'],
    ]) {
      this._addBeam(top, bot, roofCfg);
    }

    // --- 2. 4-WHEEL M-SPORT COILOVER SUSPENSION & WISHBONES (exact BMW M3 E92 track & wheelbase) ---
    const wheelDefs = [
      { id: 'w_fl', part: 'wheelFL', x:  0.79, y: 0.34, z:  1.37, tower: 'f1_tl', oppSub: 'f1_br', fwd: 'f05_bl', aft: 'c0_bl', isFront: true,  side:  1 },
      { id: 'w_fr', part: 'wheelFR', x: -0.79, y: 0.34, z:  1.37, tower: 'f1_tr', oppSub: 'f1_bl', fwd: 'f05_br', aft: 'c0_br', isFront: true,  side: -1 },
      { id: 'w_rl', part: 'wheelRL', x:  0.79, y: 0.34, z: -1.37, tower: 'r0_ml', oppSub: 'r0_br', fwd: 'c1_bl',  aft: 'r1_bl', isFront: false, side:  1 },
      { id: 'w_rr', part: 'wheelRR', x: -0.79, y: 0.34, z: -1.37, tower: 'r0_mr', oppSub: 'r0_bl', fwd: 'c1_br',  aft: 'r1_br', isFront: false, side: -1 },
    ];

    wheelDefs.forEach((wd, idx) => {
      const wn = this._addNode(wd.id, wd.x, wd.y, wd.z, 25, {
        radius: 0.34,
        partId: wd.part,
        zone: 'suspension',
        isWheel: true,
        wheelIndex: idx,
      });

      const towerNode = this.nodeMap.get(wd.tower);
      const rideStrutLen = Math.hypot(towerNode.x - wn.x, towerNode.y - wn.y, towerNode.z - wn.z);
      const preload = wd.isFront ? 0.135 : 0.135;

      const strut = this._addBeam(wd.id, wd.tower, {
        type: 'strut',
        zone: 'suspension',
        k: wd.isFront ? 30500 : 28500, // Sporty BMW 3 Series M-Sport suspension
        d: wd.isFront ? 2650 : 2500,
        restLen: rideStrutLen + preload,
        deformThreshold: 0.38,
        plasticRate: 0.35,
        breakThreshold: 0.62,
        partMount: wd.part,
        isStrut: true,
        bumpStopLen: rideStrutLen - 0.10,
        droopStopLen: rideStrutLen + 0.15,
      });

      const wishboneCfg = {
        type: 'wishbone',
        zone: 'suspension',
        k: 145000,
        zeta: 0.30,
        deformThreshold: 0.085,
        plasticRate: 0.48,
        breakThreshold: 0.28,
        partMount: wd.part,
      };

      const lateralArm = this._addBeam(wd.id, wd.oppSub, wishboneCfg);
      const rearArm = this._addBeam(wd.id, wd.aft, wishboneCfg);
      const frontArm = this._addBeam(wd.id, wd.fwd, { ...wishboneCfg, k: 115000, breakThreshold: 0.26 });
      // Store control-arm anchor node refs for 3D mechanical suspension visuals!
      const lowerSubNode = this.nodeMap.get(wd.isFront ? (wd.side > 0 ? 'f1_bl' : 'f1_br') : (wd.side > 0 ? 'r0_bl' : 'r0_br'));
      const aftAnchorNode = this.nodeMap.get(wd.aft);
      const fwdAnchorNode = this.nodeMap.get(wd.fwd);

      this.wheels.push({
        index: idx,
        id: wd.id,
        partId: wd.part,
        node: wn,
        towerNode,
        lowerSubNode,
        aftAnchorNode,
        fwdAnchorNode,
        strut, frontArm, rearArm, lateralArm,
        rimDent: 0, dentAngle: 0, impactPulse: 0, leakRate: 0, pressure: 1, toe: 0,
        rideStrutLen,
        isFront: wd.isFront,
        side: wd.side,
        radius: 0.34,
        spinAngle: 0,
        angularVel: 0,
        steerAngle: 0,
        compression: 0,
        normalLoad: 0,
        slipRatio: 0,
        slipAngle: 0,
        gripUsage: 0,
        skidIntensity: 0,
        waterIntensity: 0,
        aquaplaning: false,
        grounded: false,
        surface: { type: 'dry', mu: 1.02, label: 'SUCHY ASFALT' },
        detached: false,
        deflated: false,
        brakeHeat: 0,
        camberBend: 0,
      });
    });

    // --- 3. HIGH-DENSITY DETACHABLE BMW M-SPORT PANELS ---
    this._buildDetachablePanels();

    this.totalMass = this.nodes.reduce((sum, n) => sum + n.mass, 0);
  }

  _buildDetachablePanels() {
    // 1) M-Sport Front Bumper (5 x 2 physical node grid = 10 nodes)
    const fbXs = [-0.84, -0.44, 0.00, 0.44, 0.84];
    const fbZs = [ 2.18,  2.30, 2.35, 2.30, 2.18];
    const fbGrid = [[], []];
    for (let r = 0; r < 2; r++) {
      const y = r === 0 ? 0.27 : 0.56;
      for (let c = 0; c < 5; c++) {
        const id = `fb_${r}_${c}`;
        this._addNode(id, fbXs[c], y, fbZs[c], 3.2, { partId: 'frontBumper', zone: 'front', radius: 0.085 });
        fbGrid[r].push(id);
      }
    }
    this._linkPanelGrid(fbGrid, {
      type: 'panel', zone: 'front', k: 38000, zeta: 0.32,
      deformThreshold: 0.02, plasticRate: 0.72, minLenRatio: 0.30, breakThreshold: 0.72,
    });

    const fbMount = {
      type: 'mount', zone: 'front', k: 24000, zeta: 0.32,
      deformThreshold: 0.04, plasticRate: 0.45, breakThreshold: 0.26, partMount: 'frontBumper',
    };
    const fbTargetsB = ['f0_br', 'f0_br', 'f0_bm', 'f0_bl', 'f0_bl'];
    const fbTargetsT = ['f0_tr', 'f0_tr', 'f0_tm', 'f0_tl', 'f0_tl'];
    for (let c = 0; c < 5; c++) {
      this._addBeam(fbGrid[0][c], fbTargetsB[c], fbMount);
      this._addBeam(fbGrid[1][c], fbTargetsT[c], fbMount);
    }
    this._addBeam(fbGrid[0][0], 'f0_tr', fbMount);
    this._addBeam(fbGrid[0][4], 'f0_tl', fbMount);
    this._addBeam(fbGrid[1][2], 'f0_bm', fbMount);

    // 2) Long Sculpted BMW Powerdome Hood (3 x 3 physical node grid = 9 nodes)
    const hdXs = [-0.74, 0.00, 0.74];
    const hdRows = [
      { z: 2.14, yBase: 0.77, yMid: 0.80 },
      { z: 1.40, yBase: 0.88, yMid: 0.93 },
      { z: 0.65, yBase: 0.95, yMid: 0.99 },
    ];
    const hdGrid = [[], [], []];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const id = `hd_${r}_${c}`;
        const y = c === 1 ? hdRows[r].yMid : hdRows[r].yBase;
        this._addNode(id, hdXs[c], y, hdRows[r].z, 3.0, { partId: 'hood', zone: 'front', radius: 0.10 });
        hdGrid[r].push(id);
      }
    }
    this._linkPanelGrid(hdGrid, {
      type: 'panel', zone: 'front', k: 34000, zeta: 0.32,
      deformThreshold: 0.018, plasticRate: 0.74, minLenRatio: 0.30, breakThreshold: 0.75,
    });

    const hdLatch = { type: 'mount', zone: 'front', partMount: 'hood',
      joint: 'latch', k: 95000, zeta: 0.48, releaseM: 0.045 };
    const hdHinge = { ...hdLatch, joint: 'hinge', k: 185000, releaseM: 0.085 };
    const hdBrace = { type: 'mount', zone: 'front', partMount: 'hood',
      k: 24000, zeta: 0.32, deformThreshold: 0.04, breakThreshold: 0.18 };
    this._addBeam('hd_0_0', 'f0_tr', hdLatch);
    this._addBeam('hd_0_1', 'f0_tm', hdLatch);
    this._addBeam('hd_0_2', 'f0_tl', hdLatch);
    this._addBeam('hd_0_0', 'f05_tr', hdBrace);
    this._addBeam('hd_0_2', 'f05_tl', hdBrace);
    this._addBeam('hd_1_0', 'f1_tr', hdBrace);
    this._addBeam('hd_1_2', 'f1_tl', hdBrace);
    this._addBeam('hd_2_0', 'c0_mr', hdHinge);
    this._addBeam('hd_2_2', 'c0_ml', hdHinge);
    this._addBeam('hd_2_0', 'f1_tr', hdBrace);
    this._addBeam('hd_2_2', 'f1_tl', hdBrace);

    // 3) Sculpted Front Doors L & R (3 x 2 physical node grids = 6 nodes each)
    for (const sideCfg of [
      { key: 'doorFL', s: 1, pref: 'dl', aB: 'c0_bl', aM: 'c0_ml', bB: 'c1_bl', bM: 'c1_ml' },
      { key: 'doorFR', s: -1, pref: 'dr', aB: 'c0_br', aM: 'c0_mr', bB: 'c1_br', bM: 'c1_mr' },
    ]) {
      const p = sideCfg.pref;
      const x = sideCfg.s * 0.89;
      const zCols = [0.60, 0.12, -0.36];
      const dGrid = [[], []];
      for (let r = 0; r < 2; r++) {
        const y = r === 0 ? 0.31 : 0.93;
        for (let c = 0; c < 3; c++) {
          const id = `${p}_${r}_${c}`;
          this._addNode(id, x, y, zCols[c], 4.2, { partId: sideCfg.key, zone: 'cabin', radius: 0.10 });
          dGrid[r].push(id);
        }
      }
      this._linkPanelGrid(dGrid, {
        type: 'panel', zone: 'cabin', k: 40000, zeta: 0.32,
        deformThreshold: 0.022, plasticRate: 0.68, minLenRatio: 0.32, breakThreshold: 0.72,
      });

      const dHinge = { type: 'mount', zone: 'cabin', k: 210000, zeta: 0.46,
        joint: 'hinge', releaseM: 0.075, partMount: sideCfg.key };
      const dLatch = { ...dHinge, k: 160000, joint: 'latch', releaseM: 0.055 };
      this._addBeam(dGrid[0][0], sideCfg.aB, dHinge);
      this._addBeam(dGrid[1][0], sideCfg.aM, dHinge);
      this._addBeam(dGrid[0][2], sideCfg.bB, dLatch);
      this._addBeam(dGrid[1][2], sideCfg.bM, dLatch);
    }

    // 4) M-Sport Rear Bumper & Diffuser (3 x 2 physical node grid = 6 nodes)
    const rbXs = [0.82, 0.00, -0.82];
    const rbZs = [-2.24, -2.32, -2.24];
    const rbGrid = [[], []];
    for (let r = 0; r < 2; r++) {
      const y = r === 0 ? 0.28 : 0.64;
      for (let c = 0; c < 3; c++) {
        const id = `rb_${r}_${c}`;
        this._addNode(id, rbXs[c], y, rbZs[c], 1.9, { partId: 'rearBumper', zone: 'rear', radius: 0.095 });
        rbGrid[r].push(id);
      }
    }
    this._linkPanelGrid(rbGrid, {
      type: 'panel', zone: 'rear', k: 46000, zeta: 0.34,
      deformThreshold: 0.03, plasticRate: 0.65, minLenRatio: 0.34, breakThreshold: 0.78,
    });

    const rbMount = {
      type: 'mount', zone: 'rear', k: 68000, zeta: 0.36,
      deformThreshold: 0.10, breakThreshold: 0.58, partMount: 'rearBumper',
    };
    const rbTB = ['r1_bl', 'r1_bm', 'r1_br'];
    const rbTT = ['r1_tl', 'r1_tm', 'r1_tr'];
    for (let c = 0; c < 3; c++) {
      this._addBeam(rbGrid[0][c], rbTB[c], rbMount);
      this._addBeam(rbGrid[1][c], rbTT[c], rbMount);
    }
    this._addBeam(rbGrid[0][0], 'r1_tl', rbMount);
    this._addBeam(rbGrid[0][2], 'r1_tr', rbMount);
  }

  setInitialVelocity(speedKmh) {
    const v = speedKmh / 3.6;
    const fx = Math.sin(this.spawnYaw);
    const fz = Math.cos(this.spawnYaw);
    for (const n of this.nodes) {
      n.vx = fx * v;
      n.vy = 0;
      n.vz = fz * v;
    }
    this.prevCabinVel = { x: fx * v, y: 0, z: fz * v };
    this.basis.vel = { ...this.prevCabinVel };
    this.speedMs = v;
    this.speedKmh = speedKmh;
  }

  step(frameDt, world) {
    if (!(frameDt > 0)) return;
    this.energy ??= new Energy(this);
    this.pendingTime += Math.min(frameDt, 0.1);
    while (this.pendingTime + 1e-12 >= TICK) {
      this.pendingTime -= TICK;
      this._tick(TICK, world);
    }
  }

  _tick(clampedDt, world) {
    let throttle = this.throttle;
    let brake = this.brake;
    if (this.cruiseTargetSpeed !== null && this.engineAlive && !this.majorCrashDetected) {
      const err = this.cruiseTargetSpeed - this.speedMs;
      // Balance the same rolling resistance and drag used in the tire model.
      const speed = this.cruiseTargetSpeed;
      const roadLoad = 4 * Math.min(speed * 90, 85) + 0.5 * 1.225 * 0.25 * 2.22 * speed ** 2;
      const traction = 9400 * clamp(1 - speed / 68, 0.22, 1);
      throttle = clamp(roadLoad / traction + err * 0.65, 0, 1);
      brake = clamp((-err - 0.1) * 0.35, 0, 0.8);
    }

    const speedFactor = clamp(this.speedKmh / 120, 0, 1);
    const maxSteer = 0.56 - speedFactor * 0.34;
    const targetSteer = this.steerInput * maxSteer;
    const steerRate = this.steerInput === 0 ? 6.5 : 4.6;
    this.steerAngle += (targetSteer - this.steerAngle) * clamp(steerRate * clampedDt, 0, 1);

    if (brake > 0.5 && this.speedKmh > 12 && !this.brakingMeasure.active && !this.brakingMeasure.completed) {
      this.brakingMeasure.active = true;
      this.brakingMeasure.startPos = { x: this.basis.pos.x, z: this.basis.pos.z };
      this.brakingMeasure.startSpeedKmh = this.speedKmh;
      this.brakingMeasure.surfaceType = this.currentSurface.type;
    }
    if (this.brakingMeasure.active) {
      const dx = this.basis.pos.x - this.brakingMeasure.startPos.x;
      const dz = this.basis.pos.z - this.brakingMeasure.startPos.z;
      this.brakingMeasure.distance = Math.hypot(dx, dz);
      if (this.speedKmh < 1.2 || this.majorCrashDetected) {
        this.brakingMeasure.active = false;
        this.brakingMeasure.completed = true;
        this.brakingMeasure.finalDistance = this.brakingMeasure.distance;
      } else if (brake < 0.1 && throttle > 0.2) {
        this.brakingMeasure.active = false;
      }
    }

    const substeps = 4;
    const dt = clampedDt / substeps;

    this.absActive = false;
    this.espActive = false;
    this.aquaplaningActive = false;

    for (let s = 0; s < substeps; s++) {
      this.elapsedTime += dt;
      this._substep(dt, world, throttle, brake);
    }

    this._updateBasis(clampedDt);
    this._updateTelemetry(clampedDt, throttle);
    this._updatePartStates();
    const m = this.crashMetrics;
    const f = this.basis.forward;
    const n = this.nodeMap;
    m.pillarLeftM = shortening(n.get('c0_ml'), n.get('c1_ml'), f);
    m.pillarRightM = shortening(n.get('c0_mr'), n.get('c1_mr'), f);
    if (this.firstContact || this.majorCrashDetected) {
      const left = shortening(n.get('f0_bl'), n.get('c0_bl'), f);
      const right = shortening(n.get('f0_br'), n.get('c0_br'), f);
      if (Math.max(left, right) > m.peakCrushM) {
        m.peakCrushM = Math.max(left, right);
        m.peakTime = this.elapsedTime;
        m.peakYaw = Math.atan2(f.x, f.z);
        m.peakSide = left >= right ? 'L' : 'R';
        // Retain the signed projections at the same instant as the total.
        // A folded section can reverse in projection even with intact beams.
        const side = left >= right ? '_bl' : '_br';
        let a = n.get('f0' + side);
        m.peakFolded = false;
        for (const [i, slice] of ['f05', 'f1', 'c0'].entries()) {
          const b = n.get(slice + side);
          const loss = shortening(a, b, f);
          m.peakSectionsM[i] = loss;
          if (loss > a.lz - b.lz) m.peakFolded = true;
          a = b;
        }
      }
    }
  }

  _substep(dt, world, throttle, brake) {
    const nodes = this.nodes;
    const beams = this.beams;
    const nCount = nodes.length;
    const energy = this.energy;

    for (let i = 0; i < nCount; i++) {
      const n = nodes[i];
      if (!this.pulse) {
        n.preX = n.vx; n.preY = n.vy; n.preZ = n.vz;
      }
      n.dampX = n.dampY = n.dampZ = 0;
      n.dragX = n.dragZ = 0;
      n.fx = 0;
      n.fy = -n.mass * GRAVITY;
      n.fz = 0;
      n.groundContact = false;
      n.contactIntensity = 0;
    }

    // BMW 3 Series G20 low drag coefficient (Cd = 0.25, A = 2.22 m²)
    const vSq = this.speedMs * this.speedMs;
    if (vSq > 0.1) {
      const dragForce = 0.5 * 1.225 * 0.25 * 2.22 * vSq;
      const dragPerNode = dragForce / 18;
      const invV = 1 / Math.max(0.1, this.speedMs);
      const dvx = this.basis.vel.x * invV;
      const dvz = this.basis.vel.z * invV;
      for (let i = 0; i < 18; i++) {
        nodes[i].fx = nodes[i].dragX = -dvx * dragPerNode;
        nodes[i].fz = nodes[i].dragZ = -dvz * dragPerNode;
      }
    }

    const damageEnabled = this.elapsedTime > 0.25 || !!this.firstContact;

    for (let i = 0; i < beams.length; i++) {
      const bm = beams[i];
      if (bm.broken) continue;

      const a = nodes[bm.a];
      const b = nodes[bm.b];
      if (bm.joint) {
        applyJoint(bm, a, b, this.basis, dt, damageEnabled);
        if (bm.broken) energy.fracture += beamEnergy(this, bm);
        else {
          const x = bm.d*(b.vx-a.vx), y = bm.d*(b.vy-a.vy), z = bm.d*(b.vz-a.vz);
          a.dampX += x; a.dampY += y; a.dampZ += z;
          b.dampX -= x; b.dampY -= y; b.dampZ -= z;
        }
        continue;
      }
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1e-5) continue;

      // Compare elastic work over the preceding drift with the actual
      // stored-energy change. Include beam rotation and strut stop crossings.
      if (bm.lastLength !== undefined) {
        const along = (dx*bm.lastX + dy*bm.lastY + dz*bm.lastZ)/bm.lastLength - bm.lastLength;
        energy.integration += bm.lastForce*along + stored(bm,bm.lastLength) - stored(bm,dist);
      }
      bm.lastLength = dist;
      bm.lastX = dx; bm.lastY = dy; bm.lastZ = dz;
      const invDist = 1 / dist;
      const nx = dx * invDist;
      const ny = dy * invDist;
      const nz = dz * invDist;

      if (bm.yieldM && damageEnabled && dist < bm.restLen) {
        compressRail(bm, dist, this.crashMetrics);
        a.damageAccum = Math.max(a.damageAccum, bm.deformRatio);
        b.damageAccum = Math.max(b.damageAccum, bm.deformRatio);
      }
      const stretch = dist - bm.restLen;
      const effOrigLen = bm.type === 'mount' ? Math.max(bm.origLen, 0.30) : bm.origLen;
      const strain = Math.abs(stretch) / effOrigLen;

      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const rvz = b.vz - a.vz;
      const relVel = rvx * nx + rvy * ny + rvz * nz;

      let kEff = bm.k;
      let dEff = bm.d;
      if (bm.yieldM && relVel > 0 && bm.deformRatio > 0) dEff *= 1.65;

      if (bm.isStrut) {
        if (dist < bm.bumpStopLen) {
          kEff = bm.k * 6.5;
          dEff = bm.d * 2.2;
          // Emit realistic titanium undertray scrape rooster-tail sparks when suspension slams onto bump-stops at speed!
          if (relVel < -2.2 && this.speedKmh > 35 && Math.random() < 0.08 && this.impactEvents.length < 18) {
            this.impactEvents.push({
              x: a.x, y: Math.max(0.04, a.y - a.radius + 0.03), z: a.z,
              intensity: clamp(-relVel / 6.5, 0.45, 1.0),
              kind: 'scrape',
            });
          }
        } else if (dist > bm.droopStopLen) {
          kEff = bm.k * 4.5;
          dEff = bm.d * 1.8;
        }
      }

      if (damageEnabled && !bm.isStrut && !bm.yieldM && strain > bm.deformThreshold) {
        const excess = strain - bm.deformThreshold;
        const targetRest = bm.restLen + Math.sign(stretch) * excess * bm.origLen * bm.plasticRate * 0.25;
        bm.restLen = clamp(targetRest, bm.origLen * bm.minLenRatio, bm.origLen * bm.maxLenRatio);
        bm.deformRatio = Math.min(1, Math.abs(bm.origLen - bm.restLen) / (bm.origLen * (1 - bm.minLenRatio)));
        if (bm.deformRatio > a.damageAccum) a.damageAccum = bm.deformRatio;
        if (bm.deformRatio > b.damageAccum) b.damageAccum = bm.deformRatio;
        energy.plastic += 0.5 * bm.k * (stretch * stretch - (dist - bm.restLen)**2);
        if (bm.panelAxis) recordShortening(bm, a, b);
        dEff *= 1.65;
      }

      const tensionOnly = bm.yieldM || bm.type === 'mount';
      const extension = (dist - bm.origLen) / effOrigLen;
      const failureStrain = bm.type === 'mount' ? Math.max(extension, strain) : strain;
      // Loss of load path in the panel grid. Shortening of a spanning
      // member approximates severe folding, not a coupon fracture strain.
      const plastic = (bm.restLen - bm.origLen) / bm.origLen;
      const split = bm.type === 'panel' && (plastic > 0.39 || plastic < -0.40);
      if (damageEnabled && (split || ((!tensionOnly || stretch > 0) && failureStrain > bm.breakThreshold))) {
        if (bm.type === 'panel') {
          const part = this.parts[a.partId];
          const weight = clamp(0.5 + (b.damageAccum - a.damageAccum) * 0.25, 0.25, 0.75);
          const center = k => a[k] + (b[k] - a[k]) * weight;
          part.fractures.push({
            a: bm.a, b: bm.b, x: center('lx'), y: center('ly'), z: center('lz'),
            dx: (b.lx - a.lx) / bm.origLen, dy: (b.ly - a.ly) / bm.origLen,
            dz: (b.lz - a.lz) / bm.origLen, time: this.elapsedTime,
          });
        }
        energy.fracture += stored(bm, dist);
        bm.broken = true;
        bm.stress = 1;
        continue;
      }

      bm.lastForce = kEff * (dist - bm.restLen);
      const drag = dEff * relVel;
      a.dampX += nx*drag; a.dampY += ny*drag; a.dampZ += nz*drag;
      b.dampX -= nx*drag; b.dampY -= ny*drag; b.dampZ -= nz*drag;
      const forceMag = clamp(kEff * (dist - bm.restLen) + dEff * relVel, -650000, 650000);
      bm.stress = clamp(strain / Math.max(0.05, bm.breakThreshold * 0.75), 0, 1);

      const fx = nx * forceMag;
      const fy = ny * forceMag;
      const fz = nz * forceMag;

      a.fx += fx; a.fy += fy; a.fz += fz;
      b.fx -= fx; b.fy -= fy; b.fz -= fz;
    }

    // M-Sport anti-roll bars & rigid internal collision guards (V8 engine block vs front core, wheels vs firewall/engine)
    for (const n of nodes) {
      n.baseX = n.fx; n.baseY = n.fy; n.baseZ = n.fz;
    }
    this._applyAntiRollBar(0, 1, 16000);
    this._applyAntiRollBar(2, 3, 12000);
    this._applyInternalRigidCollisions();
    const contacts = resolvePanels(this.contactPairs);
    this.crashMetrics.peakContacts = Math.max(this.crashMetrics.peakContacts, contacts);
    for (const n of nodes) {
      n.guardX = n.fx - n.baseX;
      n.guardY = n.fy - n.baseY;
      n.guardZ = n.fz - n.baseZ;
    }
    this._applyWheelTireForces(world, throttle, brake, dt);

    for (let i = 0; i < nCount; i++) {
      const n = nodes[i];
      // At rest on a flat road or on the front plane of a rigid box,
      // an inward normal force is balanced by the static reaction. Do not
      // repeatedly accelerate a stationary node into the same constraint.
      const support = n.support;
      const onWall = support && n.vz === 0 && n.fz > 0 &&
        Math.abs(n.z + n.radius - support.zMin) < 1e-8 &&
        n.x >= support.xMin && n.x <= support.xMax && n.y >= support.yMin && n.y <= support.yMax;
      if (!onWall) n.support = null;
      n.compacted = !onWall && n.vz === 0 && n.fz > 0 && !!world.honeycomb?.supports(n);
      if (n.compacted) n.fz = 0;
      if (n.vy === 0 && n.fy < 0 && Math.abs(n.y - n.radius) < 1e-8 && world.getGroundHeight(n.x, n.z) === 0) {
        n.fy = 0;
      }
      if (onWall) {
        const impulse = n.fz * n.invMass * dt;
        if (n.isWheel) {
          const { forward, up } = this.basis;
          strikeWheel(this.wheels[n.wheelIndex], impulse, Math.atan2(forward.z, up.z));
        }
        // Coulomb friction for sustained contact. The normal reaction
        // does no work while the front face holds the node at rest.
        const slip = Math.hypot(n.vx, n.vy);
        if (slip > 0) {
          const scale = Math.max(0, 1 - 0.32 * impulse / slip);
          energy.contact += 0.5 * n.mass * slip**2 * (1 - scale**2);
          n.vx *= scale;
          n.vy *= scale;
        }
        n.fz = 0;
      }
      n.beforeX = n.vx; n.beforeY = n.vy; n.beforeZ = n.vz;
      n.wallDelta = 0;
      n.vx += n.fx * n.invMass * dt;
      n.vy += n.fy * n.invMass * dt;
      n.vz += n.fz * n.invMass * dt;

      n.limitX = n.vx; n.limitY = n.vy; n.limitZ = n.vz;
      const spd = Math.hypot(n.vx, n.vy, n.vz);
      if (spd > 68) {
        const sc = 68 / spd;
        n.vx *= sc; n.vy *= sc; n.vz *= sc;
      }

      n.freeX = n.vx; n.freeY = n.vy; n.freeZ = n.vz;
    }
    resolveEdges(this.selfContact, dt, this.crashMetrics);
    for (let i = 0; i < nCount; i++) {
      const n = nodes[i];
      // Use one midpoint velocity for the simultaneous force and contact
      // impulses. Otherwise the intermediate free velocity of a pinned
      // node counts as both damping and spurious integration work.
      const mx = (n.beforeX+n.vx)/2, my = (n.beforeY+n.vy)/2, mz = (n.beforeZ+n.vz)/2;
      energy.damping -= dt * (n.dampX*mx + n.dampY*my + n.dampZ*mz);
      energy.guards -= dt * (n.guardX*mx + n.guardY*my + n.guardZ*mz);
      energy.external += dt * ((n.dragX + n.fx - n.baseX - n.guardX) * mx
        + (n.dragZ + n.fz - n.baseZ - n.guardZ) * mz);
      energy.limit += n.mass*((n.limitX-n.freeX)*mx + (n.limitY-n.freeY)*my + (n.limitZ-n.freeZ)*mz);
      energy.selfContact -= n.mass*((n.vx-n.freeX)*mx + (n.vy-n.freeY)*my + (n.vz-n.freeZ-n.wallDelta)*mz);
      energy.contact -= n.mass*n.wallDelta*mz;
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      n.z += n.vz * dt;

      // Symplectic Euler drifts with the kicked velocity, not the midpoint.
      energy.integration += dt * ((n.vx-mx)*(n.baseX-n.dragX-n.dampX)
        + (n.vy-my)*(n.baseY-n.dampY) + (n.vz-mz)*(n.baseZ-n.dragZ-n.dampZ));
      const rawX = n.x, rawY = n.y, rawZ = n.z;
      const groundH = world.getGroundHeight(n.x, n.z);
      const minY = groundH + n.radius;
      if (n.y <= minY) {
        const beforeGround = kinetic(n);
        const pen = minY - n.y;
        const slope = world.getGroundNormal(n.x, n.z);
        n.x += slope.x * pen;
        n.y += slope.y * pen;
        n.z += slope.z * pen;

        const vn = n.vx * slope.x + n.vy * slope.y + n.vz * slope.z;
        if (vn < 0) {
          const impactSpd = -vn;
          if (n.isWheel && impactSpd > 3) strikeWheel(this.wheels[n.wheelIndex], impactSpd, Math.PI);
          const restitution = impactSpd < 1 ? 0 : (n.isWheel ? 0.12 : 0.06);
          n.vx -= (1 + restitution) * vn * slope.x;
          n.vy -= (1 + restitution) * vn * slope.y;
          n.vz -= (1 + restitution) * vn * slope.z;

          if (!n.isWheel) {
            const vtX = n.vx - (n.vx * slope.x + n.vy * slope.y + n.vz * slope.z) * slope.x;
            const vtZ = n.vz - (n.vx * slope.x + n.vy * slope.y + n.vz * slope.z) * slope.z;
            const drag = Math.exp(-9.5 * dt);
            n.vx = (n.vx - vtX) + vtX * drag;
            n.vz = (n.vz - vtZ) + vtZ * drag;

            const scrapeSpd = Math.hypot(vtX, vtZ);
            if ((scrapeSpd > 5.5 && impactSpd > 1.8) || impactSpd > 4.0) {
              n.contactIntensity = Math.min(1, (scrapeSpd * 0.04) + (impactSpd * 0.11));
              // Time-scaled physical abrasion (only on genuine hard bottom-out, never on gentle ramp entry!)
              if (this.majorCrashDetected || impactSpd > 2.8) {
                n.scrapeAccum = Math.min(1, n.scrapeAccum + n.contactIntensity * dt * 7.5);
              }
              if (Math.random() < 0.14 && this.impactEvents.length < 18) {
                this.impactEvents.push({
                  x: n.x, y: groundH + 0.04, z: n.z,
                  intensity: n.contactIntensity,
                  kind: 'scrape',
                });
              }
            }
          }
        }
        energy.ground += beforeGround - kinetic(n);
        n.groundContact = true;
      }

      const preX = n.vx, preY = n.vy, preZ = n.vz;
      const hit = world.resolveNodeCollision(n, dt);
      n.blockedFront = !!n.support || n.compacted || hit?.kind === 'honeycomb';
      if (hit) {
        const impactSpd = hit.impactSpeed;
        const loss = 0.5 * n.mass * (preX**2 + preY**2 + preZ**2) - kinetic(n);
        energy.contact += loss - (hit.crushJ ?? 0);
        energy.barrier += hit.crushJ ?? 0;
        if (world.honeycomb) energy.stroke = world.honeycomb.maxStroke;
        if (n.isWheel) {
          const f = this.basis.forward, u = this.basis.up;
          const x = hit.x - n.x, y = hit.y - n.y, z = hit.z - n.z;
          const angle = Math.atan2(x*f.x + y*f.y + z*f.z, x*u.x + y*u.y + z*u.z);
          strikeWheel(this.wheels[n.wheelIndex], Math.hypot(n.vx-preX, n.vy-preY, n.vz-preZ), angle);
        }
        if (impactSpd > 2.2) {
          if (!this.majorCrashDetected && (!this.firstContact || this.elapsedTime - this.firstContact.time > 0.2)) {
            this.cruiseTargetSpeed = null;
            this.firstContact = { time: this.elapsedTime, speedKmh: this.speedKmh, kind: hit.kind };
          }
          n.contactIntensity = Math.min(1, impactSpd / 20);
          n.scrapeAccum = Math.min(1, n.scrapeAccum + clamp(impactSpd / 24, 0.08, 0.65));
          if (impactSpd > 3.5 && this.impactEvents.length < 24) {
            this.impactEvents.push({
              x: hit.x, y: hit.y, z: hit.z,
              lx: n.lx, ly: n.ly, lz: n.lz,
              intensity: clamp(impactSpd / 22, 0.15, 1.0),
              kind: hit.kind || 'impact',
            });
          }
        }
      }
      // Work from projecting penetrations out of obstacles while loaded
      // springs remain strained. Keep this numerical term separate.
      energy.projection += (n.x-rawX)*(n.baseX-n.dragX-n.dampX)
        + (n.y-rawY)*(n.baseY-n.dampY) + (n.z-rawZ)*(n.baseZ-n.dragZ-n.dampZ);
    }
    correctEdges(this.selfContact, energy);
    if (this.firstContact) {
      if (!this.pulse) this.pulse = new CrashPulse(this);
      this.pulse.sample();
    }
  }

  _applyInternalRigidCollisions() {
    // 1. Solid interaction between rigid BMW V8 Engine Block and surrounding crumple zone, radiator & hood nodes!
    const engFL = this.nodeMap.get('eng_fl');
    const engFR = this.nodeMap.get('eng_fr');
    const engRL = this.nodeMap.get('eng_rl');
    const engRR = this.nodeMap.get('eng_rr');
    const engTop = this.nodeMap.get('engine');

    const frontNodes = [
      this.nodeMap.get('f0_bl'), this.nodeMap.get('f0_bm'), this.nodeMap.get('f0_br'),
      this.nodeMap.get('f0_tl'), this.nodeMap.get('f0_tm'), this.nodeMap.get('f0_tr'),
      this.nodeMap.get('f05_bl'), this.nodeMap.get('f05_bm'), this.nodeMap.get('f05_br'),
      this.nodeMap.get('f05_tl'), this.nodeMap.get('f05_tm'), this.nodeMap.get('f05_tr'),
      this.nodeMap.get('fb_0_2'), this.nodeMap.get('fb_1_2'),
    ];
    const engineCore = [engFL, engFR, engTop];
    const minEngDist = 0.32;

    for (let i = 0; i < frontNodes.length; i++) {
      const a = frontNodes[i];
      for (let j = 0; j < engineCore.length; j++) {
        const b = engineCore[j];
        const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < minEngDist * minEngDist && dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          const pen = minEngDist - d;
          const nx = dx / d, ny = dy / d, nz = dz / d;
          const push = Math.min(280000, pen * 440000);
          a.fx += nx * push; a.fy += ny * push; a.fz += nz * push;
          b.fx -= nx * push; b.fy -= ny * push; b.fz -= nz * push;
        }
      }
    }

    // 2. Hood-to-V8-Engine interaction: crashing hood collides against the solid V8 plenum and buckles UPWARD over it!
    const hoodNodes = [
      this.nodeMap.get('hd_0_1'), this.nodeMap.get('hd_1_0'),
      this.nodeMap.get('hd_1_1'), this.nodeMap.get('hd_1_2'),
    ];
    const minHoodDist = 0.24;
    for (let i = 0; i < hoodNodes.length; i++) {
      const hn = hoodNodes[i];
      const dx = hn.x - engTop.x, dy = hn.y - engTop.y, dz = hn.z - engTop.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < minHoodDist * minHoodDist && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const pen = minHoodDist - d;
        const nx = dx / d, ny = Math.max(0.45, dy / d), nz = dz / d;
        const nL = Math.hypot(nx, ny, nz) || 1;
        const push = Math.min(120000, pen * 260000);
        hn.fx += (nx / nL) * push; hn.fy += (ny / nL) * push; hn.fz += (nz / nL) * push;
        engTop.fx -= (nx / nL) * push; engTop.fy -= (ny / nL) * push; engTop.fz -= (nz / nL) * push;
      }
    }

    // 3. Firewall-to-V8 interaction: rear of rigid V8 transfers heavy impact momentum into firewall instead of clipping through!
    const fwNodes = [this.nodeMap.get('c0_bm'), this.nodeMap.get('c0_mm')];
    const engRear = [engRL, engRR];
    for (let i = 0; i < fwNodes.length; i++) {
      const fw = fwNodes[i];
      for (let j = 0; j < engRear.length; j++) {
        const er = engRear[j];
        const dx = fw.x - er.x, dy = fw.y - er.y, dz = fw.z - er.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < 0.34 * 0.34 && dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          const pen = 0.34 - d;
          const push = Math.min(300000, pen * 450000);
          fw.fx += (dx / d) * push; fw.fy += (dy / d) * push; fw.fz += (dz / d) * push;
          er.fx -= (dx / d) * push; er.fy -= (dy / d) * push; er.fz -= (dz / d) * push;
        }
      }
    }

    // 4. Prevent wheels from clipping inward into the rigid V8 block or backward through the firewall/A-pillar/door!
    const wheelGuards = [
      { w: this.wheels[0], blockers: [engFL, engRL, this.nodeMap.get('c0_bl'), this.nodeMap.get('c0_ml'), this.nodeMap.get('f1_bm')], minD: 0.62 },
      { w: this.wheels[1], blockers: [engFR, engRR, this.nodeMap.get('c0_br'), this.nodeMap.get('c0_mr'), this.nodeMap.get('f1_bm')], minD: 0.62 },
      { w: this.wheels[2], blockers: [this.nodeMap.get('c1_bl'), this.nodeMap.get('r0_bm')], minD: 0.54 },
      { w: this.wheels[3], blockers: [this.nodeMap.get('c1_br'), this.nodeMap.get('r0_bm')], minD: 0.54 },
    ];
    for (const g of wheelGuards) {
      if (g.w.detached) continue;
      const wn = g.w.node;
      for (const blk of g.blockers) {
        const dx = wn.x - blk.x, dy = wn.y - blk.y, dz = wn.z - blk.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < g.minD * g.minD && dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          const pen = g.minD - d;
          const nx = dx / d, ny = dy / d, nz = dz / d;
          const push = Math.min(320000, pen * 480000);
          wn.fx += nx * push; wn.fy += ny * push; wn.fz += nz * push;
          blk.fx -= nx * push; blk.fy -= ny * push; blk.fz -= nz * push;
        }
      }
    }
  }

  _applyAntiRollBar(idxL, idxR, kArb) {
    const wL = this.wheels[idxL];
    const wR = this.wheels[idxR];
    if (wL.detached || wR.detached || wL.strut.broken || wR.strut.broken) return;

    const lenL = Math.hypot(wL.towerNode.x - wL.node.x, wL.towerNode.y - wL.node.y, wL.towerNode.z - wL.node.z);
    const lenR = Math.hypot(wR.towerNode.x - wR.node.x, wR.towerNode.y - wR.node.y, wR.towerNode.z - wR.node.z);
    const diff = lenL - lenR;
    const f = clamp(diff * kArb, -13500, 13500);

    wL.towerNode.fy -= f;
    wL.node.fy += f;
    wR.towerNode.fy += f;
    wR.node.fy -= f;
  }

  _applyWheelTireForces(world, throttle, brake, dt) {
    const fwd = this.basis.forward;
    const left = this.basis.left;
    const fwdSpeed = this.basis.vel.x * fwd.x + this.basis.vel.z * fwd.z;
    const engineHealth = this.engineAlive ? clamp(this.getZoneIntegrity('front') * 1.15, 0.15, 1) : 0;

    let reverseDrive = 0;
    let serviceBrake = brake;
    if (brake > 0.1 && fwdSpeed < 0.8 && throttle < 0.05) {
      reverseDrive = brake;
      serviceBrake = 0;
    }

    // BMW 330i (258 hp / 400 Nm) Rear-Wheel Drive punch!
    const peakTractive = 9400 * engineHealth;
    const speedFalloff = clamp(1 - Math.abs(fwdSpeed) / 68, 0.22, 1.0);
    const driveForceTotal = (throttle * peakTractive * speedFalloff) - (reverseDrive * 4600 * engineHealth);

    const wheelbase = 2.84;
    const desiredYawRate = (fwdSpeed * Math.tan(this.steerAngle)) / wheelbase;
    const yawError = this.basis.yawRate - desiredYawRate;

    let worstSurface = { type: 'dry', mu: 1.02, label: 'SUCHY ASFALT' };

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const wn = w.node;

      if (w.detached) {
        w.grounded = wn.groundContact;
        w.normalLoad = 0;
        w.compression = 0;
        w.gripUsage = 0;
        w.skidIntensity = 0;
        w.waterIntensity = 0;
        continue;
      }

      const strutLen = Math.hypot(w.towerNode.x - wn.x, w.towerNode.y - wn.y, w.towerNode.z - wn.z);
      const compMeters = clamp(w.strut.restLen - strutLen, 0, 0.35);
      w.compression = clamp((w.rideStrutLen - strutLen + 0.10) / 0.22, 0, 1);

      const groundH = world.getGroundHeight(wn.x, wn.z);
      const grounded = wn.y <= groundH + wn.radius + 0.045;
      w.grounded = grounded;

      if (!grounded) {
        w.normalLoad = 0;
        w.gripUsage = 0;
        w.skidIntensity = 0;
        w.waterIntensity = 0;
        w.aquaplaning = false;
        w.spinAngle += (w.angularVel * dt);
        w.angularVel *= Math.exp(-1.5 * dt);
        continue;
      }

      const relStrutVy = w.towerNode.vy - wn.vy;
      const normalLoad = w.strut.broken ? wn.mass * GRAVITY : clamp(compMeters * w.strut.k - relStrutVy * w.strut.d * 0.45, 400, 14000);
      w.normalLoad = normalLoad;

      const surf = world.getSurfaceAt(wn.x, wn.z);
      w.surface = surf;
      if (surf.mu < worstSurface.mu) worstSurface = surf;

      let mu = surf.mu;
      if (this.wornTires) {
        if (surf.type === 'wet') mu *= 0.78;
        else if (surf.type === 'water') mu *= 0.65;
        else if (surf.type === 'dry') mu *= 0.96;
      }

      w.aquaplaning = false;
      w.waterIntensity = 0;
      if (surf.type === 'water') {
        const vKmh = Math.hypot(wn.vx, wn.vz) * 3.6;
        const hydroSpeed = this.wornTires ? 50 : 82;
        w.waterIntensity = clamp(vKmh / 65, 0, 1);
        if (vKmh > hydroSpeed * 0.84) {
          const hydroFactor = clamp((vKmh - hydroSpeed * 0.84) / (hydroSpeed * 0.34), 0, 1);
          mu = mu * (1 - hydroFactor * 0.86) + 0.06 * hydroFactor;
          if (hydroFactor > 0.25) {
            w.aquaplaning = true;
            this.aquaplaningActive = true;
            wn.fx += Math.sin(this.elapsedTime * 11 + i * 2.1) * 420 * hydroFactor;
          }
        }
      } else if (surf.type === 'wet') {
        w.waterIntensity = clamp((Math.hypot(wn.vx, wn.vz) * 3.6) / 110, 0, 0.55);
      }

      let wheelSteer = 0;
      if (w.isFront) {
        const ack = (w.side * this.steerAngle > 0) ? 1.07 : 0.94;
        wheelSteer = this.steerAngle * ack + w.toe;
      } else {
        wheelSteer = w.toe;
      }
      w.steerAngle = wheelSteer;

      const cosS = Math.cos(wheelSteer);
      const sinS = Math.sin(wheelSteer);
      const wFwdX = fwd.x * cosS + left.x * sinS;
      const wFwdZ = fwd.z * cosS + left.z * sinS;
      const wLeftX = left.x * cosS - fwd.x * sinS;
      const wLeftZ = left.z * cosS - fwd.z * sinS;

      const vLong = wn.vx * wFwdX + wn.vz * wFwdZ;
      const vLat = wn.vx * wLeftX + wn.vz * wLeftZ;
      const maxFriction = mu * normalLoad * (0.46 + 0.54 * w.pressure) * (1 - 0.3 * Math.abs(w.camberBend));

      // Classic BMW Rear-Wheel Drive (power goes to rear wheels!)
      let fLongDes = 0;
      if (!w.isFront) fLongDes += driveForceTotal * 0.5;
      fLongDes -= Math.sign(vLong) * Math.min(Math.abs(vLong) * 90, 85 + (surf.type === 'gravel' ? 280 : 0));

      fLongDes -= Math.sign(vLong) * (1 - w.pressure) * Math.min(0.09 * normalLoad, Math.abs(vLong) * 280);
      let wheelLocked = false;
      const brakeShare = w.isFront ? 0.64 : 0.36;
      const brakeCapacity = 17500 * brakeShare;
      let brakeCmd = serviceBrake * brakeCapacity;
      if (!w.isFront && this.handbrake) {
        brakeCmd = Math.max(brakeCmd, 10500);
      }

      if (brakeCmd > 10 && Math.abs(vLong) > 0.15) {
        const rawBrakeDir = -Math.sign(vLong);
        if (brakeCmd > maxFriction * 0.92) {
          if (this.absEnabled && !(this.handbrake && !w.isFront)) {
            const pulse = 0.82 + 0.10 * Math.sin(this.elapsedTime * 75 + i);
            brakeCmd = maxFriction * pulse;
            this.absActive = true;
          } else {
            wheelLocked = true;
            brakeCmd = maxFriction * 0.84;
          }
        }
        fLongDes += rawBrakeDir * brakeCmd;
      } else if (brakeCmd > 10 && Math.abs(vLong) <= 0.15) {
        fLongDes -= vLong * 3800;
      }

      if (this.espEnabled && Math.abs(fwdSpeed) > 6 && Math.abs(yawError) > 0.24 && !w.aquaplaning) {
        const isCounterWheel = (yawError > 0 && w.side < 0) || (yawError < 0 && w.side > 0);
        if (isCounterWheel) {
          const espForce = clamp(Math.abs(yawError) * 3400, 0, maxFriction * 0.58);
          fLongDes -= Math.sign(vLong || 1) * espForce;
          this.espActive = true;
        }
      }

      let fLatDes = 0;
      if (!wheelLocked) {
        const speedDenom = Math.max(2.6, Math.abs(vLong));
        const slipAngle = Math.atan2(vLat, speedDenom);
        w.slipAngle = slipAngle;
        const normSlip = slipAngle / 0.19;
        const pacejka = Math.sin(1.45 * Math.atan(normSlip));
        fLatDes = -pacejka * maxFriction * 1.06;
        if (Math.abs(vLong) < 2.5) {
          fLatDes = clamp(-vLat * 4800, -maxFriction, maxFriction);
        }
      } else {
        const vHoriz = Math.hypot(wn.vx, wn.vz);
        if (vHoriz > 0.2) {
          fLongDes = -(wn.vx * wFwdX + wn.vz * wFwdZ) / vHoriz * maxFriction * 0.84;
          fLatDes = -(wn.vx * wLeftX + wn.vz * wLeftZ) / vHoriz * maxFriction * 0.84;
        }
      }

      const totalMag = Math.hypot(fLongDes, fLatDes);
      let fLong = fLongDes;
      let fLat = fLatDes;
      let slipExcess = 0;
      if (totalMag > maxFriction) {
        const scale = maxFriction / totalMag;
        fLong *= scale;
        fLat *= scale;
        slipExcess = clamp((totalMag / Math.max(1, maxFriction)) - 0.85, 0, 1);
      }
      if (wheelLocked && Math.abs(vLong) > 2.5) {
        slipExcess = Math.max(slipExcess, 0.9);
      }

      w.gripUsage = maxFriction > 1 ? clamp(totalMag / maxFriction, 0, 1.4) : 0;
      w.skidIntensity = (surf.type === 'dry' || surf.type === 'gravel')
        ? clamp(slipExcess * clamp(Math.hypot(wn.vx, wn.vz) / 6, 0, 1), 0, 1)
        : 0;

      wn.fx += wFwdX * fLong + wLeftX * fLat;
      wn.fz += wFwdZ * fLong + wLeftZ * fLat;

      w.angularVel = wheelLocked ? 0 : (vLong / w.radius);
      w.spinAngle += w.angularVel * dt;

      // Thermal brake rotor heating under heavy high-speed braking + convective cooling
      if (serviceBrake > 0.25 && Math.abs(vLong) > 6.0) {
        const heatRate = (w.isFront ? 0.52 : 0.32) * serviceBrake * (Math.abs(vLong) / 25);
        w.brakeHeat = clamp(w.brakeHeat + heatRate * dt, 0, 1);
      } else {
        w.brakeHeat = Math.max(0, w.brakeHeat - (0.14 + Math.abs(vLong) * 0.008) * dt);
      }
    }

    this.currentSurface = worstSurface;
  }

  _updateBasis(dt) {
    const c0l = this.nodeMap.get('c0_bl');
    const c0r = this.nodeMap.get('c0_br');
    const c1l = this.nodeMap.get('c1_bl');
    const c1r = this.nodeMap.get('c1_br');
    const r0l = this.nodeMap.get('r0_bl');
    const r0r = this.nodeMap.get('r0_br');
    const topL = this.nodeMap.get('c1_rl');
    const topR = this.nodeMap.get('c1_rr');

    const cx = (c0l.x + c0r.x + c1l.x + c1r.x) * 0.25;
    const cy = (c0l.y + c0r.y + c1l.y + c1r.y) * 0.25;
    const cz = (c0l.z + c0r.z + c1l.z + c1r.z) * 0.25;

    let fx = ((c0l.x + c0r.x) - (r0l.x + r0r.x)) * 0.5;
    let fy = ((c0l.y + c0r.y) - (r0l.y + r0r.y)) * 0.5;
    let fz = ((c0l.z + c0r.z) - (r0l.z + r0r.z)) * 0.5;
    const fLen = Math.hypot(fx, fy, fz) || 1;
    fx /= fLen; fy /= fLen; fz /= fLen;

    let lx = ((c0l.x + c1l.x) - (c0r.x + c1r.x)) * 0.5;
    let ly = ((c0l.y + c1l.y) - (c0r.y + c1r.y)) * 0.5;
    let lz = ((c0l.z + c1l.z) - (c0r.z + c1r.z)) * 0.5;
    const lLen = Math.hypot(lx, ly, lz) || 1;
    lx /= lLen; ly /= lLen; lz /= lLen;

    let ux = fy * lz - fz * ly;
    let uy = fz * lx - fx * lz;
    let uz = fx * ly - fy * lx;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen; uy /= uLen; uz /= uLen;

    lx = uy * fz - uz * fy;
    ly = uz * fx - ux * fz;
    lz = ux * fy - uy * fx;

    // The rear reference crossmember sits 20 mm higher at rest.
    // Undo that rake so an undeformed car has zero pitch and zero intrusion.
    const refZ = c0l.lz - r0l.lz, refY = c0l.ly - r0l.ly;
    const refLength = Math.hypot(refZ, refY);
    const cos = refZ / refLength, sin = refY / refLength;
    const forwardX = cos * fx - sin * ux;
    const forwardY = cos * fy - sin * uy;
    const forwardZ = cos * fz - sin * uz;
    ux = sin * fx + cos * ux;
    uy = sin * fy + cos * uy;
    uz = sin * fz + cos * uz;
    fx = forwardX; fy = forwardY; fz = forwardZ;

    const vx = (c0l.vx + c0r.vx + c1l.vx + c1r.vx) * 0.25;
    const vy = (c0l.vy + c0r.vy + c1l.vy + c1r.vy) * 0.25;
    const vz = (c0l.vz + c0r.vz + c1l.vz + c1r.vz) * 0.25;

    const fvx = (c0l.vx + c0r.vx) * 0.5 - (r0l.vx + r0r.vx) * 0.5;
    const fvz = (c0l.vz + c0r.vz) * 0.5 - (r0l.vz + r0r.vz) * 0.5;
    const yawRate = (fvx * lx + fvz * lz) / 2.04;

    this.basis = {
      pos: { x: cx, y: (cy + (topL.y + topR.y) * 0.5) * 0.5, z: cz },
      floorPos: { x: cx, y: cy, z: cz },
      forward: { x: fx, y: fy, z: fz },
      left: { x: lx, y: ly, z: lz },
      right: { x: -lx, y: -ly, z: -lz },
      up: { x: ux, y: uy, z: uz },
      vel: { x: vx, y: vy, z: vz },
      yawRate,
    };

    this.pitchDeg = Math.asin(clamp(fy, -1, 1)) * (180 / Math.PI);
    this.rollDeg = Math.asin(clamp(ly, -1, 1)) * (180 / Math.PI);
  }

  _updateTelemetry(dt, throttle) {
    const v = this.basis.vel;
    const prevSpdKmh = this.speedKmh;
    this.speedMs = Math.hypot(v.x, v.y, v.z);
    this.speedKmh = this.speedMs * 3.6;

    const ax = (v.x - this.prevCabinVel.x) / Math.max(0.004, dt);
    const ay = (v.y - this.prevCabinVel.y) / Math.max(0.004, dt);
    const az = (v.z - this.prevCabinVel.z) / Math.max(0.004, dt);
    this.prevCabinVel = { x: v.x, y: v.y, z: v.z };

    if (this.elapsedTime > 0.25 || this.firstContact) {
      const rawG = Math.hypot(ax, ay, az) / GRAVITY;
      const alpha = clamp(dt * 18, 0, 1);
      this.filteredAccel.x += (ax - this.filteredAccel.x) * alpha;
      this.filteredAccel.y += (ay - this.filteredAccel.y) * alpha;
      this.filteredAccel.z += (az - this.filteredAccel.z) * alpha;

      this.longG = (this.filteredAccel.x * this.basis.forward.x + this.filteredAccel.z * this.basis.forward.z) / GRAVITY;
      this.latG = (this.filteredAccel.x * this.basis.left.x + this.filteredAccel.z * this.basis.left.z) / GRAVITY;
      this.liveG = Math.hypot(this.longG, this.latG);

      if (rawG > this.peakG) {
        this.peakG = rawG;
      }

      if (!this.majorCrashDetected && rawG > 7.5 && prevSpdKmh > 18) {
        this.majorCrashDetected = true;
        this.majorCrashSpeedKmh = this.firstContact && this.elapsedTime - this.firstContact.time <= 0.2
          ? this.firstContact.speedKmh : prevSpdKmh;
        this.majorCrashTime = this.elapsedTime;
        this.cruiseTargetSpeed = null;
      }
    }

    // BMW 8-speed Steptronic gearbox readout
    const fwdSpd = v.x * this.basis.forward.x + v.z * this.basis.forward.z;
    const absKmh = Math.abs(fwdSpd * 3.6);
    if (absKmh < 1.5 && throttle < 0.05) {
      this.gear = 'N';
      this.rpm = 800 + throttle * 2500;
    } else if (fwdSpd < -0.5) {
      this.gear = 'R';
      this.rpm = clamp(1100 + absKmh * 95, 1000, 6200);
    } else {
      const gearTops = [0, 36, 66, 98, 132, 168, 204, 240, 275];
      let g = 1;
      for (let i = 1; i <= 8; i++) {
        if (absKmh < gearTops[i]) { g = i; break; }
        g = 8;
      }
      this.gear = String(g);
      const low = gearTops[g - 1] * 0.72;
      const high = gearTops[g];
      const frac = clamp((absKmh - low) / Math.max(10, high - low), 0, 1);
      this.rpm = clamp(1400 + frac * 5000 + throttle * 450, 900, 6800);
    }
  }

  _updatePartStates() {
    for (const [key, part] of Object.entries(this.parts)) {
      const total = part.mountBeams.length;
      if (total === 0) continue;
      let broken = 0;
      let hasJoints = false, retained = false;
      let maxDeform = 0;
      for (const bm of part.mountBeams) {
        if (bm.joint) {
          hasJoints = true;
          if (!bm.broken) retained = true;
        }
        if (bm.broken) broken++;
        if (bm.deformRatio > maxDeform) maxDeform = bm.deformRatio;
      }
      part.damage = Math.max(maxDeform, broken / total);

      const detachRatio = key.startsWith('wheel') ? 0.75 : 0.62;
      // Rear bumper ONLY detaches if the rear zone actually suffered direct contact or structural deformation (never from frontal deceleration inertia!)
      let allowDetach = true;
      if (key === 'rearBumper') {
        let rearContact = 0;
        for (const nIdx of part.nodeIds) rearContact = Math.max(rearContact, this.nodes[nIdx].scrapeAccum);
        allowDetach = rearContact > 0.05 || this.getZoneIntegrity('rear') < 0.78;
      }
      if (!part.detached && allowDetach && (hasJoints ? !retained : broken / total >= detachRatio)) {
        part.detached = true;
        for (const bm of part.mountBeams) {
          if (!bm.broken) this.energy.fracture += beamEnergy(this, bm);
          bm.broken = true;
        }
        if (key.startsWith('wheel')) {
          const wObj = this.wheels.find(w => w.partId === key);
          if (wObj) wObj.detached = true;
        }
      }
    }

    for (const w of this.wheels) {
      updateWheel(w, TICK);
    }

    const frontInt = this.getZoneIntegrity('front');
    const cabinInt = this.getZoneIntegrity('cabin');
    const rearInt = this.getZoneIntegrity('rear');

    // 1. Laminated Front Windshield: localized radial spiderweb around strongest impact side
    if (!this.windshieldShattered && (cabinInt < 0.91 || frontInt < 0.72 || this.peakG > 21)) {
      this.windshieldShattered = true;
      const fL = this.nodeMap.get('f1_tl').damageAccum;
      const fR = this.nodeMap.get('f1_tr').damageAccum;
      const biasX = Math.abs(fL - fR) > 0.08 ? (fL > fR ? 0.38 : -0.38) : 0.18;
      this.windshieldImpactLocal = { x: biasX, y: 0.96, z: 0.72 };
      this.impactEvents.push({
        x: this.basis.pos.x + this.basis.forward.x * 0.65,
        y: this.basis.pos.y + 0.52,
        z: this.basis.pos.z + this.basis.forward.z * 0.65,
        intensity: 0.85,
        kind: 'glass',
      });
    }

    // 2. Tempered Side Windows: shatter completely into 3D cubes on heavy cabin/door shock!
    if (!this.sideGlassLeftShattered && (this.parts.doorFL.damage > 0.42 || this.parts.doorFL.detached || (this.peakG > 30 && frontInt < 0.68))) {
      this.sideGlassLeftShattered = true;
      this.impactEvents.push({
        x: this.basis.pos.x + this.basis.left.x * 0.76,
        y: this.basis.pos.y + 0.48,
        z: this.basis.pos.z + this.basis.forward.z * 0.05,
        intensity: 1.0,
        kind: 'temperedGlass',
      });
    }
    if (!this.sideGlassRightShattered && (this.parts.doorFR.damage > 0.42 || this.parts.doorFR.detached || (this.peakG > 36 && frontInt < 0.60))) {
      this.sideGlassRightShattered = true;
      this.impactEvents.push({
        x: this.basis.pos.x - this.basis.left.x * 0.76,
        y: this.basis.pos.y + 0.48,
        z: this.basis.pos.z + this.basis.forward.z * 0.05,
        intensity: 1.0,
        kind: 'temperedGlass',
      });
    }

    // 3. Rear Window: ONLY fractures if rear or roof actually takes structural deformation!
    if (!this.rearGlassShattered && (rearInt < 0.82 || cabinInt < 0.83)) {
      this.rearGlassShattered = true;
    }

    // 4. Rapid SRS Airbag Deployment (Front + Side Curtain) on severe >= 18G crash!
    if (!this.airbagsDeployed && (this.peakG > 18.0 || frontInt < 0.74 || cabinInt < 0.90)) {
      this.airbagsDeployed = true;
      this.airbagDeployTime = this.elapsedTime;
    }
    const radTop = this.nodeMap.get('f05_tm');
    const radBot = this.nodeMap.get('f05_bm');
    const noseMid = this.nodeMap.get('f0_tm');
    const radDmg = Math.max(radTop.damageAccum, radBot.damageAccum, noseMid.damageAccum * 0.85);
    if (!this.radiatorDamaged && (frontInt < 0.88 || radDmg > 0.14 || this.peakG > 14)) {
      this.radiatorDamaged = true;
    }
    if (this.engineAlive && (frontInt < 0.65 || this.peakG > 24)) {
      this.engineAlive = false;
    }
    if (!this.headlightLeftBroken && (frontInt < 0.80 || this.parts.frontBumper.detached)) {
      this.headlightLeftBroken = true;
    }
    if (!this.headlightRightBroken && (frontInt < 0.76 || this.parts.frontBumper.detached)) {
      this.headlightRightBroken = true;
    }
  }

  getZoneIntegrity(zone) {
    let sum = 0;
    let count = 0;
    for (const bm of this.beams) {
      if (bm.zone !== zone || bm.type === 'mount' || bm.type === 'panel') continue;
      count++;
      if (bm.broken) {
        sum += 0;
      } else {
        sum += clamp(1 - bm.deformRatio * 1.15, 0, 1);
      }
    }
    return count > 0 ? sum / count : 1;
  }

  getBeamStats() {
    let intact = 0;
    let deformed = 0;
    let broken = 0;
    for (const bm of this.beams) {
      if (bm.broken) broken++;
      else if (bm.deformRatio > 0.05) deformed++;
      else intact++;
    }
    return { total: this.beams.length, intact, deformed, broken };
  }

  getKineticEnergyKJ() {
    return (0.5 * this.totalMass * this.speedMs * this.speedMs) / 1000;
  }

  getEquivalentDropMeters(speedKmh = this.speedKmh) {
    const v = speedKmh / 3.6;
    return (v * v) / (2 * GRAVITY);
  }
}
