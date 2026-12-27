import * as THREE from 'three';
import { CAMERA_GLASS } from './renderLayers.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from '../vendor/jsm/postprocessing/GTAOPass.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/jsm/postprocessing/OutputPass.js';

import { SoftBodyCar } from './physics/SoftBodyCar.js?v=29';
import { CarVisuals } from './vehicle/CarVisuals.js?v=29';
import { WorldBuilder } from './world/WorldBuilder.js?v=29';
import { SCENARIOS } from './world/Scenarios.js?v=29';
import { SoundEngine } from './audio/SoundEngine.js?v=22';
import { HUD } from './ui/HUD.js?v=29';
import { ShowcaseMode } from './showcase/ShowcaseMode.js?v=29';

// --- 1. SCENE, AgX HDR RENDERER, GTAO AMBIENT OCCLUSION & SELECTIVE BLOOM PIPELINE ---
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9ab8d6);
scene.fog = new THREE.FogExp2(0xb6cde3, 0.0019);

const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.18, 650);
camera.layers.enable(CAMERA_GLASS);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const initialDpr = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(initialDpr);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// AgX Tone Mapping: smooth filmic highlight roll-off without orange->yellow hue skew or blown-out whites!
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.04;
container.appendChild(renderer.domElement);

// True HalfFloat HDR Post-Processing Composer:
// RenderPass -> GTAOPass (Ground-Truth AO) -> Selective UnrealBloomPass -> FilmicGradeShader (Motion Blur + AgX Punch) -> OutputPass
const renderTarget = new THREE.WebGLRenderTarget(
  Math.floor(window.innerWidth * initialDpr),
  Math.floor(window.innerHeight * initialDpr),
  {
    type: THREE.HalfFloatType,
    samples: 4,
  }
);
const composer = new EffectComposer(renderer, renderTarget);
composer.setPixelRatio(initialDpr);

const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

// Real-Time Ground-Truth Ambient Occlusion (GTAO) in wheel arches, S65 V8 crevices, cabin & crumpled metal folds!
const gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
gtaoPass.output = GTAOPass.OUTPUT.Default;
gtaoPass.blendIntensity = 0.76;
gtaoPass.updateGtaoMaterial({
  radius: 0.38,
  distanceExponent: 1.4,
  thickness: 0.85,
  scale: 1.0,
  samples: 16,
  distanceFallOff: 1.0,
  screenSpaceRadius: false,
});
gtaoPass.updatePdMaterial({
  lumaPhi: 10,
  depthPhi: 2,
  normalPhi: 3,
  radius: 6,
  rings: 2,
  samples: 16,
});

// Exclude transparent billboards (steam/sparks), planar water reflectors, decals, alpha-tested distant trees,
// and equirectangular sky background from GTAO's opaque MeshNormalMaterial G-buffer pass!
let _savedGtaoBg = null;
gtaoPass.overrideVisibility = function () {
  const cache = this._visibilityCache;
  _savedGtaoBg = this.scene.background;
  this.scene.background = null;
  this.scene.traverse((obj) => {
    cache.set(obj, obj.visible);
    if (!obj.visible) return;
    if (obj.isPoints || obj.isLine || obj.isReflector) {
      obj.visible = false;
      return;
    }
    if (obj.isMesh && obj.material) {
      const m = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (m && (m.transparent || m.transmission > 0 || m.alphaTest > 0 || m.depthWrite === false)) {
        obj.visible = false;
      }
    }
  });
};
gtaoPass.restoreVisibility = function () {
  const cache = this._visibilityCache;
  this.scene.background = _savedGtaoBg;
  _savedGtaoBg = null;
  this.scene.traverse((obj) => {
    if (cache.has(obj)) obj.visible = cache.get(obj);
  });
  cache.clear();
};
composer.addPass(gtaoPass);

// Selective HDR Bloom: high threshold (2.15) keeps bodywork, barriers & lane markings razor-crisp while HDR sparks & LEDs glow!
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.16,
  0.24,
  2.15
);
composer.addPass(bloomPass);

