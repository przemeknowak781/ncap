import * as THREE from 'three';
import { RGBELoader } from '../../vendor/jsm/loaders/RGBELoader.js';
import { BAY_PROBE } from '../renderLayers.js';
import { createWetReflector } from '../world/WetReflector.js?v=24';

// KINETIC IMPACT — AAA Automotive Realism Benchmark, LookDev Lab & 5-Crash Cinematic Video Showcase
// Features:
// - 4 real 2K CC0 Poly Haven HDRIs (Daylight, Golden Hour Sunset, Night Street, LookDev Studio)
// - Real-time HDR Rippled Fresnel Planar Reflections on wet asphalt (reflecting car, LEDs, sparks & steam!)
// - Calibrated PBR LookDev spheres + deterministic 960 Hz Soft-Body states (Salonowy / 50 km/h / 90 km/h)
// - 5-Crash Live Cinematic Benchmark Reel (Frontal 90, 40% Offset 85, Steel Pole 75, Night Aquaplaning 95, Ramp Jump 82)
//   with dynamic Slow-Mo on impact, multi-camera cuts & built-in 720p/30fps Showcase Video Recorder!

export const SHOWCASE_HDRIS = {
  day: {
    id: 'day',
    label: 'Dzień (HDRI)',
    file: './assets/env/sky_day.hdr',
    fogColor: 0xb6cde3,
    fogDensity: 0.0019,
    bgBlur: 0.008,
    bgIntensity: 0.96,
    exposure: 1.04,
    sunColor: 0xfff5e4,
    sunIntensity: 2.95,
    sunPos: [32, 46, 22],
    hemiSky: 0xdbeafe,
    hemiGround: 0x334155,
    hemiIntensity: 0.68,
    accentIntensity: 0.0,
    floodlights: 0.0,
    autoLights: false,
  },
  sunset: {
    id: 'sunset',
    label: 'Złota godzina',
    file: './assets/env/sky_sunset.hdr',
    fogColor: 0x9e6a56,
    fogDensity: 0.0018,
    bgBlur: 0.012,
    bgIntensity: 0.88,
    exposure: 0.90,
    sunColor: 0xffa458,
    sunIntensity: 2.15,
    sunPos: [-42, 14, 26],
    hemiSky: 0xfdba74,
    hemiGround: 0x1e293b,
    hemiIntensity: 0.46,
    accentIntensity: 0.0,
    floodlights: 0.50,
    autoLights: true,
  },
  night: {
    id: 'night',
    label: 'Noc (Tor HDRI)',
    file: './assets/env/sky_night.hdr',
    fogColor: 0x050912,
    fogDensity: 0.0026,
    bgBlur: 0.0,
    bgIntensity: 0.16,
    exposure: 0.94,
    sunColor: 0x8bb8f8,
    sunIntensity: 0.42,
    sunPos: [20, 32, -24],
    hemiSky: 0x162947,
    hemiGround: 0x05080f,
    hemiIntensity: 0.26,
    accentIntensity: 0.55,
    floodlights: 1.0,
    autoLights: true,
  },
  studio: {
    id: 'studio',
    label: 'Studio LookDev',
    file: './assets/env/studio_car.hdr',
    fogColor: 0x1e2430,
    fogDensity: 0.0026,
    bgBlur: 0.06,
    bgIntensity: 0.74,
    exposure: 1.06,
    sunColor: 0xf8fafc,
    sunIntensity: 1.80,
    sunPos: [16, 28, 18],
    hemiSky: 0xe2e8f0,
    hemiGround: 0x1e293b,
    hemiIntensity: 0.52,
    accentIntensity: 1.1,
    floodlights: 0.2,
    autoLights: false,
  },
};

export const SHOWCASE_CAMERAS = {
  hero: {
    id: 'hero',
    label: '1. Hero 3/4',
    yaw: 0.64,
    pitch: 0.19,
    dist: 5.8,
    fov: 40,
    target: [-0.35, 0.50, 0.45],
    autoOrbitSpeed: 0.14,
  },
  engine: {
    id: 'engine',
    label: '2. Silnik V8',
    yaw: 0.52,
    pitch: 0.62,
    dist: 2.35,
    fov: 38,
    target: [-0.08, 0.58, 1.22],
    autoOrbitSpeed: 0.10,
  },
  damage: {
    id: 'damage',
    label: '3. Zgniot i Lakier',
    yaw: 0.88,
    pitch: 0.24,
    dist: 4.55,
    fov: 42,
    target: [-0.20, 0.46, 0.72],
    autoOrbitSpeed: 0.11,
  },
  wet: {
    id: 'wet',
    label: '4. Woda i Odbicia',
    yaw: -0.96,
    pitch: 0.13,
    dist: 4.85,
    fov: 42,
    target: [-0.35, 0.36, 0.15],
    autoOrbitSpeed: 0.09,
  },
  rear: {
    id: 'rear',
    label: '5. Światła i Iskry',
    yaw: 2.38,
    pitch: 0.18,
    dist: 5.35,
    fov: 42,
    target: [-0.55, 0.46, -0.55],
    autoOrbitSpeed: 0.13,
  },
};

