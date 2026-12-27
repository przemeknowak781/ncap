import * as THREE from 'three';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/jsm/postprocessing/OutputPass.js';

import { SoftBodyCar } from './physics/SoftBodyCar.js?v=18';
import { CarVisuals } from './vehicle/CarVisuals.js?v=20';
import { WorldBuilder } from './world/WorldBuilder.js?v=19';
import { SCENARIOS } from './world/Scenarios.js';
import { SoundEngine } from './audio/SoundEngine.js';
import { HUD } from './ui/HUD.js?v=5';
import { ShowcaseMode } from './showcase/ShowcaseMode.js?v=20';

// --- 1. SCENE, HDR RENDERER, REAL CC0 HDRI & UNREAL BLOOM PIPELINE ---
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9ab8d6);
scene.fog = new THREE.FogExp2(0xb6cde3, 0.0017);

const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.15, 750);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.96;
container.appendChild(renderer.domElement);

// True HalfFloat HDR Post-Processing Composer (RenderPass -> Selective UnrealBloomPass -> ACES OutputPass)
const renderTarget = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
  type: THREE.HalfFloatType,
  samples: 4,
});
const composer = new EffectComposer(renderer, renderTarget);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

// Selective HDR Bloom: high threshold (2.15) keeps sunset fenders, lane lines & brushed metal crisp while HDR sparks & crimson LEDs glow!
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.28, // strength
  0.36, // radius
  2.15  // HDR threshold
);
composer.addPass(bloomPass);

// Cinematic Filmic Post-Processing Pass (Optical Vignette + Impact Chromatic Aberration + Micro Contrast/Grain)
const FilmicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uImpactChroma: { value: 0 },
    uVignette: { value: 0.24 },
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
    uniform float uVignette;
    varying vec2 vUv;

    float randGrain(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 dir = vUv - 0.5;
      float dist = length(dir);

      // Subtle radial chromatic aberration that flares smoothly on high-G crash impacts
      float ca = (0.0005 + uImpactChroma * 0.0055) * dist;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + dir * ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - dir * ca).b;

      // Subtle automotive cinematic vibrance & optical lens vignette
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.07);
      float vig = smoothstep(0.95, 0.30, dist * (1.0 + uVignette));
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Anti-banding fine film grain
      float grain = (randGrain(vUv * 800.0 + fract(uTime)) - 0.5) * 0.011;
      col += grain;

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};
const filmicPass = new ShaderPass(FilmicGradeShader);
composer.addPass(filmicPass);
composer.addPass(new OutputPass());

// Daylight Hemisphere + Crisp Sunlight aligned with HDRI sun for sharp car & wheel shadows
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x334155, 0.65);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff5e4, 2.75);
sunLight.position.set(32, 46, 22);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 160;
const dShadow = 34;
sunLight.shadow.camera.left = -dShadow;
sunLight.shadow.camera.right = dShadow;
sunLight.shadow.camera.top = dShadow;
sunLight.shadow.camera.bottom = -dShadow;
sunLight.shadow.bias = -0.0008;
sunLight.shadow.normalBias = 0.045;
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

// Capture exact 3D scene draw calls & triangles right after RenderPass (before post-processing OutputPass resets renderer.info)
const _origRenderPass = renderPass.render.bind(renderPass);
renderPass.render = function (r, writeBuffer, readBuffer, deltaTime, maskActive) {
  _origRenderPass(r, writeBuffer, readBuffer, deltaTime, maskActive);
  showcase.lastSceneDraws = r.info.render.calls;
  showcase.lastSceneTris = r.info.render.triangles;
};

let currentScenarioId = 'crash-compare';
let offsetBarrierMode = false;
let timeScale = 1.0;
const timeScales = [1.0, 0.25, 0.1];
let timeScaleIdx = 0;

let cameraMode = 0;
const cameraNames = ['Pościg', 'Maska', 'Boczny Crash', 'Orbit (Mysz)'];
let orbitYaw = 0.7;
let orbitPitch = 0.28;
let orbitDist = 7.4;
let isDragging = false;
let lastMouse = { x: 0, y: 0 };

// Impact camera shake & dynamic speed FOV state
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
    offsetBarrierMode = !offsetBarrierMode;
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

  sc.build(world, car, { offsetBarrier: offsetBarrierMode });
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

  sc.launchAction(action, car, world, { offsetBarrier: offsetBarrierMode });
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

  // Dynamic speed-sense FOV (54° parked -> 65° at 140 km/h)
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

  // Damped high-frequency camera impact shake!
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
    // Locked 30.00 FPS fixed timestep during video recording -> silky-smooth zero-stutter broadcast MP4!
    const stepRawDt = showcase.recording ? (1 / 30) : rawDt;
    world.updateCones(stepRawDt);
    showcase.update(stepRawDt);
    const liveDt = showcase.isLiveCollisionPlaying() ? stepRawDt * showcase.reelTimeScale : simDt;
    if (showcase.isLiveCollisionPlaying()) {
      car.impactEvents.length = 0;
      car.step(liveDt, world);
      if (car.impactEvents.length > 0) {
        let maxImp = 0;
        for (const ev of car.impactEvents) if (ev.intensity > maxImp) maxImp = ev.intensity;
        if (maxImp > 0.14) showcase.onCollisionImpact(maxImp);
      }
    }
    visuals.update(liveDt, world, camera);
    filmicPass.uniforms.uTime.value = now * 0.001;
    filmicPass.uniforms.uImpactChroma.value = showcase.impactChroma;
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
  world.updateCones(simDt);

  if (car.impactEvents.length > 0) {
    let maxImp = 0;
    let hasGlass = false;
    for (const ev of car.impactEvents) {
      if (ev.intensity > maxImp) maxImp = ev.intensity;
      if (ev.kind === 'glass') hasGlass = true;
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

  // Update camera BEFORE visuals so volumetric cloud billboards face the exact live camera orientation!
  updateCamera(rawDt);
  visuals.update(simDt, world, camera);

  sunLight.position.set(car.basis.pos.x + 32, 46, car.basis.pos.z + 22);
  sunLight.target.position.set(car.basis.pos.x, 0, car.basis.pos.z);

  updateScenarioLogic();
  hud.update(car);

  filmicPass.uniforms.uTime.value = now * 0.001;
  filmicPass.uniforms.uImpactChroma.value = Math.min(1.0, cameraShake * 0.85);
  composer.render();
}

requestAnimationFrame(animate);