// Cinematic Filmic Grade + Peripheral High-Speed Velocity Motion Blur + AgX Automotive Vibrance Compensation
const FilmicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uImpactChroma: { value: 0 },
    uSpeedBlur: { value: 0 },
    uVignette: { value: 0.14 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uImpactChroma;
    uniform float uSpeedBlur;
    uniform float uVignette;
    varying vec2 vUv;

    float randGrain(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    vec3 sampleChroma(vec2 uv, vec2 dir, float ca) {
      if (ca == 0.0) return texture2D(tDiffuse, uv).rgb;
      vec3 c;
      c.r = texture2D(tDiffuse, clamp(uv + dir * ca, 0.001, 0.999)).r;
      c.g = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).g;
      c.b = texture2D(tDiffuse, clamp(uv - dir * ca, 0.001, 0.999)).b;
      return c;
    }

    void main() {
      vec2 dir = vUv - 0.5;
      float dist = length(dir);
      float ca = uImpactChroma * 0.004 * dist;

      // Peripheral optical speed motion-blur: keeps the car sharp at center while asphalt & barriers streak at high speed!
      float periphMask = smoothstep(0.18, 0.72, dist) * uSpeedBlur;
      vec3 col;
      if (periphMask > 0.0004) {
        vec2 stepVec = dir * (periphMask * 0.032);
        col = sampleChroma(vUv, dir, ca) * 0.36
            + texture2D(tDiffuse, clamp(vUv - stepVec * 0.5, 0.001, 0.999)).rgb * 0.24
            + texture2D(tDiffuse, clamp(vUv - stepVec * 1.0, 0.001, 0.999)).rgb * 0.18
            + texture2D(tDiffuse, clamp(vUv + stepVec * 0.5, 0.001, 0.999)).rgb * 0.14
            + texture2D(tDiffuse, clamp(vUv - stepVec * 1.5, 0.001, 0.999)).rgb * 0.08;
      } else {
        col = sampleChroma(vUv, dir, ca);
      }

      // AgX Punchy Automotive Grade: restores rich deep BMW Fire Orange chroma & crisp shadow micro-contrast in linear space
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.08);
      col = pow(max(col, vec3(0.0)), vec3(1.035)) * 1.03;

      // Optical lens vignette
      float vig = 1.0 - smoothstep(0.28, 0.96, dist * (1.0 + uVignette));
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Keep noise below the signal in dark paint, glass and night shots.
      float grain = randGrain(gl_FragCoord.xy + fract(uTime)) - 0.5;
      col += grain * min(0.0015, 0.025 * luma);

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};
const filmicPass = new ShaderPass(FilmicGradeShader);
composer.addPass(filmicPass);
composer.addPass(new OutputPass());
composer.setSize(window.innerWidth, window.innerHeight);

// Daylight Hemisphere + High-Density Car-Tracking Directional Sunlight Shadow Box (48m x 48m @ 2048px -> 2.3 cm/texel!)
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x334155, 0.68);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff5e4, 2.95);
sunLight.position.set(32, 46, 22);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
sunLight.shadow.camera.near = 4;
sunLight.shadow.camera.far = 145;
const dShadow = 14;
sunLight.shadow.camera.left = -dShadow;
sunLight.shadow.camera.right = dShadow;
sunLight.shadow.camera.top = dShadow;
sunLight.shadow.camera.bottom = -dShadow;
sunLight.shadow.radius = 2.2;
sunLight.shadow.bias = -0.00015;
sunLight.shadow.normalBias = 0.009;
scene.add(sunLight);
scene.add(sunLight.target);

// --- 2. CORE SYSTEMS ---
const world = new WorldBuilder(scene);
const car = new SoftBodyCar();
const visuals = new CarVisuals(scene, car);
const sound = new SoundEngine();
const showcase = new ShowcaseMode({
  scene, renderer, camera, bloomPass, sunLight, hemiLight, world, car, visuals,
});
window.__kineticShowcase = showcase;