// 5 Distinct Live 960 Hz Collisions for the Cinematic Benchmark Showcase Reel!
export const CRASH_REEL_SCENES = [
  {
    id: 'frontal90',
    title: 'KOLIZJA 1/5 · Sztywna bariera · 90 km/h',
    subtitle: 'Dzień HDRI · Pełna bariera betonowa · Strefa zgniotu + V8 + wyciek chłodnicy',
    hdri: 'day',
    duration: 5.8,
    slowMoStart: 0.68,
    slowMoEnd: 2.95,
    slowMoScale: 0.22,
    setup(world, car) {
      world.clearScenario();
      world.addRoadMarkings(0, -15, 36, 11, true);
      world.addSurfaceZone(-6.2, -1.3, -4, 24, 'water', 0.45, 'MOKRY PAS', 0x0ea5e9);
      world.addConcreteBarrier(0, 23.6, 10.0, 2.4, 2.4, true, 'wall');
      world.addConcreteBarrier(9.0, 10, 0.8, 1.0, 50, false, 'guardrail');
      world.addConcreteBarrier(-9.0, 10, 0.8, 1.0, 50, false, 'guardrail');
      car.reset({ x: 0, y: 0.03, z: 0 }, 0);
      car.setInitialVelocity(90);
      car.cruiseTargetSpeed = 90 / 3.6;
    },
    cameraAt(t, car, outPos, outLook) {
      const p = car.basis.pos;
      if (t < 0.68) {
        // Low fast side-tracking approach cam
        outPos.set(p.x + 4.4, 1.05, p.z + 3.2);
        outLook.set(p.x, p.y + 0.35, p.z + 1.2);
        return { fov: 44, camLabel: 'KAMERA: ŚLEDZĄCA BOCZNA' };
      } else if (t < 2.95) {
        // Macro Euro NCAP barrier impact cam right at the crunch zone!
        const drift = (t - 0.68) * 0.45;
        outPos.set(4.15 - drift * 0.3, 1.15, 20.8 - drift * 0.4);
        outLook.set(p.x + 0.15, p.y + 0.45, Math.min(22.2, p.z + 1.1));
        return { fov: 39, camLabel: 'KAMERA: MAKRO BARIERA · SLOW-MO 0.22×' };
      } else {
        // Smooth post-crash close-up orbit revealing steam, coolant puddle, debris & V8!
        const a = 0.72 + (t - 2.95) * 0.42;
        outPos.set(p.x + Math.sin(a) * 4.5, 1.65, p.z + Math.cos(a) * 4.5);
        outLook.set(p.x, p.y + 0.35, p.z + 0.55);
        return { fov: 42, camLabel: 'KAMERA: ORBITA POWYPADKOWA' };
      }
    },
  },
  {
    id: 'offset85',
    title: 'KOLIZJA 2/5 · 40% · Honeycomb 85 km/h',
    subtitle: 'Złota Godzina HDRI · Asymetryczne uderzenie lewą stroną · Rotacja nadwozia',
    hdri: 'sunset',
    duration: 5.8,
    slowMoStart: 0.72,
    slowMoEnd: 3.0,
    slowMoScale: 0.22,
    setup(world, car) {
      world.clearScenario();
      world.addRoadMarkings(0, -15, 38, 11, true);
      world.addSurfaceZone(-6.2, -1.1, -2, 28, 'water', 0.48, 'MOKRA NAWIERZCHNIA', 0x0ea5e9);
      world.addConcreteBarrier(1.35 + 0.1 * 1.84, 24.54, 2.7, 2.2, 2.4, true, 'wall');
      world.addHoneycomb(0.1 * 1.84, 23.34);
      world.addSignboard(-2.8, 22.5, 'OFFSET 40%', '#7c2d12', '#fef3c7', '#f97316');
      car.reset({ x: 0, y: 0.03, z: 0 }, 0);
      car.setInitialVelocity(85);
      car.cruiseTargetSpeed = 85 / 3.6;
    },
    cameraAt(t, car, outPos, outLook) {
      const p = car.basis.pos;
      if (t < 0.72) {
        // Dramatic low front-quarter sunset pursuit
        outPos.set(p.x - 3.6, 1.25, p.z + 4.8);
        outLook.set(p.x + 0.4, p.y + 0.45, p.z + 1.0);
        return { fov: 44, camLabel: 'KAMERA: PRZEDNIA 3/4 (ZACHÓD)' };
      } else if (t < 3.0) {
        // Elevated driver-side offset crunch macro
        outPos.set(4.5, 2.35, 20.4);
        outLook.set(p.x + 0.2, p.y + 0.45, p.z + 0.6);
        return { fov: 40, camLabel: 'KAMERA: OFFSET MAKRO · SLOW-MO 0.22×' };
      } else {
        const a = -0.65 + (t - 3.0) * 0.48;
        outPos.set(p.x + Math.sin(a) * 4.8, 1.55, p.z + Math.cos(a) * 4.8);
        outLook.set(p.x, p.y + 0.4, p.z + 0.2);
        return { fov: 42, camLabel: 'KAMERA: ANALIZA ASYMETRII' };
      }
    },
  },
  {
    id: 'pole75',
    title: 'KOLIZJA 3/5 · Sztywny Słup Stalowy NCAP 75 km/h',
    subtitle: 'Dzień HDRI · Koncentracja energii w osi pojazdu · Wbijanie słupa w komorę V8',
    hdri: 'day',
    duration: 5.6,
    slowMoStart: 0.74,
    slowMoEnd: 2.95,
    slowMoScale: 0.20,
    setup(world, car) {
      world.clearScenario();
      world.addRoadMarkings(0, -15, 36, 11, true);
      world.addSteelPole(0, 21.8, 0.25, 3.8);
      world.addSignboard(4.2, 20.5, 'SŁUP NCAP', '#7f1d1d', '#fecaca', '#ef4444');
      car.reset({ x: 0, y: 0.03, z: 0 }, 0);
      car.setInitialVelocity(75);
      car.cruiseTargetSpeed = 75 / 3.6;
    },
    cameraAt(t, car, outPos, outLook) {
      const p = car.basis.pos;
      if (t < 0.74) {
        // Telephoto cam peeking just beside the steel pole as BMW charges!
        outPos.set(2.3, 1.10, 25.5);
        outLook.set(p.x, p.y + 0.42, p.z + 1.2);
        return { fov: 36, camLabel: 'KAMERA: TELEOBIEKTYW ZA SŁUPEM' };
      } else if (t < 2.95) {
        // High 45° top-down macro showing narrow steel pole slicing into the twin-kidney nose!
        outPos.set(2.6, 3.85, 21.2);
        outLook.set(p.x, p.y + 0.45, Math.min(21.8, p.z + 0.9));
        return { fov: 38, camLabel: 'KAMERA: GÓRNA MAKRO · SLOW-MO 0.20×' };
      } else {
        const a = 0.85 + (t - 2.95) * 0.44;
        outPos.set(p.x + Math.sin(a) * 4.3, 1.50, p.z + Math.cos(a) * 4.3);
        outLook.set(p.x, p.y + 0.40, p.z + 0.65);
        return { fov: 42, camLabel: 'KAMERA: ORBITA WRAKU' };
      }
    },
  },
  {
    id: 'nightAqua95',
    title: 'KOLIZJA 4/5 · Nocny Aquaplaning i Poślizg 95 km/h',
    subtitle: 'Noc HDR + Odbicia Planarne · Utrata przyczepności na wodzie · Iskry HDR na mokrym asfalcie',
    hdri: 'night',
    duration: 6.2,
    slowMoStart: 1.25,
    slowMoEnd: 3.45,
    slowMoScale: 0.24,
    setup(world, car) {
      world.clearScenario();
      world.addRoadMarkings(0, -15, 56, 12, true);
      // Full real-time planar reflective standing water basin!
      world.addSurfaceZone(-6.2, 6.2, 2, 42, 'water', 0.42, 'KAŁUŻA · AQUAPLANING', 0x0ea5e9);
      world.addConcreteBarrier(-5.2, 34, 1.4, 1.6, 18, true, 'wall');
      world.addConcreteBarrier(0, 41.5, 13.0, 2.0, 2.0, true, 'wall');
      car.reset({ x: 0.4, y: 0.03, z: 0 }, 0);
      car.wornTires = true;
      car.espEnabled = false;
      car.setInitialVelocity(95);
      car.cruiseTargetSpeed = 95 / 3.6;
    },
    stepHook(t, car) {
      // Trigger dramatic wet hydroplaning yaw slide right into the wet barrier!
      if (t > 0.30 && t < 1.15) {
        car.steerInput = -0.58; // steer right -> RWD snap slide toward angled barrier
      } else {
        car.steerInput = 0;
      }
      if (t > 0.90) car.brake = 0.85;
    },
    cameraAt(t, car, outPos, outLook) {
      const p = car.basis.pos;
      if (t < 1.25) {
        // Low wet-mirror hero cam catching real-time car & LED reflections in standing water + water spray!
        outPos.set(p.x - 4.3, 0.88, p.z + 4.4);
        outLook.set(p.x, p.y + 0.32, p.z + 0.5);
        return { fov: 46, camLabel: 'KAMERA: NISKA WODNA (ODBICIA PLANARNE)' };
      } else if (t < 3.45) {
        // Dramatic night impact cam catching glowing red LEDs + fiery HDR sparks reflected in water!
        outPos.set(p.x + 5.2, 1.30, p.z - 4.2);
        outLook.set(p.x, p.y + 0.38, p.z + 0.4);
        return { fov: 43, camLabel: 'KAMERA: NOCNY POŚLIZG · SLOW-MO 0.24×' };
      } else {
        const a = 1.9 + (t - 3.45) * 0.45;
        outPos.set(p.x + Math.sin(a) * 5.0, 1.45, p.z + Math.cos(a) * 5.0);
        outLook.set(p.x, p.y + 0.35, p.z);
        return { fov: 42, camLabel: 'KAMERA: NOCNA ORBITA (ŚWIATŁA I PARA)' };
      }
    },
  },
  {
    id: 'rampJump82',
    title: 'KOLIZJA 5/5 · Skok z Rampy 82 km/h i Lądowanie',
    subtitle: 'Złota Godzina HDRI · Pełny wyprost zawieszenia w locie · Zgniot zawieszenia i iskry podwozia',
    hdri: 'sunset',
    duration: 6.2,
    slowMoStart: 1.10,
    slowMoEnd: 3.40,
    slowMoScale: 0.26,
    setup(world, car) {
      world.clearScenario();
      world.addRoadMarkings(0, -15, 76, 12, true);
      world.addRamp(-3.2, 3.2, 13.0, 24.0, 1.48);
      world.addSurfaceZone(-6.0, 6.0, 32, 62, 'water', 0.50, 'MOKRA STREFA LĄDOWANIA', 0x0ea5e9);
      world.addSignboard(5.2, 13.0, 'RAMPA 1.5m', '#7c2d12', '#fef3c7', '#f97316');
      car.reset({ x: 0, y: 0.03, z: 0 }, 0);
      car.wornTires = false;
      car.espEnabled = true;
      car.setInitialVelocity(82);
      car.cruiseTargetSpeed = 82 / 3.6;
    },
    cameraAt(t, car, outPos, outLook) {
      const p = car.basis.pos;
      if (t < 1.10) {
        // Low side tracking cam watching the launch off the ramp & contact shadow vanishing!
        outPos.set(p.x + 6.4, 1.45, p.z + 1.8);
        outLook.set(p.x, p.y + 0.45, p.z + 0.6);
        return { fov: 44, camLabel: 'KAMERA: BOCZNA STARTU (LOT)' };
      } else if (t < 3.40) {
        // Low landing compression & underside spark cam!
        outPos.set(p.x + 5.2, 0.95, p.z + 4.4);
        outLook.set(p.x, Math.max(0.35, p.y + 0.25), p.z + 0.4);
        return { fov: 42, camLabel: 'KAMERA: LĄDOWANIE · SLOW-MO 0.26×' };
      } else {
        const a = 0.78 + (t - 3.40) * 0.45;
        outPos.set(p.x + Math.sin(a) * 5.0, 1.45, p.z + Math.cos(a) * 5.0);
        outLook.set(p.x, p.y + 0.35, p.z);
        return { fov: 42, camLabel: 'KAMERA: STAN ZAWIESZENIA PO SKOKU' };
      }
    },
  },
];

function createBayFloorDecalTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 1024, 1024);

  ctx.strokeStyle = 'rgba(241, 245, 249, 0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(48, 48, 928, 928);

  ctx.strokeStyle = 'rgba(249, 115, 22, 0.85)';
  ctx.lineWidth = 10;
  for (const [x, y, dx, dy] of [[48, 48, 1, 1], [976, 48, -1, 1], [48, 976, 1, -1], [976, 976, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x + dx * 85, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * 85);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.lineWidth = 3;
  for (let i = 1; i < 16; i++) {
    const pos = 48 + (928 * i) / 16;
    const len = i % 4 === 0 ? 34 : 18;
    ctx.beginPath();
    ctx.moveTo(48, pos); ctx.lineTo(48 + len, pos);
    ctx.moveTo(976, pos); ctx.lineTo(976 - len, pos);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(241, 245, 249, 0.58)';
  ctx.font = 'bold 42px "SF Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('KINETIC IMPACT · LOOKDEV BAY 01', 512, 118);
  ctx.font = 'bold 28px "SF Mono", monospace';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.fillText('PBR · 2K HDRI · PLANAR REFLECTIONS · 960 Hz', 512, 932);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export class ShowcaseMode {
  constructor(ctx) {
    this.scene = ctx.scene;
    this.renderer = ctx.renderer;
    this.camera = ctx.camera;
    this.bloomPass = ctx.bloomPass;
    this.sunLight = ctx.sunLight;
    this.hemiLight = ctx.hemiLight;
    this.world = ctx.world;
    this.car = ctx.car;
    this.visuals = ctx.visuals;

    this.active = false;
    this.panelHidden = false;
    this.hdriCache = new Map();
    this.bayProbe = null;
    this.probeEnvironment = null;
    this.rgbeLoader = new RGBELoader();

    this.accentLights = [];
    this._initAccentLights();

    this.state = {
      hdri: 'day',
      cameraPreset: 'hero',
      damage: 'pristine',
      hoodHidden: false,
      autoOrbit: true,
      wetness: 0.78,
      exposure: 0.96,
      bloomStrength: 0.16,
      bloomThreshold: 2.15,
      envIntensity: 1.0,
      fx: {
        sparks: false,
        steam: false,
        water: false,
        smoke: false,
        debrisPuddle: false,
        lights: false,
      },
    };

    // Smooth LookDev Camera State
    this.camYaw = SHOWCASE_CAMERAS.hero.yaw;
    this.camPitch = SHOWCASE_CAMERAS.hero.pitch;
    this.camDist = SHOWCASE_CAMERAS.hero.dist;
    this.camFov = SHOWCASE_CAMERAS.hero.fov;
    this.camTarget = new THREE.Vector3(...SHOWCASE_CAMERAS.hero.target);

    this.goalYaw = this.camYaw;
    this.goalPitch = this.camPitch;
    this.goalDist = this.camDist;
    this.goalFov = this.camFov;
    this.goalTarget = this.camTarget.clone();

    // Live 5-Crash Cinematic Benchmark Reel State
    this.reelRunning = false;
    this.reelSceneIdx = 0;
    this.reelSceneTime = 0;
    this.reelTimeScale = 1.0;
    this.reelCamPos = new THREE.Vector3();
    this.reelCamLook = new THREE.Vector3();
    this.reelCamLabel = '';
    this.reelShake = 0;
    this.impactChroma = 0;
    this.reelFrameTimes = [];

    // Built-in Locked-30fps 720p QuickTime H.264 MP4 Video Recorder
    this.recording = false;
    this.recFrameIdx = 0;
    this.recUploadQueue = [];
    this.recCanvas = document.createElement('canvas');
    this.recCanvas.width = 1280;
    this.recCanvas.height = 720;
    this.recCtx = this.recCanvas.getContext('2d');
    this.lastSavedVideo = null;
    this.onReelCompleteCallback = null;

    // Live Telemetry
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.currentFps = 60;
    this.currentFrameMs = 16.6;
    this.lastSceneDraws = 0;
    this.lastSceneTris = 0;

    this.showcaseReflectors = [];
    this.showcaseGroup = new THREE.Group();
    this.scene.add(this.showcaseGroup);

    this._bindUI();
    this._preloadDefaultDayHdri();
  }

  isLiveCollisionPlaying() {
    return this.active && this.reelRunning;
  }

  onCollisionImpact(intensity) {
    this.reelShake = Math.min(1.0, Math.max(this.reelShake, intensity * 0.72));
    this.impactChroma = Math.min(1.0, Math.max(this.impactChroma, intensity * 0.95));
  }

  _initAccentLights() {
    const l1 = new THREE.PointLight(0xffb454, 0, 32, 1.5);
    l1.position.set(-8.5, 6.0, 7.5);
    const l2 = new THREE.PointLight(0x60a5fa, 0, 32, 1.5);
    l2.position.set(8.5, 5.5, -7.5);
    const l3 = new THREE.PointLight(0xfff1dc, 0, 24, 1.6);
    l3.position.set(0.4, 6.2, 2.5);
    this.accentLights.push(l1, l2, l3);
    for (const l of this.accentLights) this.scene.add(l);
  }

  // Only the stationary bay has a fixed reflection origin. Render the track,
  // pavilion and barriers once per lighting change, without the car or water.
  _updateBayReflection() {
    const paint = this.visuals.paintMaterial;
    const env = this.scene.environment;
    if (!paint || !env || this.probeEnvironment === env) return;
    for (const textures of [this.world.asphaltPbr, this.world.concretePbr]) {
      if (!textures.map.image || !textures.normalMap.image || !textures.roughnessMap.image) return;
    }

    if (!this.bayProbe) {
      const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      this.bayProbe = new THREE.CubeCamera(0.1, 650, target);
      this.bayProbe.position.set(0, 0.94, 0);
      this.bayProbe.layers.set(BAY_PROBE);
      const enableProbe = obj => obj.layers.enable(BAY_PROBE);
      this.world.scenery.traverse(enableProbe);
      for (const light of [this.sunLight, this.hemiLight, ...this.accentLights]) enableProbe(light);
    }
    this.world.worldGroup.traverse(obj => obj.layers.enable(BAY_PROBE));
    const intensity = this.scene.environmentIntensity;
    try {
      this.scene.environmentIntensity = 1;
      this.bayProbe.update(this.renderer, this.scene);
    } finally {
      this.scene.environmentIntensity = intensity;
    }
    this.probeEnvironment = env;
    for (const mat of [paint, ...this.visuals.glazing.map(g => g.mat)]) {
      mat.envMap = this.bayProbe.renderTarget.texture;
      mat.needsUpdate = true;
    }
  }

  _releaseBayReflection() {
    if (!this.bayProbe) return;
    const paint = this.visuals.paintMaterial;
    for (const mat of [paint, ...this.visuals.glazing.map(g => g.mat)]) {
      mat.envMap = null;
      mat.needsUpdate = true;
    }
    this.bayProbe.renderTarget.dispose();
    this.bayProbe = null;
    this.probeEnvironment = null;
  }

  _preloadDefaultDayHdri() {
    this.loadHDRI('day', false);
  }

  loadHDRI(id, applyLighting = true) {
    const cfg = SHOWCASE_HDRIS[id];
    if (!cfg) return;
    this.state.hdri = id;

    const applyEnv = (entry) => {
      this.scene.environment = entry.envTex;
      this.scene.background = entry.hdrTex;
      this.scene.backgroundBlurriness = cfg.bgBlur;
      this.scene.backgroundIntensity = cfg.bgIntensity;
    };

    if (applyLighting) {
      this.scene.fog.color.setHex(cfg.fogColor);
      this.scene.fog.density = cfg.fogDensity;
      this.state.exposure = cfg.exposure;
      this.renderer.toneMappingExposure = cfg.exposure;

      this.sunLight.color.setHex(cfg.sunColor);
      this.sunLight.intensity = cfg.sunIntensity;
      this.sunLight.position.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]);

      this.hemiLight.color.setHex(cfg.hemiSky);
      this.hemiLight.groundColor.setHex(cfg.hemiGround);
      this.hemiLight.intensity = cfg.hemiIntensity;

      const ai = cfg.accentIntensity;
      this.accentLights[0].intensity = ai * 18;
      this.accentLights[1].intensity = ai * 14;
      this.accentLights[2].intensity = ai * 10;

      if (this.world.setNightFloodlights) {
        this.world.setNightFloodlights(cfg.floodlights ?? 0);
      }
      if (this.active) {
        this.state.fx.lights = cfg.autoLights;
      }
      this._syncUI();
    }

    if (this.hdriCache.has(id)) {
      applyEnv(this.hdriCache.get(id));
      return;
    }

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    this.rgbeLoader.load(
      cfg.file,
      (hdrTex) => {
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        const envRT = pmrem.fromEquirectangular(hdrTex);
        const entry = { hdrTex, envTex: envRT.texture };
        this.hdriCache.set(id, entry);
        pmrem.dispose();
        if (this.state.hdri === id) {
          applyEnv(entry);
        }
      },
      undefined,
      (err) => {
        console.warn(`HDRI load failed (${id}):`, err);
        pmrem.dispose();
      }
    );
  }

  preloadAllHDRIs() {
    for (const id of Object.keys(SHOWCASE_HDRIS)) {
      if (!this.hdriCache.has(id)) {
        const cfg = SHOWCASE_HDRIS[id];
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        pmrem.compileEquirectangularShader();
        this.rgbeLoader.load(cfg.file, (hdrTex) => {
          hdrTex.mapping = THREE.EquirectangularReflectionMapping;
          const envRT = pmrem.fromEquirectangular(hdrTex);
          this.hdriCache.set(id, { hdrTex, envTex: envRT.texture });
          pmrem.dispose();
        });
      }
    }
  }

  enter() {
    this.active = true;
    this.stopCrashReel();
    this._toggleAppHUD(false);
    this._buildShowcaseStage();
    this.applyDamagePreset('pristine');
    this.selectCameraPreset('hero', true);
    this.loadHDRI(this.state.hdri, true);
    this._applyRenderTuning();
    this._syncUI();
  }

  exit() {
    if (!this.active) return;
    this.stopCrashReel();
    this.active = false;
    this._releaseBayReflection();
    this._clearShowcaseStage();
    for (const l of this.accentLights) l.intensity = 0;

    this.visuals.setShowcaseOverrides({
      hoodHidden: false,
      forceLights: false,
      wheelSpinMode: 'none',
      fx: null,
    });
    this.visuals.setEnvMapScale(1.0);
    this.bloomPass.strength = 0.16;
    this.bloomPass.threshold = 2.15;
    this.impactChroma = 0;
    this.loadHDRI('day', true);
    this._toggleAppHUD(true);
  }

  _toggleAppHUD(showDrivingHud) {
    const drivingIds = ['scenario-panel', 'damage-panel', 'chassis-panel', 'telemetry-panel', 'controls-hint'];
    for (const id of drivingIds) {
      const el = document.getElementById(id);
      if (el) el.style.display = showDrivingHud ? '' : 'none';
    }
    const panel = document.getElementById('showcase-panel');
    const telem = document.getElementById('showcase-telemetry');
    const caption = document.getElementById('showcase-caption');
    if (panel) panel.classList.toggle('hidden', showDrivingHud || this.panelHidden);
    if (telem) telem.classList.toggle('hidden', showDrivingHud);
    if (caption) caption.classList.toggle('hidden', showDrivingHud || !this.reelRunning);
  }

  _clearShowcaseStage() {
    while (this.showcaseGroup.children.length > 0) {
      const ch = this.showcaseGroup.children.pop();
      if (ch.isReflector && ch.dispose) ch.dispose();
      if (ch.geometry) ch.geometry.dispose();
    }
    this.showcaseReflectors = [];
  }

  _buildShowcaseStage() {
    this.world.clearScenario();
    this._clearShowcaseStage();

    // 1. Proving ground road lines + calibrated bay stencil around origin (0, 0)
    this.world.addRoadMarkings(0, -45, 45, 13.5, false);

    const bayGeom = new THREE.PlaneGeometry(9.6, 9.6);
    bayGeom.rotateX(-Math.PI / 2);
    const bayMat = new THREE.MeshStandardMaterial({
      map: createBayFloorDecalTexture(),
      roughness: 0.72,
      metalness: 0.05,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const bayDecal = new THREE.Mesh(bayGeom, bayMat);
    bayDecal.position.set(0, 0.013, 0);
    bayDecal.receiveShadow = true;
    this.showcaseGroup.add(bayDecal);

    // 2. Real-Time HDR Rippled Fresnel Planar Wet-Asphalt Reflector directly beneath & around the BMW M3!
    // Reflects the live BMW bodywork, glowing Angel Eyes, red LEDs, sparks & HDRI sky in real time!
    const mainWetRefl = createWetReflector(13.5, 20.0, {
      textureWidth: 768,
      textureHeight: 768,
      color: 0x09131f,
      wetness: 0.88 * this.state.wetness,
      rippleStrength: 0.011,
      edgeFade: 0.16,
      asphaltNormal: this.world.asphaltPbr?.normalMap,
      asphaltRough: this.world.asphaltPbr?.roughnessMap,
    });
    mainWetRefl.position.set(-0.6, 0.015, 0.5);
    this.showcaseGroup.add(mainWetRefl);
    this.showcaseReflectors.push(mainWetRefl);
    this.world.wetReflectors.push(mainWetRefl);

    // 3. Background Euro NCAP Concrete Crash Wall + Safety Kerbs + Signboards
    this.world.addConcreteBarrier(0, 14.5, 11.0, 2.2, 1.8, true, 'wall');
    this.world.addConcreteBarrier(8.6, 2.0, 0.7, 0.95, 28, false, 'guardrail');
    this.world.addConcreteBarrier(-8.6, 2.0, 0.7, 0.95, 28, false, 'guardrail');
    this.world.addSignboard(6.8, 7.5, 'LOOKDEV', '#0f172a', '#f8fafc', '#f97316');
    this.world.addSignboard(-6.8, 7.5, 'HDR · PBR', '#0f172a', '#e0f2fe', '#38bdf8');
    this.world.addCone(4.4, 5.2);
    this.world.addCone(4.4, -3.6);

    // 4. Industry-Standard VFX LookDev Calibration Spheres (Chrome, Brushed Alu, 18% Diffuse Grey, BMW Clearcoat!)
    const standGroup = new THREE.Group();
    standGroup.position.set(-2.65, 0, 1.65);
    standGroup.rotation.y = 0.64;

    const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.7, roughness: 0.35 });
    const baseBar = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 0.34), baseMat);
    baseBar.position.y = 0.04;
    baseBar.castShadow = true;
    baseBar.receiveShadow = true;
    standGroup.add(baseBar);

    const sphereGeom = new THREE.SphereGeometry(0.16, 32, 24);
    const poleGeom = new THREE.CylinderGeometry(0.016, 0.016, 0.44, 10);
    const swatches = [
      { x: -0.66, mat: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.02, envMapIntensity: 1.4 }) },
      { x: -0.22, mat: new THREE.MeshStandardMaterial({ color: 0xdbe2ec, metalness: 0.88, roughness: 0.32, envMapIntensity: 1.25 }) },
      { x:  0.22, mat: new THREE.MeshStandardMaterial({ color: 0x7a7f87, metalness: 0.0, roughness: 0.86, envMapIntensity: 1.0 }) },
      { x:  0.66, mat: new THREE.MeshPhysicalMaterial({ color: 0xd93814, metalness: 0.58, roughness: 0.19, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.52 }) },
    ];
    for (const sw of swatches) {
      const pole = new THREE.Mesh(poleGeom, baseMat);
      pole.position.set(sw.x, 0.26, 0);
      standGroup.add(pole);
      const ball = new THREE.Mesh(sphereGeom, sw.mat);
      ball.position.set(sw.x, 0.54, 0);
      ball.castShadow = true;
      ball.receiveShadow = true;
      standGroup.add(ball);
    }
    this.showcaseGroup.add(standGroup);
  }

  applyDamagePreset(preset) {
    this.stopCrashReel();
    this.state.damage = preset;
    this.visuals.clearSkidmarksAndParticles();

    if (preset === 'pristine') {
      this._buildShowcaseStage();
      this.car.reset({ x: 0, y: 0.03, z: 0 }, 0);
      for (let f = 0; f < 20; f++) this.car.step(1 / 60, this.world);
      for (const n of this.car.nodes) {
        n.damageAccum = 0;
        n.scrapeAccum = 0;
      }
      for (const bm of this.car.beams) {
        bm.deformRatio = 0;
        bm.broken = false;
        bm.restLen = bm.origLen;
      }
      this._zeroCarVelocityAndCenter();
      this.state.fx.steam = false;
      this.state.fx.debrisPuddle = false;
    } else {
      const speed = preset === 'crash50' ? 50 : 90;
      const wallZ = preset === 'crash50' ? 8.2 : 11.4;
      const frames = preset === 'crash50' ? 82 : 96;

      this._clearShowcaseStage();
      this.world.clearScenario();
      this.world.addConcreteBarrier(0, wallZ, 10.0, 2.6, 2.4, true, 'wall');
      this.car.reset({ x: 0, y: 0.03, z: 0 }, 0);
      this.car.setInitialVelocity(speed);
      // Short unpowered run-up. Record the actual speed at first contact.

      for (let f = 0; f < frames; f++) {
        this.car.impactEvents.length = 0;
        this.car.step(1 / 60, this.world);
      }

      this._buildShowcaseStage();
      this._zeroCarVelocityAndCenter();

      this.state.fx.steam = true;
      this.state.fx.debrisPuddle = true;
      this.visuals.vfx.seedShowcaseDebris(this.car);
    }

    this._syncVisualOverrides();
    this._syncUI();
  }

  _zeroCarVelocityAndCenter() {
    this.car._updateBasis(1 / 60);
    const cx = this.car.basis.pos.x;
    const cz = this.car.basis.pos.z;
    for (const n of this.car.nodes) {
      n.x -= cx;
      n.z -= cz;
      n.vx = 0;
      n.vy = 0;
      n.vz = 0;
    }
    this.car.cruiseTargetSpeed = null;
    this.car.speedMs = 0;
    this.car.speedKmh = 0;
    this.car._updateBasis(1 / 60);
  }

  // --- 5-CRASH LIVE CINEMATIC BENCHMARK REEL & VIDEO RECORDER ---

  async startCrashReel(opts = {}) {
    const shouldRecord = !!opts.record;
    this.onReelCompleteCallback = opts.onComplete || null;
    this.preloadAllHDRIs();
    this._releaseBayReflection();
    this.reelRunning = true;
    this.reelSceneIdx = 0;
    this.reelSceneTime = 0;
    this.reelTimeScale = 1.0;
    this.reelShake = 0;
    this.impactChroma = 0;
    this.reelFrameTimes = [];

    const panel = document.getElementById('showcase-panel');
    const caption = document.getElementById('showcase-caption');
    if (panel) panel.classList.add('hidden');
    if (caption) caption.classList.remove('hidden');

    if (shouldRecord) {
      await this._startVideoRecording(opts.autoDownload !== false);
    }

    this._startReelScene(0);
    this._syncUI();
  }

  stopCrashReel() {
    if (!this.reelRunning && !this.recording) return;
    this.reelRunning = false;
    this.reelTimeScale = 1.0;
    this.reelShake = 0;
    this.impactChroma = 0;
    const caption = document.getElementById('showcase-caption');
    if (caption) caption.classList.add('hidden');
    const panel = document.getElementById('showcase-panel');
    if (panel && this.active && !this.panelHidden) panel.classList.remove('hidden');

    if (this.recording) {
      this._stopVideoRecording();
    }
    this._syncUI();
  }

  _startReelScene(idx) {
    const sc = CRASH_REEL_SCENES[idx];
    if (!sc) return;
    this.reelSceneIdx = idx;
    this.reelSceneTime = 0;
    this.reelTimeScale = 1.0;
    this.reelShake = 0;
    this.impactChroma = 0;

    this._clearShowcaseStage();
    this.visuals.clearSkidmarksAndParticles();
    this.visuals.setShowcaseOverrides({
      hoodHidden: false,
      forceLights: sc.hdri === 'night' || sc.hdri === 'sunset',
      wheelSpinMode: 'none',
      fx: null,
    });

    this.loadHDRI(sc.hdri, true);
    sc.setup(this.world, this.car);

    // Snap camera immediately to scene opening angle
    const camInfo = sc.cameraAt(0, this.car, this.reelCamPos, this.reelCamLook);
    this.reelCamLabel = camInfo.camLabel;
    this.camera.position.copy(this.reelCamPos);
    this.camera.lookAt(this.reelCamLook);
    this.camera.fov = camInfo.fov;
    this.camera.updateProjectionMatrix();

    this._updateCaptionDOM(sc);
  }

  _updateCaptionDOM(sc) {
    const tEl = document.getElementById('sc-cap-title');
    const sEl = document.getElementById('sc-cap-sub');
    const mEl = document.getElementById('sc-cap-meta');
    if (tEl) tEl.textContent = sc.title;
    if (sEl) sEl.textContent = sc.subtitle;
    if (mEl) {
      const spd = Math.round(this.car.speedKmh);
      const peakG = this.car.peakG.toFixed(1);
      mEl.textContent = `${this.reelCamLabel} · ${spd} km/h · MAX ${peakG} G${this.recording ? ' · ● REC' : ''}`;
    }
  }

  async _startVideoRecording(autoDownload = true) {
    this.autoDownloadVideo = autoDownload;
    this.recFrameIdx = 0;
    this.recUploadQueue = [];
    this.lastSavedVideo = null;
    try {
      await fetch('/api/video-session/start', { method: 'POST' });
      this.recording = true;
    } catch (err) {
      console.error('Failed to start H.264 recording session:', err);
      this.recording = false;
    }
  }

  async _stopVideoRecording() {
    this.recording = false;
    const stageEl = document.getElementById('sc-stage');
    if (stageEl) {
      stageEl.textContent = `KODOWANIE H.264 MP4 (${this.recFrameIdx} klatek @ 30 FPS)...`;
      stageEl.className = 'sc-stage running';
    }
    try {
      await Promise.all(this.recUploadQueue);
      this.recUploadQueue = [];
      const resp = await fetch('/api/video-session/finish?fps=30', { method: 'POST' });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        this.lastSavedVideo = data;
        if (stageEl) {
          stageEl.textContent = `WIDEO H.264 MP4 GOTOWE (${data.filename} · ${(data.bytes / 1048576).toFixed(1)} MB · 30 FPS)`;
          stageEl.className = 'sc-stage done';
        }
        if (this.autoDownloadVideo) {
          const a = document.createElement('a');
          a.href = `${data.url}?t=${Date.now()}`;
          a.download = 'kinetic-impact-benchmark-showcase.mp4';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
      } else if (resp.ok && data.framesReady) {
        this.lastSavedVideo = data;
        if (stageEl) {
          stageEl.textContent = `KLATKI GOTOWE (${data.frames} klatek @ 30 FPS — gotowe do kodowania H.264)`;
          stageEl.className = 'sc-stage done';
        }
      } else {
        console.error('MP4 encode error:', data);
        if (stageEl) stageEl.textContent = 'BŁĄD KODOWANIA MP4';
      }
    } catch (e) {
      console.error('Finalize video error:', e);
    }
    if (this.onReelCompleteCallback) {
      this.onReelCompleteCallback(this.lastSavedVideo);
      this.onReelCompleteCallback = null;
    }
  }

  // Called immediately AFTER composer.render() in main.js so the WebGL backbuffer is fresh & crisp!
  captureRecordingFrame() {
    if (!this.recording || !this.recCtx) return;
    const ctx = this.recCtx;
    const W = this.recCanvas.width;
    const H = this.recCanvas.height;

    ctx.drawImage(this.renderer.domElement, 0, 0, W, H);

    // Sleek cinema letterbox bars & minimal broadcast lower-third title bar (zero HTML UI clutter!)
    ctx.fillStyle = 'rgba(6, 10, 18, 0.84)';
    ctx.fillRect(0, 0, W, 34);
    ctx.fillRect(0, H - 64, W, 64);

    ctx.fillStyle = '#f97316';
    ctx.font = 'bold 13px -apple-system, sans-serif';
    ctx.fillText('KINETIC IMPACT · BMW M3 GTS · 960 Hz SOFT-BODY BENCHMARK', 22, 22);

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.font = 'bold 12px "SF Mono", monospace';
    ctx.fillText(
      `30.0 FPS LOCKED · ${this.lastSceneDraws} DRAWS · ${(this.lastSceneTris / 1000).toFixed(1)}K TRIS`,
      W - 22,
      22
    );
    ctx.textAlign = 'left';

    const sc = CRASH_REEL_SCENES[this.reelSceneIdx];
    if (sc) {
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 18px -apple-system, sans-serif';
      ctx.fillText(sc.title, 22, H - 34);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '13px -apple-system, sans-serif';
      ctx.fillText(sc.subtitle, 22, H - 14);

      ctx.textAlign = 'right';
      ctx.fillStyle = this.reelTimeScale < 0.5 ? '#fb923c' : '#38bdf8';
      ctx.font = 'bold 14px "SF Mono", monospace';
      ctx.fillText(
        `${this.reelCamLabel}  |  ${Math.round(this.car.speedKmh)} KM/H  |  MAX ${this.car.peakG.toFixed(1)} G`,
        W - 22,
        H - 26
      );
      ctx.textAlign = 'left';
    }

    const idx = this.recFrameIdx++;
    const p = new Promise((resolve) => {
      this.recCanvas.toBlob((blob) => {
        if (!blob) return resolve();
        fetch(`/api/video-session/frame?idx=${idx}`, {
          method: 'POST',
          headers: { 'Content-Type': 'image/jpeg' },
          body: blob,
        }).then(() => resolve()).catch(() => resolve());
      }, 'image/jpeg', 0.90);
    });
    this.recUploadQueue.push(p);
    p.finally(() => {
      const pos = this.recUploadQueue.indexOf(p);
      if (pos >= 0) this.recUploadQueue.splice(pos, 1);
    });
  }

  selectCameraPreset(presetId, snap = false) {
    const p = SHOWCASE_CAMERAS[presetId];
    if (!p) return;
    this.state.cameraPreset = presetId;
    this.goalYaw = p.yaw;
    this.goalPitch = p.pitch;
    this.goalDist = p.dist;
    this.goalFov = p.fov;
    this.goalTarget.set(p.target[0], p.target[1], p.target[2]);

    if (snap) {
      this.camYaw = this.goalYaw;
      this.camPitch = this.goalPitch;
      this.camDist = this.goalDist;
      this.camFov = this.goalFov;
      this.camTarget.copy(this.goalTarget);
    }
    this._syncUI();
  }

  onMouseDrag(dx, dy) {
    if (!this.active || this.reelRunning) return;
    this.state.autoOrbit = false;
    this.goalYaw -= dx * 0.0065;
    this.goalPitch = Math.max(0.05, Math.min(1.22, this.goalPitch + dy * 0.0055));
    this._syncUI();
  }

  onMouseWheel(deltaY) {
    if (!this.active || this.reelRunning) return;
    this.goalDist = Math.max(1.8, Math.min(12.0, this.goalDist + deltaY * 0.004));
  }

  togglePanel() {
    if (!this.active) return;
    this.panelHidden = !this.panelHidden;
    const panel = document.getElementById('showcase-panel');
    if (panel) panel.classList.toggle('hidden', this.panelHidden);
  }

  _applyRenderTuning() {
    this.renderer.toneMappingExposure = this.state.exposure;
    this.bloomPass.strength = this.state.bloomStrength;
    this.bloomPass.threshold = this.state.bloomThreshold;
    this.visuals.setEnvMapScale(this.state.envIntensity);
    for (const r of this.showcaseReflectors) {
      if (r.material?.uniforms?.uWetness) {
        r.material.uniforms.uWetness.value = 0.85 * this.state.wetness;
      }
    }
  }

  _syncVisualOverrides() {
    const wheelSpinMode = this.state.fx.water ? 'all' : this.state.fx.smoke ? 'rear' : 'none';
    this.visuals.setShowcaseOverrides({
      hoodHidden: this.state.hoodHidden,
      forceLights: this.state.fx.lights,
      wheelSpinMode,
      fx: this.state.fx,
    });
  }

  update(rawDt) {
    if (!this.active) return;

    // 1. Live FPS & Render Telemetry
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.reelRunning && rawDt > 0) this.reelFrameTimes.push(rawDt * 1000);
    if (this.fpsAccum >= 0.30) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.currentFrameMs = (this.fpsAccum / this.fpsFrames) * 1000;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      this._updateTelemetryDOM();
    }

    // Decay impact chromatic aberration & shake
    this.impactChroma *= Math.exp(-5.0 * rawDt);
    this.reelShake *= Math.exp(-7.5 * rawDt);

    // 2. Live 5-Crash Cinematic Benchmark Reel Update!
    if (this.reelRunning) {
      const sc = CRASH_REEL_SCENES[this.reelSceneIdx];
      this.reelSceneTime += rawDt;

      if (this.reelSceneTime >= sc.duration) {
        if (this.reelSceneIdx + 1 < CRASH_REEL_SCENES.length) {
          this._startReelScene(this.reelSceneIdx + 1);
          return;
        } else {
          this._finishCrashReel();
          return;
        }
      }

      // Dynamic impact slow-motion ramp!
      const inSlowMo = this.reelSceneTime >= sc.slowMoStart && this.reelSceneTime <= sc.slowMoEnd;
      const targetScale = inSlowMo ? sc.slowMoScale : 1.0;
      this.reelTimeScale += (targetScale - this.reelTimeScale) * Math.min(1, rawDt * 14);

      if (sc.stepHook) sc.stepHook(this.reelSceneTime, this.car);

      const camInfo = sc.cameraAt(this.reelSceneTime, this.car, this.reelCamPos, this.reelCamLook);
      this.reelCamLabel = camInfo.camLabel;

      if (Math.abs(this.camera.fov - camInfo.fov) > 0.1) {
        this.camera.fov += (camInfo.fov - this.camera.fov) * Math.min(1, rawDt * 8);
        this.camera.updateProjectionMatrix();
      }

      this.camera.position.copy(this.reelCamPos);
      if (this.reelShake > 0.004) {
        this.camera.position.x += (Math.random() - 0.5) * this.reelShake * 0.42;
        this.camera.position.y += (Math.random() - 0.5) * this.reelShake * 0.35;
        this.camera.position.z += (Math.random() - 0.5) * this.reelShake * 0.35;
      }
      this.camera.lookAt(this.reelCamLook);

      const p = this.car.basis.pos;
      const cfg = SHOWCASE_HDRIS[sc.hdri] || SHOWCASE_HDRIS.day;
      this.sunLight.position.set(p.x + cfg.sunPos[0], cfg.sunPos[1], p.z + cfg.sunPos[2]);
      this.sunLight.target.position.set(p.x, 0, p.z);
      this._updateCaptionDOM(sc);
      return;
    }

    // 3. Standard Interactive LookDev Camera & Turntable Orbit
    if (this.state.autoOrbit) {
      const p = SHOWCASE_CAMERAS[this.state.cameraPreset] || SHOWCASE_CAMERAS.hero;
      this.goalYaw += rawDt * p.autoOrbitSpeed;
    }

    const alpha = 1 - Math.exp(-5.5 * rawDt);
    this.camYaw += (this.goalYaw - this.camYaw) * alpha;
    this.camPitch += (this.goalPitch - this.camPitch) * alpha;
    this.camDist += (this.goalDist - this.camDist) * alpha;
    this.camFov += (this.goalFov - this.camFov) * alpha;
    this.camTarget.lerp(this.goalTarget, alpha);

    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    const b = this.car.basis.pos;
    const tx = b.x + this.camTarget.x;
    const ty = this.camTarget.y;
    const tz = b.z + this.camTarget.z;
    const ox = Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const oy = Math.sin(this.camPitch) * this.camDist;
    const oz = Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;

    this.camera.position.set(tx + ox, Math.max(0.28, ty + oy), tz + oz);
    this.camera.lookAt(tx, ty, tz);

    const cfg = SHOWCASE_HDRIS[this.state.hdri] || SHOWCASE_HDRIS.day;
    this.sunLight.position.set(b.x + cfg.sunPos[0], cfg.sunPos[1], b.z + cfg.sunPos[2]);
    this.sunLight.target.position.set(b.x, 0, b.z);
    this._updateBayReflection();
  }

  _finishCrashReel() {
    this.reelRunning = false;
    this.reelTimeScale = 1.0;
    const wasRecording = this.recording;
    if (wasRecording) this._stopVideoRecording();

    // Restore clean LookDev showroom stage & pristine car after finishing the 5-collision reel!
    this.applyDamagePreset('pristine');
    this.loadHDRI('day', true);
    this.selectCameraPreset('hero', true);

    const caption = document.getElementById('showcase-caption');
    if (caption) caption.classList.add('hidden');
    const panel = document.getElementById('showcase-panel');
    if (panel && !this.panelHidden) panel.classList.remove('hidden');

    const stageEl = document.getElementById('sc-stage');
    if (stageEl && this.reelFrameTimes.length > 0 && !wasRecording) {
      const sorted = [...this.reelFrameTimes].sort((a, b) => a - b);
      const avgMs = sorted.reduce((s, v) => s + v, 0) / sorted.length;
      const p99Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
      stageEl.textContent = `BENCHMARK 5 KOLIZJI OK · Śr. ${Math.round(1000 / avgMs)} FPS (1% Low: ${Math.round(1000 / p99Ms)} FPS)`;
      stageEl.className = 'sc-stage done';
    }
    this._syncUI();
  }

  _updateTelemetryDOM() {
    const fpsEl = document.getElementById('sc-fps');
    const msEl = document.getElementById('sc-ms');
    const callsEl = document.getElementById('sc-calls');
    const trisEl = document.getElementById('sc-tris');
    const stageEl = document.getElementById('sc-stage');
    if (fpsEl) fpsEl.textContent = `${this.currentFps} FPS`;
    if (msEl) msEl.textContent = `${this.currentFrameMs.toFixed(1)} ms`;
    if (callsEl) callsEl.textContent = `${this.lastSceneDraws} draws`;
    if (trisEl) trisEl.textContent = `${(this.lastSceneTris / 1000).toFixed(1)}k tris`;
    if (stageEl) {
      if (this.reelRunning) {
        const sc = CRASH_REEL_SCENES[this.reelSceneIdx];
        stageEl.textContent = `${this.recording ? '● REC · ' : ''}${sc?.title || 'BENCHMARK'}`;
        stageEl.className = 'sc-stage running';
      } else if (!stageEl.classList.contains('done')) {
        const hd = SHOWCASE_HDRIS[this.state.hdri]?.label || '';
        const dm = this.state.damage === 'pristine' ? 'Salonowy' : this.state.damage === 'crash50' ? 'Stłuczka 50 km/h' : 'Wrak 90 km/h';
        stageEl.textContent = `LOOKDEV · ${hd} · ${dm}`;
        stageEl.className = 'sc-stage';
      }
    }
  }

  _bindUI() {
    const panel = document.getElementById('showcase-panel');
    if (!panel) return;

    panel.querySelectorAll('[data-sc-hdri]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (this.reelRunning) this.stopCrashReel();
        this.loadHDRI(btn.dataset.scHdri, true);
        this._syncVisualOverrides();
      });
    });

    panel.querySelectorAll('[data-sc-cam]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (this.reelRunning) this.stopCrashReel();
        this.selectCameraPreset(btn.dataset.scCam, false);
      });
    });

    panel.querySelectorAll('[data-sc-dmg]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.applyDamagePreset(btn.dataset.scDmg);
      });
    });

    panel.querySelectorAll('[data-sc-fx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.scFx;
        if (key === 'hoodHidden') {
          this.state.hoodHidden = !this.state.hoodHidden;
        } else if (key === 'autoOrbit') {
          this.state.autoOrbit = !this.state.autoOrbit;
        } else {
          this.state.fx[key] = !this.state.fx[key];
          if (key === 'debrisPuddle' && this.state.fx.debrisPuddle) {
            this.visuals.vfx.seedShowcaseDebris(this.car);
          }
          if (key === 'debrisPuddle' && !this.state.fx.debrisPuddle) {
            this.visuals.vfx.clearAll();
          }
        }
        this._syncVisualOverrides();
        this._syncUI();
      });
    });

    const bindSlider = (id, stateKey, labelId, fmt) => {
      const inp = document.getElementById(id);
      if (!inp) return;
      inp.addEventListener('input', () => {
        this.state[stateKey] = parseFloat(inp.value);
        const lbl = document.getElementById(labelId);
        if (lbl) lbl.textContent = fmt(this.state[stateKey]);
        this._applyRenderTuning();
      });
    };
    bindSlider('sl-exposure', 'exposure', 'val-exposure', v => v.toFixed(2));
    bindSlider('sl-bloom-str', 'bloomStrength', 'val-bloom-str', v => v.toFixed(2));
    bindSlider('sl-bloom-thr', 'bloomThreshold', 'val-bloom-thr', v => v.toFixed(2));
    bindSlider('sl-env', 'envIntensity', 'val-env', v => `${Math.round(v * 100)}%`);
    bindSlider('sl-wetness', 'wetness', 'val-wetness', v => `${Math.round(v * 100)}%`);

    const btnBench = document.getElementById('btn-sc-benchmark');
    if (btnBench) {
      btnBench.addEventListener('click', () => {
        if (this.reelRunning) this.stopCrashReel();
        else this.startCrashReel({ record: false });
      });
    }
    const btnRec = document.getElementById('btn-sc-record');
    if (btnRec) {
      btnRec.addEventListener('click', () => {
        if (this.reelRunning) this.stopCrashReel();
        else {
          const silent = new URLSearchParams(window.location.search).get('silentrec') === '1';
          this.startCrashReel({ record: true, autoDownload: !silent });
        }
      });
    }
    const btnHide = document.getElementById('btn-sc-hide');
    if (btnHide) btnHide.addEventListener('click', () => this.togglePanel());
    const btnShow = document.getElementById('btn-sc-show');
    if (btnShow) btnShow.addEventListener('click', () => this.togglePanel());
  }

  _syncUI() {
    const panel = document.getElementById('showcase-panel');
    if (!panel) return;

    panel.querySelectorAll('[data-sc-hdri]').forEach(b => b.classList.toggle('active', b.dataset.scHdri === this.state.hdri));
    panel.querySelectorAll('[data-sc-cam]').forEach(b => b.classList.toggle('active', b.dataset.scCam === this.state.cameraPreset));
    panel.querySelectorAll('[data-sc-dmg]').forEach(b => b.classList.toggle('active', b.dataset.scDmg === this.state.damage));

    panel.querySelectorAll('[data-sc-fx]').forEach(b => {
      const k = b.dataset.scFx;
      const on = k === 'hoodHidden' ? this.state.hoodHidden : k === 'autoOrbit' ? this.state.autoOrbit : !!this.state.fx[k];
      b.classList.toggle('active', on);
    });

    const setS = (id, valId, v, fmt) => {
      const el = document.getElementById(id);
      const lb = document.getElementById(valId);
      if (el) el.value = String(v);
      if (lb) lb.textContent = fmt(v);
    };
    setS('sl-exposure', 'val-exposure', this.state.exposure, v => v.toFixed(2));
    setS('sl-bloom-str', 'val-bloom-str', this.state.bloomStrength, v => v.toFixed(2));
    setS('sl-bloom-thr', 'val-bloom-thr', this.state.bloomThreshold, v => v.toFixed(2));
    setS('sl-env', 'val-env', this.state.envIntensity, v => `${Math.round(v * 100)}%`);
    setS('sl-wetness', 'val-wetness', this.state.wetness, v => `${Math.round(v * 100)}%`);

    const btnBench = document.getElementById('btn-sc-benchmark');
    if (btnBench) {
      btnBench.textContent = this.reelRunning ? '■ Stop Benchmark' : '▶ Benchmark: 5 Kolizji';
      btnBench.classList.toggle('running', this.reelRunning);
    }
    const btnRec = document.getElementById('btn-sc-record');
    if (btnRec) {
      btnRec.textContent = this.recording ? '■ Zatrzymaj nagrywanie' : '⏺ Nagraj Wideo (5 Kolizji)';
      btnRec.classList.toggle('recording', this.recording);
    }
  }
}
