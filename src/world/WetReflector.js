import * as THREE from 'three';
import { Reflector } from '../../vendor/jsm/objects/Reflector.js';

// Real-Time Linear HDR Rippled Fresnel Planar Wet-Asphalt Reflector
// Reflects the actual BMW M3 bodywork, glowing Angel Eyes, crimson LED taillights,
// flying HDR sparks, volumetric steam & HDRI sky onto wet roads and standing water puddles!

const WetAsphaltReflectorShader = {
  name: 'WetAsphaltReflectorShader',
  uniforms: {
    color: { value: new THREE.Color(0x0b1724) },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uWetness: { value: 0.85 },
    uRippleStrength: { value: 0.016 },
    uEdgeFade: { value: 0.14 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vReflUv;
    varying vec2 vUv;
    varying vec3 vWorldPos;

    void main() {
      vUv = uv;
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPosition.xyz;
      vReflUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uWetness;
    uniform float uRippleStrength;
    uniform float uEdgeFade;

    varying vec4 vReflUv;
    varying vec2 vUv;
    varying vec3 vWorldPos;

    void main() {
      // Multi-directional subtle surface water ripples in world coordinates
      float wx = vWorldPos.x * 2.4;
      float wz = vWorldPos.z * 2.4;
      float r1 = sin(wx * 1.9 + wz * 1.1 + uTime * 1.8) * 0.5;
      float r2 = cos(wx * 3.7 - wz * 2.8 - uTime * 2.3) * 0.35;
      float r3 = sin(wx * 6.4 + wz * 5.2 + uTime * 3.1) * 0.15;
      vec2 ripple = vec2(r1 + r3, r2 - r3) * uRippleStrength;

      // Projective reflection sampling with subtle 5-tap micro-blur for realistic wet asphalt roughness
      vec4 projUv = vReflUv;
      vec2 baseUv = projUv.xy / max(0.0001, projUv.w) + ripple;
      vec2 blurOff = vec2(0.0016, 0.0022);

      vec3 refl = texture2D(tDiffuse, baseUv).rgb * 0.44
                + texture2D(tDiffuse, baseUv + vec2(blurOff.x, 0.0)).rgb * 0.14
                + texture2D(tDiffuse, baseUv - vec2(blurOff.x, 0.0)).rgb * 0.14
                + texture2D(tDiffuse, baseUv + vec2(0.0, blurOff.y)).rgb * 0.14
                + texture2D(tDiffuse, baseUv - vec2(0.0, blurOff.y)).rgb * 0.14;

      // Physically-based Schlick Fresnel: grazing angles reflect strongly like a wet mirror,
      // steep top-down angles reveal dark wet asphalt underneath!
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float ndotv = clamp(viewDir.y, 0.0, 1.0);
      float fresnel = mix(0.24, 0.94, pow(1.0 - ndotv, 2.6));

      // Organic feathered edge fade so puddle blends seamlessly into dry PBR asphalt
      float ex = smoothstep(0.0, uEdgeFade, vUv.x) * smoothstep(0.0, uEdgeFade, 1.0 - vUv.x);
      float ez = smoothstep(0.0, uEdgeFade, vUv.y) * smoothstep(0.0, uEdgeFade, 1.0 - vUv.y);
      float edgeMask = ex * ez;

      // Dark wet asphalt base tinted with crisp linear HDR reflection (OutputPass applies ACES tone-mapping!)
      vec3 finalRgb = mix(color * 0.65, refl * 0.92, fresnel);
      float alpha = clamp(edgeMask * uWetness * mix(0.58, 0.94, fresnel), 0.0, 0.96);
      if (alpha < 0.005) discard;

      gl_FragColor = vec4(finalRgb, alpha);
    }
  `,
};

export function createWetReflector(width, length, options = {}) {
  const geom = new THREE.PlaneGeometry(width, length);
  const reflector = new Reflector(geom, {
    clipBias: 0.003,
    textureWidth: options.textureWidth || 640,
    textureHeight: options.textureHeight || 640,
    color: options.color ?? 0x0b1622,
    multisample: 2,
    shader: WetAsphaltReflectorShader,
  });

  reflector.rotation.x = -Math.PI / 2;
  reflector.material.transparent = true;
  reflector.material.depthWrite = false;
  reflector.material.uniforms.uWetness.value = options.wetness ?? 0.85;
  reflector.material.uniforms.uRippleStrength.value = options.rippleStrength ?? 0.015;
  reflector.material.uniforms.uEdgeFade.value = options.edgeFade ?? 0.12;
  reflector.renderOrder = 2;

  return reflector;
}