// Capture exact 3D scene draw calls & triangles right after RenderPass (before GTAO / OutputPass)
const _origRenderPass = renderPass.render.bind(renderPass);
renderPass.render = function (r, writeBuffer, readBuffer, deltaTime, maskActive) {
  // Approximate a single diffuse bounce in the lower hemisphere. Wet
  // asphalt reflects more specular light and has a lower diffuse albedo.
  const pos = car.basis.pos;
  const surface = world.getSurfaceAt(pos.x, pos.z).type;
  const wet = showcase.active && !showcase.reelRunning ? showcase.state.wetness
    : (surface === 'water' || surface === 'wet' ? 1 : 0);
  const sunHeight = Math.max(0, sunLight.position.y - sunLight.target.position.y);
  const incidence = sunHeight / Math.max(1, sunLight.position.distanceTo(sunLight.target.position));
  hemiLight.groundColor.copy(sunLight.color)
    .multiplyScalar(incidence * sunLight.intensity / Math.max(0.01, hemiLight.intensity))
    .add(hemiLight.color).multiplyScalar(0.072 - 0.039 * wet);
  _origRenderPass(r, writeBuffer, readBuffer, deltaTime, maskActive);
  showcase.lastSceneDraws = r.info.render.calls;
  showcase.lastSceneTris = r.info.render.triangles;
};

let ultraQualityEnabled = true;
let currentScenarioId = 'crash-compare';
let offsetBarrierMode = 0;
const barrierOptions = () => ({ offsetBarrier: offsetBarrierMode > 0, honeycomb: offsetBarrierMode === 2 });
let timeScale = 1.0;
const timeScales = [1.0, 0.25, 0.1];
let timeScaleIdx = 0;

let cameraMode = 0;
const cameraNames = ['Pościg', 'Maska', 'Boczny', 'Orbit'];
let orbitYaw = 0.7;
let orbitPitch = 0.28;
let orbitDist = 7.4;
let isDragging = false;
let lastMouse = { x: 0, y: 0 };

let cameraShake = 0;
let currentFov = 54;

let reportShownForRun = false;
let brakeCueTriggered = false;
let mooseCueTriggered = false;

const keys = {
  up: false,
  down: false,
  left: false,
  right: false,
  handbrake: false,
};

function toggleQualityMode() {
  ultraQualityEnabled = !ultraQualityEnabled;
  gtaoPass.enabled = ultraQualityEnabled;
  visuals.motionBlurEnabled = ultraQualityEnabled;
  visuals.setGlassQuality(ultraQualityEnabled);
  const targetDpr = ultraQualityEnabled ? Math.min(window.devicePixelRatio || 1, 1.5) : 1.0;
  renderer.setPixelRatio(targetDpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setPixelRatio(targetDpr);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
  hud.updateQualityLabel(ultraQualityEnabled);
}

// --- 3. HUD & SCENARIO ORCHESTRATION ---
const hud = new HUD({
  onSelectScenario: (id) => loadScenario(id),
  onScenarioAction: (action) => runScenarioAction(action),
  onCycleCamera: () => cycleCamera(),
  onCycleXray: () => {
    const m = visuals.cycleXRayMode();
    hud.updateXrayLabel(m);
  },
  onCycleSlowmo: () => cycleSlowmo(),
  onToggleQuality: () => toggleQualityMode(),
  onToggleMute: () => {
    sound.init();
    const muted = sound.toggleMute();
    hud.updateMuteLabel(muted);
  },
  onReset: () => loadScenario(currentScenarioId),
  onToggleAbs: () => {
    car.absEnabled = !car.absEnabled;
    hud.updateAssistButtons(car);
  },
  onToggleEsp: () => {
    car.espEnabled = !car.espEnabled;
    hud.updateAssistButtons(car);
  },
  onToggleTires: () => {
    car.wornTires = !car.wornTires;
    hud.updateAssistButtons(car);
  },
  onToggleOffset: () => {
    offsetBarrierMode = (offsetBarrierMode + 1) % 3;
    hud.updateOffsetToggle(offsetBarrierMode);
    loadScenario(currentScenarioId);
  },
  onInspectWreck: () => {
    cameraMode = 3;
    orbitYaw = 0.95;
    orbitPitch = 0.30;
    orbitDist = 5.8;
    hud.updateCameraLabel(cameraNames[cameraMode]);
  },
});

function loadScenario(id) {
  if (id === 'showcase') {
    currentScenarioId = 'showcase';
    hud.hideReport();
    hud.showAlert('');
    document.querySelectorAll('#scenario-bar .pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.scenario === 'showcase');
    });
    showcase.enter();
    return;
  }

  if (showcase.active) {
    showcase.exit();
  }

  currentScenarioId = id;
  const sc = SCENARIOS[id];
  if (!sc) return;

  reportShownForRun = false;
  brakeCueTriggered = false;
  mooseCueTriggered = false;
  cameraShake = 0;
  hud.hideReport();
  hud.showAlert('');
  visuals.clearSkidmarksAndParticles();

  sc.build(world, car, barrierOptions());
  hud.setScenarioUI(sc, offsetBarrierMode);
  hud.updateAssistButtons(car);

  snapCamera();
}

function runScenarioAction(action) {
  sound.init();
  const sc = SCENARIOS[currentScenarioId];
  if (!sc) return;
  reportShownForRun = false;
  brakeCueTriggered = false;
  mooseCueTriggered = false;
  cameraShake = 0;
  hud.hideReport();
  hud.showAlert('');
  visuals.clearSkidmarksAndParticles();

  sc.launchAction(action, car, world, barrierOptions());
  snapCamera();
}

function cycleCamera() {
  cameraMode = (cameraMode + 1) % cameraNames.length;
  hud.updateCameraLabel(cameraNames[cameraMode]);
}

function cycleSlowmo() {
  timeScaleIdx = (timeScaleIdx + 1) % timeScales.length;
  timeScale = timeScales[timeScaleIdx];
  hud.updateSlowmoLabel(timeScale);
}

// --- 4. INPUT HANDLING ---
window.addEventListener('keydown', (e) => {
  sound.init();
  if (e.repeat) return;
  switch (e.code) {
    case 'KeyW': case 'ArrowUp': keys.up = true; car.cruiseTargetSpeed = null; break;
    case 'KeyS': case 'ArrowDown': keys.down = true; car.cruiseTargetSpeed = null; break;
    case 'KeyA': case 'ArrowLeft': keys.left = true; break;
    case 'KeyD': case 'ArrowRight': keys.right = true; break;
    case 'Space': keys.handbrake = true; e.preventDefault(); break;
    case 'KeyR': loadScenario(currentScenarioId); break;
    case 'KeyC': cycleCamera(); break;
    case 'KeyV': {
      const m = visuals.cycleXRayMode();
      hud.updateXrayLabel(m);
      break;
    }
    case 'KeyT': cycleSlowmo(); break;
    case 'KeyO': toggleQualityMode(); break;
    case 'KeyM': {
      const muted = sound.toggleMute();
      hud.updateMuteLabel(muted);
      break;
    }
    case 'Digit1': loadScenario('crash-compare'); break;
    case 'Digit2': loadScenario('wet-braking'); break;
    case 'Digit3': loadScenario('aquaplaning'); break;
    case 'Digit4': loadScenario('moose-test'); break;
    case 'Digit5': loadScenario('proving-ground'); break;
    case 'Digit6': loadScenario('showcase'); break;
    case 'KeyH': showcase.togglePanel(); break;
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'KeyW': case 'ArrowUp': keys.up = false; break;
    case 'KeyS': case 'ArrowDown': keys.down = false; break;
    case 'KeyA': case 'ArrowLeft': keys.left = false; break;
    case 'KeyD': case 'ArrowRight': keys.right = false; break;
    case 'Space': keys.handbrake = false; break;
  }
});

renderer.domElement.addEventListener('mousedown', (e) => {
  sound.init();
  isDragging = true;
  lastMouse = { x: e.clientX, y: e.clientY };
});
window.addEventListener('mouseup', () => { isDragging = false; });
window.addEventListener('mousemove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastMouse.x;
  const dy = e.clientY - lastMouse.y;
  lastMouse = { x: e.clientX, y: e.clientY };
  if (showcase.active) {
    showcase.onMouseDrag(dx, dy);
    return;
  }
  orbitYaw -= dx * 0.0065;
  orbitPitch = Math.max(0.08, Math.min(1.25, orbitPitch + dy * 0.0055));
  if (cameraMode !== 3) {
    cameraMode = 3;
    hud.updateCameraLabel(cameraNames[cameraMode]);
  }
});
renderer.domElement.addEventListener('wheel', (e) => {
  if (showcase.active) {
    showcase.onMouseWheel(e.deltaY);
    return;
  }
  orbitDist = Math.max(3.2, Math.min(20, orbitDist + e.deltaY * 0.005));
}, { passive: true });

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
});

// --- 5. CAMERA TRACKING WITH SPEED FOV & IMPACT SHAKE ---
const camSmoothPos = new THREE.Vector3(0, 4, -14);
const camSmoothLook = new THREE.Vector3(0, 1, 0);

function snapCamera() {
  const b = car.basis;
  camSmoothPos.set(b.pos.x - b.forward.x * 6.8, b.pos.y + 2.45, b.pos.z - b.forward.z * 6.8);
  camSmoothLook.set(b.pos.x + b.forward.x * 3.0, b.pos.y + 0.4, b.pos.z + b.forward.z * 3.0);
  camera.position.copy(camSmoothPos);
  camera.lookAt(camSmoothLook);
}

function updateCamera(dt) {
  const b = car.basis;
  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();

  const targetFov = cameraMode === 3 ? 52 : (54 + Math.min(11, (car.speedKmh / 140) * 11));
  currentFov += (targetFov - currentFov) * Math.min(1, dt * 6);
  if (Math.abs(camera.fov - currentFov) > 0.05) {
    camera.fov = currentFov;
    camera.updateProjectionMatrix();
  }

  if (cameraMode === 0) {
    const dirX = b.forward.x;
    const dirZ = b.forward.z;
    desiredPos.set(b.pos.x - dirX * 6.8, Math.max(1.5, b.pos.y + 2.35), b.pos.z - dirZ * 6.8);
    desiredLook.set(b.pos.x + dirX * 3.4, b.pos.y + 0.45, b.pos.z + dirZ * 3.4);
    const lerpA = 1 - Math.exp(-7.5 * dt);
    camSmoothPos.lerp(desiredPos, lerpA);
    camSmoothLook.lerp(desiredLook, lerpA);
    camera.position.copy(camSmoothPos);
    camera.lookAt(camSmoothLook);
  } else if (cameraMode === 1) {
    const roof = car.nodeMap.get('c0_rl');
    const roofR = car.nodeMap.get('c0_rr');
    const rx = (roof.x + roofR.x) * 0.5;
    const ry = (roof.y + roofR.y) * 0.5;
    const rz = (roof.z + roofR.z) * 0.5;
    camera.position.set(rx - b.forward.x * 0.15, ry + 0.12, rz - b.forward.z * 0.15);
    camera.lookAt(rx + b.forward.x * 16, ry - 0.8 + b.forward.y * 10, rz + b.forward.z * 16);
  } else if (cameraMode === 2) {
    desiredPos.set(b.pos.x + 7.2, Math.max(1.3, b.pos.y + 1.15), b.pos.z + 1.6);
    desiredLook.set(b.pos.x, b.pos.y + 0.35, b.pos.z + 0.4);
    const lerpA = 1 - Math.exp(-10 * dt);
    camSmoothPos.lerp(desiredPos, lerpA);
    camSmoothLook.lerp(desiredLook, lerpA);
    camera.position.copy(camSmoothPos);
    camera.lookAt(camSmoothLook);
  } else {
    const ox = Math.sin(orbitYaw) * Math.cos(orbitPitch) * orbitDist;
    const oy = Math.sin(orbitPitch) * orbitDist;
    const oz = Math.cos(orbitYaw) * Math.cos(orbitPitch) * orbitDist;
    desiredPos.set(b.pos.x + ox, Math.max(0.5, b.pos.y + oy), b.pos.z + oz);
    desiredLook.set(b.pos.x, b.pos.y + 0.35, b.pos.z);
    const lerpA = 1 - Math.exp(-12 * dt);
    camSmoothPos.lerp(desiredPos, lerpA);
    camSmoothLook.lerp(desiredLook, lerpA);
    camera.position.copy(camSmoothPos);
    camera.lookAt(camSmoothLook);
  }

  if (cameraShake > 0.002) {
    const s = cameraShake;
    camera.position.x += (Math.random() - 0.5) * s * 0.55;
    camera.position.y += (Math.random() - 0.5) * s * 0.45;
    camera.position.z += (Math.random() - 0.5) * s * 0.45;
    cameraShake *= Math.exp(-7.5 * dt);
  }
}

// --- 6. SCENARIO LIVE TRIGGERS & ALERTS ---
function updateScenarioLogic() {
  const z = car.basis.pos.z;

  if (currentScenarioId === 'wet-braking') {
    if (!brakeCueTriggered && z >= 8.5 && car.speedKmh > 15) {
      brakeCueTriggered = true;
      car.cruiseTargetSpeed = null;
    }
    if (brakeCueTriggered && car.speedKmh > 4 && !car.majorCrashDetected && car.brake < 0.2) {
      hud.showAlert('HAMUJ TERAZ! [S / ↓] — OMIŃ PRZESZKODĘ Z ABS!');
    } else if (car.aquaplaningActive) {
      hud.showAlert('AQUAPLANING! UTRATA PRZYCZEPNOŚCI!');
    } else if (car.absActive) {
      hud.showAlert('ABS AKTYWNY — MOŻESZ SKRĘCAĆ PODCZAS HAMOWANIA', true);
    } else if (!car.absEnabled && car.brake > 0.5 && car.speedKmh > 15) {
      hud.showAlert('KOŁA ZABLOKOWANE (BRAK ABS) — UTRATA STEROWNOŚCI!');
    } else {
      hud.showAlert('');
    }

    if (!reportShownForRun && car.brakingMeasure.completed && !car.majorCrashDetected && car.brakingMeasure.finalDistance > 2.5) {
      reportShownForRun = true;
      hud.showBrakingReport(car);
    }
  } else if (currentScenarioId === 'aquaplaning') {
    if (z > 14 && car.cruiseTargetSpeed !== null) {
      car.cruiseTargetSpeed = null;
    }
    if (car.aquaplaningActive) {
      hud.showAlert('AQUAPLANING! KOŁA UNOSZĄ SIĘ NA WODZIE — PUŚĆ GAZ!');
    } else if (z > 32 && z < 70 && car.speedKmh > 25) {
      hud.showAlert('ZAKRĘT W LEWO ← [A]', true);
    } else {
      hud.showAlert('');
    }
  } else if (currentScenarioId === 'moose-test') {
    if (!mooseCueTriggered && z >= 10 && car.cruiseTargetSpeed !== null) {
      mooseCueTriggered = true;
      car.cruiseTargetSpeed = null;
    }
    if (car.espActive) {
      hud.showAlert('ESP AKTYWNY — STABILIZACJA POŚLIZGU', true);
    } else if (mooseCueTriggered && z > 10 && z < 26) {
      hud.showAlert('OMIŃ PRZESZKODĘ W LEWO [A] → WRÓĆ NA PAS [D]!');
    } else if (Math.abs(car.rollDeg) > 4.2) {
      hud.showAlert(`DUŻY WYCHYŁ NADWOZIA: ${Math.abs(car.rollDeg).toFixed(1)}°`, true);
    } else {
      hud.showAlert('');
    }
  } else {
    if (car.aquaplaningActive) hud.showAlert('AQUAPLANING!');
    else if (car.espActive) hud.showAlert('ESP STABILIZUJE TOR JAZDY', true);
    else if (car.absActive) hud.showAlert('ABS AKTYWNY', true);
    else hud.showAlert('');
  }

  if (!reportShownForRun && car.majorCrashDetected && (car.elapsedTime - car.majorCrashTime) > 1.65) {
    reportShownForRun = true;
    hud.showCrashReport(car, currentScenarioId, (compareSpeed) => {
      runScenarioAction({ speed: compareSpeed });
    });
  }
}

// --- 7. MAIN LOOP ---
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('showcase') === '1' || urlParams.get('mode') === 'showcase') {
  loadScenario('showcase');
} else {
  loadScenario('crash-compare');
}

let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.04, (now - lastTime) / 1000);
  lastTime = now;
  const simDt = rawDt * timeScale;

  if (showcase.active) {
    const stepRawDt = showcase.recording ? (1 / 30) : rawDt;
    world.updateCones(stepRawDt);
    showcase.update(stepRawDt);
    const liveDt = showcase.isLiveCollisionPlaying() ? stepRawDt * showcase.reelTimeScale : simDt;
    if (showcase.isLiveCollisionPlaying()) {
      car.impactEvents.length = 0;
      car.step(liveDt, world);
      world.syncBarrier?.();
      if (car.impactEvents.length > 0) {
        let maxImp = 0;
        for (const ev of car.impactEvents) if (ev.intensity > maxImp) maxImp = ev.intensity;
        if (maxImp > 0.14) showcase.onCollisionImpact(maxImp);
      }
    }
    visuals.update(liveDt, world, camera);
    filmicPass.uniforms.uTime.value = now * 0.001;
    filmicPass.uniforms.uImpactChroma.value = showcase.impactChroma;
    const speedBlurAmt = (ultraQualityEnabled && showcase.isLiveCollisionPlaying())
      ? Math.max(0, Math.min(0.85, (car.speedKmh - 35) / 85)) * showcase.reelTimeScale
      : 0;
    filmicPass.uniforms.uSpeedBlur.value = speedBlurAmt;
    composer.render();
    showcase.captureRecordingFrame();
    return;
  }

  car.throttle = keys.up ? 1 : 0;
  car.brake = keys.down ? 1 : 0;
  car.steerInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  car.handbrake = keys.handbrake;

  car.impactEvents.length = 0;

  car.step(simDt, world);
  world.syncBarrier?.();
  world.updateCones(simDt);

  if (car.impactEvents.length > 0) {
    let maxImp = 0;
    let hasGlass = false;
    for (const ev of car.impactEvents) {
      if (ev.intensity > maxImp) maxImp = ev.intensity;
      if (ev.kind === 'glass' || ev.kind === 'temperedGlass') hasGlass = true;
    }
    if (maxImp > 0.14) {
      sound.playImpact(maxImp, hasGlass);
      cameraShake = Math.min(1.0, Math.max(cameraShake, maxImp * 0.85));
    }
  }

  let maxSkid = 0;
  let maxWater = 0;
  for (const w of car.wheels) {
    if (w.skidIntensity > maxSkid) maxSkid = w.skidIntensity;
    if (w.waterIntensity > maxWater) maxWater = w.waterIntensity;
  }
  sound.update((car.rpm - 800) / 5800, car.throttle, maxSkid, maxWater, car.engineAlive, timeScale);

  updateCamera(rawDt);
  visuals.update(simDt, world, camera);

  sunLight.position.set(car.basis.pos.x + 32, 46, car.basis.pos.z + 22);
  sunLight.target.position.set(car.basis.pos.x, 0, car.basis.pos.z);

  updateScenarioLogic();
  hud.update(car);

  filmicPass.uniforms.uTime.value = now * 0.001;
  filmicPass.uniforms.uImpactChroma.value = Math.min(1.0, cameraShake * 0.85);
  filmicPass.uniforms.uSpeedBlur.value = ultraQualityEnabled
    ? Math.max(0, Math.min(0.85, (car.speedKmh - 38) / 90)) * timeScale
    : 0;
  composer.render();
}

requestAnimationFrame(animate);
